import { describe, it, expect } from 'vitest';
import { render, within } from '@testing-library/react';
import EndpointReference, { filterGroups, groupRoutes } from './EndpointReference';

const DATA = {
    spec: {
        paths: {
            '/api/gallery': {
                get: { tags: ['Gallery'], summary: 'List photos', 'x-scope': 'read' },
                post: {
                    tags: ['Gallery'],
                    summary: 'Create an item',
                    'x-claim': 'gallery.write', 'x-scope': 'write',
                    requestBody: {
                        content: {
                            'application/json': {
                                schema: { required: ['src'], properties: { src: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, x: {} } },
                                example: { src: '/api/uploads/photo.webp', tags: ['talk'] },
                            },
                        },
                    },
                },
                put: {
                    tags: ['Gallery'],
                    summary: 'Update items',
                    'x-claim': 'gallery.write', 'x-scope': 'write',
                    requestBody: { content: { 'application/json': { schema: { properties: {} }, examples: { 'Update one item': { value: { id: 'a' } }, 'Reorder items': { value: { items: [] } } } } } },
                },
                delete: { tags: ['Gallery'], summary: 'Delete', 'x-claim': 'gallery.write', 'x-scope': 'write', parameters: [{ name: 'id', in: 'query', required: true, description: 'Item id' }] },
            },
        },
    },
    other: [
        {
            section: 'Contact',
            method: 'POST',
            path: '/api/contact/message',
            access: 'public',
            summary: 'Send a message',
            examples: [{ title: '', required: ['email'], contentType: 'application/json', body: { email: 'sam@example.org', urgent: false } }],
        },
        {
            section: 'Resources',
            method: 'POST',
            path: '/api/upload',
            access: 'session',
            summary: 'Upload a file',
            examples: [{ title: '', required: [], contentType: 'multipart/form-data', body: 'file=@cover.png\nname=cover' }],
        },
    ],
};

describe('endpoint reference', () => {
    it('reads fields, required marks and every example from both lists', () => {
        const [gallery, contact, resources] = groupRoutes(DATA);
        const [, create, update] = gallery.routes;
        expect(create.fields).toEqual([
            { name: 'src', type: 'string', required: true },
            { name: 'tags', type: 'string[]', required: false },
            { name: 'x', type: 'any', required: false },
        ]);
        expect(JSON.parse(create.examples[0].text).src).toBe('/api/uploads/photo.webp');
        expect(update.examples.map((e) => e.title)).toEqual(['Update one item', 'Reorder items']);
        expect(contact.routes[0].fields).toEqual([
            { name: 'email', type: 'string', required: true },
            { name: 'urgent', type: 'boolean', required: false },
        ]);
        expect(resources.routes[0].examples[0].text).toBe('file=@cover.png\nname=cover');
    });

    it('shows the payload of each route without a click', () => {
        const { getByRole } = render(<EndpointReference groups={groupRoutes(DATA)} />);

        const create = getByRole('article', { name: 'POST /api/gallery' });
        expect(create.querySelector('[data-code-lang="json"]').textContent).toContain('/api/uploads/photo.webp');
        const upload = getByRole('article', { name: 'POST /api/upload' });
        expect(upload.textContent).toContain('file=@cover.png');
        const remove = getByRole('article', { name: 'DELETE /api/gallery' });
        expect(within(remove).getByText('Item id')).toBeTruthy();
        expect(within(remove).getByText('No request body.')).toBeTruthy();
    });

    it('filters by every word, payload text included, and drops empty sections', () => {
        const groups = groupRoutes(DATA);
        expect(filterGroups(groups, '  ')).toHaveLength(3);
        expect(filterGroups(groups, 'gallery photo.webp')[0].routes.map((r) => r.method)).toEqual(['POST']);
        expect(filterGroups(groups, 'cover.png').map((g) => g.name)).toEqual(['Resources']);
        expect(filterGroups(groups, 'nothing')).toEqual([]);
    });
});
