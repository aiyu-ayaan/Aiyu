import {
    FaAndroid,
    FaApple,
    FaCube,
    FaDesktop,
    FaGlobe,
    FaServer,
    FaShapes,
    FaTerminal,
} from 'react-icons/fa6';

/**
 * What an /apps entry is. Stored as its label in Deployment.appType (free text, so older rows
 * such as "Application" still read through `appKind`). Each kind names the generic columns
 * (hostingProvider, environment, hostedUrl) the way that kind of app ships.
 * Mirrored for JSON-LD and uptime in server/src/web.rs `app_kind`.
 */
const RELEASE_CHANNELS = ['Stable', 'Beta', 'Alpha', 'Nightly'];
const ENVIRONMENTS = ['Production', 'Staging', 'Preview'];

export const APP_KINDS = [
    {
        value: 'web',
        label: 'Web app',
        icon: FaGlobe,
        match: /\b(web|site|website|webapp|pwa)\b/,
        provider: { label: 'Hosting provider', placeholder: 'Vercel / Cloudflare / Self-hosted' },
        channel: { label: 'Environment', options: ENVIRONMENTS },
        url: { label: 'Hosted URL', placeholder: 'https://app.example.com', help: 'Where the running app is served.' },
        action: 'open --app',
    },
    {
        value: 'api',
        label: 'API / service',
        icon: FaServer,
        match: /\b(api|service|worker|backend|server|bot)\b/,
        provider: { label: 'Hosting provider', placeholder: 'AWS / Fly.io / Self-hosted' },
        channel: { label: 'Environment', options: ENVIRONMENTS },
        url: { label: 'Base URL', placeholder: 'https://api.example.com', help: 'Public endpoint or docs page for the API.' },
        action: 'open --api',
    },
    {
        value: 'android',
        label: 'Android app',
        icon: FaAndroid,
        match: /\b(android|apk)\b/,
        provider: { label: 'Distribution', placeholder: 'Google Play / F-Droid / GitHub Releases' },
        channel: { label: 'Release channel', options: RELEASE_CHANNELS },
        url: { label: 'Store or download URL', placeholder: 'https://play.google.com/store/apps/details?id=…', help: 'Play Store listing, F-Droid page or APK release.' },
        action: 'install --android',
    },
    {
        value: 'ios',
        label: 'iOS app',
        icon: FaApple,
        match: /\b(ios|iphone|ipad)\b/,
        provider: { label: 'Distribution', placeholder: 'App Store / TestFlight' },
        channel: { label: 'Release channel', options: RELEASE_CHANNELS },
        url: { label: 'App Store or TestFlight URL', placeholder: 'https://apps.apple.com/app/…', help: 'App Store listing or TestFlight invite.' },
        action: 'install --ios',
    },
    {
        value: 'desktop',
        label: 'Desktop app',
        icon: FaDesktop,
        match: /\b(desktop|windows|linux|macos|electron|tauri)\b/,
        provider: { label: 'Distribution', placeholder: 'GitHub Releases / Flathub / Microsoft Store' },
        channel: { label: 'Release channel', options: RELEASE_CHANNELS },
        url: { label: 'Download URL', placeholder: 'https://github.com/you/app/releases', help: 'Releases page or store listing.' },
        action: 'download --desktop',
    },
    {
        value: 'library',
        label: 'Library',
        icon: FaCube,
        match: /\b(library|lib|sdk|package|crate|framework|plugin)\b/,
        provider: { label: 'Package registry', placeholder: 'npm / crates.io / PyPI / Maven Central' },
        channel: { label: 'Release channel', options: RELEASE_CHANNELS },
        url: { label: 'Package URL', placeholder: 'https://crates.io/crates/…', help: 'Registry page or documentation.' },
        action: 'view --package',
    },
    {
        value: 'cli',
        label: 'CLI tool',
        icon: FaTerminal,
        match: /\b(cli|terminal|tui)\b/,
        provider: { label: 'Distribution', placeholder: 'Homebrew / cargo / GitHub Releases' },
        channel: { label: 'Release channel', options: RELEASE_CHANNELS },
        url: { label: 'Install or release URL', placeholder: 'https://github.com/you/tool/releases', help: 'Install instructions or releases page.' },
        action: 'install --cli',
    },
    {
        value: 'other',
        label: 'Other',
        icon: FaShapes,
        match: null,
        provider: { label: 'Host or distribution', placeholder: 'Where it lives' },
        channel: { label: 'Stage', options: [...ENVIRONMENTS, ...RELEASE_CHANNELS] },
        url: { label: 'Link', placeholder: 'https://…', help: 'Where people can open or get it.' },
        action: 'open --link',
    },
];

