"use client";

import { useCallback, useEffect, useMemo, useState } from 'react';
import { FaCopy, FaKey, FaRotate, FaTrashCan } from 'react-icons/fa6';
import ApiCodeBlock from '@/app/components/admin/ApiCodeBlock';
import { useAdminFeedback } from '@/app/components/admin/feedback/AdminFeedbackProvider';
import { Badge, EmptyState, Field, Loading, PageHeader, Panel } from '@/app/components/admin/ui';
import '@/app/styles/admin-system.css';
import TokenPermissions, { describePermissions } from './TokenPermissions';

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
    const [scope, setScope] = useState('read');
    const [permissions, setPermissions] = useState({});
    const [creating, setCreating] = useState(false);
    const [revokingId, setRevokingId] = useState(null);
    const [revealedToken, setRevealedToken] = useState(null);
    const [copiedToken, setCopiedToken] = useState(false);

    const fetchTokens = useCallback(async () => {
        setLoading(true);
        setLoadError('');
        try {
            const res = await fetch('/api/admin/codemode/tokens');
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
            setNameError('Enter a name for this agent token.');
            return;
        }
        setNameError('');
        const custom = scope === 'custom';
        if (custom && Object.keys(permissions).length === 0) {
            setActionError('Grant at least one permission.');
            return;
        }
        setActionError('');
        setCreating(true);
        setCopiedToken(false);

        try {
            const res = await fetch('/api/admin/codemode/tokens', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(custom ? { name: trimmedName, permissions } : { name: trimmedName, scope }),
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data?.success || !data?.token) {
                throw new Error(data?.error || 'Failed to create agent token.');
            }

            setRevealedToken({
                id: data.item?.id ?? null,
                token: data.token,
                name: data.item?.name || trimmedName,
                scope: data.item?.scope || scope,
            });
            setName('');
            setScope('read');
            setPermissions({});

            if (data.item) {
                setTokens((prev) => [data.item, ...prev.filter((item) => item.id !== data.item.id)]);
            } else {
                await fetchTokens();
            }
        } catch (error) {
            setActionError(error?.message || 'Failed to create agent token.');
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
            const res = await fetch(`/api/admin/codemode/tokens/${encodeURIComponent(token.id)}`, {
                method: 'DELETE',
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data?.success) {
                throw new Error(data?.error || 'Failed to revoke agent token.');
            }

            const revokedAt = new Date().toISOString();
            setTokens((prev) =>
                prev.map((item) => (item.id === token.id ? { ...item, revokedAt } : item))
            );
            if (revealedToken?.id === token.id) {
                setRevealedToken(null);
            }
        } catch (error) {
            setActionError(error?.message || 'Failed to revoke agent token.');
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
            console.error('Failed to copy agent token', error);
            setActionError('Could not copy to clipboard. Copy the token manually.');
        }
    };

    const renderStatusBadge = (status) => {
        if (status === 'active') return <Badge tone="ok">active</Badge>;
        if (status === 'expired') return <Badge tone="warn">expired</Badge>;
        return <Badge tone="error">revoked</Badge>;
    };

    const renderScopeBadge = (tokenScope, granted) => (
        <span title={describePermissions(granted) || undefined}>
            <Badge tone={tokenScope === 'read' ? 'info' : 'warn'}>{tokenScope}</Badge>
            {granted && <span className="mt-1 block text-xs text-[var(--text-secondary)]">{describePermissions(granted)}</span>}
        </span>
    );

    return (
        <Panel
            id="mcp-tokens"
            title="Access tokens"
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
                        Issue short-lived bearer tokens for AI agents. Tokens expire automatically after{' '}
                        <strong className="text-[var(--text-primary)]">30 days</strong> and work{' '}
                        <strong className="text-[var(--text-primary)]">only</strong> for MCP{' '}
                        — the rest of the site rejects them.
                    </p>

                    <div className="adm-notice adm-notice-warn space-y-1">
                        <p className="font-semibold text-[var(--text-bright)]">
                            Data sharing &amp; prompt-injection notice
                        </p>
                        <p className="text-xs leading-relaxed">
                            Agent tokens can read portfolio data including contact messages and visitor
                            analytics, which will be sent to your AI model provider. Because external
                            visitors write messages and referrer headers, untrusted content may contain
                            prompt injections — prefer <code className="adm-code">read</code> scope unless
                            write access is explicitly needed.
                        </p>
                    </div>
                </div>

                <form onSubmit={handleCreate} className="space-y-4" noValidate>
                    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,15rem)]">
                        <Field
                            label="Token name"
                            help="A short label to identify which agent or workflow uses this token."
                            error={nameError || undefined}
                        >
                            <input
                                type="text"
                                value={name}
                                onChange={(e) => {
                                    setName(e.target.value);
                                    if (nameError) setNameError('');
                                }}
                                placeholder="e.g. Claude agent, Weekly audit"
                                maxLength={80}
                                disabled={creating}
                                className="adm-input"
                            />
                        </Field>

                        <Field
                            label="Scope"
                            help="Default is read-only. Custom grants a level per section."
                        >
                            <select
                                value={scope}
                                onChange={(e) => setScope(e.target.value)}
                                disabled={creating}
                                className="adm-input"
                            >
                                <option value="read">read (recommended)</option>
                                <option value="write">write</option>
                                <option value="custom">custom (per section)</option>
                            </select>
                        </Field>
                    </div>

                    {scope === 'custom' && <TokenPermissions value={permissions} onChange={setPermissions} disabled={creating} />}

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="submit"
                            disabled={creating}
                            className="adm-btn adm-btn-primary"
                        >
                            {creating ? (
                                <FaRotate aria-hidden="true" className="animate-spin" />
                            ) : (
                                <FaKey aria-hidden="true" />
                            )}
                            {creating ? 'Creating token' : 'Create agent token'}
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
                            <div className="flex items-center gap-2">
                                <span className="text-xs text-[var(--text-secondary)]">
                                    {revealedToken.name}
                                </span>
                                {renderScopeBadge(revealedToken.scope)}
                            </div>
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
                        description="Create a token above to connect an AI agent over MCP."
                    />
                ) : (
                    <>
                        <div className="hidden md:block adm-table-wrap rounded-[10px] border border-[var(--hairline)]">
                            <table className="adm-table">
                                <thead>
                                    <tr>
                                        <th>Name</th>
                                        <th>Token</th>
                                        <th>Scope</th>
                                        <th>Created</th>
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
                                                <td>{renderScopeBadge(token.scope, token.permissions)}</td>
                                                <td className="text-xs text-[var(--text-secondary)] whitespace-nowrap">
                                                    {formatTokenDate(token.createdAt)}
                                                </td>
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
                                                {renderScopeBadge(token.scope, token.permissions)}
                                                {renderStatusBadge(status)}
                                            </div>
                                        </div>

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

function ConnectPanel() {
    const origin = typeof window === 'undefined' ? 'http://localhost:3000' : window.location.origin;
    const url = `${origin}/api/mcp`;
    const claude = `claude mcp add --transport http --scope user aiyu ${url} \\
  --header "Authorization: Bearer aiyu_agent_YOUR_TOKEN"`;
    // Antigravity reads its flags only before the server name.
    const antigravity = `agy mcp add --type http \\
  --header "Authorization: Bearer aiyu_agent_YOUR_TOKEN" aiyu ${url}`;
    const other = JSON.stringify(
        { mcpServers: { aiyu: { type: 'http', url, headers: { Authorization: 'Bearer aiyu_agent_YOUR_TOKEN' } } } },
        null,
        2,
    );

    return (
        <Panel title="Connect a client" actions={<code className="adm-code">/api/mcp</code>}>
            <div className="space-y-4">
                <p className="adm-help">
                    Create a token above, put it in place of <code className="adm-code">aiyu_agent_YOUR_TOKEN</code>, and run the
                    command in your own terminal. Clients keep the token as plain text.
                </p>
                <div>
                    <p className="adm-label mb-1.5">Claude Code</p>
                    <ApiCodeBlock language="bash" code={claude} />
                </div>
                <div>
                    <p className="adm-label mb-1.5">Antigravity</p>
                    <ApiCodeBlock language="bash" code={antigravity} />
                </div>
                <div>
                    <p className="adm-label mb-1.5">Other clients (JSON)</p>
                    <ApiCodeBlock language="json" code={other} />
                </div>
                <p className="adm-help">
                    The server offers two tools: <code className="adm-code">search</code> shows what a token may do, and{' '}
                    <code className="adm-code">execute</code> runs a short script against it (30 s, 50 requests, 24,000
                    characters of output). Every change is recorded in the audit log.
                </p>
            </div>
        </Panel>
    );
}

export default function AdminMcpPage() {
    return (
        <div className="adm-page">
            <PageHeader command="mcp" title="MCP" description="Let AI agents manage this site, with only the access you grant." />
            <div className="adm-stack">
                <AccessTokensPanel />
                <ConnectPanel />
            </div>
        </div>
    );
}
