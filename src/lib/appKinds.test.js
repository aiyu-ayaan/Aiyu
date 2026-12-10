import { describe, expect, it } from 'vitest';
import { appKind, appKindLabel, detectPlatforms, isHttpUrl, mergePlatforms, platformsOf } from './appKinds';

describe('appKind', () => {
    it('reads saved labels and free-text types', () => {
        expect(appKind('Android app').value).toBe('android');
        expect(appKind('API / Web app / Worker').value).toBe('web');
        expect(appKind('Rust library').value).toBe('library');
        expect(appKind('Payments API').value).toBe('api');
    });

    it('falls back to the tech stack, then Other', () => {
        expect(appKind('Application', ['Kotlin', 'Android']).value).toBe('android');
        expect(appKind('Application', ['Rust', 'Desktop APP']).value).toBe('desktop');
        expect(appKind('Application', ['Rust']).value).toBe('other');
        expect(appKind('').value).toBe('other');
    });

    it('labels Other with the admin’s own words', () => {
        expect(appKindLabel('Browser extension')).toBe('Browser extension');
        expect(appKindLabel('')).toBe('App');
        expect(appKindLabel('android')).toBe('Android app');
    });
});

describe('platformsOf', () => {
    it('reads stored platforms, primary first, skipping malformed ones', () => {
        const app = {
            appType: 'Desktop app',
            platforms: [
                { kind: 'desktop', url: 'https://example.com/dl', provider: 'GitHub Releases', channel: 'Stable' },
                { kind: 'web', url: ' https://domus.example.com ' },
                { kind: 'nope' },
                null,
                { kind: 'other', label: 'Browser extension' },
            ],
        };
        expect(platformsOf(app).map((p) => [p.kind.value, p.label, p.url])).toEqual([
            ['desktop', 'Desktop app', 'https://example.com/dl'],
            ['web', 'Web app', 'https://domus.example.com'],
            ['other', 'Browser extension', ''],
        ]);
    });

    it('falls back to the single legacy columns', () => {
        for (const platforms of [undefined, [], 'x', [{ kind: 'nope' }]]) {
            const [only, ...rest] = platformsOf({ platforms, appType: 'Application', techStack: ['Android'], hostedUrl: 'https://play.google.com/x', hostingProvider: 'Google Play', environment: 'Production' });
            expect(rest).toEqual([]);
            expect([only.kind.value, only.url, only.provider, only.channel]).toEqual(['android', 'https://play.google.com/x', 'Google Play', 'Production']);
        }
    });

    it('only treats http(s) as a link', () => {
        expect(isHttpUrl('https://a.b')).toBe(true);
        expect(isHttpUrl('javascript:alert(1)')).toBe(false);
        expect(isHttpUrl('')).toBe(false);
    });
});

describe('detectPlatforms / mergePlatforms', () => {
    const project = { techStack: ['Kotlin', 'Android'], repoData: { homepage: 'https://domus.example', topics: ['desktop-app'] } };
    const release = { kinds: ['android', 'desktop'], releasesUrl: 'https://github.com/me/domus/releases/latest' };

    it('links release binaries to the release page and the homepage to the web app', () => {
        expect(detectPlatforms(project, release).map((p) => [p.kind, p.provider, p.url])).toEqual([
            ['android', 'GitHub Releases', 'https://github.com/me/domus/releases/latest'],
            ['desktop', 'GitHub Releases', 'https://github.com/me/domus/releases/latest'],
            ['web', '', 'https://domus.example'],
        ]);
        expect(detectPlatforms({ techStack: ['Rust', 'CLI'] }, null).map((p) => [p.kind, p.url])).toEqual([['cli', '']]);
    });

    it('fills only empty fields and replaces an untouched default row', () => {
        const detected = detectPlatforms(project, release);
        const blankDefault = [{ kind: 'library', label: '', provider: '', channel: 'Stable', url: '' }];
        expect(mergePlatforms(blankDefault, detected).map((p) => p.kind)).toEqual(['android', 'desktop', 'web']);
        const edited = [{ kind: 'web', label: '', provider: 'Vercel', channel: 'Production', url: 'https://mine.example' }];
        const merged = mergePlatforms(edited, detected);
        expect(merged[0]).toEqual(edited[0]);
        expect(merged.map((p) => p.kind)).toEqual(['web', 'android', 'desktop']);
        const half = [{ kind: 'android', label: '', provider: '', channel: 'Beta', url: '' }];
        expect(mergePlatforms(half, detected)[0]).toMatchObject({ channel: 'Beta', provider: 'GitHub Releases', url: release.releasesUrl });
    });
});
