/**
 * Internet Archive "Save Page Now" integration.
 *
 * Two entry points, picked by whether archive.org S3 keys are configured:
 *
 *  - Anonymous: `GET web.archive.org/save/<url>`. No credentials. The Archive
 *    captures the page (or reuses a capture from the last few minutes) and
 *    answers with a 302 to `/web/<timestamp>/<url>`. This is the form the
 *    original webhook task used, and it still works server-side.
 *  - SPN2: `POST web.archive.org/save` with `Authorization: LOW <access>:<secret>`.
 *    Queues a capture and returns a job id. Higher quotas and job status polling.
 *
 * With keys set, SPN2 is tried first and a 401 (bad/revoked keys) falls back to
 * the anonymous form, so a stale key cannot stop the snapshot.
 *
 * `fetch` is injected so payload/credential handling stays unit-testable
 * without touching the network.
 */
import { getSiteUrl } from '@/lib/siteUrl';

const SAVE_URL = 'https://web.archive.org/save';
const STATUS_URL = 'https://web.archive.org/save/status';
const USER_AGENT = 'Aiyu-Task-Scheduler';
// `/web/20260925205139/http://me.aiyu.co.in/` -> 20260925205139
const SNAPSHOT_PATH = /\/web\/(\d{14})\//;

/** Both S3 keys, or null when either half is missing. */
function readArchiveCredentials(env) {
    const accessKey = (env.IA_ACCESS_KEY || '').trim();
    const secretKey = (env.IA_SECRET_KEY || '').trim();
    return accessKey && secretKey ? { accessKey, secretKey } : null;
}

/**
 * Read the archive.org S3 keys from the environment (required for SPN2 only).
 * Throws with setup instructions when either half is missing, so the failure
 * lands in the task log instead of a bare 401 from the Archive.
 */
export function getArchiveCredentials(env = process.env) {
    const credentials = readArchiveCredentials(env);

    if (!credentials) {
        const accessKey = (env.IA_ACCESS_KEY || '').trim();
        const secretKey = (env.IA_SECRET_KEY || '').trim();
        const missing = [!accessKey && 'IA_ACCESS_KEY', !secretKey && 'IA_SECRET_KEY']
            .filter(Boolean)
            .join(' and ');
        throw new Error(
            `Internet Archive credentials are not configured (missing ${missing}). ` +
            'Generate S3 keys at https://archive.org/account/s3.php, then add them either in ' +
            'Manage Global Environment Secrets on /admin/config/crons, or to .env / prod.env.'
        );
    }

    return credentials;
}

/** `Authorization` header value for SPN2. */
export function buildAuthHeader({ accessKey, secretKey }) {
    return `LOW ${accessKey}:${secretKey}`;
}

/**
 * Form-urlencoded SPN2 request body. `capture_all` archives the page even when
 * it responds with an error status, so an outage still produces a snapshot.
 */
export function buildSavePayload(url, { captureAll = true, captureScreenshot = false } = {}) {
    const params = new URLSearchParams({ url });
    if (captureAll) params.set('capture_all', '1');
    if (captureScreenshot) params.set('capture_screenshot', '1');
    return params.toString();
}

/**
 * Anonymous `GET /save/<url>`. Redirects are not followed: the Location header
 * is the snapshot, and following it would download the whole archived page.
 */
export async function saveToWaybackAnonymous(targetUrl = getSiteUrl(), { fetchImpl = fetch } = {}) {
    const res = await fetchImpl(`${SAVE_URL}/${targetUrl}`, {
        method: 'GET',
        redirect: 'manual',
        headers: { 'User-Agent': USER_AGENT }
    });

    const location = res.headers?.get?.('location') || '';
    const match = location.match(SNAPSHOT_PATH);

    if (res.status >= 300 && res.status < 400 && match) {
        const snapshotUrl = new URL(location, 'https://web.archive.org').toString();
        return { url: targetUrl, jobId: null, snapshotUrl, timestamp: match[1], status: res.status, mode: 'anonymous' };
    }

    // Some captures are answered inline rather than redirected.
    if (res.ok) {
        return { url: targetUrl, jobId: null, snapshotUrl: null, timestamp: null, status: res.status, mode: 'anonymous' };
    }

    if (res.status === 429) {
        throw new Error(
            'Save Page Now returned HTTP 429: too many captures from this server. ' +
            'Wait before retrying, or add IA_ACCESS_KEY / IA_SECRET_KEY for a higher quota.'
        );
    }

    const text = await res.text().catch(() => '');
    throw new Error(`Save Page Now returned HTTP ${res.status}: ${text.slice(0, 200) || 'no response body'}`);
}

/** Authenticated SPN2 capture. Resolves to { url, jobId, status }. */
export async function saveToWaybackSpn2(targetUrl = getSiteUrl(), { fetchImpl = fetch, env = process.env, ...options } = {}) {
    const credentials = getArchiveCredentials(env);
    const body = buildSavePayload(targetUrl, options);

    const res = await fetchImpl(SAVE_URL, {
        method: 'POST',
        headers: {
            Authorization: buildAuthHeader(credentials),
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': USER_AGENT
        },
        body
    });

    const text = await res.text();
    let payload = null;
    try {
        payload = JSON.parse(text);
    } catch {
        // SPN2 serves an HTML error shell for some failures; keep the raw text.
    }

    if (!res.ok) {
        const detail = payload?.message || payload?.error || text.slice(0, 200) || 'no response body';
        const err = new Error(`Save Page Now returned HTTP ${res.status}: ${detail}`);
        err.status = res.status;
        throw err;
    }

    if (payload?.message && !payload?.job_id) {
        throw new Error(`Save Page Now rejected the request: ${payload.message}`);
    }

    return {
        url: payload?.url || targetUrl,
        jobId: payload?.job_id || null,
        status: res.status,
        mode: 'spn2'
    };
}

/**
 * Capture a page. Defaults to the site's own base URL, i.e. the same origin
 * `$site` resolves to in webhook templates.
 *
 * Uses SPN2 when keys are configured, the anonymous form otherwise. A 401 from
 * SPN2 falls back to anonymous and is reported in `fallbackReason`.
 */
export async function saveToWayback(targetUrl = getSiteUrl(), { fetchImpl = fetch, env = process.env, ...options } = {}) {
    if (!readArchiveCredentials(env)) {
        return saveToWaybackAnonymous(targetUrl, { fetchImpl });
    }

    try {
        return await saveToWaybackSpn2(targetUrl, { fetchImpl, env, ...options });
    } catch (err) {
        if (err.status !== 401) throw err;
        const result = await saveToWaybackAnonymous(targetUrl, { fetchImpl });
        return { ...result, fallbackReason: err.message };
    }
}

/** Poll a queued capture. Useful for diagnosing a job that never appears. */
export async function getWaybackJobStatus(jobId, { fetchImpl = fetch, env = process.env } = {}) {
    const credentials = getArchiveCredentials(env);
    const res = await fetchImpl(`${STATUS_URL}/${encodeURIComponent(jobId)}`, {
        headers: {
            Authorization: buildAuthHeader(credentials),
            Accept: 'application/json'
        }
    });
    return res.json();
}
