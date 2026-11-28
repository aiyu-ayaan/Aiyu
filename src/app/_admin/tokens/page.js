"use client";

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { FaCopy, FaKey, FaRotate, FaTrashCan } from 'react-icons/fa6';
import ApiCodeBlock from '@/app/components/admin/ApiCodeBlock';
import { useAdminFeedback } from '@/app/components/admin/feedback/AdminFeedbackProvider';
import { Badge, EmptyState, Field, Loading, PageHeader, Panel } from '@/app/components/admin/ui';
import '@/app/styles/admin-system.css';
import ClaimPicker from './ClaimPicker';
import LegacyBlogToken from './LegacyBlogToken';

function getTokenStatus(token, now = Date.now()) {
    if (token?.revokedAt) return 'revoked';
    if (token?.expiresAt) {
        const expiresAtMs = new Date(token.expiresAt).getTime();
        if (!Number.isNaN(expiresAtMs) && expiresAtMs <= now) return 'expired';
    }
    return 'active';
}

function formatTokenDate(value, fallback = '—') {
    if (!value) return fallback;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function AccessTokensPanel() {
    const { confirm } = useAdminFeedback();
    const [tokens, setTokens] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [actionError, setActionError] = useState('');
    const [name, setName] = useState('');
    const [nameError, setNameError] = useState('');
    const [days, setDays] = useState(30);
    const [channels, setChannels] = useState({ api: true, mcp: true });
    const [claims, setClaims] = useState(() => new Set());
    const [creating, setCreating] = useState(false);
    const [revokingId, setRevokingId] = useState(null);
    const [revealedToken, setRevealedToken] = useState(null);
    const [copiedToken, setCopiedToken] = useState(false);

    const fetchTokens = useCallback(async () => {
        setLoading(true);
        setLoadError('');
        try {
            const res = await fetch('/api/admin/tokens');
            const data = await res.json().catch(() => null);
            if (!res.ok || !data?.success || !Array.isArray(data.tokens)) {
                throw new Error(data?.error || 'Failed to load access tokens.');
            }
            setTokens(data.tokens);
        } catch (error) {
            setLoadError(error?.message || 'Failed to load access tokens.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchTokens();
    }, [fetchTokens]);

    const activeCount = useMemo(
        () => tokens.filter((token) => getTokenStatus(token) === 'active').length,
        [tokens]
    );

    const handleCreate = async (event) => {
        event.preventDefault();
        const trimmedName = name.trim();
        if (!trimmedName) {
            setNameError('Enter a name for this token.');
            return;
        }
        setNameError('');
        const where = Object.keys(channels).filter((c) => channels[c]);
        const problem = claims.size === 0 ? 'Choose at least one permission.' : where.length === 0 ? 'Choose where the token works.' : '';
        if (problem) {
            setActionError(problem);
            return;
        }
        setActionError('');
        setCreating(true);
        setCopiedToken(false);

        try {
            const res = await fetch('/api/admin/tokens', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: trimmedName, claims: [...claims].sort(), channels: where, expiresInDays: days }),
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data?.success || !data?.token) {
                throw new Error(data?.error || 'Failed to create token.');
            }

            setRevealedToken({
                id: data.item?.id ?? null,
                token: data.token,
                name: data.item?.name || trimmedName,
            });
            setName('');
            setClaims(new Set());

            if (data.item) {
                setTokens((prev) => [data.item, ...prev.filter((item) => item.id !== data.item.id)]);
            } else {
                await fetchTokens();
            }
        } catch (error) {
            setActionError(error?.message || 'Failed to create token.');
        } finally {
            setCreating(false);
        }
    };

    const handleRevoke = async (token) => {
        const confirmed = await confirm({
            title: `Revoke "${token.name}"?`,
            message:
                'Any agent using this token will immediately lose access.',
            confirmText: 'Revoke',
            danger: true,
        });
        if (!confirmed) return;

        setActionError('');
        setRevokingId(token.id);
        try {
            const res = await fetch(`/api/admin/tokens/${encodeURIComponent(token.id)}`, {
                method: 'DELETE',
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data?.success) {
                throw new Error(data?.error || 'Failed to revoke token.');
            }

            const revokedAt = new Date().toISOString();
            setTokens((prev) =>
                prev.map((item) => (item.id === token.id ? { ...item, revokedAt } : item))
            );
            if (revealedToken?.id === token.id) {
                setRevealedToken(null);
            }
        } catch (error) {
            setActionError(error?.message || 'Failed to revoke token.');
        } finally {
            setRevokingId(null);
        }
    };

    const handleCopyRevealed = async () => {
        if (!revealedToken?.token) return;
        try {
            await navigator.clipboard.writeText(revealedToken.token);
            setCopiedToken(true);
            setTimeout(() => setCopiedToken(false), 1500);
        } catch (error) {
            console.error('Failed to copy token', error);
            setActionError('Could not copy to clipboard. Copy the token manually.');
        }
    };

    const renderStatusBadge = (status) => {
        if (status === 'active') return <Badge tone="ok">active</Badge>;
        if (status === 'expired') return <Badge tone="warn">expired</Badge>;
        return <Badge tone="error">revoked</Badge>;
    };

    const renderAccess = (token) => (
        <details>
            <summary className="cursor-pointer text-xs text-[var(--text-bright)]">
                {token.claims.length} permission{token.claims.length === 1 ? '' : 's'}
            </summary>
            <ul className="mt-1 max-h-48 overflow-y-auto font-mono text-xs text-[var(--text-secondary)]">
                {token.claims.map((claim) => (
                    <li key={claim}>{claim}</li>
                ))}
            </ul>
        </details>
    );

    const renderChannels = (token) => (
        <span className="flex flex-wrap gap-1">
            {token.channels.map((channel) => (
                <Badge key={channel} tone="info">
                    {channel.toUpperCase()}
                </Badge>
            ))}
            {token.legacy && <Badge tone="warn">legacy</Badge>}
        </span>
    );

    return (
        <Panel
            id="access-tokens"
            title="Tokens"
            className="scroll-mt-24"
            actions={
                !loading && !loadError ? (
                    <Badge tone={activeCount > 0 ? 'ok' : undefined}>
                        {activeCount} active
                    </Badge>
                ) : null
            }
        >
            <div className="space-y-5">
                <div className="space-y-3">
                    <p className="adm-help">
                        One token for the REST API and MCP, sent as{' '}
                        <code className="adm-code">Authorization: Bearer aiyu_agent_…</code>. It can do exactly what you tick below,
                        until it expires or you revoke it.
                    </p>

                    <div className="adm-notice adm-notice-warn space-y-1">
                        <p className="font-semibold text-[var(--text-bright)]">Data sharing &amp; prompt-injection notice</p>
                        <p className="text-xs leading-relaxed">
                            Whatever a token can read, including contact messages and visitor analytics, reaches the program that
                            holds it and any AI model behind it. Text written by visitors may try to steer an AI agent, so tick
                            only what the job needs.
                        </p>
                    </div>
                </div>

                <form onSubmit={handleCreate} className="space-y-4" noValidate>
                    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)]">
                        <Field label="Token name" help="Which program or person uses this token." error={nameError || undefined}>
                            <input
                                type="text"
                                value={name}
                                onChange={(e) => {
                                    setName(e.target.value);
                                    if (nameError) setNameError('');
                                }}
                                placeholder="e.g. Blog automation, Claude agent"
                                maxLength={80}
                                disabled={creating}
                                className="adm-input"
                            />
                        </Field>

                        <Field label="Expires after" help="Every token expires.">
                            <select
                                value={days}
                                onChange={(e) => setDays(Number(e.target.value))}
                                disabled={creating}
                                className="adm-input"
                            >
                                {[7, 30, 90, 365].map((n) => (
                                    <option key={n} value={n}>
                                        {n} days
                                    </option>
                                ))}
                            </select>
                        </Field>
                    </div>

                    <fieldset className="flex flex-wrap items-center gap-4" disabled={creating}>
                        <legend className="adm-label">Works on</legend>
                        {[
                            ['api', 'REST API'],
                            ['mcp', 'MCP'],
                        ].map(([id, label]) => (
                            <label key={id} className="flex items-center gap-2 text-sm">
                                <input
                                    type="checkbox"
                                    checked={channels[id]}
                                    onChange={(e) => setChannels((prev) => ({ ...prev, [id]: e.target.checked }))}
                                />
                                {label}
                            </label>
                        ))}
                    </fieldset>

                    <ClaimPicker value={claims} onChange={setClaims} disabled={creating} />

                    <div className="flex flex-wrap items-center gap-2">
                        <button type="submit" disabled={creating} className="adm-btn adm-btn-primary">
                            {creating ? <FaRotate aria-hidden="true" className="animate-spin" /> : <FaKey aria-hidden="true" />}
                            {creating ? 'Creating token' : 'Create token'}
                        </button>
                    </div>
                </form>

                {actionError && (
                    <div role="alert" className="adm-notice adm-notice-error">
                        {actionError}
                    </div>
                )}

                {revealedToken && (
                    <div
                        role="status"
                        className="adm-notice adm-notice-warn space-y-2.5"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-semibold text-[var(--text-bright)]">
                                Copy this token now — shown once
                            </p>
                            <span className="text-xs text-[var(--text-secondary)]">{revealedToken.name}</span>
                        </div>
                        <p className="text-xs text-[var(--text-secondary)]">
                            Store it securely now. Once dismissed or reloaded, the full token cannot be
                            recovered.
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                            <code className="adm-code flex-1 break-all">{revealedToken.token}</code>
                            <button
                                type="button"
                                onClick={handleCopyRevealed}
                                className="adm-btn"
                            >
                                <FaCopy aria-hidden="true" />
                                {copiedToken ? 'Copied' : 'Copy token'}
                            </button>
                            <button
                                type="button"
                                onClick={() => setRevealedToken(null)}
                                className="adm-btn adm-btn-quiet"
                            >
                                Dismiss
                            </button>
                        </div>
                    </div>
                )}

                {loading ? (
                    <Loading label="Loading access tokens" rows={3} className="!p-0" />
                ) : loadError ? (
                    <div
                        role="alert"
                        className="adm-notice adm-notice-error flex flex-wrap items-center justify-between gap-3"
                    >
                        <span>{loadError}</span>
                        <button type="button" onClick={fetchTokens} className="adm-btn">
                            <FaRotate aria-hidden="true" /> Retry
                        </button>
                    </div>
                ) : tokens.length === 0 ? (
                    <EmptyState
                        className="rounded-[10px] border border-[var(--hairline)] bg-[var(--bg-primary)]"
                        title="No access tokens yet"
                        description="Create a token above for a script, an automation or an AI agent."
                    />
                ) : (
                    <>
                        <div className="hidden md:block adm-table-wrap rounded-[10px] border border-[var(--hairline)]">
                            <table className="adm-table">
                                <thead>
                                    <tr>
                                        <th>Name</th>
                                        <th>Token</th>
                                        <th>Access</th>
                                        <th>Works on</th>
                                        <th>Expires</th>
                                        <th>Last used</th>
                                        <th>Status</th>
                                        <th className="text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {tokens.map((token) => {
                                        const status = getTokenStatus(token);
                                        const isActive = status === 'active';
                                        const isRevoking = revokingId === token.id;
                                        return (
                                            <tr key={token.id}>
                                                <td className="font-medium text-[var(--text-bright)]">
                                                    {token.name}
                                                </td>
                                                <td>
                                                    <code className="adm-code whitespace-nowrap">
                                                        aiyu_agent_…{token.lastFour || '****'}
                                                    </code>
                                                </td>
                                                <td>{renderAccess(token)}</td>
                                                <td>{renderChannels(token)}</td>
                                                <td className="text-xs text-[var(--text-secondary)] whitespace-nowrap">
                                                    {formatTokenDate(token.expiresAt)}
                                                </td>
                                                <td className="text-xs text-[var(--text-secondary)] whitespace-nowrap">
                                                    {formatTokenDate(token.lastUsedAt, 'Never')}
                                                </td>
                                                <td>{renderStatusBadge(status)}</td>
                                                <td className="text-right">
                                                    {isActive ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleRevoke(token)}
                                                            disabled={isRevoking}
                                                            className="adm-btn adm-btn-danger"
                                                        >
                                                            <FaTrashCan aria-hidden="true" />
                                                            {isRevoking ? 'Revoking' : 'Revoke'}
                                                        </button>
                                                    ) : (
                                                        <span className="text-xs text-[var(--adm-hint)]">—</span>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>

                        <ul className="adm-list md:hidden rounded-[10px] border border-[var(--hairline)] bg-[var(--bg-primary)]">
                            {tokens.map((token) => {
                                const status = getTokenStatus(token);
                                const isActive = status === 'active';
                                const isRevoking = revokingId === token.id;
                                return (
                                    <li key={token.id} className="p-4 space-y-3">
                                        <div className="flex flex-wrap items-start justify-between gap-2">
                                            <div className="min-w-0 space-y-1">
                                                <p className="font-semibold text-[var(--text-bright)] break-words">
                                                    {token.name}
                                                </p>
                                                <code className="adm-code inline-block">
                                                    aiyu_agent_…{token.lastFour || '****'}
                                                </code>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                {renderChannels(token)}
                                                {renderStatusBadge(status)}
                                            </div>
                                        </div>

                                        {renderAccess(token)}

                                        <dl className="adm-facts">
                                            <div>
                                                <dt>Created</dt>
                                                <dd>{formatTokenDate(token.createdAt)}</dd>
                                            </div>
                                            <div>
                                                <dt>Expires</dt>
                                                <dd>{formatTokenDate(token.expiresAt)}</dd>
                                            </div>
                                            <div>
                                                <dt>Last used</dt>
                                                <dd>{formatTokenDate(token.lastUsedAt, 'Never')}</dd>
                                            </div>
                                        </dl>

                                        {isActive && (
                                            <div className="pt-1">
                                                <button
                                                    type="button"
                                                    onClick={() => handleRevoke(token)}
                                                    disabled={isRevoking}
                                                    className="adm-btn adm-btn-danger w-full sm:w-auto"
                                                >
                                                    <FaTrashCan aria-hidden="true" />
                                                    {isRevoking ? 'Revoking' : 'Revoke'}
                                                </button>
                                            </div>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    </>
                )}
            </div>
        </Panel>
    );
}

function UsePanel() {
    const origin = typeof window === 'undefined' ? 'http://localhost:3000' : window.location.origin;
    const curl = `curl "${origin}/api/projects" \\
  -H "Authorization: Bearer aiyu_agent_YOUR_TOKEN"`;
    return (
        <Panel title="Use a token">
            <div className="space-y-3">
                <p className="adm-label">REST API</p>
                <ApiCodeBlock language="bash" code={curl} />
                <p className="adm-help">
                    The <Link href="/admin/api-reference" className="adm-link">API reference</Link> shows the permission and payload of
                    every endpoint. To connect an AI client, see <Link href="/admin/mcp" className="adm-link">MCP</Link>.
                </p>
            </div>
        </Panel>
    );
}

export default function AdminTokensPage() {
    return (
        <div className="adm-page">
            <PageHeader command="tokens" title="Access tokens" description="One kind of token for the API and MCP, with only the permissions you tick." />
            <div className="adm-stack">
                <LegacyBlogToken />
                <AccessTokensPanel />
                <UsePanel />
            </div>
        </div>
    );
}
