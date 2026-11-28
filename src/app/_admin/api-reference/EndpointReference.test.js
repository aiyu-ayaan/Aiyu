import { describe, it, expect } from 'vitest';
import { filterGroups, groupRoutes } from './EndpointReference';

const DATA = {
    spec: {
        paths: {
            '/api/gallery': {
                get: { tags: ['Gallery'], summary: 'List photos', 'x-scope': 'read' },
                post: {
                    tags: ['Gallery'],
                    summary: 'Create an item',
                    'x-scope': 'write',
                    requestBody: { content: { 'application/json': { schema: { properties: { src: { type: 'string' }, width: { type: 'integer' }, tags: { type: 'array', items: { type: 'string' } }, x: {} } } } } },
                },
            },
        },
    },
    other: [{ section: 'Database', method: 'GET', path: '/api/admin/export', access: 'session', summary: 'Download a backup' }],
};

describe('endpoint reference', () => {
    it('groups both lists by section with typed body fields', () => {
        const groups = groupRoutes(DATA);
        expect(groups.map((g) => [g.name, g.routes.length])).toEqual([['Gallery', 2], ['Database', 1]]);
        expect(groups[0].routes[1].body).toEqual(['src: string', 'width: integer', 'tags: string[]', 'x']);
        expect(groups[0].routes[1].access).toBe('MCP: write');
        expect(groups[1].routes[0].access).toBe('session');
    });

    it('filters routes by every word and drops empty sections', () => {
        const groups = groupRoutes(DATA);
        expect(filterGroups(groups, '  ')).toHaveLength(2);
        expect(filterGroups(groups, 'gallery width')[0].routes.map((r) => r.method)).toEqual(['POST']);
        expect(filterGroups(groups, 'export').map((g) => g.name)).toEqual(['Database']);
        expect(filterGroups(groups, 'nothing')).toEqual([]);
    });
});
