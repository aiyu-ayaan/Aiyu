// Pure geometry for the section rail wires and the 3D flythrough. No DOM, so it is unit tested.

// Camera of the flythrough: a 45° vertical field of view pitched 30° down at
// the ground, so the ground plane leans back 60° from the screen. Slabs that
// face the camera tilt up 55° off the ground, as in the reference.
export const CAMERA = { fov: 45, pitch: 30, tilt: 55 };
// Blueprint scale: page pixels per metre for the ruler labels.
export const PX_PER_METRE = 1000;

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** CSS `perspective` length (px) that gives a vertical field of view of `fov` degrees on a viewport `height` px tall. */
export const perspectiveFor = (height, fov = CAMERA.fov) => height / 2 / Math.tan((fov * Math.PI) / 360);

/** Ground-plane lean in degrees: a camera looking straight at the screen sees it at 0, straight down at the floor at 90. */
export const groundLean = (pitch = CAMERA.pitch) => 90 - pitch;

/**
 * Index of the active section: the last one whose top has crossed `line`
 * (a y in viewport px). Before the first crossing there is none: -1.
 */
export function activeIndex(tops, line) {
    for (let i = tops.length - 1; i >= 0; i--) if (tops[i] <= line + 1) return i;
    return -1;
}

/**
 * SVG path of a wire from the rail dot `a` to an anchor `b`: a cubic that
 * leaves the dot level and arrives level, so a fan of wires peels off the
 * rail and settles into each card like the reference's cable drawing.
 */
export function wirePath(a, b) {
    const dx = Math.max(40, Math.abs(b.x - a.x) * 0.5);
    const r = (n) => Math.round(n * 10) / 10;
    return `M${r(a.x)} ${r(a.y)}C${r(a.x + dx)} ${r(a.y)} ${r(b.x - dx)} ${r(b.y)} ${r(b.x)} ${r(b.y)}`;
}

/** Ruler label for a length in page px: `1.2 m`. */
export const metres = (px) => `${(px / PX_PER_METRE).toFixed(1)} m`;

/**
 * Lay the slabs out down the ribbon: each gets a `y` (top) and `h`, with
 * `gap` between them. Returns the slabs and the ribbon's total length.
 */
export function layoutSlabs(heights, gap) {
    let y = 0;
    const slabs = heights.map((h) => {
        const slab = { y, h };
        y += h + gap;
        return slab;
    });
    return { slabs, length: Math.max(0, y - gap) };
}

/** Index of the slab whose span holds the camera's focus `y` (nearest one past the ends). */
export function slabAt(slabs, y) {
    if (!slabs.length) return -1;
    let best = 0;
    for (let i = 0; i < slabs.length; i++) if (slabs[i].y <= y) best = i;
    return best;
}

/** One frame of an exponential follow: `current` moves toward `target` at `rate` per second, independent of frame time. */
export const follow = (current, target, rate, dt) => target + (current - target) * Math.exp(-rate * dt);