const OTHER = APP_KINDS[APP_KINDS.length - 1];

const matchText = (value) => {
    const text = String(value || '').trim().toLowerCase();
    if (!text) return null;
    return APP_KINDS.find((kind) => kind.label.toLowerCase() === text) || APP_KINDS.find((kind) => kind.match?.test(text)) || null;
};

/**
 * The kind an app belongs to: its appType (exact label, else a keyword), else its tech stack
 * (rows saved before kinds existed say "Application" but list "Android" in the stack), else Other.
 */
export function appKind(appType, techStack = []) {
    return matchText(appType) || (Array.isArray(techStack) && techStack.map(matchText).find(Boolean)) || OTHER;
}

/** The name to show for an app's type: the kind's label, or the admin's own words for Other. */
export function appKindLabel(appType, techStack) {
    const kind = appKind(appType, techStack);
    return kind === OTHER ? String(appType || '').trim() || 'App' : kind.label;
}

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** Kinds whose link is the app's own server: the uptime checks ping these. */
export const HOSTED_KINDS = new Set(['web', 'api']);

/** An http(s) address, safe to use as a link. */
export function isHttpUrl(value) {
    try {
        return ['http:', 'https:'].includes(new URL(text(value)).protocol);
    } catch {
        return false;
    }
}

/**
 * Where an app ships, primary first: `{ kind, label, url, provider, channel }`. Stored in
 * Deployment.platforms; apps saved before that read as one platform from appType / hostedUrl /
 * hostingProvider / environment.
 */
export function platformsOf(deployment) {
    const stored = Array.isArray(deployment?.platforms) ? deployment.platforms : [];
    const list = stored.flatMap((item) => {
        const kind = APP_KINDS.find((k) => k.value === item?.kind);
        if (!kind) return [];
        const label = kind === OTHER ? text(item.label) || 'App' : kind.label;
        return [{ kind, label, url: text(item.url), provider: text(item.provider), channel: text(item.channel) }];
    });
    if (list.length > 0) return list;
    return [
        {
            kind: appKind(deployment?.appType, deployment?.techStack),
            label: appKindLabel(deployment?.appType, deployment?.techStack),
            url: text(deployment?.hostedUrl),
            provider: text(deployment?.hostingProvider),
            channel: text(deployment?.environment),
        },
    ];
}

/**
 * Platforms a linked project shows, as form rows `{ kind, label, provider, channel, url }`: binaries
 * in its latest GitHub release (`release` from /api/github/releases) link to the release page, its
 * homepage is the web app, and its tech stack and topics name the rest (without a link).
 */
export function detectPlatforms(project, release) {
    const found = new Map();
    const add = (kind, fields = {}) => {
        if (kind && !found.has(kind.value)) {
            found.set(kind.value, { kind: kind.value, label: '', provider: '', channel: kind.channel.options[0], url: '', ...fields });
        }
    };
    const byValue = (value) => APP_KINDS.find((kind) => kind.value === value);
    for (const value of release?.kinds || []) {
        add(byValue(value), isHttpUrl(release.releasesUrl) ? { provider: 'GitHub Releases', url: release.releasesUrl } : {});
    }
    const homepage = project?.repoData?.homepage;
    if (isHttpUrl(homepage)) add(byValue('web'), { url: text(homepage) });
    const words = [...(Array.isArray(project?.techStack) ? project.techStack : []), ...(project?.repoData?.topics || [])];
    for (const word of words) add(matchText(word));
    return [...found.values()];
}

/**
 * `detected` merged into the form's `current` rows: an existing platform only gets its empty fields
 * filled, a new one is added. An untouched blank first row (a new app's default) gives way.
 */
export function mergePlatforms(current, detected) {
    const blank = (row) => !row.url && !row.provider && !row.label;
    const kept = current.length === 1 && blank(current[0]) && detected.length > 0 && !detected.some((d) => d.kind === current[0].kind) ? [] : current;
    const merged = kept.map((row) => {
        const match = detected.find((d) => d.kind === row.kind);
        return match ? { ...row, url: row.url || match.url, provider: row.provider || match.provider } : row;
    });
    return [...merged, ...detected.filter((d) => !kept.some((row) => row.kind === d.kind))];
}
