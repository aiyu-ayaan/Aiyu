import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('next/navigation', () => ({
    usePathname: () => '/admin/api-reference',
}));

import { AdminFeedbackProvider } from '@/app/components/admin/feedback/AdminFeedbackProvider';
import AdminApiReferencePage from './page';

function renderPage() {
    return render(
        <AdminFeedbackProvider>
            <AdminApiReferencePage />
        </AdminFeedbackProvider>
    );
}

describe('AdminApiReferencePage', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ success: true }) }));
    });

    it('manages no tokens itself and points to the access token page', () => {
        const { container } = renderPage();
        expect(container.textContent).not.toMatch(/code mode|codemode|blog api token|generate token/i);
        expect(container.querySelector('a[href="/admin/tokens"]')).toBeTruthy();
    });

    it('renders VS Code Dark+ syntax-highlighted token spans and preserves Copy', async () => {
        const user = userEvent.setup();
        const writeText = vi.fn(async () => {});
        Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

        renderPage();

        const panel = document.getElementById('create-blog');
        for (const lang of ['http', 'json']) {
            const block = panel.querySelector(`[data-code-lang="${lang}"]`);
            expect(block).toBeTruthy();
            const colored = Array.from(block.querySelectorAll('span.token')).filter((el) => Boolean(el.style.color));
            expect(colored.length).toBeGreaterThan(0);
        }

        const json = panel.querySelector('[data-code-lang="json"]');
        await user.click(within(json).getByRole('button', { name: /copy/i }));
        expect(writeText).toHaveBeenCalledTimes(1);
        expect(writeText.mock.calls[0][0]).toContain('title');
    });
});
