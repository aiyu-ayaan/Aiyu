"use client";
/*
 * Bulk selection for admin lists: a selection hook, a row checkbox and the bar that acts on the selection.
 *
 *   const selection = useSelection(visible.map((p) => p._id));   // only what the filters show
 *   <BulkBar selection={selection} noun="project"
 *       remove={(id) => fetch(`/api/projects/${id}`, { method: "DELETE" })}
 *       setHidden={(id, hidden) => putJson(`/api/projects/${id}`, { isHidden: hidden })}
 *       onDone={reload} />
 *   <RowCheck selection={selection} id={p._id} label={p.name} />
 *
 * `remove` and `setHidden` get one id and return a fetch Response (or throw). Leave `setHidden` out where items
 * cannot be hidden. The bar confirms deletes, runs the calls one after another, reports what failed and calls
 * `onDone` so the page reloads its list.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { FaEye, FaEyeSlash, FaSpinner, FaTrash, FaXmark } from "react-icons/fa6";
import { useAdminFeedback } from "../feedback/AdminFeedbackProvider";

/** The picked ids among `ids` (the visible ones): anything a filter hides is never acted on. */
export function useSelection(ids) {
    const [picked, setPicked] = useState(() => new Set());
    const key = ids.join("\u0000");
    return useMemo(() => {
        const selected = ids.filter((id) => picked.has(id));
        const all = ids.length > 0 && selected.length === ids.length;
        return {
            selected,
            count: selected.length,
            total: ids.length,
            all,
            some: selected.length > 0 && !all,
            has: (id) => picked.has(id),
            toggle: (id) =>
                setPicked((prev) => {
                    const next = new Set(prev);
                    if (!next.delete(id)) next.add(id);
                    return next;
                }),
            toggleAll: () => setPicked(all ? new Set() : new Set(ids)),
            clear: () => setPicked(new Set()),
        };
        // `ids` is a fresh array every render; `key` stands for its contents.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [picked, key]);
}

/** JSON PUT, for `setHidden` and similar. */
export const putJson = (url, body) =>
    fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Runs `action` on each id in turn; a rejected call or a non-2xx Response counts as failed. */
export async function runBulk(ids, action) {
    const done = [];
    const failed = [];
    for (const id of ids) {
        try {
            const res = await action(id);
            (res && res.ok === false ? failed : done).push(id);
        } catch {
            failed.push(id);
        }
    }
    return { done, failed };
}

function Checkbox({ checked, indeterminate = false, onChange, label, disabled }) {
    const ref = useRef(null);
    useEffect(() => {
        if (ref.current) ref.current.indeterminate = indeterminate;
    }, [indeterminate]);
    return (
        <label className="adm-bulk-check" title={label}>
            <input ref={ref} type="checkbox" className="adm-check" checked={checked} onChange={onChange} disabled={disabled} aria-label={label} />
        </label>
    );
}

export function RowCheck({ selection, id, label, disabled }) {
    return <Checkbox checked={selection.has(id)} onChange={() => selection.toggle(id)} label={`Select ${label || "item"}`} disabled={disabled} />;
}

const plural = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;

export function BulkBar({ selection, noun = "item", remove, setHidden, hideLabel = "Hide", showLabel = "Show", onDone, className }) {
    const { confirm, toast } = useAdminFeedback();
    const [busy, setBusy] = useState(null);
    const { count, total } = selection;

    const run = async (kind, action, verb) => {
        const ids = selection.selected;
        setBusy(kind);
        const { done, failed } = await runBulk(ids, action);
        setBusy(null);
        selection.clear();
        if (failed.length === 0) toast.success(`${verb}: ${plural(done.length, noun)}`);
        else toast.error(`${verb}: ${done.length} of ${ids.length}. ${plural(failed.length, noun)} failed.`);
        await onDone?.();
    };

    const onDelete = async () => {
        const ok = await confirm({
            title: `Delete ${plural(count, noun)}?`,
            message: "This cannot be undone.",
            confirmText: "Delete",
            danger: true,
        });
        if (ok) await run("delete", remove, "Deleted");
    };

    if (total === 0) return null;
    const icon = (kind, Icon) => (busy === kind ? <FaSpinner className="animate-spin" aria-hidden="true" /> : <Icon aria-hidden="true" />);
    return (
        <div className={`adm-bulk${count > 0 ? " adm-bulk-active" : ""}${className ? ` ${className}` : ""}`} role="toolbar" aria-label={`Bulk actions for ${noun}s`}>
            <Checkbox
                checked={selection.all}
                indeterminate={selection.some}
                onChange={selection.toggleAll}
                label={selection.all ? "Deselect all" : `Select all ${plural(total, noun)}`}
                disabled={!!busy}
            />
            <span className="adm-bulk-count" aria-live="polite">
                {count > 0 ? `${count} of ${total} selected` : `Select all (${total})`}
            </span>
            {count > 0 && (
                <div className="adm-bulk-actions">
                    {setHidden && (
                        <>
                            <button type="button" className="adm-btn" disabled={!!busy} onClick={() => run("show", (id) => setHidden(id, false), showLabel)}>
                                {icon("show", FaEye)} {showLabel}
                            </button>
                            <button type="button" className="adm-btn" disabled={!!busy} onClick={() => run("hide", (id) => setHidden(id, true), hideLabel)}>
                                {icon("hide", FaEyeSlash)} {hideLabel}
                            </button>
                        </>
                    )}
                    {remove && (
                        <button type="button" className="adm-btn adm-btn-danger" disabled={!!busy} onClick={onDelete}>
                            {icon("delete", FaTrash)} Delete
                        </button>
                    )}
                    <button type="button" className="adm-icon-btn min-h-11 min-w-11" disabled={!!busy} onClick={selection.clear} aria-label="Clear selection" title="Clear selection">
                        <FaXmark aria-hidden="true" />
                    </button>
                </div>
            )}
        </div>
    );
}

/** The switch that shows or hides one item on the site; `hidden` is its current state. */
export function HiddenSwitch({ hidden, onChange, label, disabled }) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={!hidden}
            aria-label={`Show ${label} on the site`}
            title={hidden ? "Hidden from the site. Click to show." : "Visible on the site. Click to hide."}
            className="adm-switch"
            disabled={disabled}
            onClick={() => onChange(!hidden)}
        />
    );
}
