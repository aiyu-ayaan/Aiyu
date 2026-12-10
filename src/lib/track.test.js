import { describe, expect, it, vi } from 'vitest';
import { trackPageview } from './track';

describe('trackPageview', () => {
    it('sends the entry referrer first, then the previous in-app page', async () => {
        const bodies = [];
        navigator.sendBeacon = vi.fn((_url, blob) => {
            bodies.push(blob);
            return true;
        });
        Object.defineProperty(document, 'referrer', { value: 'https://www.google.com/', configurable: true });

        window.history.pushState({}, '', '/');
        trackPageview('/');
        window.history.pushState({}, '', '/blogs');
        trackPageview('/blogs');

        const [first, second] = await Promise.all(bodies.map(async (b) => JSON.parse(await b.text())));
        expect(first).toMatchObject({ type: 'pageview', path: '/', referrer: 'https://www.google.com/' });
        expect(second).toMatchObject({ type: 'pageview', path: '/blogs', referrer: `${window.location.origin}/` });
    });
});
