import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AdminFeedbackProvider } from '../feedback/AdminFeedbackProvider';
import ProjectGithubLink, { repoFromInput } from './ProjectGithubLink';

describe('repoFromInput', () => {
    it('reads a name or a github.com address', () => {
        expect(repoFromInput(' me/repo ')).toBe('me/repo');
        expect(repoFromInput('https://github.com/me/repo.git')).toBe('me/repo');
        expect(repoFromInput('github.com/me/repo/')).toBe('me/repo');
        expect(repoFromInput('')).toBe('');
    });
});

describe('ProjectGithubLink', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('reloads when the link was stored but the first sync failed', async () => {
        const reload = vi.fn();
        vi.stubGlobal('location', { reload });
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ sync: { status: 'error', error: 'rate limited' } }) })));
        const user = userEvent.setup();
        render(
            <AdminFeedbackProvider>
                <ProjectGithubLink project={{ _id: 'p1', codeLink: 'https://github.com/me/repo' }} />
            </AdminFeedbackProvider>
        );

        await user.click(screen.getByRole('button', { name: /link repository/i }));
        await user.click(await screen.findByRole('button', { name: 'Link' }));
        // The page holds the old, unlinked values: saving it would undo the link.
        expect(await screen.findByText(/rate limited/)).toBeTruthy();
        await user.click(screen.getByRole('button', { name: 'Reload' }));

        await waitFor(() => expect(reload).toHaveBeenCalled());
    });
});
