import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('next/navigation', () => ({ usePathname: () => '/admin/tokens' }));
vi.mock('next/link', () => ({ default: ({ href, children, ...props }) => <a href={href} {...props}>{children}</a> }));

import { AdminFeedbackProvider } from '@/app/components/admin/feedback/AdminFeedbackProvider';
import AdminTokensPage from './page';
import { toggleClaims } from './ClaimPicker';

const claim = (name, extra = {}) => ({ claim: name, method: 'GET', path: `/api/${name}`, summary: name, write: false, destructive: false, requires: [], ...extra });
const CLAIMS = {
    success: true,
    sections: [
        { name: 'Projects', claims: [claim('projects.list'), claim('projects.create', { write: true }), claim('projects.update', { write: true }), claim('projects.delete', { write: true, destructive: true })] },
        { name: 'GitHub', claims: [claim('github.sync.run', { write: true, requires: ['projects.create', 'projects.update'] })] },
    ],
    never: [{ method: 'GET', path: '/api/admin/export', summary: 'Download a backup' }],
};
const FUTURE = new Date(Date.now() + 86400000 * 20).toISOString();
const TOKEN = { id: 't1', name: 'Publisher', lastFour: '1a2b', claims: ['blogs.create'], channels: ['api'], legacy: false, createdAt: FUTURE, expiresAt: FUTURE, lastUsedAt: null, revokedAt: null };

const reply = (body, ok = true) => ({ ok, json: async () => body });

function server({ tokens = [], blog = false, create } = {}) {
    global.fetch = vi.fn(async (url, options) => {
        if (url === '/api/admin/tokens/claims') return reply(CLAIMS);
        if (url === '/api/admin/blogs/token') {
            return reply(options?.method === 'DELETE' ? { success: true } : { success: true, data: { hasToken: blog, last4: 'wxyz' } });
        }
        if (options?.method === 'POST') return reply(create);
        if (options?.method === 'DELETE') return reply({ success: true });
        return reply({ success: true, tokens });
    });
}

const renderPage = () =>
    render(
        <AdminFeedbackProvider>
            <AdminTokensPage />
        </AdminFeedbackProvider>
    );
const panel = () => document.getElementById('access-tokens');

describe('toggleClaims', () => {
    const all = CLAIMS.sections.flatMap((s) => s.claims);

    it('takes what a claim needs with it and drops what needed an unticked one', () => {
        const ticked = toggleClaims(all, new Set(), ['github.sync.run'], true);
        expect([...ticked].sort()).toEqual(['github.sync.run', 'projects.create', 'projects.update']);
        expect([...toggleClaims(all, ticked, ['projects.update'], false)]).toEqual(['projects.create']);
    });
});

describe('AdminTokensPage', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it('creates a token with exactly the ticked permissions, channels and expiry', async () => {
        const user = userEvent.setup();
        server({ create: { success: true, token: 'aiyu_agent_new', item: { ...TOKEN, id: 't2', name: 'Bot' } } });
        renderPage();
        const view = within(panel());
        await view.findByRole('button', { name: /^Projects/ });
        const submit = view.getByRole('button', { name: /^create token$/i });

        await user.click(submit);
        expect(view.getByText(/enter a name/i)).toBeTruthy();
        await user.type(view.getByLabelText(/token name/i), 'Bot');
        await user.click(submit);
        expect(view.getByText(/choose at least one permission/i)).toBeTruthy();

        // A whole section, then one action taken away again.
        await user.click(view.getByLabelText('All Projects permissions'));
        await user.click(view.getByRole('button', { name: /^Projects/ }));
        await user.click(view.getByLabelText('projects.delete'));
        expect(view.getByText('3 selected')).toBeTruthy();
        expect(view.getByLabelText('All Projects permissions').indeterminate).toBe(true);

        await user.click(view.getByLabelText('MCP'));
        await user.selectOptions(view.getByLabelText(/expires after/i), '7');
        await user.click(submit);

        await waitFor(() => expect(view.getByText('aiyu_agent_new')).toBeTruthy());
        const [url, options] = global.fetch.mock.calls.find(([, o]) => o?.method === 'POST');
        expect(url).toBe('/api/admin/tokens');
        expect(JSON.parse(options.body)).toEqual({
            name: 'Bot',
            claims: ['projects.create', 'projects.list', 'projects.update'],
            channels: ['api'],
            expiresInDays: 7,
        });
        expect(view.getByText('0 selected')).toBeTruthy();
    });

    it('finds permissions by search and lists what no token can do', async () => {
        const user = userEvent.setup();
        server();
        renderPage();
        const view = within(panel());
        await user.type(await view.findByLabelText('Search permissions'), 'delete');
        expect(view.getByLabelText('projects.delete')).toBeTruthy();
        expect(view.queryByLabelText('projects.list')).toBeNull();
        expect(view.getByText('/api/admin/export', { exact: false })).toBeTruthy();
    });

    it('lists tokens with their permissions and revokes one after confirmation', async () => {
        const user = userEvent.setup();
        server({ tokens: [TOKEN] });
        renderPage();
        const table = await within(panel()).findByRole('table');
        expect(within(table).getByText('aiyu_agent_…1a2b')).toBeTruthy();
        expect(within(table).getByText('1 permission')).toBeTruthy();
        expect(within(table).getByText('blogs.create')).toBeTruthy();

        await user.click(within(table).getByRole('button', { name: /^revoke$/i }));
        const dialog = await screen.findByRole('dialog');
        await user.click(within(dialog).getByRole('button', { name: /^revoke$/i }));
        await waitFor(() => expect(within(table).getByText('revoked')).toBeTruthy());
        expect(global.fetch.mock.calls.some(([url, o]) => url === '/api/admin/tokens/t1' && o?.method === 'DELETE')).toBe(true);
    });

    it('shows the legacy blog token only while one exists, and revokes it', async () => {
        const user = userEvent.setup();
        server({ blog: true });
        renderPage();
        expect(await screen.findByText('wxyz')).toBeTruthy();
        await user.click(screen.getByRole('button', { name: /^revoke$/i }));
        const dialog = await screen.findByRole('dialog');
        await user.click(within(dialog).getByRole('button', { name: /^revoke$/i }));
        await waitFor(() => expect(screen.queryByText('wxyz')).toBeNull());
    });
});
