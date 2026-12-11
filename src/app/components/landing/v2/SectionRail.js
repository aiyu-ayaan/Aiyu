"use client";

import React, { useEffect, useState } from 'react';
import { Box } from 'lucide-react';
import { HOME_CHAPTERS, chapterTop } from './homeChapters';
import { activeIndex } from './flythroughMath';
import { smoothScrollTo } from './motion';

// A chapter is active once its top passes 40% of the viewport.
const LINE = 0.4;

const wide = () => window.matchMedia('(min-width: 1024px) and (hover: hover) and (pointer: fine)').matches;

/**
 * Left section rail for the home page: one row per chapter with a dot, the
 * current one lit. Rows jump to their chapter; the cube button opens the 3D
 * flythrough, the only place the rail draws rays. Desktop with a fine
 * pointer only.
 */
export default function SectionRail({ onFly }) {
    const [present, setPresent] = useState([]);
    const [active, setActive] = useState(-1);
    const [shown, setShown] = useState(false);

    useEffect(() => {
        if (!wide()) return undefined;
        let frame = 0;
        let chapters = [];
        let last = -2;

        const measure = () => {
            frame = 0;
            const found = HOME_CHAPTERS.filter((c) => document.getElementById(c.id));
            if (found.length !== chapters.length) {
                chapters = found;
                setPresent(found);
            }
            if (!chapters.length) return;
            const vh = window.innerHeight;
            const els = chapters.map((c) => document.getElementById(c.id));
            const tops = els.map((el) => el.getBoundingClientRect().top);
            const idx = activeIndex(tops, vh * LINE);
            const end = els[els.length - 1].getBoundingClientRect().bottom;
            const visible = idx >= 0 && end > vh * 0.5 && wide();
            setShown(visible);
            if (idx !== last) {
                last = idx;
                setActive(idx);
            }
        };

        const queue = () => {
            if (!frame) frame = requestAnimationFrame(measure);
        };
        queue();
        window.addEventListener('scroll', queue, { passive: true });
        window.addEventListener('resize', queue);
        // Lazy chapters mount and grow after load; re-measure when the page height changes.
        const grow = new ResizeObserver(queue);
        grow.observe(document.body);
        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener('scroll', queue);
            window.removeEventListener('resize', queue);
            grow.disconnect();
        };
    }, []);

    if (!present.length) return null;

    const jump = (id) => {
        const top = chapterTop(id);
        if (top !== null) smoothScrollTo(top);
    };

    return (
        <>
            <nav
                aria-label="Home chapters"
                className="fixed left-4 top-1/2 z-40 hidden -translate-y-1/2 font-mono text-[0.66rem] lowercase tracking-[0.08em] transition-[opacity,visibility] duration-500 lg:block"
                style={{ opacity: shown ? 1 : 0, visibility: shown ? 'visible' : 'hidden' }}
            >
                <ol className="flex flex-col">
                    {present.map((c, i) => (
                        <li key={c.id}>
                            <a
                                href={`#${c.id}`}
                                aria-current={i === active ? 'location' : undefined}
                                onClick={(e) => {
                                    e.preventDefault();
                                    jump(c.id);
                                }}
                                className="flex w-32 items-center justify-between gap-3 py-[3px] transition-colors duration-200"
                                style={{ color: i === active ? 'var(--text-primary)' : 'var(--text-muted)' }}
                            >
                                <span className="truncate">{c.label}</span>
                                <span
                                    className="h-[5px] w-[5px] shrink-0 rounded-full border transition-colors duration-200"
                                    style={{ borderColor: i === active ? c.accent : 'currentColor', backgroundColor: i === active ? c.accent : 'transparent' }}
                                />
                            </a>
                        </li>
                    ))}
                </ol>
                {onFly && (
                    <button
                        type="button"
                        onClick={() => onFly(present[active]?.id ?? present[0].id)}
                        className="mt-4 flex items-center gap-2 rounded-full border px-2.5 py-1 transition-colors duration-200 hover:text-[var(--text-primary)]"
                        style={{ borderColor: 'var(--hairline)', color: 'var(--text-secondary)' }}
                    >
                        <Box size={12} aria-hidden="true" />
                        fly through
                    </button>
                )}
            </nav>
        </>
    );
}
