"use client";

import Link from 'next/link';
import ApiCodeBlock from '@/app/components/admin/ApiCodeBlock';
import { PageHeader, Panel } from '@/app/components/admin/ui';
import '@/app/styles/admin-system.css';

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
                    Create a token with MCP access on the <Link href="/admin/tokens" className="adm-link">Access tokens</Link> page, put it in place of <code className="adm-code">aiyu_agent_YOUR_TOKEN</code>, and run the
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
            <PageHeader command="mcp" title="MCP" description="Connect AI agents to this site. Their access comes from the token you give them." />
            <div className="adm-stack">
                <ConnectPanel />
            </div>
        </div>
    );
}
