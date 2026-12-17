import { afterEach, describe, expect, it } from 'vitest';
import { applyThemeFavicon, faviconSvg, luminance } from './themeFavicon';

const head = (links) => {
    document.head.innerHTML = links.map(([rel, href, type]) => `<link rel="${rel}" href="${href}"${type ? ` type="${type}"` : ''}>`).join('');
    return [...document.head.querySelectorAll('link')];
};

describe('themeFavicon', () => {
    afterEach(() => { document.head.innerHTML = ''; });

    it('measures luminance of hex colours only', () => {
        expect(luminance('#ffffff')).toBeCloseTo(1);
        expect(luminance('#000')).toBe(0);
        expect(luminance('rgb(0,0,0)')).toBeNull();
    });

    it('picks a readable letter colour for the tile', () => {
        expect(faviconSvg('#C8102E')).toContain('<g fill="#FFFFFF">');
        expect(faviconSvg('#22d3ee')).toContain('<g fill="#0B0F14">');
        expect(faviconSvg('hsl(0 0% 0%)')).toContain('fill="#C8102E"');
    });

    it('swaps icon links to the theme mark and restores the static files', () => {
        const [ico, svg, touch] = head([['shortcut icon', '/favicon.ico'], ['icon', '/favicon.svg', 'image/svg+xml'], ['apple-touch-icon', '/apple-touch-icon.png']]);
        applyThemeFavicon('#22d3ee');
        expect(ico.getAttribute('href')).toMatch(/^data:image\/svg\+xml,/);
        expect(svg.getAttribute('href')).toMatch(/^data:image\/svg\+xml,/);
        expect(touch.getAttribute('href')).toBe('/apple-touch-icon.png');
        applyThemeFavicon('#10b981');
        applyThemeFavicon(null);
        expect(ico.getAttribute('href')).toBe('/favicon.ico');
        expect(ico.hasAttribute('type')).toBe(false);
        expect(svg.getAttribute('href')).toBe('/favicon.svg');
        expect(svg.getAttribute('type')).toBe('image/svg+xml');
    });

    it('leaves a custom uploaded favicon alone', () => {
        const links = head([['shortcut icon', '/api/favicon'], ['icon', '/api/favicon']]);
        applyThemeFavicon('#22d3ee');
        expect(links.map((l) => l.getAttribute('href'))).toEqual(['/api/favicon', '/api/favicon']);
    });
});
