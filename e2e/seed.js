import { request, expect } from '@playwright/test';

// CI starts from a fresh database, which lacks what the suite opens: a post, an app, a picture, two header links and
// slugs. Adds what is missing. Only in CI: a local run must not write into your own database.

// A 1x1 PNG.
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWMJ/gAAAABJRU5ErkJggg==', 'base64');

export default async function seed(config) {
    if (!process.env.CI || !process.env.ADMIN_PASSWORD) return;
    const { baseURL } = config.projects[0].use;
    const api = await request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } });
    const ok = async (response) => {
        expect(response.ok(), `${response.url()} ${response.status()} ${await response.text()}`).toBeTruthy();
        return response.json();
    };
    await ok(await api.post('/api/auth/login', {
        multipart: { username: process.env.ADMIN_USERNAME || 'admin', password: process.env.ADMIN_PASSWORD },
    }));

    if (!(await ok(await api.get('/api/blogs'))).data.length) {
        const { data: post } = await ok(await api.post('/api/blogs', {
            data: { title: 'How this portfolio is built', excerpt: 'The server, the pages and the data.', content: '## The server\n\nOne binary answers every page and API route.\n\n## The pages\n\nThe browser bundle is built once and served by that binary.', published: true },
        }));
        // The review engine keeps a post it flags as a draft, which no page shows.
        expect(post.published, post.flagReason).toBeTruthy();
    }
    if (!(await ok(await api.get('/api/deployments'))).length) {
        await ok(await api.post('/api/deployments', {
            data: { name: 'Portfolio server', appType: 'Web', hostingProvider: 'Self-hosted', description: 'The server behind this site.', techStack: ['Rust'] },
        }));
    }
    if (!(await ok(await api.get('/api/gallery'))).length) {
        const picture = await ok(await api.post('/api/upload', { multipart: { file: { name: 'pixel.png', mimeType: 'image/png', buffer: PIXEL } } }));
        await ok(await api.post('/api/gallery', { data: { src: picture.url, description: 'A single pixel', width: 1, height: 1 } }));
    }
    // The header tests click these two links; the seeded header names them differently or leaves them out.
    const header = await ok(await api.get('/api/header'));
    if (!header.navLinks.some((link) => link.name === 'blogs')) {
        const added = ['about-me', 'blogs'].map((name) => ({ name, href: `/${name}`, visible: true }));
        const kept = header.navLinks.filter((link) => !added.some((other) => other.href === link.href));
        const navLinks = [...kept, ...added];
        await ok(await api.put('/api/header', { data: { navLinks } }));
    }
    // The detail pages are opened by slug, and seeded records have none.
    for (const [path, slug] of [['/api/projects', 'first-project'], ['/api/deployments', 'first-app']]) {
        const [first] = await ok(await api.get(path));
        if (!first.slug) await ok(await api.put(`${path}/${first._id}`, { data: { slug } }));
    }
    await api.dispose();
}
