/**
 * Usage analytics with Dwell: what visitors look at, where their time goes, what they click.
 *
 * Nothing is loaded, kept or sent before the visitor agrees (UsageConsent.js). Without DWELL_URL and DWELL_APP_KEY
 * on the server the page gets no config and all of this does nothing. Independent of `track.js` (first-party) and
 * `measureQueue.js` (Google).
 */
const CHOICE_KEY = 'aiyu_usage_choice';
/** Opens the banner again (the footer's "analytics choice"). */
export const USAGE_ASK_EVENT = 'aiyu:usage-ask';
export const TICK_SECONDS = 10;
/** Somebody who touches nothing for this long is not counted as reading. */
const IDLE_MS = 60_000;

let config = null;
let client = null; // only while the visitor agrees
let loading = null;
let view = null; // the page on screen
let lastInput = 0;
let entry = true;

const cut = (text, max = 60) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, max);

export function usageChoice() {
    try {
        return window.localStorage.getItem(CHOICE_KEY);
    } catch {
        return null;
    }
}

/** The visitor's answer to the banner. */
export async function chooseUsage(yes) {
    try {
        window.localStorage.setItem(CHOICE_KEY, yes ? 'yes' : 'no');
    } catch {
        /* storage blocked: the answer counts until the page is left */
    }
    // A no before any yes loads nothing at all.
    const sdk = await (yes ? load() : loading);
    sdk?.setConsent(yes);
    const started = yes && !client;
    client = yes ? sdk : null;
    if (started) restart();
}

function load() {
    loading ||= import('dwell-sdk').then(({ createDwell }) => createDwell(config)).catch(() => null);
    return loading;
}

/** Recording begins now: the page on screen counts from here. */
function restart() {
    if (client && view) startView(view.page);
}

/** Record an event. Never names, email addresses or anything a visitor typed. */
export function usage(name, props) {
    client?.track(name, props);
}

/** Where a visit came from: a campaign, another site, or nowhere known. */
export function visitSource(search, referrer, host) {
    const campaign = new URLSearchParams(search).get('utm_source');
    if (campaign) return cut(campaign, 40);
    try {
        const from = new URL(referrer).hostname.replace(/^www\./, '');
        return from === host.replace(/^www\./, '') ? 'this site' : from;
    } catch {
        return 'direct';
    }
}

/** What a click was on, or null when it was on nothing that does something. */
export function describeClick(target, page) {
    const el = target?.closest?.('a[href], button, [role="button"], [data-track-cta]');
    if (!el || el.closest('[data-usage-ignore]')) return null;
    const href = el.getAttribute('href') || '';
    // A card is named by its heading; the menu writes its links as [about-me].
    const text = el.getAttribute('data-track-cta') || el.getAttribute('aria-label') || el.querySelector('h1, h2, h3, h4')?.textContent || el.textContent || el.title;
    let label = cut(cut(text, 200).replace(/^\[\s*(.*?)\s*\]$/, '$1')) || 'no text';
    // The desktop shows what visitors type (file and device names), and an address must never be sent.
    if (page.startsWith('/desktop')) label = 'desktop control';
    if (label.includes('@')) label = 'email address';

    if (/^\/api\/resume|resume[^/]*\.pdf/i.test(href) || /^_?resume$/i.test(label)) return { name: 'resume_opened', props: { page } };
    if (/^mailto:/i.test(href)) return { name: 'link_opened', props: { page, label: 'email', host: 'email' } };
    if (/^https?:/i.test(href)) {
        try {
            const url = new URL(href);
            if (url.host !== window.location.host) return { name: 'link_opened', props: { page, label, host: url.hostname.replace(/^www\./, '') } };
        } catch {
            return null;
        }
    }
    return { name: 'clicked', props: { page, label, kind: href ? 'link' : 'button' } };
}

/** The section across the middle of the screen, named by its label, heading or id. */
export function currentSection(root = document, middle = window.innerHeight / 2) {
    let found = null;
    for (const el of root.querySelectorAll('main section, #site-footer')) {
        const { top, bottom } = el.getBoundingClientRect();
        if (top <= middle && bottom > middle) found = el; // the innermost, or the one drawn on top, comes later
    }
    if (!found) return null;
    if (found.id === 'site-footer') return 'Footer';
    return cut(found.getAttribute('aria-label') || found.querySelector('h1, h2, h3')?.textContent || found.id) || null;
}

const KINDS = { projects: 'project', apps: 'app', blogs: 'blog' };

/** `{ item: 'project: findex' }` on the page of one project, app or post, in the words of `item_viewed`; else nothing. */
export function itemOf(page) {
    const [, section, slug, more] = page.split('/');
    return KINDS[section] && slug && !more ? { item: `${KINDS[section]}: ${slug}` } : {};
}

/** Google's limits for the largest thing on the page to appear. */
export const speedOf = (ms) => (ms <= 2500 ? 'fast' : ms <= 4000 ? 'medium' : 'slow');

function startView(page) {
    view = { page, seconds: 0, ticks: 0, depth: 0, sections: new Set(), contacted: false, finished: false, played: false };
    const from = entry ? visitSource(window.location.search, document.referrer, window.location.hostname) : 'this site';
    if (client) entry = false;
    usage('page_viewed', { page, from });
}

