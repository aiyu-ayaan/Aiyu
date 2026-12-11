"use client";

import React, { useEffect, useRef, useState } from 'react';
import { Box } from 'lucide-react';
import { HOME_CHAPTERS, chapterTop } from './homeChapters';
import { activeIndex, rayPath } from './flythroughMath';
import { motionDisabled, smoothScrollTo } from './motion';

// What a ray lands on inside the active chapter: its titles first, then text blocks
// when a chapter has too few titles. Film scenes are read from inside their player.
const ANCHORS = ['[data-wire], h2, h3', 'pre, li, p'];
const FILM_ANCHORS = 'h1, h2, h3, p';
const MAX_WIRES = 6;
// Rays reach titles up to this far (share of the viewport) above and below the screen.
const REACH = 0.6;
// A chapter is active once its top passes 40% of the viewport.
const LINE = 0.4;

const wide = () => window.matchMedia('(min-width: 1024px) and (hover: hover) and (pointer: fine)').matches;

// Scenes crossfade: skip anything faded out on the way in or out. Walks up to `stop` in `el`'s own window.
function opaque(el, stop) {
    const view = el.ownerDocument.defaultView;
    let alpha = 1;
    for (let n = el; n && n !== stop; n = n.parentElement) {
        const s = view.getComputedStyle(n);
        if (s.visibility === 'hidden' || s.display === 'none') return false;
        alpha *= Number(s.opacity);
    }
    return alpha >= 0.5;
}

// The marker sits just left of a block's first line, like a bullet. A title that
// shares its row with an icon (a one-row wrapper) gets the marker at the row's start.
function marker(r, el, scale = 1) {
    const line = parseFloat(el.ownerDocument.defaultView.getComputedStyle(el).lineHeight) || r.height;
    const row = el.parentElement?.getBoundingClientRect();
    const left = row && row.height <= r.height * 1.6 ? Math.min(r.left, row.left) : r.left;
    return { x: left - 10 * scale, y: r.top + (Math.min(line, r.height) * scale) / 2 };
}

// Two markers this close (px) would read as one.
const near = (a, b) => Math.abs(a.x - b.x) < 40 && Math.abs(a.y - b.y) < 20;

/** Titles drawn inside a film player, mapped from the film's 1920-wide page onto this one. */
function filmAnchors(player, vh) {
    let doc;
    try {
        doc = player.iframeElement?.contentDocument;
    } catch {
        return [];
    }
    const frame = player.iframeElement?.getBoundingClientRect();
    const width = doc?.documentElement.clientWidth;
    if (!doc || !frame || !width || frame.bottom < 0 || frame.top > vh) return [];
    const scale = frame.width / width;
    const found = [];
    for (const el of doc.querySelectorAll(FILM_ANCHORS)) {
        const r = el.getBoundingClientRect();
        if (r.width < 20 || r.height < 8 || !opaque(el, doc.body)) continue;
        // Short labels are props drawn in the scene (a phone's clock, a date), not copy.
        if (el.tagName === 'P' && el.textContent.trim().length < 8) continue;
        const m = marker(r, el);
        found.push({ el, x: frame.left + m.x * scale, y: frame.top + m.y * scale });
    }
    return found;
}

/** Up to MAX_WIRES titles in `section` within reach of the screen, each with its marker point. */
function anchorsIn(section, vh, minX) {
    const picked = [];
    const add = (a) => {
        if (picked.length >= MAX_WIRES || a.x < minX || a.y < -vh * REACH || a.y > vh * (1 + REACH)) return;
        if (!picked.some((p) => near(p, a))) picked.push(a);
    };
    for (const player of section.querySelectorAll('hyperframes-player')) {
        if (opaque(player, section.parentElement)) filmAnchors(player, vh).forEach(add);
    }
    for (const selector of ANCHORS) {
        if (picked.length >= 2) break;
        for (const el of section.querySelectorAll(selector)) {
            if (picked.some((p) => p.el.contains?.(el) || el.contains(p.el))) continue;
            const r = el.getBoundingClientRect();
            // Film chapters keep hidden DOM copies of their titles: the opacity check drops them.
            if (r.width < 40 || r.height < 12 || !opaque(el, section.parentElement)) continue;
            add({ el, ...marker(r, el) });
        }
    }
    return picked;
}

/**
 * Left section rail for the home page: one row per chapter with a dot, the
 * current one lit, and straight hairline rays from its dot to a small square
 * beside each title of that chapter (film titles included), re-aimed every
 * scroll frame. Rows jump to their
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
                    .map(() => '<g><path class="rail-wire"/><path class="rail-pulse" pathLength="1000"/><path class="rail-pulse rail-pulse-2" pathLength="1000"/><rect width="5" height="5"/></g>')
                    .join('');
            }
            targets.forEach((t, i) => {
                const g = svg.children[i];
                const path = rayPath(from, t);
                for (const p of g.querySelectorAll('path')) p.setAttribute('d', path);
                const m = g.querySelector('rect');
                m.setAttribute('x', String(t.x - 2.5));
                m.setAttribute('y', String(t.y - 2.5));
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
        const top = chapterTop(id);
        if (top !== null) smoothScrollTo(top);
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
