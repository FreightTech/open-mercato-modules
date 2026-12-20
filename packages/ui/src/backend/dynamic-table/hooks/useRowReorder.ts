import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RowMoveHandleProps } from '../components/RowHeaderCell';

/**
 * 0.14.58 (GEPARD-1129, sheet mode) — moving rows (`uiConfig.onRowMove`). Since 0.14.60 (owner 20.12) the row is picked
 * up on its checkbox cell, not a ⋮⋮ button: a press there that moves more than `DRAG_THRESHOLD_PX` is a drag (and the
 * click that ends it is swallowed, so the checkbox does not tick); a press that does not move is the plain click that
 * ticks it. On the keyboard: Alt+↑ / Alt+↓ on the checkbox.
 *
 * The table never reorders anything itself: it reports `(fromIndex, toIndex)` — positions in the host's `data` —
 * and the host passes the reordered data back. `toIndex` is where the row ends up once moved, i.e. it already
 * accounts for the row being lifted out first (the same contract as the header's column reorder).
 *
 * The drag is pointer events on the handle plus a hit-test of the row under the pointer (`tr[data-row]` inside the
 * grid), so it needs no row geometry of its own and works with the row virtualiser as it is.
 */

/** How far the pointer moves on the checkbox cell before a press becomes a drag. */
export const DRAG_THRESHOLD_PX = 4;

/** The live drag: the row being moved and the slot (0..rowCount) it would be inserted at. */
export interface RowDrag {
  from: number;
  slot: number;
}

/** Slot → the index the row occupies once moved; null when the drop changes nothing. */
export function rowMoveTarget(from: number, slot: number): number | null {
  const to = slot > from ? slot - 1 : slot;
  return to === from ? null : to;
}

/** Which edge of row `row` shows the drop line for `drag`, if any. The line after the last row sits on its bottom. */
export function dropEdgeFor(drag: RowDrag | null, row: number, rowCount: number): 'top' | 'bottom' | undefined {
  if (!drag || rowMoveTarget(drag.from, drag.slot) === null) return undefined;
  if (drag.slot === row) return 'top';
  if (drag.slot === rowCount && row === rowCount - 1) return 'bottom';
  return undefined;
}

export interface UseRowReorderOptions {
  onRowMove?: (fromIndex: number, toIndex: number) => void;
  /** Rows of the host's data (draft rows the table appends are not targets). */
  rowCount: number;
  /** Off while rows are grouped: a data index there is not a visual position. */
  enabled: boolean;
  /** The grid's scroller — row hit-tests stay inside it. */
  gridRef: React.RefObject<HTMLElement | null>;
  label: string;
}

export function useRowReorder({ onRowMove, rowCount, enabled, gridRef, label }: UseRowReorderOptions): {
  drag: RowDrag | null;
  moveHandle: RowMoveHandleProps | undefined;
} {
  const [drag, setDrag] = useState<RowDrag | null>(null);
  const dragRef = useRef<RowDrag | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  // Latest values for the window listeners, which live for the length of one drag.
  const latest = useRef({ onRowMove, rowCount });
  latest.current = { onRowMove, rowCount };

  useEffect(() => () => cleanupRef.current?.(), []);

  const focusHandle = useCallback(
    (row: number) => {
      // The moved row re-renders at its new index; keep the keyboard on it so ↑ / ↓ can be pressed again.
      requestAnimationFrame(() => {
        gridRef.current?.querySelector<HTMLElement>(`tr[data-row="${row}"] .hot-row-select`)?.focus();
      });
    },
    [gridRef],
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>, row: number) => {
      if (e.button !== 0 || row >= latest.current.rowCount) return;
      // No preventDefault: a press that never moves is the click that ticks the checkbox.
      e.stopPropagation();
      cleanupRef.current?.();
      const origin = { x: e.clientX, y: e.clientY };
      let started = false;

      const move = (ev: PointerEvent) => {
        if (!started) {
          if (Math.hypot(ev.clientX - origin.x, ev.clientY - origin.y) <= DRAG_THRESHOLD_PX) return;
          started = true;
          const start: RowDrag = { from: row, slot: row };
          dragRef.current = start;
          setDrag(start);
          // The drag owns the pointer from here: no text selection, no ticked checkbox at the end (below).
          window.getSelection?.()?.removeAllRanges();
        }
        ev.preventDefault();
        const grid = gridRef.current;
        const hit = document.elementFromPoint(ev.clientX, ev.clientY);
        const tr = hit instanceof Element ? hit.closest<HTMLElement>('tr[data-row]') : null;
        if (!grid || !tr || !grid.contains(tr)) return;
        const over = Number(tr.dataset.row);
        const count = latest.current.rowCount;
        if (!Number.isInteger(over) || over < 0 || over >= count) return;
        const rect = tr.getBoundingClientRect();
        const slot = ev.clientY < rect.top + rect.height / 2 ? over : over + 1;
        const current = dragRef.current;
        if (!current || current.slot === slot) return;
        const next = { from: current.from, slot };
        dragRef.current = next;
        setDrag(next);
      };
      const finish = (commit: boolean) => {
        const done = dragRef.current;
        const wasDrag = started;
        cleanup();
        // The click the browser sends after a drag that ends on the checkbox would tick it: swallow that one click.
        if (wasDrag) {
          const swallow = (ev: MouseEvent) => {
            ev.preventDefault();
            ev.stopPropagation();
          };
          window.addEventListener('click', swallow, { capture: true, once: true });
          setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
        }
        if (!commit || !done) return;
        const to = rowMoveTarget(done.from, done.slot);
        if (to !== null) latest.current.onRowMove?.(done.from, to);
      };
      const up = () => finish(true);
      const cancel = () => finish(false);
      const key = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape' && started) {
          ev.preventDefault();
          cancel();
        }
      };
      const cleanup = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', cancel);
        window.removeEventListener('keydown', key, true);
        cleanupRef.current = null;
        dragRef.current = null;
        setDrag(null);
      };
      window.addEventListener('pointermove', move, { passive: false });
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', cancel);
      window.addEventListener('keydown', key, true);
      cleanupRef.current = cleanup;
    },
    [gridRef],
  );

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLElement>, row: number) => {
      if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || !e.altKey) return;
      // Alt+↑ / Alt+↓ on the row's checkbox move the row (the grid's own Alt+arrows never reach a focused checkbox).
      e.preventDefault();
      e.stopPropagation();
      const to = e.key === 'ArrowUp' ? row - 1 : row + 1;
      if (to < 0 || to >= latest.current.rowCount) return;
      latest.current.onRowMove?.(row, to);
      focusHandle(to);
    },
    [focusHandle],
  );

  // Keyed on whether there IS a callback, not on its identity: a host passing an inline arrow must not re-render
  // every row on each of its own renders (the rows are memoised on this object).
  const canMove = enabled && typeof onRowMove === 'function';
  const moveHandle = useMemo<RowMoveHandleProps | undefined>(
    () => (canMove ? { label, onPointerDown, onKeyDown } : undefined),
    [canMove, label, onPointerDown, onKeyDown],
  );

  return { drag: enabled ? drag : null, moveHandle };
}