function endView() {
    if (view?.seconds) usage('page_left', { page: view.page, ...itemOf(view.page), seconds: view.seconds, scrolled: view.depth });
    if (view) view.seconds = 0;
}

/** A new page is on screen. The admin panel is tooling and does not count. */
export function usagePage(page) {
    if (!config) return;
    endView();
    view = null;
    if (!page.startsWith('/admin')) startView(page);
}

let loadSent = false;
function trackLoad() {
    if (loadSent || !client) return;
    const nav = performance.getEntriesByType?.('navigation')[0];
    if (!nav?.loadEventEnd) return; // tried again with the next second
    loadSent = true;
    const send = (ms) => usage('page_loaded', { page: entryPage, load_ms: Math.round(nav.loadEventEnd), shown_ms: Math.round(ms), speed: speedOf(ms) });
    try {
        const observer = new PerformanceObserver((list) => {
            observer.disconnect();
            window.clearTimeout(late);
            send(list.getEntries().at(-1).startTime);
        });
        // Safari and Firefox before 122 do not know it and never call back.
        const late = window.setTimeout(() => { observer.disconnect(); send(nav.loadEventEnd); }, 2000);
        observer.observe({ type: 'largest-contentful-paint', buffered: true });
    } catch {
        /* the timeout sends */
    }
}

let entryPage = '/';
function second() {
    trackLoad();
    if (!client || !view || document.hidden || Date.now() - lastInput > IDLE_MS) return;
    view.seconds += 1;
    const scrollable = document.documentElement.scrollHeight - window.innerHeight;
    view.depth = Math.max(view.depth, scrollable > 0 ? Math.min(100, Math.round((window.scrollY / scrollable) * 100)) : 100);
    // The desktop's sections can hold what a visitor typed.
    const section = view.page.startsWith('/desktop') ? null : currentSection();
    const place = section ? `${view.page} · ${section}` : view.page;
    if (section && !view.sections.has(section)) {
        view.sections.add(section);
        usage('section_viewed', { page: view.page, section: place });
    }
    // Not right after opening: a short page is at its end from the start.
    if (!view.finished && view.depth >= 90 && view.seconds >= 5) {
        view.finished = true;
        usage('page_finished', { page: view.page, ...itemOf(view.page) });
    }
    // One event for each stretch of time, so splitting it by page or section in Dwell shows where the time goes.
    view.ticks += 1;
    if (view.ticks % TICK_SECONDS === 0) usage('time_spent', { page: view.page, ...itemOf(view.page), section: place });
}

/** Starts the listeners once. Returns a function that stops them. */
export function startUsage(options, page) {
    config = options;
    entryPage = page;
    lastInput = Date.now();
    if (usageChoice() === 'yes') load().then((sdk) => { client = sdk; restart(); });

    const active = () => { lastInput = Date.now(); };
    const onClick = (event) => {
        const click = view && describeClick(event.target, view.page);
        if (click) usage(click.name, { ...click.props, ...itemOf(view.page) });
    };
    const onFocus = (event) => {
        if (!view || view.contacted || !event.target?.closest?.('form') || !view.page.startsWith('/contact')) return;
        view.contacted = true;
        usage('contact_started', { page: view.page });
    };
    // Games are played with keys as well as clicks. Which keys is not recorded.
    const onPlay = () => {
        const game = view && !view.played && view.page.match(/^\/games\/([^/]+)$/)?.[1];
        if (!game) return;
        view.played = true;
        usage('game_played', { page: view.page, game });
    };
    // That something was copied, never what.
    const onCopy = () => { if (view) usage('text_copied', { page: view.page, ...itemOf(view.page) }); };
    // Only the kind: messages can hold addresses and what somebody typed.
    const onError = (event) => { if (event.error) usage('page_broke', { page: view?.page || entryPage, error: cut(event.error.name) || 'Error' }); };
    const onHide = () => { if (document.hidden) endView(); else active(); };

    const passive = { capture: true, passive: true };
    const inputs = ['pointermove', 'pointerdown', 'keydown', 'scroll', 'touchmove'];
    inputs.forEach((name) => window.addEventListener(name, active, passive));
    document.addEventListener('click', onClick, passive);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('copy', onCopy);
    window.addEventListener('keydown', onPlay, passive);
    window.addEventListener('pointerdown', onPlay, passive);
    document.addEventListener('visibilitychange', onHide, true);
    window.addEventListener('error', onError);
    const timer = window.setInterval(second, 1000);
    return () => {
        window.clearInterval(timer);
        inputs.forEach((name) => window.removeEventListener(name, active, passive));
        document.removeEventListener('click', onClick, passive);
        document.removeEventListener('focusin', onFocus);
        document.removeEventListener('copy', onCopy);
        window.removeEventListener('keydown', onPlay, passive);
        window.removeEventListener('pointerdown', onPlay, passive);
        document.removeEventListener('visibilitychange', onHide, true);
        window.removeEventListener('error', onError);
    };
}
