"use client";

import React, { useRef } from 'react';
import Link from 'next/link';
import useDevicePerformance from '../../../hooks/useDevicePerformance';
import { useV2Fx } from './gsap3d';
import SceneBackdrop from './SceneBackdrop';
import TermHead from './TermHead';
import SiteList from '../../network/SiteList';
import { otherSites } from '@/lib/sites';
import { v2PublicPath } from '@/lib/siteVersion';

const SHOWN = 4;
const ACCENT = 'var(--accent-orange)';

/**
 * Home chapter: the owner's other sites (Admin → Network), read like a hosts file. The first four are listed;
 * the rest are one click away on /network. Hidden when there is nothing to link.
 */
const V2Network = ({ config }) => {
    const sectionRef = useRef(null);
    const { prefersReducedMotion } = useDevicePerformance();
    useV2Fx(sectionRef, { reducedMotion: prefersReducedMotion });

    const sites = otherSites(config);
    if (sites.length === 0) return null;

    return (
        <section
            ref={sectionRef}
            className="relative isolate overflow-hidden py-20 sm:py-28"
            style={{ borderTop: '1px solid var(--hairline)' }}
        >
            <SceneBackdrop accent={ACCENT} side="left" />
            <div className="mx-auto w-full max-w-7xl px-6 lg:px-10">
                <TermHead
                    path="~/network"
                    command={`cat /etc/hosts | head -${SHOWN}`}
                    title="Other places I build."
                    kicker="Each of these runs on its own subdomain with its own job. Same person, same standards."
                    accent={ACCENT}
                />

                <SiteList sites={sites.slice(0, SHOWN)} accent={ACCENT} />

                {sites.length > SHOWN && (
                    <p data-v2="rise" className="mt-12 font-mono text-sm">
                        <Link href={v2PublicPath(config, '/network')} className="underline-offset-4 hover:underline" style={{ color: ACCENT }}>
                            → all {sites.length} sites
                        </Link>
                    </p>
                )}
            </div>
        </section>
    );
};

export default V2Network;
