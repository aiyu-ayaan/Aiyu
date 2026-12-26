"use client";
/**
 * Asks once whether usage may be recorded, and tells lib/usage.js which page is on screen.
 * Nothing is recorded before a yes. The footer opens the question again.
 */
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { chooseUsage, startUsage, usageChoice, usagePage, USAGE_ASK_EVENT } from '@/lib/usage';
import { BOOT_READY_EVENT, isBootReady } from './bootSignal';

export default function UsageConsent({ options, status }) {
    const pathname = usePathname();
    const [asking, setAsking] = useState(false);
    // An unknown address is only ever the first page, and may hold anything.
    const [unknown] = useState(status === 404 ? pathname : null);
    const page = unknown === pathname ? 'not found' : pathname;
    const [first] = useState(page);

    useEffect(() => startUsage(options, first), [options, first]);

    useEffect(() => { usagePage(page); }, [page]);

    useEffect(() => {
        const ask = () => setAsking(true);
        const askOnce = () => { if (!usageChoice()) ask(); };
        if (isBootReady()) askOnce();
        window.addEventListener(BOOT_READY_EVENT, askOnce);
        window.addEventListener(USAGE_ASK_EVENT, ask);
        return () => {
            window.removeEventListener(BOOT_READY_EVENT, askOnce);
            window.removeEventListener(USAGE_ASK_EVENT, ask);
        };
    }, []);

    const shown = asking && !pathname.startsWith('/admin');
    const banner = useRef(null);
    // Room to scroll the end of the page out from under the banner.
    useEffect(() => {
        if (!shown || !banner.current) return undefined;
        document.body.style.paddingBottom = `${banner.current.offsetHeight + 32}px`;
        return () => { document.body.style.paddingBottom = ''; };
    }, [shown]);

    if (!shown) return null;

    const answer = (yes) => {
        setAsking(false);
        chooseUsage(yes);
    };
    const button = 'min-h-11 flex-1 cursor-pointer rounded-full border px-5 text-sm font-semibold transition-colors hover:bg-[var(--bg-secondary)]';

    return (
        <section
            ref={banner}
            aria-label="Analytics choice"
            data-usage-ignore
            // Above the taskbar on /desktop.
            className={`fixed inset-x-4 z-[110] mx-auto max-w-md rounded-2xl border p-5 shadow-2xl ${pathname.startsWith('/desktop') ? 'bottom-16' : 'bottom-4'}`}
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-secondary)', color: 'var(--text-secondary)' }}
        >
            <p className="text-sm leading-relaxed">
                May this site record which pages and buttons you use, and for how long? It helps me improve it. No name,
                no email and nothing you type is recorded.
            </p>
            <div className="mt-4 flex gap-3" style={{ color: 'var(--text-bright)' }}>
                <button type="button" onClick={() => answer(false)} className={button} style={{ borderColor: 'var(--text-muted)' }}>
                    No, thanks
                </button>
                <button type="button" onClick={() => answer(true)} className={button} style={{ borderColor: 'var(--text-muted)' }}>
                    Yes, that&apos;s fine
                </button>
            </div>
        </section>
    );
}
