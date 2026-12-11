import { describe, it, expect } from 'vitest';
import { activeIndex, wirePath, perspectiveFor, groundLean, metres, layoutSlabs, slabAt, follow } from './flythroughMath';

describe('flythroughMath', () => {
    it('picks the last section whose top crossed the line', () => {
        expect(activeIndex([100, 600, 1200], 300)).toBe(0);
        expect(activeIndex([-900, -100, 400], 300)).toBe(1);
        expect(activeIndex([500, 900], 300)).toBe(-1);
        expect(activeIndex([], 300)).toBe(-1);
    });

    it('draws a level-in, level-out cubic between the points', () => {
        expect(wirePath({ x: 10, y: 20 }, { x: 410, y: 220 })).toBe('M10 20C210 20 210 220 410 220');
        // Short hops keep a minimum curl so the wire still reads as a cable.
        expect(wirePath({ x: 0, y: 0 }, { x: 20, y: 50 })).toBe('M0 0C40 0 -20 50 20 50');
    });

    it('turns a field of view into a CSS perspective', () => {
        expect(perspectiveFor(900, 90)).toBeCloseTo(450);
        expect(perspectiveFor(900, 45)).toBeCloseTo(1086.4, 1);
        expect(groundLean(30)).toBe(60);
    });

    it('labels lengths in metres', () => {
        expect(metres(1200)).toBe('1.2 m');
        expect(metres(640)).toBe('0.6 m');
    });

    it('lays slabs out and finds the one under the camera', () => {
        const { slabs, length } = layoutSlabs([400, 300, 500], 100);
        expect(slabs.map((s) => s.y)).toEqual([0, 500, 900]);
        expect(length).toBe(1400);
        expect(slabAt(slabs, -50)).toBe(0);
        expect(slabAt(slabs, 520)).toBe(1);
        expect(slabAt(slabs, 5000)).toBe(2);
        expect(slabAt([], 0)).toBe(-1);
    });

    it('follows a target independent of frame rate', () => {
        const once = follow(0, 100, 5, 0.032);
        const twice = follow(follow(0, 100, 5, 0.016), 100, 5, 0.016);
        expect(once).toBeCloseTo(twice);
        expect(follow(0, 100, 5, 10)).toBeCloseTo(100);
    });
});
