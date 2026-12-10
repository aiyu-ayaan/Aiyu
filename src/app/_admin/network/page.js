"use client";
import React, { useEffect, useRef, useState } from 'react';
import { FaArrowDown, FaArrowUp, FaEye, FaEyeSlash, FaFloppyDisk, FaPlus, FaSpinner, FaTrashCan } from 'react-icons/fa6';
import { useAdminFeedback } from '@/app/components/admin/feedback/AdminFeedbackProvider';
import { Badge, EmptyState, Field, Loading, PageHeader, Panel, Stat } from '@/app/components/admin/ui';
import '@/app/styles/admin-structure.css';

const blank = () => ({ key: crypto.randomUUID(), name: '', url: '', description: '', isHidden: false });

/** The host of an http(s) URL, `www.` dropped; null when the URL is not a web address. */
function hostOf(url) {
    try {
        const u = new URL(String(url).trim());
        return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname.replace(/^www\./, '').toLowerCase() : null;
    } catch {
        return null;
    }
}

/** Per-row messages, keyed by row; empty when the list can be saved. */
function validate(sites) {
    const errors = {};
    const seen = new Set();
    for (const site of sites) {
        const e = {};
        if (!site.name.trim()) e.name = 'Give the site a name.';
        const host = hostOf(site.url);
        if (!host) e.url = 'Use a full address that starts with https://';
        else if (seen.has(host)) e.url = `${host} is already listed.`;
        else seen.add(host);
        if (Object.keys(e).length) errors[site.key] = e;
    }
    return errors;
}

