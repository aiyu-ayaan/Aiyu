import { describe, it, expect, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/admin/gallery' }));

import { pinnedFirst, withNewImage } from './GalleryManager';

const ids = (list) => list.map((i) => i._id);

describe('gallery order', () => {
    const list = [
        { _id: 'p1', isPinned: true },
        { _id: 'p2', isPinned: true },
        { _id: 'a' },
        { _id: 'b' },
    ];

    it('puts a new upload right after the pinned photos', () => {
        expect(ids(withNewImage(list, { _id: 'new' }))).toEqual(['p1', 'p2', 'new', 'a', 'b']);
        expect(ids(withNewImage([], { _id: 'new' }))).toEqual(['new']);
    });

    it('keeps pinned photos first after a move, as the server sorts', () => {
        expect(ids(pinnedFirst([{ _id: 'a' }, ...list.slice(0, 2), { _id: 'b' }]))).toEqual(['p1', 'p2', 'a', 'b']);
    });
});
