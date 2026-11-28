import { describe, it, expect, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/admin/mcp' }));
vi.mock('next/link', () => ({ default: ({ href, children, ...props }) => <a href={href} {...props}>{children}</a> }));
import { render } from '@testing-library/react';

import AdminMcpPage from './page';

describe('AdminMcpPage', () => {
    it('shows how to connect a client to this site and where its token comes from', () => {
        const { container } = render(<AdminMcpPage />);

        const url = `${window.location.origin}/api/mcp`;
        const blocks = Array.from(container.querySelectorAll('[data-code-lang]')).map((b) => b.textContent);
        expect(blocks).toHaveLength(3);
        blocks.forEach((text) => expect(text).toContain(url));
        expect(blocks[0]).toContain('claude mcp add');
        expect(blocks[1]).toContain('agy mcp add');
        expect(container.querySelector('a[href="/admin/tokens"]')).toBeTruthy();
        expect(container.querySelector('table')).toBeNull();
    });
});
