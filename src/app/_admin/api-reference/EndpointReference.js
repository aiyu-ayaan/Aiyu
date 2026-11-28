"use client";

import { useCallback, useEffect, useState } from 'react';
import ApiCodeBlock from '@/app/components/admin/ApiCodeBlock';
import { Badge, Loading, Panel } from '@/app/components/admin/ui';

/** "string", "string[]", "string or null", "any". */
export const typeName = (schema) => {
    const type = schema?.type;
    if (Array.isArray(type)) return type.join(' or ');
    if (type === 'array') return `${schema.items?.type || 'any'}[]`;
    return type || 'any';
};

const valueType = (value) => {
    if (Array.isArray(value)) return `${value.length ? valueType(value[0]) : 'any'}[]`;
    if (value === null) return 'any';
    if (Number.isInteger(value)) return 'integer';
    return typeof value;
};

const printed = (body) => (typeof body === 'string' ? body : JSON.stringify(body, null, 2));

export const sectionId = (name) => `api-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

/** One OpenAPI operation as a route to show. */
function fromOperation(method, path, op) {
    const [contentType, content] = Object.entries(op.requestBody?.content || {})[0] || [];
    const required = content?.schema?.required || [];
    let examples = [];
    if (content?.examples) examples = Object.entries(content.examples).map(([title, e]) => ({ title, contentType, text: printed(e.value) }));
    else if (content?.example !== undefined) examples = [{ title: '', contentType, text: printed(content.example) }];
    return {
        method: method.toUpperCase(),
        path,
        summary: op.summary,
        access: op['x-claim'],
        requires: op['x-requires'] || [],
        query: (op.parameters || []).filter((p) => p.in === 'query'),
        fields: Object.entries(content?.schema?.properties || {}).map(([name, schema]) => ({
            name,
            type: typeName(schema),
            required: required.includes(name),
        })),
        examples,
    };
}

/** A route no token reaches: its field list comes from the first JSON example. */
function fromOther(route) {
    const examples = route.examples || [];
    const json = examples.find((e) => e.contentType === 'application/json');
    return {
        ...route,
        access: route.access === 'session' ? 'admin sign-in only' : route.access,
        requires: [],
        query: [],
        fields: Object.entries(json?.body || {}).map(([name, value]) => ({
            name,
            type: valueType(value),
            required: json.required.includes(name),
        })),
        examples: examples.map((e) => ({ title: e.title, contentType: e.contentType, text: printed(e.body) })),
    };
}

/** The server's two lists (operations in the OpenAPI document, and the rest) as `[{ name, routes }]`. */
export function groupRoutes({ spec, other = [] }) {
    const groups = new Map();
    const add = (section, route) => {
        if (!groups.has(section)) groups.set(section, []);
        groups.get(section).push(route);
    };
    for (const [path, operations] of Object.entries(spec?.paths || {})) {
        for (const [method, op] of Object.entries(operations)) add(op.tags?.[0] || 'Other', fromOperation(method, path, op));
    }
    for (const route of other) add(route.section, fromOther(route));
    return [...groups].map(([name, routes]) => ({ name, routes }));
}

/** The routes whose section, method, path, summary, access, fields or payload hold every word of `query`. */
export function filterGroups(groups, query) {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return groups;
    return groups
        .map((group) => ({
            ...group,
            routes: group.routes.filter((r) => {
                const text = [
                    group.name,
                    r.method,
                    r.path,
                    r.summary,
                    r.access,
                    ...r.query.map((p) => p.name),
                    ...r.fields.map((f) => f.name),
                    ...r.examples.map((e) => e.text),
                ]
                    .join(' ')
                    .toLowerCase();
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

function Table({ heads, rows }) {
    return (
        <div className="adm-table-wrap rounded-[10px] border border-[var(--hairline)]">
            <table className="adm-table">
                <thead>
                    <tr>
                        {heads.map((head) => (
                            <th key={head}>{head}</th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.map(([key, ...cells]) => (
                        <tr key={key}>
                            <td>
                                <code className="adm-code">{key}</code>
                            </td>
                            {cells.map((cell, i) => (
                                <td key={heads[i + 1]} className="text-xs text-[var(--text-secondary)]">
                                    {cell}
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function Endpoint({ route }) {
    const writes = route.method !== 'GET';
    return (
        <article className="space-y-3 border-t border-[var(--hairline)] p-4 first:border-t-0" aria-label={`${route.method} ${route.path}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Badge tone={writes ? 'warn' : 'info'}>{route.method}</Badge>
                    <code className="adm-code break-all text-sm">{route.path}</code>
                </div>
                <span className="text-xs text-[var(--text-secondary)]">
                    {route.access}
                    {route.requires.length > 0 && ` + ${route.requires.join(', ')}`}
                </span>
            </div>
            <p className="text-sm text-[var(--text-secondary)]">{route.summary}</p>

            {route.query.length > 0 && (
                <div>
                    <p className="adm-label mb-1.5">Query parameters</p>
                    <Table
                        heads={['Name', 'Required', 'Description']}
                        rows={route.query.map((p) => [p.name, p.required ? 'yes' : 'no', p.description])}
                    />
                </div>
            )}

            {route.fields.length > 0 && (
                <details>
                    <summary className="adm-label cursor-pointer [display:list-item]">Body fields ({route.fields.length}): types and required</summary>
                    <div className="mt-1.5">
                        <Table
                            heads={['Field', 'Type', 'Required']}
                            rows={route.fields.map((f) => [f.name, f.type, f.required ? 'yes' : 'no'])}
                        />
                    </div>
                </details>
            )}

            {route.examples.map((example) => (
                <div key={example.title || example.contentType}>
                    <p className="adm-label mb-1.5">
                        Request body{example.title && `: ${example.title}`}{' '}
                        <span className="font-normal text-[var(--adm-hint)]">{example.contentType}</span>
                    </p>
                    <ApiCodeBlock language={example.contentType === 'application/json' ? 'json' : 'text'} code={example.text} />
                </div>
            ))}

            {writes && route.examples.length === 0 && <p className="text-xs text-[var(--adm-hint)]">No request body.</p>}
        </article>
    );
}

/** Every API route of the site with its payload, one panel per section. */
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
            {group.routes.map((route) => (
                <Endpoint key={`${route.method} ${route.path}`} route={route} />
            ))}
        </Panel>
    ));
}
