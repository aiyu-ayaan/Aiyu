"use client";

import { useEffect, useState } from 'react';
import { FaTrashCan } from 'react-icons/fa6';
import { useAdminFeedback } from '@/app/components/admin/feedback/AdminFeedbackProvider';
import { Badge, Panel } from '@/app/components/admin/ui';

/** The one blog token from before access tokens. Shown while it exists, so it can be retired. */
export default function LegacyBlogToken() {
    const { confirm, toast } = useAdminFeedback();
    const [status, setStatus] = useState(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        fetch('/api/admin/blogs/token')
            .then((res) => res.json())
            .then((body) => setStatus(body?.data?.hasToken ? body.data : null))
            .catch(() => setStatus(null));
    }, []);

    if (!status) return null;

    const revoke = async () => {
        const sure = await confirm({
            title: 'Revoke the legacy blog token?',
            message: 'Automations that use it stop working. Give them a new token first.',
            confirmText: 'Revoke',
            danger: true,
        });
        if (!sure) return;
        setBusy(true);
        const res = await fetch('/api/admin/blogs/token', { method: 'DELETE' }).catch(() => null);
        setBusy(false);
        if (res?.ok) setStatus(null);
        else toast('Failed to revoke the token', { success: false });
    };

    return (
        <Panel title="Legacy blog token" actions={<Badge tone="warn">still active</Badge>}>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="adm-help">
                    Ends in <code className="adm-code">{status.last4}</code>. It never expires and can publish blogs, edit the AI hub and
                    upload images. Replace it with a token below that has only the permissions the automation needs.
                </p>
                <button type="button" className="adm-btn adm-btn-danger" onClick={revoke} disabled={busy}>
                    <FaTrashCan aria-hidden="true" /> Revoke
                </button>
            </div>
        </Panel>
    );
}