export default function AdminNetwork() {
    const { confirm, toast } = useAdminFeedback();
    const [sites, setSites] = useState(null);
    const [errors, setErrors] = useState({});
    const [saving, setSaving] = useState(false);
    const [dirty, setDirty] = useState(false);
    const [loadFailed, setLoadFailed] = useState(false);
    const focusKey = useRef(null);

    // Load once: a later reload would throw away unsaved edits.
    useEffect(() => {
        fetch('/api/config')
            .then((res) => res.json())
            .then((config) => {
                const stored = Array.isArray(config?.sites) ? config.sites : [];
                setSites(stored.map((s) => ({
                    ...blank(),
                    name: String(s?.name ?? ''),
                    url: String(s?.url ?? ''),
                    description: String(s?.description ?? ''),
                    isHidden: Boolean(s?.isHidden),
                })));
            })
            .catch(() => setLoadFailed(true));
    }, []);

    useEffect(() => {
        if (!focusKey.current) return;
        document.getElementById(`site-name-${focusKey.current}`)?.focus();
        focusKey.current = null;
    }, [sites]);

    const change = (next) => {
        setSites(next);
        setDirty(true);
    };
    const patch = (key, fields) => change(sites.map((s) => (s.key === key ? { ...s, ...fields } : s)));
    const move = (index, by) => {
        const next = [...sites];
        const [site] = next.splice(index, 1);
        next.splice(index + by, 0, site);
        change(next);
    };
    const add = () => {
        const site = blank();
        focusKey.current = site.key;
        change([...sites, site]);
    };
    const remove = async (site) => {
        const ok = await confirm({
            title: 'Remove this site?',
            message: `${site.name || 'This site'} will no longer be linked from the home page, the footer or /network once you save.`,
            confirmText: 'Remove',
            danger: true,
        });
        if (ok) change(sites.filter((s) => s.key !== site.key));
    };

    const save = async () => {
        const found = validate(sites);
        setErrors(found);
        if (Object.keys(found).length) {
            toast('Fix the highlighted fields, then save again.', { success: false });
            return;
        }
        setSaving(true);
        try {
            const payload = sites.map(({ name, url, description, isHidden }) => ({
                name: name.trim(),
                url: url.trim(),
                description: description.trim(),
                isHidden,
            }));
            const res = await fetch('/api/config', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sites: payload }),
            });
            if (!res.ok) throw new Error(String(res.status));
            setDirty(false);
            toast('Sites saved', { success: true });
        } catch {
            toast('Sites were not saved. Check your connection and try again.', { success: false });
        } finally {
            setSaving(false);
        }
    };

    const visible = (sites || []).filter((s) => !s.isHidden).length;

    return (
        <div className="adm-page adm-structure">
            <PageHeader
                command="cat /etc/hosts"
                title="Network"
                description="Your other sites, such as subdomains. They are listed on the home page, in the footer and on /network."
                actions={
                    <>
                        <button type="button" onClick={add} className="adm-btn" disabled={!sites}>
                            <FaPlus aria-hidden="true" /> Add site
                        </button>
                        <button type="button" onClick={save} className="adm-btn adm-btn-primary" disabled={!sites || saving || !dirty}>
                            {saving ? <FaSpinner className="animate-spin" aria-hidden="true" /> : <FaFloppyDisk aria-hidden="true" />}
                            {saving ? 'Saving' : 'Save sites'}
                        </button>
                    </>
                }
            />

            <div className="adm-stats">
                <Stat label="Sites" value={sites ? sites.length : '—'} hint={sites ? `${visible} visible, ${sites.length - visible} hidden` : 'Loading'} />
                <Stat label="Home page" value={Math.min(visible, 4)} hint="Shows the first 4" />
                <Stat label="Footer" value={Math.min(visible, 3)} hint="Shows the first 3" />
            </div>

            <div className="adm-split">
                <div className="adm-stack">
                    <Panel
                        title="Sites"
                        actions={dirty ? <Badge tone="warn">Unsaved changes</Badge> : <Badge tone="ok">Saved</Badge>}
                        flush
                    >
                        {loadFailed ? (
                            <p role="alert" className="adm-notice adm-notice-error m-4">
                                The sites could not be loaded, so editing is off to avoid overwriting them. Reload the page to try again.
                            </p>
                        ) : sites == null ? (
                            <Loading label="Loading sites" rows={4} />
                        ) : sites.length === 0 ? (
                            <EmptyState
                                title="No sites yet"
                                description="Add a site, such as learn.example.com, to link it from the home page and the footer."
                                action={
                                    <button type="button" onClick={add} className="adm-btn adm-btn-primary">
                                        <FaPlus aria-hidden="true" /> Add site
                                    </button>
                                }
                            />
                        ) : (
                            <ol className="adm-list">
                                {sites.map((site, index) => {
                                    const e = errors[site.key] || {};
                                    const host = hostOf(site.url);
                                    const label = site.name || host || `site ${index + 1}`;
                                    return (
                                        <li key={site.key} className="adm-row block space-y-3 px-4 py-4">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex min-w-0 items-center gap-2">
                                                    <span className="font-mono text-xs text-[var(--text-tertiary)]">#{index + 1}</span>
                                                    <code className="adm-code truncate">{host || 'no address yet'}</code>
                                                    <Badge tone={site.isHidden ? 'warn' : 'ok'}>{site.isHidden ? 'Hidden' : 'Visible'}</Badge>
                                                </div>
                                                <div className="flex items-center gap-1">
                                                    <button type="button" className="adm-icon-btn" onClick={() => move(index, -1)} disabled={index === 0} aria-label={`Move ${label} up`}>
                                                        <FaArrowUp aria-hidden="true" />
                                                    </button>
                                                    <button type="button" className="adm-icon-btn" onClick={() => move(index, 1)} disabled={index === sites.length - 1} aria-label={`Move ${label} down`}>
                                                        <FaArrowDown aria-hidden="true" />
                                                    </button>
                                                    <button type="button" className="adm-btn adm-btn-quiet" onClick={() => patch(site.key, { isHidden: !site.isHidden })} aria-label={`${site.isHidden ? 'Show' : 'Hide'} ${label}`}>
                                                        {site.isHidden ? <FaEye aria-hidden="true" /> : <FaEyeSlash aria-hidden="true" />}
                                                        <span>{site.isHidden ? 'Show' : 'Hide'}</span>
                                                    </button>
                                                    <button type="button" className="adm-icon-btn" onClick={() => remove(site)} aria-label={`Remove ${label}`}>
                                                        <FaTrashCan aria-hidden="true" />
                                                    </button>
                                                </div>
                                            </div>
                                            <div className="grid gap-3 md:grid-cols-2">
                                                <Field label="Name" error={e.name}>
                                                    <input
                                                        id={`site-name-${site.key}`}
                                                        className="adm-input"
                                                        value={site.name}
                                                        maxLength={60}
                                                        placeholder="Learn"
                                                        onChange={(ev) => patch(site.key, { name: ev.target.value })}
                                                    />
                                                </Field>
                                                <Field label="Address" error={e.url}>
                                                    <input
                                                        type="url"
                                                        inputMode="url"
                                                        className="adm-input font-mono"
                                                        value={site.url}
                                                        placeholder="https://learn.example.com"
                                                        onChange={(ev) => patch(site.key, { url: ev.target.value })}
                                                    />
                                                </Field>
                                            </div>
                                            <Field label="Description" help="One sentence on what the site is for. Shown under its name.">
                                                <input
                                                    className="adm-input"
                                                    value={site.description}
                                                    maxLength={160}
                                                    placeholder="Courses and notes on building for the web."
                                                    onChange={(ev) => patch(site.key, { description: ev.target.value })}
                                                />
                                            </Field>
                                        </li>
                                    );
                                })}
                            </ol>
                        )}
                    </Panel>
                </div>

                <aside className="adm-stack adm-side">
                    <Panel title="Where sites appear">
                        <ul className="space-y-3 text-sm text-[var(--text-secondary)]">
                            <li>The home page lists the first 4 visible sites, in this order.</li>
                            <li>The footer lists the first 3, with a link to all of them when there are more.</li>
                            <li>
                                <a href="/network" target="_blank" rel="noreferrer" className="adm-link">/network</a> lists every visible site and is added to the sitemap. It returns 404 while the list is empty.
                            </li>
                            <li>A site at this portfolio&apos;s own address is marked &quot;you are here&quot; on /network and left out of the home page and footer.</li>
                        </ul>
                    </Panel>
                </aside>
            </div>
        </div>
    );
}
