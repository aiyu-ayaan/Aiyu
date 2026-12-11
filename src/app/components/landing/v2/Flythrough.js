"use client";

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Box, X } from 'lucide-react';
import { gsap, useGSAP } from './gsap3d';
import { motionDisabled } from './motion';
import { LIFE_STORY } from '../../../data/lifeStory';
import HyperFramesStage from '../../shared/HyperFramesStage';
import { otherSites } from '@/lib/sites';
import { CAMERA, PX_PER_METRE, clamp, follow, groundLean, layoutSlabs, metres, perspectiveFor, slabAt, rayPath } from './flythroughMath';

const SLAB_W = 1100;
const GAP = 340;
// Where the camera's focus line sits on screen, from the top (share of the viewport).
const FOCUS = 0.5;
// Slabs this far behind the camera are hidden: they would swing through the lens.
const BEHIND = 700;
// The camera frames this far into a slab (share of its depth).
const INTO = 0.3;
// Depth fog by distance from the camera along the ribbon (px): full until `near`, down to `min` over `span`.
const FOG = { near: 500, span: 3200, min: 0.18 };
// The slab under the camera rises off the ground (deg) toward it.
const RISE = 16;

const STORY = Object.fromEntries(LIFE_STORY.map((c) => [`story-${c.id}`, c]));

/** What a chapter's slab shows: a static summary of the section built from the page's own data. */
function slabContent(chapter, data) {
    const story = STORY[chapter.id];
    if (story) return { eyebrow: story.eyebrow, title: story.title, body: story.body, film: story.film, when: story.when };
    const names = (list, key) => list.map((item) => item?.[key]).filter(Boolean);
    switch (chapter.id) {
        case 'v2-snapshot':
            return { eyebrow: '$ neofetch', title: 'System check: all green.', rows: data.stats.map((s) => [s.label, String(s.value)]) };
        case 'v2-status':
            return { eyebrow: '$ systemctl status aiyu', title: 'Mission Control', body: 'Live status of the services that run this site.' };
        case 'v2-projects':
            return { eyebrow: '$ ls ~/projects', title: 'Projects', cards: names(data.projects, 'name').slice(0, 6) };
        case 'v2-blogs':
            return { eyebrow: '$ ls -t ~/notes', title: 'Notes from the workbench.', list: names(data.blogs, 'title').slice(0, 4) };
        case 'v2-network':
            return { eyebrow: '$ ping network', title: 'The network', cards: otherSites(data.config).map((s) => s.host || s.name).slice(0, 6) };
        default:
            return { eyebrow: '$ cd ~', title: 'Continue', list: ['about-me', 'projects', 'blogs', 'contact-us'] };
    }
}

/** Index of the stop nearest `y`: where the camera settles after a wheel or a drag. */
const nearest = (stops, y) => stops.reduce((best, stop, i) => (Math.abs(stop - y) < Math.abs(stops[best] - y) ? i : best), 0);

const slabHeight = (content) => (content.film ? 760 : content.cards || content.rows ? 640 : 520);

/** Blueprint rulers around one slab: Δx under it, its depth on the right, axes at its near corner. */
function Rulers({ slab, w, label, accent }) {
    const ink = { borderColor: 'var(--text-muted)' };
    return (
        <div aria-hidden="true" className="fly-rulers pointer-events-none absolute font-mono text-[15px]" style={{ left: 0, top: slab.y, width: w, height: slab.h, color: 'var(--text-muted)' }}>
            {/* The chapter's name standing beside its slab, tied to the near corner by a leader. */}
            <span className="absolute right-full mr-24 whitespace-nowrap text-right text-[34px] lowercase tracking-[0.06em]" style={{ top: 18, color: 'var(--text-secondary)' }}>
                <span className="mr-4 inline-block h-3 w-3 rounded-full align-middle" style={{ backgroundColor: accent }} />
                {label}
            </span>
            <div className="absolute w-20 border-t" style={{ ...ink, right: '100%', top: 40 }} />
            {/* Δx: the slab's width, ticked at both ends. */}
            <div className="absolute left-0 right-0 border-t" style={{ ...ink, top: slab.h + 46 }} />
            <div className="absolute left-0 h-6 border-l" style={{ ...ink, top: slab.h + 34 }} />
            <div className="absolute right-0 h-6 border-r" style={{ ...ink, top: slab.h + 34 }} />
            <span className="absolute left-1/2 -translate-x-1/2" style={{ top: slab.h + 54 }}>Δx {metres(w)}</span>
            {/* Depth along the ribbon. */}
            <div className="absolute border-l" style={{ ...ink, left: w + 46, top: 0, height: slab.h }} />
            <div className="absolute w-6 border-t" style={{ ...ink, left: w + 34, top: 0 }} />
            <div className="absolute w-6 border-t" style={{ ...ink, left: w + 34, top: slab.h }} />
            <span className="absolute" style={{ left: w + 58, top: slab.h / 2 - 10 }}>{metres(slab.h)}</span>
            {/* Axes at the near-left corner. */}
            <div className="absolute w-16 border-t" style={{ ...ink, left: -84, top: slab.h + 20 }} />
            <div className="absolute h-16 border-l" style={{ ...ink, left: -84, top: slab.h - 44 }} />
            <span className="absolute" style={{ left: -16, top: slab.h + 8 }}>x(t)</span>
            <span className="absolute" style={{ left: -100, top: slab.h - 74 }}>y(t)</span>
            <span className="absolute" style={{ left: -134, top: slab.h + 6 }}>z(t)</span>
        </div>
    );
}

