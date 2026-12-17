# aiyu brand mark: "Cursor a"

**Idea:** the `a` is the prompt; the block is the cursor waiting for what comes next.

## Files

| File | Use |
|---|---|
| `aiyu-icon.svg` | Main mark on red rounded tile: favicon, app icon |
| `aiyu-avatar.svg`, `png/aiyu-github-avatar-460.png` / `-1024.png` | GitHub / social avatar (square, safe for circle crop) |
| `aiyu-mark.svg`, `png/aiyu-mark-1024.png` | Mark alone, crimson on transparent (light backgrounds) |
| `aiyu-favicon.svg` | Small-size cut for browser tabs: bigger, heavier, white cursor (the black cursor disappears at 16 px) |
| `web/` | `favicon.ico` (16/32/48), `favicon.svg`, 180 (Apple touch), 192, 512 PNG |

## Colour

| Role | HEX | RGB |
|---|---|---|
| Aiyu crimson (tile, bare mark) | `#C8102E` | 200 16 46 |
| Ink (cursor) | `#0B0F14` | 11 15 20 |
| Paper (letter on red) | `#FFFFFF` | 255 255 255 |

Crimson is the brand colour. On the tile the `a` is white and the cursor is ink.

## Variations

`variation/` holds the same files in seven reds (`overview.png` compares them). `3-crimson` is the base.

## On the website

The static favicon is crimson and the site's active theme shows it in light and dark. When a page has its own
theme (per-page themes), the browser tab icon is redrawn in that theme's accent colour, using the small-size cut
(`src/lib/themeFavicon.js`). Crawlers only ever see the static files.

## Rules

- Clear space: one cursor-block width (40 units of 256) on every side.
- Minimum size: the main icon down to 48 px; below that use `aiyu-favicon.svg`.
- Never: recolour the `a` anything but white (on red) or red (on light), separate the cursor from the `a`, add shadows or gradients, or stretch.
- On photos, use the tile version, not the bare mark.

## Construction

256-unit grid. Stroke 28. Bowl outer radius 58, inner 30.
Cursor 40 × 60, sits on the baseline. Letters are drawn paths (no font, no licence needed).
