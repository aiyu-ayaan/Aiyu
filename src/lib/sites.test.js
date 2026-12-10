import { describe, expect, it } from 'vitest';
import { allSites, otherSites, splitHost } from './sites';

const config = {
    sites: [
        { name: 'Learn', url: 'https://learn.aiyu.co.in/', host: 'learn.aiyu.co.in', current: false },
        { name: 'Portfolio', url: 'https://me.aiyu.co.in/', host: 'me.aiyu.co.in', current: true },
        { name: 'No link' },
    ],
};

describe('sites', () => {
    it('lists linked sites and leaves this site out of the others', () => {
        expect(allSites(config).map((s) => s.name)).toEqual(['Learn', 'Portfolio']);
        expect(otherSites(config).map((s) => s.name)).toEqual(['Learn']);
        expect(otherSites({})).toEqual([]);
        expect(otherSites(null)).toEqual([]);
    });

    it('splits the first label off a host', () => {
        expect(splitHost('learn.aiyu.co.in')).toEqual({ label: 'learn', rest: '.aiyu.co.in' });
        expect(splitHost('aiyu.co.in')).toEqual({ label: 'aiyu', rest: '.co.in' });
        expect(splitHost('localhost')).toEqual({ label: 'localhost', rest: '' });
        expect(splitHost(undefined)).toEqual({ label: '', rest: '' });
    });
});
