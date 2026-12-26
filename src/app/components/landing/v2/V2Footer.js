"use client";

import React from 'react';
import Link from 'next/link';
import { FaArrowUp } from 'react-icons/fa';
import { getIconByName } from '@/lib/icons';
import { v2PublicPath } from '@/lib/siteVersion';
import { otherSites } from '@/lib/sites';
import { USAGE_ASK_EVENT } from '@/lib/usage';
import { FaArrowUpRightFromSquare } from 'react-icons/fa6';

const FOOTER_SITES = 3;

const V2Footer = ({ name, config, socialData, packageVersion }) => {
    const sitemapLinks = [
        { href: v2PublicPath(config, ''), label: 'home' },
        { href: v2PublicPath(config, '/about-me'), label: 'about' },
        { href: v2PublicPath(config, '/projects'), label: 'projects' },
        { href: v2PublicPath(config, '/gallery'), label: 'gallery' },
        { href: v2PublicPath(config, '/apps'), label: 'apps' },
        { href: v2PublicPath(config, '/blogs'), label: 'writing' },
        { href: v2PublicPath(config, '/github'), label: 'github' },
        { href: v2PublicPath(config, '/sitemap'), label: 'sitemap' },
        { href: '/desktop', label: 'desktop mode' },
        { href: v2PublicPath(config, '/contact-us'), label: 'contact' },
    ];
    const socials = (socialData || [])
        .map((social) => ({ ...social, icon: getIconByName(social.iconName) }))
        .filter((social) => social.url && !social.isHidden && social.icon);

    const sites = otherSites(config);
    // A fourth column only when there are sites to list; otherwise the original three-column footer.
    const layout = sites.length
        ? { grid: 'grid grid-cols-1 gap-12 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]', intro: 'sm:col-span-2 lg:col-span-1', column: '' }
        : { grid: 'grid grid-cols-1 gap-12 md:grid-cols-12', intro: 'md:col-span-6', column: 'md:col-span-3' };

    const currentYear = new Date().getFullYear();
    const primaryText = config?.footerText || `Crafted with intent by ${name || 'the developer'}.`;
    const version = packageVersion ? `v${String(packageVersion).replace(/^v/, '')}` : null;

    const scrollToTop = () => {
        if (typeof window === 'undefined') return;
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    return (
        <footer id="site-footer" className="relative overflow-hidden" style={{ borderTop: '1px solid var(--hairline)' }}>
            <span
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-10 right-2 select-none text-[8rem] font-black leading-none tracking-tighter sm:text-[13rem]"
                style={{
                    color: 'transparent',
                    WebkitTextStroke: '1.5px color-mix(in srgb, var(--accent-cyan) 16%, transparent)',
                }}
            >
                V2
            </span>

            <div className="relative mx-auto w-full max-w-7xl px-6 py-16 sm:py-20 lg:px-10">
                <div className={layout.grid}>
                    <div className={layout.intro}>
                        <p className="font-mono text-xs font-semibold uppercase tracking-[0.35em]" style={{ color: 'var(--accent-cyan)' }}>
                            /eof
                        </p>
                        <p className="mt-4 max-w-md text-2xl font-bold leading-snug tracking-tight sm:text-3xl" style={{ color: 'var(--text-bright)' }}>
                            {primaryText}
                        </p>
                    </div>

                    <div className={layout.column}>
                        <p className="mb-4 font-mono text-[0.7rem] uppercase tracking-[0.3em]" style={{ color: 'var(--text-muted)' }}>
                            $ sitemap
                        </p>
                        <ul className="space-y-2 font-mono text-sm">
                            {sitemapLinks.map((link) => (
                                <li key={link.href}>
                                    <Link
                                        href={link.href}
                                        className="underline-offset-4 transition-colors duration-200 hover:underline"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        → {link.label}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </div>

                    <div className={layout.column}>
                        <p className="mb-4 font-mono text-[0.7rem] uppercase tracking-[0.3em]" style={{ color: 'var(--text-muted)' }}>
                            $ socials
                        </p>
                        <ul className="space-y-2 font-mono text-sm">
                            {socials.length ? socials.map((social) => {
                                const Icon = social.icon;
                                return (
                                    <li key={`${social.name}-${social.url}`}>
                                        <a
                                            href={social.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-2.5 underline-offset-4 transition-colors duration-200 hover:underline"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            <Icon className="h-3.5 w-3.5" style={{ color: 'var(--accent-purple)' }} />
                                            {social.name}
                                        </a>
                                    </li>
                                );
                            }) : (
                                <li style={{ color: 'var(--text-tertiary)' }}>▸ links incoming…</li>
                            )}
                        </ul>
                    </div>

                    {sites.length > 0 && (
                        <div>
                            <p className="mb-4 font-mono text-[0.7rem] uppercase tracking-[0.3em]" style={{ color: 'var(--text-muted)' }}>
                                $ network
                            </p>
                            <ul className="space-y-3 font-mono text-sm">
                                {sites.slice(0, FOOTER_SITES).map((site) => (
                                    <li key={site.url}>
                                        <a
                                            href={site.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="group inline-flex flex-col underline-offset-4"
                                        >
                                            <span className="inline-flex items-center gap-2 group-hover:underline" style={{ color: 'var(--text-secondary)' }}>
                                                <FaArrowUpRightFromSquare aria-hidden="true" className="h-3 w-3" style={{ color: 'var(--accent-orange)' }} />
                                                {site.name}
                                            </span>
                                            <span className="pl-5 text-xs" style={{ color: 'var(--text-tertiary)' }}>{site.host}</span>
                                            <span className="sr-only">(opens in a new tab)</span>
                                        </a>
                                    </li>
                                ))}
                                {sites.length > FOOTER_SITES && (
                                    <li>
                                        <Link
                                            href={v2PublicPath(config, '/network')}
                                            className="underline-offset-4 transition-colors duration-200 hover:underline"
                                            style={{ color: 'var(--accent-orange)' }}
                                        >
                                            → all {sites.length} sites
                                        </Link>
                                    </li>
                                )}
                            </ul>
                        </div>
                    )}
                </div>

                <div
                    className="mt-14 flex flex-wrap items-center justify-between gap-4 pt-6 font-mono text-xs"
                    style={{ borderTop: '1px solid var(--hairline)', color: 'var(--text-muted)' }}
                >
                    <p>
                        © {currentYear} {name || 'Portfolio'}
                        {version && <span className="ml-3" style={{ color: 'var(--accent-cyan)' }}>{version}</span>}
                        <span className="ml-3 hidden sm:inline">· built with next.js + gsap</span>
                    </p>
                    {typeof window !== 'undefined' && window.__aiyuUsage && (
                        <button
                            type="button"
                            onClick={() => window.dispatchEvent(new Event(USAGE_ASK_EVENT))}
                            className="cursor-pointer underline-offset-4 transition-colors duration-200 hover:underline"
                            style={{ color: 'var(--text-secondary)' }}
                        >
                            analytics choice
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={scrollToTop}
                        className="inline-flex cursor-pointer items-center gap-2 underline-offset-4 transition-colors duration-200 hover:underline"
                        style={{ color: 'var(--text-secondary)' }}
                    >
                        scroll --top <FaArrowUp className="h-3 w-3" style={{ color: 'var(--accent-cyan)' }} />
                    </button>
                </div>
            </div>
        </footer>
    );
};

export default V2Footer;
