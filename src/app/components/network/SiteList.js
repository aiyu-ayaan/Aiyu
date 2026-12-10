"use client";

import React from 'react';
import { FaArrowUpRightFromSquare } from 'react-icons/fa6';
import { splitHost } from '@/lib/sites';

/**
 * The owner's sites as a zone-file listing: the host is the headline (its first label in display type, the domain
 * after it in mono), the name and description sit under it. Used by the home chapter and the /network page.
 * `accent` colours the label on hover, the focus ring and the arrow. A `current` site is this one: shown, not linked.
 */
const SiteList = ({ sites, accent = 'var(--accent-orange)' }) => (
    <ul
        className="grid grid-cols-1 md:grid-cols-2 md:gap-x-12"
        style={{ borderBottom: '1px solid var(--hairline)', '--row-accent': accent }}
    >
        {sites.map((site) => {
            const { label, rest } = splitHost(site.host);
            const body = (
                <>
                    <span className="flex items-start justify-between gap-4">
                        <span className="min-w-0 break-words">
                            <span className="text-3xl font-bold tracking-tight text-[var(--text-bright)] transition-colors duration-200 group-hover:text-[var(--row-accent)] sm:text-4xl">
                                {label}
                            </span>
                            <span className="font-mono text-base sm:text-lg" style={{ color: 'var(--text-tertiary)' }}>
                                {rest}
                            </span>
                        </span>
                        {site.current ? (
                            <span
                                className="mt-2 shrink-0 rounded-full px-2.5 py-0.5 font-mono text-xs"
                                style={{ color: accent, border: `1px solid color-mix(in srgb, ${accent} 45%, transparent)` }}
                            >
                                you are here
                            </span>
                        ) : (
                            <FaArrowUpRightFromSquare
                                aria-hidden="true"
                                className="mt-2 h-4 w-4 shrink-0 transition-transform duration-200 motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5"
                                style={{ color: accent }}
                            />
                        )}
                    </span>
                    <span className="block text-base font-semibold" style={{ color: 'var(--text-secondary)' }}>
                        {site.name}
                    </span>
                    {site.description && (
                        <span className="block max-w-xl text-sm leading-relaxed sm:text-base" style={{ color: 'var(--text-tertiary)' }}>
                            {site.description}
                        </span>
                    )}
                </>
            );
            return (
                <li key={site.url} data-v2="rise" style={{ borderTop: '1px solid var(--hairline)' }}>
                    {site.current ? (
                        <div className="flex h-full flex-col gap-2 py-7 sm:py-9">{body}</div>
                    ) : (
                        <a
                            href={site.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="group flex h-full cursor-pointer flex-col gap-2 rounded-sm py-7 outline-offset-4 focus-visible:outline-2 focus-visible:outline-[var(--row-accent)] sm:py-9"
                        >
                            {body}
                            <span className="sr-only">(opens in a new tab)</span>
                        </a>
                    )}
                </li>
            );
        })}
    </ul>
);

export default SiteList;
