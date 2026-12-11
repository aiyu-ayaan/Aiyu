"use client";

import React, { useMemo, useRef } from 'react';
import Link from 'next/link';
import useDevicePerformance from '../../../hooks/useDevicePerformance';
import { useV2Fx } from './gsap3d';
import SceneBackdrop from './SceneBackdrop';
import StoryChapter from './StoryChapter';
import TermHead from './TermHead';
import { allSites, otherSites } from '@/lib/sites';
import { v2PublicPath } from '@/lib/siteVersion';

// The film draws at most this many hosts; the rest are one click away on /network.
const SHOWN = 4;
const ACCENT = 'var(--accent-orange)';
const TITLE = 'Other places I build.';
const KICKER = 'Each of these runs on its own subdomain with its own job. Same person, same standards.';
// Field separators in the film's `sites` param.
const plain = (text, max) => String(text || '').replace(/[|~]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * Home chapter: the owner's other sites (Admin → Network) as one pinned,
 * scroll-scrubbed HyperFrames scene: this site is the hub, a wire draws out
 * to each host and lights it up. Every host stays a real link under the
 * scene. Hidden when there is nothing to link.
 */
const V2Network = ({ config }) => {
    const introRef = useRef(null);
    const { prefersReducedMotion } = useDevicePerformance();
    useV2Fx(introRef, { reducedMotion: prefersReducedMotion });

    const sites = useMemo(() => otherSites(config), [config]);
    const shown = useMemo(() => sites.slice(0, SHOWN), [sites]);
    const root = allSites(config).find((site) => site.current)?.host || (typeof window !== 'undefined' ? window.location.hostname : '');

    const scene = useMemo(
        () => ({
            chapter: {
                id: 'network-hosts',
                film: 'network',
                duration: 7,
                // The hub and its command are up by 1.5 s; the opening plays with the scene change.
                introEnd: 1.5,
                pace: 22,
                label: 'network',
                eyebrow: '/etc/hosts',
                when: `${shown.length} ${shown.length === 1 ? 'host' : 'hosts'}`,
                title: TITLE,
                body: KICKER,
                accent: ACCENT,
            },
            params: {
                root: plain(root, 30),
                sites: shown.map((site) => [plain(site.host, 40), plain(site.name, 32), plain(site.description, 90)].join('~')).join('|'),
            },
        }),
        [shown, root]
    );

    if (sites.length === 0) return null;

    return (
        <section className="relative" style={{ borderTop: '1px solid var(--hairline)' }}>
            <div ref={introRef} className="relative isolate overflow-hidden pt-20 pb-12 sm:pt-28 sm:pb-16">
                <SceneBackdrop accent={ACCENT} side="left" />
                <div className="mx-auto w-full max-w-7xl px-6 lg:px-10">
                    <TermHead path="~/network" command={`cat /etc/hosts | head -${SHOWN}`} title={TITLE} kicker={KICKER} accent={ACCENT} />
                </div>
            </div>

            <div className="relative">
                <StoryChapter chapter={scene.chapter} index={0} total={1} params={scene.params} />
            </div>

            <ul className="mx-auto flex w-full max-w-7xl flex-wrap gap-x-8 gap-y-3 px-6 py-14 font-mono text-sm lg:px-10">
                {shown.map((site) => (
                    <li key={site.url}>
                        <a
                            href={site.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline-offset-4 hover:underline"
                            style={{ color: ACCENT }}
                        >
                            → {site.host} <span aria-hidden="true">↗</span>
                            <span className="sr-only"> ({site.name}, opens in a new tab)</span>
                        </a>
                    </li>
                ))}
                {sites.length > SHOWN && (
                    <li>
                        <Link href={v2PublicPath(config, '/network')} className="underline-offset-4 hover:underline" style={{ color: ACCENT }}>
                            → all {sites.length} sites
                        </Link>
                    </li>
                )}
            </ul>
        </section>
    );
};

export default V2Network;
