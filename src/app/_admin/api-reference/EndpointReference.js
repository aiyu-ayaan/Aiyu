"use client";

import { useCallback, useEffect, useState } from 'react';
import { Badge, Loading, Panel } from '@/app/components/admin/ui';

/** "name: string", "tags: string[]", "image: string?", or the bare name when the route takes any value. */
const field = ([name, schema]) => {
    const type = schema?.type;
    if (!type) return name;
    if (Array.isArray(type)) return `${name}: ${type[0]}?`;
    return `${name}: ${type === 'array' ? `${schema.items?.type || 'any'}[]` : type}`;
};

export const sectionId = (name) => `api-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

/** The server's two lists (operations in the OpenAPI document, and the rest) as `[{ name, routes }]`. */
export function groupRoutes({ spec, other = [] }) {
    const groups = new Map();
    const add = (section, route) => {
        if (!groups.has(section)) groups.set(section, []);
        groups.get(section).push(route);
    };
    for (const [path, operations] of Object.entries(spec?.paths || {})) {
        for (const [method, op] of Object.entries(operations)) {
            const body = op.requestBody?.content?.['application/json']?.schema?.properties || {};
            add(op.tags?.[0] || 'Other', {
                method: method.toUpperCase(),
                path,
                summary: op.summary,
                access: `MCP: ${op['x-scope']}`,
                alsoWrites: op['x-also-writes'] || [],
                query: (op.parameters || []).filter((p) => p.in === 'query').map((p) => p.name),
                body: Object.entries(body).map(field),
            });
        }
    }
    for (const route of other) add(route.section, { ...route, alsoWrites: [], query: [], body: [] });
    return [...groups].map(([name, routes]) => ({ name, routes }));
}

/** The groups and routes whose section, method, path, summary, fields or access hold every word of `query`. */
export function filterGroups(groups, query) {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return groups;
    return groups
        .map((group) => ({
            ...group,
            routes: group.routes.filter((r) => {
                const text = [group.name, r.method, r.path, r.summary, r.access, ...r.query, ...r.body].join(' ').toLowerCase();
                return words.every((word) => text.includes(word));
            }),
        }))
        .filter((group) => group.routes.length > 0);
}

export function useEndpointReference() {
    const [groups, setGroups] = useState(null);
    const [error, setError] = useState('');

    const load = useCallback(async () => {
        setError('');
        try {
            const res = await fetch('/api/admin/api-reference');
            const data = await res.json().catch(() => null);
            if (!res.ok || !data?.spec) throw new Error(data?.error || 'Failed to load the endpoint list.');
            setGroups(groupRoutes(data));
        } catch (e) {
            setError(e.message);
        }
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    return { groups, error, retry: load };
}

/** Every API route of the site, one panel per section. */
export default function EndpointReference({ groups, error, retry }) {
    if (error) {
        return (
            <div role="alert" className="adm-notice adm-notice-error">
                {error}{' '}
                <button type="button" className="adm-btn" onClick={retry}>
                    Retry
                </button>
            </div>
        );
    }
    if (!groups) {
        return (
            <Panel>
                <Loading label="Loading endpoints" rows={4} />
            </Panel>
        );
    }
    return groups.map((group) => (
        <Panel
            key={group.name}
            id={sectionId(group.name)}
            title={group.name}
            className="scroll-mt-24"
            actions={<Badge>{group.routes.length}</Badge>}
            flush
        >
            <div className="adm-table-wrap">
                <table className="adm-table">
                    <thead>
                        <tr>
                            <th className="w-24">Method</th>
                            <th>Endpoint</th>
                            <th className="w-48">Access</th>
                        </tr>
                    </thead>
                    <tbody>
                        {group.routes.map((r) => (
                            <tr key={`${r.method} ${r.path}`}>
                                <td className="align-top">
                                    <Badge tone={r.method === 'GET' ? 'info' : 'warn'}>{r.method}</Badge>
                                </td>
                                <td className="align-top">
                                    <code className="adm-code break-all">{r.path}</code>
                                    <p className="mt-1 text-xs text-[var(--text-secondary)]">{r.summary}</p>
                                    {r.query.length > 0 && (
                                        <p className="mt-1 font-mono text-xs text-[var(--adm-hint)]">query: {r.query.join(', ')}</p>
                                    )}
                                    {r.body.length > 0 && (
                                        <p className="mt-1 font-mono text-xs text-[var(--adm-hint)]">body: {r.body.join(', ')}</p>
                                    )}
                                </td>
                                <td className="align-top text-xs text-[var(--text-secondary)]">
                                    <span className="whitespace-nowrap">{r.access}</span>
                                    {r.alsoWrites.length > 0 && <span className="block">+ write: {r.alsoWrites.join(', ')}</span>}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </Panel>
    ));
}
