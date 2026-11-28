"use client";

import { useCallback, useEffect, useState } from 'react';

const LEVEL_LABELS = { none: 'No access', read: 'Read', write: 'Read and write', admin: 'Admin (includes delete and run)' };

/** The levels below a chosen one are included, so an operation shows as granted when its level is not above it. */
const RANK = { none: 0, read: 1, write: 2, admin: 3 };

/** "Projects: write, Blogs: read" */
export const describePermissions = (permissions) =>
    Object.entries(permissions || {})
        .map(([section, level]) => `${section}: ${level}`)
        .join(', ');

/**
 * A level for every section of the admin API, like a fine-grained access token. `value` holds only the sections
 * that grant something.
 */
export default function TokenPermissions({ value, onChange, disabled }) {
    const [sections, setSections] = useState(null);
    const [error, setError] = useState('');

    const load = useCallback(async () => {
        setError('');
        try {
            const res = await fetch('/api/admin/codemode/permissions');
            const data = await res.json().catch(() => null);
            if (!res.ok || !Array.isArray(data?.sections)) throw new Error(data?.error || 'Failed to load permissions.');
            setSections(data.sections);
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
    if (!sections) return <p className="adm-help">Loading permissions…</p>;

    const set = (name, level) => {
        const next = { ...value };
        if (level === 'none') delete next[name];
        else next[name] = level;
        onChange(next);
    };

    return (
        <fieldset className="space-y-2" disabled={disabled}>
            <legend className="adm-label">Permissions</legend>
            <div className="flex flex-wrap gap-2">
                <button
                    type="button"
                    className="adm-btn adm-btn-quiet"
                    onClick={() => onChange(Object.fromEntries(sections.map((s) => [s.name, 'read'])))}
                >
                    Read everything
                </button>
                <button type="button" className="adm-btn adm-btn-quiet" onClick={() => onChange({})}>
                    Clear
                </button>
            </div>
            <ul className="adm-list rounded-[10px] border border-[var(--hairline)]">
                {sections.map((section) => {
                    const chosen = value[section.name] || 'none';
                    return (
                        <li key={section.name} className="adm-row flex-wrap justify-between gap-2">
                            <details className="min-w-0 flex-1">
                                <summary className="cursor-pointer font-medium text-[var(--text-bright)]">
                                    {section.name}{' '}
                                    <span className="text-xs font-normal text-[var(--text-secondary)]">
                                        {section.operations.length} operations
                                    </span>
                                </summary>
                                <ul className="mt-1.5 space-y-1 text-xs text-[var(--text-secondary)]">
                                    {section.operations.map((op) => (
                                        <li key={`${op.method} ${op.path}`} className={RANK[op.level] > RANK[chosen] ? 'opacity-50' : ''}>
                                            <code className="adm-code">
                                                {op.method} {op.path}
                                            </code>{' '}
                                            [{op.level}] {op.summary}
                                            {op.alsoWrites?.length ? ` (also needs write on ${op.alsoWrites.join(', ')})` : ''}
                                        </li>
                                    ))}
                                </ul>
                            </details>
                            <select
                                aria-label={`${section.name} access`}
                                className="adm-input !w-auto"
                                value={chosen}
                                onChange={(e) => set(section.name, e.target.value)}
                            >
                                {['none', ...section.levels].map((level) => (
                                    <option key={level} value={level}>
                                        {LEVEL_LABELS[level]}
                                    </option>
                                ))}
                            </select>
                        </li>
                    );
                })}
            </ul>
        </fieldset>
    );
}
