"use client";

import React, { useRef } from 'react';
import useDevicePerformance from '../../hooks/useDevicePerformance';
import { useV2Fx } from '../landing/v2/gsap3d';
import SiteList from './SiteList';
import { allSites } from '@/lib/sites';

const ACCENT = 'var(--accent-orange)';

/** /network: every site in Admin → Network, this one included and marked. The server answers 404 when there are none. */
export default function NetworkPage({ config }) {
    const ref = useRef(null);
    const { prefersReducedMotion } = useDevicePerformance();
    useV2Fx(ref, { reducedMotion: prefersReducedMotion });
    const sites = allSites(config);

    return (
        <div ref={ref} className="relative overflow-hidden">
            <div className="mx-auto w-full max-w-7xl px-6 pb-24 pt-32 sm:pt-40 lg:px-10">
                <header className="mb-14 sm:mb-20">
                    <p data-v2="line" className="mb-4 font-mono text-sm" style={{ color: 'var(--text-tertiary)' }}>
                        <span style={{ color: ACCENT }}>~/network</span> $ cat /etc/hosts
                    </p>
                    <h1
                        data-v2="line"
                        className="max-w-4xl text-4xl font-bold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl"
                        style={{ color: 'var(--text-bright)' }}
                    >
                        Every site I run.
                    </h1>
                    <p data-v2="rise" className="mt-5 max-w-2xl text-base leading-relaxed sm:text-lg" style={{ color: 'var(--text-tertiary)' }}>
                        This portfolio and the projects that live on their own subdomains. {sites.length} {sites.length === 1 ? 'site' : 'sites'} in all.
                    </p>
                </header>

                <SiteList sites={sites} accent={ACCENT} />
            </div>
        </div>
    );
}
