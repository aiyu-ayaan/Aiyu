import { beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = { track: vi.fn(), setConsent: vi.fn() };
const createDwell = vi.fn(() => sdk);
vi.mock('dwell-sdk', () => ({ createDwell }));

const names = () => sdk.track.mock.calls.map(([name]) => name);
const el = (html) => {
    document.body.innerHTML = html;
    return document.body.querySelector('[data-t]') || document.body.firstElementChild;
};

let u;
beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    window.localStorage.clear();
    document.body.innerHTML = '';
    u = await import('./usage');
});

describe('consent', () => {
    it('loads and records nothing before a yes, and nothing after a no', async () => {
        const stop = u.startUsage({ url: 'https://d.example' }, '/');
        u.usagePage('/');
        u.usage('clicked');
        await u.chooseUsage(false);
        u.usagePage('/blogs');
        expect(createDwell).not.toHaveBeenCalled();
        expect(u.usageChoice()).toBe('no');
        stop();
    });

    it('counts the page on screen after a yes, and stops after a later no', async () => {
        const stop = u.startUsage({ url: 'https://d.example' }, '/');
        u.usagePage('/');
        await u.chooseUsage(true);
        expect(sdk.setConsent).toHaveBeenLastCalledWith(true);
        expect(sdk.track.mock.calls).toEqual([['page_viewed', { page: '/', from: 'direct' }]]);
        u.usagePage('/blogs');
        expect(sdk.track).toHaveBeenLastCalledWith('page_viewed', { page: '/blogs', from: 'this site' });
        await u.chooseUsage(false);
        expect(sdk.setConsent).toHaveBeenLastCalledWith(false);
        u.usagePage('/apps');
        expect(names()).toEqual(['page_viewed', 'page_viewed']);
        stop();
    });

    it('starts by itself for somebody who agreed earlier, and leaves the admin panel out', async () => {
        window.localStorage.setItem('aiyu_usage_choice', 'yes');
        const stop = u.startUsage({ url: 'https://d.example' }, '/');
        u.usagePage('/');
        await vi.waitFor(() => expect(names()).toEqual(['page_viewed']));
        u.usagePage('/admin/blogs');
        expect(names()).toEqual(['page_viewed']);
        stop();
    });
});

describe('time', () => {
    it('reports time while somebody is there, not when idle', async () => {
        const stop0 = u.startUsage({ url: 'https://d.example' }, '/');
        stop0();
        vi.useFakeTimers();
        const stop = u.startUsage({ url: 'https://d.example' }, '/');
        u.usagePage('/');
        await u.chooseUsage(true);
        vi.advanceTimersByTime(300_000);
        // Idle after 60 s: 6 stretches of 10 s, not 30.
        expect(names().filter((n) => n === 'time_spent')).toHaveLength(6);
        u.usagePage('/blogs');
        expect(sdk.track).toHaveBeenCalledWith('page_left', expect.objectContaining({ page: '/', seconds: 60 }));
        stop();
        vi.useRealTimers();
    });
});

describe('clicks', () => {
    it('tells links, buttons, other sites and the resume apart', () => {
        expect(u.describeClick(el('<a href="/blogs"><b data-t>Blogs</b></a>'), '/')).toEqual({ name: 'clicked', props: { page: '/', label: 'Blogs', kind: 'link' } });
        expect(u.describeClick(el('<button aria-label="Close">x</button>'), '/')).toMatchObject({ props: { label: 'Close', kind: 'button' } });
        expect(u.describeClick(el('<a href="https://www.github.com/x">GitHub</a>'), '/')).toEqual({ name: 'link_opened', props: { page: '/', label: 'GitHub', host: 'github.com' } });
        expect(u.describeClick(el('<a href="/api/resume">_resume</a>'), '/')).toMatchObject({ name: 'resume_opened' });
        expect(u.describeClick(el('<a href="/projects/x"><i>01</i><h3>Findex</h3><p>Fast</p></a>'), '/').props.label).toBe('Findex');
        expect(u.describeClick(el('<a href="/about-me">[<b>about-me</b>]</a>'), '/').props.label).toBe('about-me');
        expect(u.describeClick(el('<p>text</p>'), '/')).toBeNull();
        expect(u.describeClick(el('<div data-usage-ignore><button data-t>No</button></div>'), '/')).toBeNull();
    });

    it('never sends an address or what somebody typed on the desktop', () => {
        expect(u.describeClick(el('<a href="mailto:a@b.co">a@b.co</a>'), '/').props).toEqual({ page: '/', label: 'email', host: 'email' });
        expect(u.describeClick(el('<button>a@b.co</button>'), '/').props.label).toBe('email address');
        expect(u.describeClick(el('<button>my secret file.txt</button>'), '/desktop').props.label).toBe('desktop control');
    });
});

it('names the section across the middle of the screen', () => {
    document.body.innerHTML = '<main><section id="a"><h2>Skills</h2></section><section id="b" aria-label="Work"></section></main>';
    const [a, b] = document.querySelectorAll('section');
    a.getBoundingClientRect = () => ({ top: 0, bottom: 300 });
    b.getBoundingClientRect = () => ({ top: 300, bottom: 900 });
    expect(u.currentSection(document, 100)).toBe('Skills');
    expect(u.currentSection(document, 400)).toBe('Work');
    expect(u.currentSection(document, 950)).toBeNull();
});

it('names where a visit came from', () => {
    expect(u.visitSource('?utm_source=linkedin', '', 'me.example')).toBe('linkedin');
    expect(u.visitSource('', 'https://www.google.com/', 'me.example')).toBe('google.com');
    expect(u.visitSource('', 'https://me.example/blogs', 'me.example')).toBe('this site');
    expect(u.visitSource('', '', 'me.example')).toBe('direct');
});

it('names the project, app or post of a page', () => {
    expect(u.itemOf('/projects/findex')).toEqual({ item: 'project: findex' });
    expect(u.itemOf('/blogs/a-post')).toEqual({ item: 'blog: a-post' });
    expect(u.itemOf('/projects')).toEqual({});
    expect(u.itemOf('/about-me')).toEqual({});
});

it('records playing, copying and reaching the end, each without what was typed or copied', async () => {
    vi.useFakeTimers();
    const stop = u.startUsage({ url: 'https://d.example' }, '/games/snake');
    u.usagePage('/games/snake');
    await u.chooseUsage(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b' }));
    document.dispatchEvent(new Event('copy'));
    vi.advanceTimersByTime(6000);
    stop();
    vi.useRealTimers();
    const sent = sdk.track.mock.calls;
    expect(sent.filter(([n]) => n === 'game_played')).toEqual([['game_played', { page: '/games/snake', game: 'snake' }]]);
    expect(sent.filter(([n]) => n === 'text_copied')).toEqual([['text_copied', { page: '/games/snake' }]]);
    expect(sent.filter(([n]) => n === 'page_finished')).toHaveLength(1);
});
