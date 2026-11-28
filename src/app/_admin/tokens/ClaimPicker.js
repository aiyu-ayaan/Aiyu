"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '@/app/components/admin/ui';

/** The selection after ticking or unticking `claims`: what they need comes with them, what needs them goes. */
export function toggleClaims(all, selected, claims, on) {
    const requires = new Map(all.map((c) => [c.claim, c.requires || []]));
    const next = new Set(selected);
    if (on) {
        claims.forEach((claim) => [claim, ...(requires.get(claim) || [])].forEach((c) => next.add(c)));
    } else {
        claims.forEach((claim) => next.delete(claim));
        for (const claim of next) {
            if ((requires.get(claim) || []).some((needed) => !next.has(needed))) next.delete(claim);
        }
    }
    return next;
}

/** A checkbox that shows a part selection. */
function GroupBox({ label, chosen, total, onChange }) {
    const ref = useRef(null);
    useEffect(() => {
        if (ref.current) ref.current.indeterminate = chosen > 0 && chosen < total;
    }, [chosen, total]);
    return <input ref={ref} type="checkbox" aria-label={label} checked={chosen === total} onChange={(e) => onChange(e.target.checked)} />;
}

/**
 * Every permission a token can hold, one tick box for each route, grouped by section. `value` is a Set of claims.
 */
export default function ClaimPicker({ value, onChange, disabled }) {
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [query, setQuery] = useState('');
    const [open, setOpen] = useState({});

    const load = useCallback(async () => {
        setError('');
        try {
            const res = await fetch('/api/admin/tokens/claims');
            const body = await res.json().catch(() => null);
            if (!res.ok || !Array.isArray(body?.sections)) throw new Error(body?.error || 'Failed to load permissions.');
            setData(body);
        } catch (e) {
            setError(e.message);
        }
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    if (error) {
        return (
            <div role="alert" className="adm-notice adm-notice-error">
                {error}{' '}
                <button type="button" className="adm-btn" onClick={load}>
                    Retry
                </button>
            </div>
        );
    }
    if (!data) return <p className="adm-help">Loading permissions…</p>;

    const all = data.sections.flatMap((s) => s.claims);
    const set = (claims, on) => onChange(toggleClaims(all, value, claims, on));
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const shown = data.sections
        .map((section) => ({
            ...section,
            matching: section.claims.filter((c) => {
                const text = `${section.name} ${c.claim} ${c.method} ${c.path} ${c.summary}`.toLowerCase();
                return words.every((word) => text.includes(word));
            }),
        }))
        .filter((section) => section.matching.length > 0);
    const destructive = all.filter((c) => c.destructive && value.has(c.claim)).length;

    return (
        <fieldset className="space-y-3" disabled={disabled}>
            <legend className="adm-label">Permissions</legend>
            <p className="adm-help">Nothing is allowed until you tick it. Each box is one action on one endpoint.</p>
            <div className="flex flex-wrap items-center gap-2">
                <input
                    type="search"
                    className="adm-input max-w-sm flex-1"
                    aria-label="Search permissions"
                    placeholder="Search permissions, e.g. delete, gallery"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    // The picker sits inside the token form: Enter must not create the token.
                    onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
                />
                <button type="button" className="adm-btn adm-btn-quiet" onClick={() => set(all.filter((c) => !c.write).map((c) => c.claim), true)}>
                    Select all reads
                </button>
                <button type="button" className="adm-btn adm-btn-quiet" onClick={() => onChange(new Set())}>
                    Clear
                </button>
            </div>

            <ul className="adm-list rounded-[10px] border border-[var(--hairline)]">
                {shown.map((section) => {
                    const chosen = section.claims.filter((c) => value.has(c.claim)).length;
                    // A search opens what it finds.
                    const expanded = words.length > 0 || open[section.name];
                    return (
                        <li key={section.name} className="px-3 py-2">
                            <div className="flex items-center gap-3">
                                <GroupBox
                                    label={`All ${section.name} permissions`}
                                    chosen={chosen}
                                    total={section.claims.length}
                                    onChange={(on) => set(section.claims.map((c) => c.claim), on)}
                                />
                                <button
                                    type="button"
                                    className="flex flex-1 items-center justify-between gap-2 text-left"
                                    aria-expanded={Boolean(expanded)}
                                    onClick={() => setOpen((prev) => ({ ...prev, [section.name]: !prev[section.name] }))}
                                >
                                    <span className="font-medium text-[var(--text-bright)]">
                                        <span aria-hidden="true">{expanded ? '▾' : '▸'}</span> {section.name}
                                    </span>
                                    <span className="text-xs text-[var(--text-secondary)]">
                                        {chosen} of {section.claims.length}
                                    </span>
                                </button>
                            </div>
                            {expanded && (
                                <ul className="mt-2 space-y-2 pl-7">
                                    {section.matching.map((c) => (
                                        <li key={c.claim}>
                                            <label className="flex cursor-pointer items-start gap-3">
                                                <input
                                                    type="checkbox"
                                                    className="mt-1"
                                                    aria-label={c.claim}
                                                    checked={value.has(c.claim)}
                                                    onChange={(e) => set([c.claim], e.target.checked)}
                                                />
                                                <span className="min-w-0">
                                                    <span className="flex flex-wrap items-center gap-2">
                                                        <code className="adm-code">{c.claim}</code>
                                                        {c.destructive && <Badge tone="error">destructive</Badge>}
                                                        {!c.destructive && c.write && <Badge tone="warn">changes</Badge>}
                                                    </span>
                                                    <span className="block text-xs text-[var(--text-secondary)]">{c.summary}</span>
                                                    <span className="block break-all font-mono text-xs text-[var(--adm-hint)]">
                                                        {c.method} {c.path}
                                                    </span>
                                                    {c.requires?.length > 0 && (
                                                        <span className="block text-xs text-[var(--adm-hint)]">Also ticks: {c.requires.join(', ')}</span>
                                                    )}
                                                </span>
                                            </label>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </li>
                    );
                })}
                {shown.length === 0 && <li className="px-3 py-2 adm-help">No permission matches.</li>}
            </ul>

            <details>
                <summary className="cursor-pointer text-sm text-[var(--text-secondary)]">
                    Never available to any token ({data.never?.length || 0})
                </summary>
                <ul className="mt-2 space-y-1 text-xs text-[var(--text-secondary)]">
                    {data.never?.map((r) => (
                        <li key={`${r.method} ${r.path}`}>
                            <code className="adm-code">
                                {r.method} {r.path}
                            </code>{' '}
                            {r.summary}
                        </li>
                    ))}
                </ul>
            </details>

            <p role="status" className="text-sm text-[var(--text-bright)]">
                {value.size} selected{destructive > 0 ? ` (${destructive} destructive)` : ''}
            </p>
        </fieldset>
    );
}
