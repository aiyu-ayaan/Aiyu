/**
 * Header brand: the Cursor-a mark (design-system/brand/aiyu-favicon.svg) in the theme's accent. On hover or
 * keyboard focus of the parent link the mark springs up and glows, the cursor steps right and blinks, and the
 * name pops in letter by letter (styles in globals.css, "Header brand").
 * The name stays in the DOM, so screen readers and crawlers read it whether or not it is shown.
 */
export default function BrandLogo({ name }) {
    return (
        <span className="brand-logo flex items-center gap-2.5">
            <svg viewBox="0 0 256 256" aria-hidden="true" className="h-7 w-7 shrink-0">
                <rect width="256" height="256" rx="56" fill="var(--accent-cyan)" />
                <g fill="var(--bg-primary)">
                    <path fillRule="evenodd" d="M94 62a66 66 0 1 0 0 132a66 66 0 1 0 0-132zm0 34a32 32 0 1 1 0 64a32 32 0 1 1 0-64z" />
                    <path d="M126 62h34v132h-34z" />
                    <path className="brand-logo-cursor" d="M182 126h44v68h-44z" />
                </g>
            </svg>
            <span className="brand-logo-reveal grid">
                <span className="brand-logo-name min-w-0 overflow-hidden whitespace-pre">
                    {[...name].map((char, i) => (
                        <span key={i} className="brand-logo-char" style={{ '--i': i }}>{char}</span>
                    ))}
                </span>
            </span>
        </span>
    );
}
