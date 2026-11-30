"use client";

import { useState } from 'react';
import { FaCodeBranch, FaLink, FaLinkSlash } from 'react-icons/fa6';
import { Panel } from '../ui';
import { useAdminFeedback } from '../feedback/AdminFeedbackProvider';

/** `owner/repo` or `repo` from what was typed, which may be the repository's github.com address. */
export const repoFromInput = (value) =>
    (value || '').trim().replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '').replace(/(\.git)?\/*$/, '');

const guess = (project) => (/github\.com\//i.test(project.codeLink || '') ? repoFromInput(project.codeLink) : '');

/** Ties a saved project to one of the account's repositories, or lets it go. */
export default function ProjectGithubLink({ project }) {
    const { toast, confirm } = useAdminFeedback();
    const [repo, setRepo] = useState(() => guess(project));
    const [busy, setBusy] = useState(false);
    const linked = project.source === 'github' && project.repoFullName;

    const send = async (options, done) => {
        setBusy(true);
        try {
            const res = await fetch(`/api/projects/${project._id}/github`, options);
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'The request failed');
            if (data.sync?.status === 'error') {
                // The link is stored, so the page must reload either way.
                await confirm({
                    title: 'Linked, but the sync failed',
                    message: `${data.sync.error} The page reloads; the next sync tries again.`,
                    confirmText: 'Reload',
                });
            } else {
                toast(done, { success: true });
            }
            // Public reads may be served stale from the browser cache: refresh the one the editor loads.
            await fetch(`/api/projects/${project._id}`, { cache: 'reload' }).catch(() => {});
            // The form holds the old values; saving it now would overwrite what changed.
            window.location.reload();
        } catch (error) {
            toast(error.message, { success: false });
            setBusy(false);
        }
    };

    const link = async () => {
        const sure = await confirm({
            title: 'Link this repository?',
            message: 'The page reloads and unsaved edits are lost. Fields you already filled in are kept.',
            confirmText: 'Link',
        });
        if (!sure) return;
        await send(
            { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ repo: repoFromInput(repo) }) },
            'Repository linked',
        );
    };

    const unlink = async () => {
        const sure = await confirm({
            title: 'Unlink the repository?',
            message: 'The project keeps its content and stops syncing. The page reloads and unsaved edits are lost.',
            confirmText: 'Unlink',
            danger: true,
        });
        if (sure) await send({ method: 'DELETE' }, 'Repository unlinked');
    };

    return (
        <Panel title="GitHub repository">
            {linked ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-mono text-sm">
                        <FaCodeBranch aria-hidden="true" /> {project.repoFullName}
                    </span>
                    <button type="button" className="adm-btn" onClick={unlink} disabled={busy}>
                        <FaLinkSlash aria-hidden="true" /> Unlink
                    </button>
                </div>
            ) : (
                <>
                    <div className="flex flex-wrap items-center gap-2">
                        <input
                            type="text"
                            className="adm-input flex-1 min-w-0"
                            aria-label="Repository to link"
                            placeholder="owner/repo or GitHub URL"
                            value={repo}
                            onChange={(e) => setRepo(e.target.value)}
                            // The panel sits inside the project form: Enter must not save it.
                            onKeyDown={(e) => {
                                if (e.key !== 'Enter') return;
                                e.preventDefault();
                                if (repoFromInput(repo)) link();
                            }}
                        />
                        <button type="button" className="adm-btn" onClick={link} disabled={busy || !repoFromInput(repo)}>
                            <FaLink aria-hidden="true" /> Link repository
                        </button>
                    </div>
                    <p className="adm-help">Only repositories of the account set on the GitHub page. Sync then keeps empty fields up to date.</p>
                </>
            )}
        </Panel>
    );
}
