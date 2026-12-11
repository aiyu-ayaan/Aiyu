"use client";

import React, { useEffect, useRef, useState } from 'react';
import { Box } from 'lucide-react';
import { HOME_CHAPTERS } from './homeChapters';
import { activeIndex, wirePath } from './flythroughMath';
import { motionDisabled, smoothScrollTo } from './motion';

// Elements a wire may land on inside the active chapter: its headings and cards,
// and the film player whose scenes are drawn inside it (their DOM headings are hidden copies).
// Text blocks fill in when a chapter has too few of those.
const ANCHORS = ['[data-wire], h2, h3, article, hyperframes-player', 'pre, li, p'];
const MAX_WIRES = 6;
// A chapter is active once its top passes 40% of the viewport.
const LINE = 0.4;

const wide = () => window.matchMedia('(min-width: 1024px) and (hover: hover) and (pointer: fine)').matches;

// Story scenes crossfade inside one pinned frame: skip anchors faded out on the way in or out.
function opaque(el, root) {
    let alpha = 1;
    for (let n = el; n && n !== root.parentElement; n = n.parentElement) {
        const s = getComputedStyle(n);
        if (s.visibility === 'hidden' || s.display === 'none') return false;
        alpha *= Number(s.opacity);
    }
    return alpha >= 0.5;
}

/** Up to MAX_WIRES visible anchors in `section`, outermost first, top-left corner each. */
function anchorsIn(section, vh, minX) {
    const picked = [];
    for (const selector of ANCHORS) {
        for (const el of section.querySelectorAll(selector)) {
            if (picked.length >= MAX_WIRES) return picked;
            if (picked.some((p) => p.el.contains(el) || el.contains(p.el))) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 40 || r.height < 12 || r.bottom < 80 || r.top > vh - 40 || r.left < minX) continue;
            if (!opaque(el, section)) continue;
            // Anchors behind the rail (r.left < minX, above) are skipped; a film frame can start above the fold.
            const film = el.tagName === 'HYPERFRAMES-PLAYER';
            picked.push({ el, x: r.left, y: Math.max(r.top, film ? vh * 0.18 : 72) });
        }
    }
    return picked;
}

/**
 * Left section rail for the home page: one row per chapter with a dot, the
 * current one lit, and thin wires fanning out from its dot to the headings
 * and cards of that chapter, re-aimed every scroll frame. Rows jump to their
 * chapter; the cube button opens the 3D flythrough. Desktop with a fine
 * pointer only. Reduced motion keeps the wires but drops their pulses.
 */
export default function SectionRail({ onFly }) {
    const railRef = useRef(null);
    const svgRef = useRef(null);
    const [present, setPresent] = useState([]);
    const [active, setActive] = useState(-1);
    const [shown, setShown] = useState(false);
    const [still, setStill] = useState(false);

    useEffect(() => {
        if (!wide()) return undefined;
        setStill(motionDisabled());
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
            const svg = svgRef.current;
            const rail = railRef.current;
            if (!svg || !rail || !chapters.length) return;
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
            if (!visible) {
                svg.replaceChildren();
                return;
            }
            const dot = rail.querySelector(`[data-dot="${chapters[idx].id}"]`);
            if (!dot) return;
            const d = dot.getBoundingClientRect();
            const from = { x: d.left + d.width / 2, y: d.top + d.height / 2 };
            const targets = anchorsIn(els[idx], vh, from.x + 60);
            // Rebuilt only when the wire count changes; otherwise only the path data moves.
            if (svg.childElementCount !== targets.length) {
                svg.innerHTML = targets
                    .map(() => '<g><path class="rail-wire"/><path class="rail-pulse" pathLength="1000"/><path class="rail-pulse rail-pulse-2" pathLength="1000"/><circle r="2.5"/></g>')
                    .join('');
            }
            targets.forEach((t, i) => {
                const g = svg.children[i];
                const path = wirePath(from, t);
                for (const p of g.querySelectorAll('path')) p.setAttribute('d', path);
                const c = g.querySelector('circle');
                c.setAttribute('cx', String(t.x));
                c.setAttribute('cy', String(t.y));
            });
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
        // Film scenes fade in and out on their own clock, not only on scroll.
        const tick = setInterval(queue, 500);
        return () => {
            clearInterval(tick);
            cancelAnimationFrame(frame);
            window.removeEventListener('scroll', queue);
            window.removeEventListener('resize', queue);
            grow.disconnect();
        };
    }, []);

    if (!present.length) return null;
    const accent = present[active]?.accent || 'var(--accent-cyan)';

    const jump = (id) => {
        const el = document.getElementById(id);
        if (el) smoothScrollTo(el.getBoundingClientRect().top + window.scrollY - 64);
    };

    return (
        <>
            <svg
                ref={svgRef}
                aria-hidden="true"
                className={`section-rail-wires pointer-events-none fixed inset-0 z-30 h-full w-full transition-opacity duration-500 ${still ? 'is-still' : ''}`}
                style={{ opacity: shown ? 1 : 0, color: accent }}
            />
            <nav
                ref={railRef}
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
                                    data-dot={c.id}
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