/** One chapter lying on the ground: the summary card, in the site's own card style. */
function Slab({ chapter, content, slab, index, focused, still, onPick }) {
    return (
        <button
            type="button"
            data-slab={chapter.id}
            onClick={() => onPick(chapter.id)}
            className="fly-slab pointer-events-auto absolute left-0 block w-full overflow-hidden rounded-[28px] border text-left"
            style={{
                top: slab.y,
                height: slab.h,
                borderColor: focused ? chapter.accent : 'var(--hairline)',
                backgroundColor: 'color-mix(in srgb, var(--bg-secondary) 88%, transparent)',
                color: 'var(--text-primary)',
            }}
        >
            <span className="flex items-center justify-between border-b px-10 py-6 font-mono text-[20px] lowercase tracking-[0.12em]" style={{ borderColor: 'var(--hairline)', color: 'var(--text-muted)' }}>
                <span className="flex items-center gap-4">
                    <span className="h-3 w-3 rounded-full" style={{ backgroundColor: chapter.accent }} />
                    {String(index + 1).padStart(2, '0')} · {chapter.label}
                </span>
                <span>{content.when || content.eyebrow}</span>
            </span>
            <span className="block px-10 pt-8">
                <span className="block text-[64px] font-semibold leading-[1.02] tracking-tight">{content.title}</span>
                {content.body && <span className="mt-5 block max-w-[860px] text-[24px] leading-snug" style={{ color: 'var(--text-secondary)' }}>{content.body}</span>}
                {content.rows && (
                    <span className="mt-8 grid grid-cols-2 gap-x-10 gap-y-3 font-mono text-[24px]">
                        {content.rows.map(([k, v]) => (
                            <span key={k} className="flex justify-between border-b pb-2" style={{ borderColor: 'var(--hairline)' }}>
                                <span style={{ color: 'var(--text-muted)' }}>{k}</span>
                                <span>{v}</span>
                            </span>
                        ))}
                    </span>
                )}
                {content.cards && (
                    <span className="mt-8 grid grid-cols-3 gap-5">
                        {content.cards.map((name) => (
                            <span key={name} className="flex h-28 items-end rounded-2xl border p-5 font-mono text-[22px]" style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--bg-primary)' }}>
                                {name}
                            </span>
                        ))}
                    </span>
                )}
                {content.list && (
                    <span className="mt-8 flex flex-col gap-3 font-mono text-[24px]">
                        {content.list.map((item) => (
                            <span key={item} className="truncate">▸ {item}</span>
                        ))}
                    </span>
                )}
            </span>
            {/* The film plays only on the slab under the camera: one live player at a time. Reduced
                motion and lite devices get the chapter copy instead, as on the page. */}
            {content.film && (
                <span className="absolute inset-x-10 bottom-10 block h-[300px] overflow-hidden rounded-2xl border [container-type:size]" style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--bg-primary)' }}>
                    {focused && !still && <HyperFramesStage name={content.film} autoplay className="absolute inset-0" />}
                </span>
            )}
        </button>
    );
}

/**
 * 3D flythrough of the home page: every chapter as a slab lying on a ground
 * plane, seen by a camera pitched 30° down with a 45° field of view, with
 * blueprint rulers and distance marks. The plane unfolds from the flat page
 * on open. Wheel, drag and the arrow keys fly the camera down the ribbon; the
 * slab under it rises toward the camera and plays its film. A rail on the
 * left mirrors the page's, wired to the slab in focus. Clicking a slab
 * closes the view on that chapter; Esc or Back closes it where the page was.
 * Reduced motion skips the unfold and the camera easing.
 */
