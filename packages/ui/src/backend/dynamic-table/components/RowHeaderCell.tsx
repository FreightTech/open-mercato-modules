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
  /** 0.14.71 — the title of a new row's ✕ (the host's dictionary, via VirtualRow). */
  cancelLabel?: string;
  /**
   * 0.14.58 (sheet mode, `uiConfig.onRowMove`) — moving this row. Since 0.14.60 (GEPARD-1129, owner 20.12: "drag and
   * drop powinien być na checkboxie") there is no ⋮⋮ button: pressing the checkbox cell and moving the pointer more
   * than 4 px drags the row (a plain click still ticks the checkbox); Alt+↑ / Alt+↓ on the checkbox moves it by one.
   * Omitted: the row cannot be moved.
   */
  moveHandle?: RowMoveHandleProps;
}

/** The row's move handlers (`uiConfig.onRowMove`). Handlers take the row index so one stable pair serves every row. */
export interface RowMoveHandleProps {
  label: string;
  onPointerDown: (e: React.PointerEvent<HTMLElement>, row: number) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLElement>, row: number) => void;
}

const RowHeaderCell: React.FC<RowHeaderCellProps> = memo(
  ({ row, isNewRow, isInRowRange, rowRangeEdges, onCancel, onDoubleClick, selectable, selected, onToggleSelect, selectLabel = 'Select row', cancelLabel = 'Cancel', moveHandle }) => {
    const rowHeaderWidth = useRowHeaderWidth();
    const movable = !!moveHandle && !isNewRow;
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
        onMouseDown={selectable || movable ? (e) => e.stopPropagation() : undefined}
        // The whole cell, checkbox included, is where a row is picked up; the hook starts the drag only past 4 px.
        onPointerDown={movable ? (e) => moveHandle!.onPointerDown(e, row) : undefined}
        data-row-move={movable ? 'true' : undefined}
        // 0.14.62 (GEPARD-1129 B20, p38 21.12): no `title` on the cell — the browser's tooltip opened under the pointer,
        // over the checkbox and the first cell of the row below. The grip on hover and the grab cursor say it moves;
        // the label stays for assistive tech, on the checkbox (or the row number).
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
            title={cancelLabel}
          >
            ✕
          </button>
        ) : selectable ? (
          <input
            type="checkbox"
            className="hot-row-select"
            checked={!!selected}
            onChange={() => onToggleSelect?.()}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onKeyDown={movable ? (e) => moveHandle!.onKeyDown(e, row) : undefined}
            aria-label={selectLabel}
            aria-description={movable ? moveHandle!.label : undefined}
            aria-keyshortcuts={movable ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
          />
        ) : movable ? (
          <span className="hot-row-number" aria-description={moveHandle!.label}>{row + 1}</span>
        ) : (
          row + 1
        )}
      </td>
    );
  }
);

RowHeaderCell.displayName = 'RowHeaderCell';

export default RowHeaderCell;
