// The owner's other sites (Admin → Network). The server already drops hidden entries and non-web URLs and marks the
// one that is this site `current` (server/src/pages.rs `public_sites`).

/** Every listed site, this one included (it carries `current: true`). */
export function allSites(config) {
    const sites = Array.isArray(config?.sites) ? config.sites : [];
    return sites.filter((site) => site && site.url);
}

/** The sites to link to from this one: everything except this site itself. */
export function otherSites(config) {
    return allSites(config).filter((site) => !site.current);
}

/** `learn.aiyu.co.in` → `{ label: 'learn', rest: '.aiyu.co.in' }`; a host without a dot stays whole in `label`. */
export function splitHost(host) {
    const value = String(host || '');
    const dot = value.indexOf('.');
    return dot > 0 ? { label: value.slice(0, dot), rest: value.slice(dot) } : { label: value, rest: '' };
}
