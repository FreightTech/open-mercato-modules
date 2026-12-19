import React, { memo } from 'react';
import { useRowHeaderWidth } from '../hooks/index';

export interface RowHeaderCellProps {
  row: number;
  isNewRow: boolean;
  isInRowRange: boolean;
  rowRangeEdges: { top?: boolean; bottom?: boolean };
  onCancel: () => void;
  onDoubleClick: (e: React.MouseEvent) => void;
  /** v2: show a selection checkbox instead of the row number (bulk/grouped actions). */
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
  /** Accessible name of the selection checkbox — translated by the row, once. */
  selectLabel?: string;
  /**
   * 0.14.58 (sheet mode, `uiConfig.onRowMove`) — the ⋮⋮ handle that moves this row: drag it, or focus it and press
   * ↑ / ↓. Omitted: no handle.
   */
  moveHandle?: RowMoveHandleProps;
}

/** The row's ⋮⋮ handle (`uiConfig.onRowMove`). Handlers take the row index so one stable pair serves every row. */
export interface RowMoveHandleProps {
  label: string;
  onPointerDown: (e: React.PointerEvent<HTMLElement>, row: number) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLElement>, row: number) => void;
}

const RowHeaderCell: React.FC<RowHeaderCellProps> = memo(
  ({ row, isNewRow, isInRowRange, rowRangeEdges, onCancel, onDoubleClick, selectable, selected, onToggleSelect, selectLabel = 'Select row', moveHandle }) => {
    const rowHeaderWidth = useRowHeaderWidth();
    const handle = moveHandle && !isNewRow ? (
      <button
        type="button"
        className="hot-row-move"
        aria-label={moveHandle.label}
        title={moveHandle.label}
        onPointerDown={(e) => moveHandle.onPointerDown(e, row)}
        // The grid starts a cell / row-range selection on mousedown; a press on the handle is a move, never that.
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => moveHandle.onKeyDown(e, row)}
      >
        ⋮⋮
      </button>
    ) : null;
    return (
      <td
        className="hot-row-header"
        data-row={row}
        data-row-header="true"
        data-in-row-range={isInRowRange}
        data-row-range-top={rowRangeEdges.top}
        data-row-range-bottom={rowRangeEdges.bottom}
        onDoubleClick={onDoubleClick}
        // v2 checkbox mode: clicking the header cell must NOT start a grid
        // row-range selection — only the checkbox toggles selection. Swallow
        // mousedown so it never reaches the container's selection handler.
        onMouseDown={selectable || handle ? (e) => e.stopPropagation() : undefined}
        data-row-move={handle ? 'true' : undefined}
        style={{
          width: rowHeaderWidth,
          flexBasis: rowHeaderWidth,
          flexShrink: 0,
          flexGrow: 0,
          position: 'sticky',
          left: 0,
          zIndex: 3,
        }}
      >
        {isNewRow ? (
          <button
            className="hot-row-cancel-btn-header"
            onClick={(e) => {
              e.stopPropagation();
              onCancel();
            }}
            title="Cancel"
          >
            ✕
          </button>
        ) : selectable ? (
          <>
            <input
              type="checkbox"
              className="hot-row-select"
              checked={!!selected}
              onChange={() => onToggleSelect?.()}
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              aria-label={selectLabel}
            />
            {handle}
          </>
        ) : handle ? (
          handle
        ) : (
          row + 1
        )}
      </td>
    );
  }
);

RowHeaderCell.displayName = 'RowHeaderCell';

export default RowHeaderCell;
