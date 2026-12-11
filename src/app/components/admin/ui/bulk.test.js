import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('next/navigation', () => ({ usePathname: () => '/admin/projects' }));

import { AdminFeedbackProvider } from '../feedback/AdminFeedbackProvider';
import { BulkBar, RowCheck, runBulk, useSelection } from './bulk';

function List({ ids, setHidden, onDone }) {
    const selection = useSelection(ids);
    return (
        <AdminFeedbackProvider>
            <BulkBar selection={selection} noun="project" setHidden={setHidden} onDone={onDone} />
            {ids.map((id) => <RowCheck key={id} selection={selection} id={id} label={id} />)}
        </AdminFeedbackProvider>
    );
}

describe('bulk actions', () => {
    it('counts rejected calls and non-2xx responses as failed', async () => {
        const result = await runBulk(['a', 'b', 'c'], async (id) => {
            if (id === 'b') throw new Error('x');
            return { ok: id === 'a' };
        });
        expect(result).toEqual({ done: ['a'], failed: ['b', 'c'] });
    });

    it('selects all visible rows and only acts on them', async () => {
        const setHidden = vi.fn(async () => ({ ok: true }));
        const onDone = vi.fn();
        const { rerender } = render(<List ids={['a', 'b', 'c']} setHidden={setHidden} onDone={onDone} />);
        fireEvent.click(screen.getByLabelText('Select all 3 projects'));
        expect(screen.getByText('3 of 3 selected')).toBeTruthy();

        // A filter now hides "c": it stays out of the action.
        rerender(<List ids={['a', 'b']} setHidden={setHidden} onDone={onDone} />);
        expect(screen.getByText('2 of 2 selected')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: /Hide/ }));
        await waitFor(() => expect(onDone).toHaveBeenCalled());
        expect(setHidden.mock.calls).toEqual([['a', true], ['b', true]]);
        expect(screen.getByText('Select all (2)')).toBeTruthy();
    });

    it('marks select-all as mixed when some rows are picked', () => {
        render(<List ids={['a', 'b']} />);
        fireEvent.click(screen.getByLabelText('Select a'));
        expect(screen.getByLabelText('Select all 2 projects').indeterminate).toBe(true);
    });
});