export default function Flythrough({ data, startId, onClose }) {
    const rootRef = useRef(null);
    const worldRef = useRef(null);
    const wiresRef = useRef(null);
    const railRef = useRef(null);
    const camRef = useRef({ cam: 0, target: 0, lean: 0, scale: 1, closing: false });
    // Pointer travel since the last press: a drag is not a click on the slab under it.
    const dragRef = useRef(0);
    const [focus, setFocus] = useState(0);
    const [vh, setVh] = useState(() => (typeof window === 'undefined' ? 900 : window.innerHeight));

    const chapters = data.chapters;
    const contents = useMemo(() => chapters.map((c) => slabContent(c, data)), [chapters, data]);
    const { slabs, length } = useMemo(() => layoutSlabs(contents.map(slabHeight), GAP), [contents]);
    // The ribbon runs away from the camera: later chapters lie further up the floor, so
    // the world places a slab at the mirror of its ribbon position.
    // Where the camera rests for each slab, and the only range it may travel.
    const stops = useMemo(() => slabs.map((slab) => slab.y + slab.h * INTO), [slabs]);
    const placed = useMemo(() => slabs.map((slab) => ({ y: length - slab.y - slab.h, h: slab.h })), [slabs, length]);
    const still = useMemo(() => motionDisabled(), []);

    // Lock the page under the overlay; Lenis owns the wheel otherwise.
    useEffect(() => {
        const html = document.documentElement;
        const previous = html.style.overflow;
        html.style.overflow = 'hidden';
        window.__lenis?.stop?.();
        const opener = document.activeElement;
        rootRef.current?.focus();
        const resize = () => setVh(window.innerHeight);
        window.addEventListener('resize', resize);
        return () => {
            window.removeEventListener('resize', resize);
            html.style.overflow = previous;
            window.__lenis?.start?.();
            if (opener instanceof HTMLElement) opener.focus();
        };
    }, []);

    useGSAP(
        () => {
            const state = camRef.current;
            const start = Math.max(0, chapters.findIndex((c) => c.id === startId));
            state.cam = state.target = stops[start] ?? 0;
            const lean = groundLean(CAMERA.pitch);
            if (still) {
                state.lean = lean;
                state.scale = 0.62;
            } else {
                gsap.fromTo(state, { lean: 0, scale: 1 }, { lean, scale: 0.62, duration: 1.4, ease: 'expo.inOut' });
            }

            let focused = -1;
            const tick = (_time, deltaMs) => {
                const world = worldRef.current;
                if (!world) return;
                const dt = Math.min(0.1, deltaMs / 1000);
                state.cam = still ? state.target : follow(state.cam, state.target, 6, dt);
                const y = window.innerHeight * FOCUS;
                world.style.transform = `translate3d(-50%, ${y}px, 0) scale(${state.scale}) rotateX(${state.lean}deg) translate3d(0, ${state.cam - length}px, 0)`;

                const idx = slabAt(slabs, state.cam + 1);
                if (idx !== focused) {
                    focused = idx;
                    setFocus(idx);
                }
                const slabEls = world.querySelectorAll('.fly-slab');
                const rulerEls = world.querySelectorAll('.fly-rulers');
                slabEls.forEach((el, i) => {
                    const s = slabs[i];
                    const gone = s.y + s.h < state.cam - BEHIND;
                    // Depth fog: slabs further down the ribbon fade toward the floor.
                    const fog = gone ? 0 : clamp(1 - (Math.abs(stops[i] - state.cam) - FOG.near) / FOG.span, FOG.min, 1);
                    el.style.visibility = gone ? 'hidden' : 'visible';
                    el.style.opacity = String(fog);
                    el.style.transform = i === idx && !gone ? `rotateX(${-RISE * (state.lean / lean)}deg)` : '';
                    if (rulerEls[i]) rulerEls[i].style.opacity = String(fog);
                });

                // Wires from the overlay rail's lit dot to the focused slab's near corners.
                const svg = wiresRef.current;
                const dot = railRef.current?.querySelector('[aria-current="location"] [data-dot]');
                const slabEl = slabEls[idx];
                if (!svg || !dot || !slabEl) return;
                // Rays show only once the camera has settled on a slab; mid-flight they would swing across the screen.
                svg.style.opacity = String(clamp(1 - Math.abs(state.cam - stops[idx]) / 240, 0, 1));
                const d = dot.getBoundingClientRect();
                const r = slabEl.getBoundingClientRect();
                const from = { x: d.left + d.width / 2, y: d.top + d.height / 2 };
                const ends = [{ x: r.left, y: r.top + 4 }, { x: r.left + r.width * 0.5, y: r.top + 4 }, { x: r.left + 6, y: r.top + r.height * 0.5 }];
                svg.querySelectorAll('g').forEach((g, i) => {
                    const path = rayPath(from, ends[i]);
                    g.querySelectorAll('path').forEach((p) => p.setAttribute('d', path));
                    const m = g.querySelector('rect');
                    m.setAttribute('x', String(ends[i].x - 2.5));
                    m.setAttribute('y', String(ends[i].y - 2.5));
                });
            };
            gsap.ticker.add(tick);
            return () => {
                gsap.ticker.remove(tick);
                // close() tweens run outside this context.
                gsap.killTweensOf(state);
            };
        },
        { scope: rootRef, dependencies: [slabs, stops, length] }
    );

    const flyTo = (i) => {
        camRef.current.target = stops[clamp(i, 0, stops.length - 1)];
    };

    // Fold the plane back to the page, then hand control back with the chapter to land on.
    const close = (landOn) => {
        const state = camRef.current;
        if (state.closing) return;
        state.closing = true;
        if (still) {
            onClose(landOn);
            return;
        }
        gsap.to(state, { lean: 0, scale: 1, duration: 0.8, ease: 'expo.inOut', onComplete: () => onClose(landOn) });
        gsap.to(rootRef.current, { autoAlpha: 0, duration: 0.3, delay: 0.55 });
    };

    // Wheel, drag and keys move the camera target; the ticker eases toward it.
    useEffect(() => {
        const root = rootRef.current;
        const state = camRef.current;
        // The camera never leaves the ribbon: first slab to last.
        const nudge = (dy) => {
            state.target = clamp(state.target + dy, stops[0], stops[stops.length - 1]);
        };
        // Once input stops, settle on the nearest slab so one always sits in frame.
        let settle = 0;
        const snap = () => {
            state.target = stops[nearest(stops, state.target)];
        };
        const wheel = (e) => {
            e.preventDefault();
            nudge(e.deltaY * 2.2);
            clearTimeout(settle);
            settle = setTimeout(snap, 180);
        };
        let lastY = null;
        const down = (e) => {
            if (e.button !== 0) return;
            lastY = e.clientY;
            dragRef.current = 0;
        };
        const move = (e) => {
            if (lastY === null) return;
            const dy = lastY - e.clientY;
            lastY = e.clientY;
            dragRef.current += Math.abs(dy);
            nudge(dy * 4);
        };
        const up = () => {
            if (lastY !== null) snap();
            lastY = null;
        };
        root.addEventListener('wheel', wheel, { passive: false });
        root.addEventListener('pointerdown', down);
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        return () => {
            clearTimeout(settle);
            root.removeEventListener('wheel', wheel);
            root.removeEventListener('pointerdown', down);
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
        };
    }, [stops]);

    const onKeyDown = (e) => {
        const keys = { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1 };
        if (e.key === 'Escape') {
            e.preventDefault();
            close(null);
        } else if (e.key in keys) {
            e.preventDefault();
            // Step from where the camera is headed, so quick presses add up.
            flyTo(slabAt(slabs, camRef.current.target + 1) + keys[e.key]);
        } else if (e.key === 'Home' || e.key === 'End') {
            e.preventDefault();
            flyTo(e.key === 'Home' ? 0 : slabs.length - 1);
        }
    };

    const pick = (id) => {
        if (dragRef.current <= 10) close(id);
    };

    const accent = chapters[focus]?.accent || 'var(--accent-cyan)';
    // Distance marks down the ribbon, one per metre.
    const marks = Array.from({ length: Math.floor(length / PX_PER_METRE) + 1 }, (_, i) => i * PX_PER_METRE);

    // Portalled to <body>: the page wrapper is a stacking context under the site header.
    return createPortal(
        <div
            ref={rootRef}
            role="dialog"
            aria-modal="true"
            aria-label="3D flythrough of the home page"
            tabIndex={-1}
            onKeyDown={onKeyDown}
            className="fixed inset-0 z-[70] cursor-grab select-none overflow-hidden outline-none active:cursor-grabbing"
            style={{ backgroundColor: 'var(--bg-primary)', perspective: `${perspectiveFor(vh)}px`, perspectiveOrigin: '50% 30%', touchAction: 'none' }}
        >
            <div
                ref={worldRef}
                // The plane itself must not take clicks: the risen slab sits partly behind it in depth.
                className="pointer-events-none absolute left-1/2 top-0"
                style={{ width: SLAB_W, height: length, transformOrigin: '50% 0', transformStyle: 'preserve-3d', willChange: 'transform' }}
            >
                {/* The ground: a faint grid well past the ribbon's edges. */}
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute"
                    style={{
                        left: -2400,
                        right: -2400,
                        top: -1600,
                        bottom: -2400,
                        backgroundImage: 'linear-gradient(var(--hairline) 1px, transparent 1px), linear-gradient(90deg, var(--hairline) 1px, transparent 1px)',
                        backgroundSize: '200px 200px',
                        opacity: 0.55,
                    }}
                />
                {marks.map((y) => (
                    <React.Fragment key={y}>
                        <span aria-hidden="true" className="absolute font-mono text-[22px]" style={{ top: length - y - 14, left: -360, color: 'var(--text-muted)' }}>{y}</span>
                        <span aria-hidden="true" className="absolute font-mono text-[22px]" style={{ top: length - y - 14, left: SLAB_W + 300, color: 'var(--text-muted)' }}>{y}</span>
                    </React.Fragment>
                ))}
                {placed.map((slab, i) => (
                    <Rulers key={`r-${chapters[i].id}`} slab={slab} w={SLAB_W} label={chapters[i].label} accent={chapters[i].accent} />
                ))}
                {placed.map((slab, i) => (
                    <Slab key={chapters[i].id} chapter={chapters[i]} content={contents[i]} slab={slab} index={i} focused={i === focus} still={still} onPick={pick} />
                ))}
            </div>

            <svg ref={wiresRef} aria-hidden="true" className="section-rail-wires pointer-events-none absolute inset-0 h-full w-full" style={{ color: accent }}>
                {[0, 1, 2].map((i) => (
                    <g key={i}>
                        <path className="rail-wire" />
                        <path className="rail-pulse" pathLength="1000" />
                        <path className="rail-pulse rail-pulse-2" pathLength="1000" />
                        <rect width="5" height="5" />
                    </g>
                ))}
            </svg>

            <nav ref={railRef} aria-label="Chapters" className="absolute left-4 top-1/2 -translate-y-1/2 font-mono text-[0.66rem] lowercase tracking-[0.08em]">
                <ol className="flex flex-col">
                    {chapters.map((c, i) => (
                        <li key={c.id}>
                            <button
                                type="button"
                                aria-current={i === focus ? 'location' : undefined}
                                onClick={() => flyTo(i)}
                                className="flex w-32 items-center justify-between gap-3 py-[3px] text-left transition-colors duration-200"
                                style={{ color: i === focus ? 'var(--text-primary)' : 'var(--text-muted)' }}
                            >
                                <span className="truncate">{c.label}</span>
                                <span
                                    data-dot
                                    className="h-[5px] w-[5px] shrink-0 rounded-full border"
                                    style={{ borderColor: i === focus ? c.accent : 'currentColor', backgroundColor: i === focus ? c.accent : 'transparent' }}
                                />
                            </button>
                        </li>
                    ))}
                </ol>
            </nav>

            <div className="absolute bottom-5 left-4 flex items-center gap-3 font-mono text-[0.7rem] lowercase tracking-[0.08em]" style={{ color: 'var(--text-secondary)' }}>
                <button type="button" onClick={() => close(null)} className="flex items-center gap-2 rounded-full border px-3 py-1.5 hover:text-[var(--text-primary)]" style={{ borderColor: 'var(--hairline)' }}>
                    <Box size={12} aria-hidden="true" />
                    back
                </button>
                <span style={{ color: 'var(--text-muted)' }}>scroll or drag to fly · ↑ ↓ chapters · click a slab to open it</span>
            </div>
            <button
                type="button"
                onClick={() => close(null)}
                aria-label="Close the flythrough"
                className="absolute right-5 top-5 rounded-full border p-2 hover:text-[var(--text-primary)]"
                style={{ borderColor: 'var(--hairline)', color: 'var(--text-secondary)' }}
            >
                <X size={16} aria-hidden="true" />
            </button>
        </div>,
        document.body
    );
}
