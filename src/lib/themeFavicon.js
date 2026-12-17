// The browser-tab icon follows the theme. The static crimson favicon in the page head is what crawlers use
// and what the site's active theme shows, in light and dark. A page with its own theme (per-page themes) gets
// the same Cursor-a mark drawn in the browser in that theme's accent colour. Only the live <link> hrefs
// change, never the served HTML, so search engines always see the static files.

const INK = '#0B0F14';
const PAPER = '#FFFFFF';
const BRAND = '#C8102E';
// The heavier small-size cut (design-system/brand/aiyu-favicon.svg): bigger bowl, thicker stem, one-colour cursor.
const BOWL = 'M94 62a66 66 0 1 0 0 132a66 66 0 1 0 0-132zm0 34a32 32 0 1 1 0 64a32 32 0 1 1 0-64z';
const STEM = 'M126 62h34v132h-34z';
const CURSOR = 'M182 126h44v68h-44z';

/** Relative luminance of a #rgb / #rrggbb colour, or null for any other format. */
export function luminance(hex) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The Cursor-a mark on a `tile` tile, in whichever of paper/ink reads better on it. */
export function faviconSvg(tile) {
  const l = luminance(tile);
  const fill = l === null ? BRAND : tile;
  // White text has more contrast than ink below a luminance of about 0.18.
  const light = (l ?? luminance(BRAND)) < 0.18;
  const ink = light ? PAPER : INK;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect width="256" height="256" rx="56" fill="${fill}"/><g fill="${ink}"><path fill-rule="evenodd" d="${BOWL}"/><path d="${STEM}"/><path d="${CURSOR}"/></g></svg>`;
}

/**
 * Point the head's icon links at a mark drawn on `tile`, or back to their static files when `tile` is null.
 * A custom favicon uploaded in the admin (/api/favicon) is left alone.
 */
export function applyThemeFavicon(tile) {
  if (typeof document === 'undefined') return;
  const links = [...document.querySelectorAll('link[rel~="icon"]')];
  if (links.some((link) => (link.dataset.staticHref ?? link.getAttribute('href') ?? '').includes('/api/favicon'))) return;
  const href = tile ? `data:image/svg+xml,${encodeURIComponent(faviconSvg(tile))}` : null;
  for (const link of links) {
    if (link.dataset.staticHref === undefined) {
      link.dataset.staticHref = link.getAttribute('href') ?? '';
      link.dataset.staticType = link.getAttribute('type') ?? '';
    }
    link.setAttribute('href', href ?? link.dataset.staticHref);
    const type = href ? 'image/svg+xml' : link.dataset.staticType;
    if (type) link.setAttribute('type', type);
    else link.removeAttribute('type');
  }
}
