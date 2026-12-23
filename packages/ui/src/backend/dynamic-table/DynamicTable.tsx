// DynamicTable.tsx


'use client';

import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
  useCallback,
  useContext,
} from 'react';
import { flushSync } from 'react-dom';
import { useVirtualizer, measureElement as measureVirtualElement } from '@tanstack/react-virtual';
import { CONTENT_MAX_HEIGHT, DynamicTableSizingContext, type DynamicTableHeight } from './sizing';
import { DynamicTableDefaultsContext } from './defaults';

import { createCellStore, CellStore } from './store/index';
import {
  CellStoreContext,
  useStickyOffsets,
  ROW_HEADER_WIDTH,
  RowHeaderWidthContext,
  useKeyboardNavigation,
  useCopyHandler,
  useRowActionShortcuts,
  columnMountsEditor,
} from './hooks/index';
import {
  createCellHandlers,
  createRowHandlers,
  createDragHandlers,
  createMouseHandlers,
  createColumnHeaderHandlers,
  createRowHeaderHandlers,
  createContextMenuHandlers,
  createResizeHandlers,
  DragState,
} from './handlers/index';
import { createPerspectiveHandlers, resolvePerspectiveState } from './handlers/perspectiveHandlers';
import { TableDateFormatContext } from './hooks/useTableDateFormat';
import { useColumnWidthPersistence } from './hooks/useColumnWidthPersistence';
import { useColumnVirtualizer } from './hooks/useColumnVirtualizer';
import { getPinnedColumnIndices } from './utils/columnWindow';
import { computeColumnFill } from './utils/columnFill';
import { columnOpensOnClick } from './utils/pickerColumn';
import { isCellReadOnly, isColumnReadOnly } from './utils/readOnly';
import { useDensityPreference, useRowFitPreference } from './hooks/useDensityPreference';
import { useOwnBaseView } from './hooks/useOwnBaseView';
import { useRowReorder, dropEdgeFor } from './hooks/useRowReorder';
import { ViewChangedButton } from './components/ViewChangedButton';
import { DENSITY_ATTRIBUTE, resolveDensityRowHeight, SHEET_ROW_HEIGHT } from './types/density';
import { DensityControl } from './components/DensityControl';
import { ToolbarOverflow } from './components/ToolbarOverflow';
import { TableDisplayContext, useTableDisplayHost } from './components/TableDisplayContext';
import { TableSettingsMenu } from './components/TableSettingsMenu';
import { dispatch, useEventHandlers } from './events/events';
import {
  ColumnDef,
  ContextMenuState,
  SortState,
  FilterRow,
  TableEvents,
  ColumnSortEvent,
  FilterChangeEvent,
  PaginationProps,
  ContextMenuAction,
  CellMergeActions,
  SavedFilter,
  TableUIConfig,
  LoadFilterSuggestions,
  LoadLookupSources,
  KeyboardShortcutsConfig,
  OnRowAction,
  SelectionBounds,
} from './types/index';
import {
  PerspectiveConfig,
  PerspectiveTemplate,
  SortRule,
  PerspectiveChangeEvent,
  LookupColumnRef,
} from './types/perspective';
import type { TableViewMode } from './types/perspective';
import type { TableBodyRenderContext, ExportAllResult } from './types/index';
import { ViewModeSwitch } from './components/ViewModeSwitch';
import { buildLookupColumnDefs } from './utils/lookupColumns';
import type { LoadRollupSources, RollupColumnRef } from './types/rollup';
import { buildRollupColumnDefs } from './utils/rollupColumns';
import { applyCellWrites } from './handlers/cellWrites';
import type { CellWrite, CellWriteOrigin, CellWriteReport } from './handlers/cellWrites';
import { coerceCellValue } from './utils/coerceCellValue';
import { parseClipboardGrid, selectionToTsv } from './utils/clipboard';
import { cellContextFromDom, type CellCommentContext } from './utils/cellContext';
import { detectFillPattern, generateFill, invertFillMode } from './utils/fillPatterns';
import type { FillMode, FillSeed } from './utils/fillPatterns';
import { buildFillLines, cellsInRect, computeFillPreview } from './utils/fillGeometry';
import { compileConditionalFormats } from './utils/conditionalFormat';
import type { ConditionalFormatRule } from './utils/conditionalFormat';
import { buildFormulaColumnDefs, isFormulaColumnKey } from './utils/formulaColumns';
import { fieldMetaFromColumns } from './formula/check';
import type { FormulaColumnRef } from './formula/types';
import { badgeFitWidth, recordBadgeFit, planBadgeWidths } from './utils/badgeAutoFit';
import { fitContentRange, fitContentWidth, textMeasurer } from './utils/fitContent';
import { mergedValue } from './utils/cellMerge';
import type { GroupRule, GroupFold, AggregationRule, AggregateResult, VisualRow as VisualRowType } from './types/grouping';
import { toggleGroupFold } from './types/grouping';

import { useGrouping, computeAggregates } from './hooks/useGrouping';

// Import components
import PerspectiveTabs from './components/PerspectiveTabs';
import ConfigureViewPanel from './components/ConfigureViewPanel';
import PerspectiveDeleteDialog from './components/PerspectiveDeleteDialog';
import SearchBar from './components/SearchBar';
import ActiveFilterChips from './components/ActiveFilterChips';
import EmptyState from './components/EmptyState';
import LoadErrorState from './components/LoadErrorState';
import TableSkeleton from './components/TableSkeleton';
import StaleDataBar from './components/StaleDataBar';
import ContextMenu from './components/ContextMenu';
import VirtualRow from './components/VirtualRow';
import GroupHeaderRow from './components/GroupHeaderRow';
import GroupSummaryRow from './components/GroupSummaryRow';
import FooterTotalsRow from './components/FooterTotalsRow';
import ColumnHeaders, { withoutQuickFilters } from './components/ColumnHeaders';
import BulkActionsBar from './components/BulkActionsBar';
import ExportMenu from './components/ExportMenu';
import {
  extractExportRows,
  extractExportRowsFromData,
  toCsv,
  toXlsxBlob,
  slugifyFileName,
  downloadBlob,
  type ExtractedTable,
  type ExportFormat,
} from './utils/exportTable';
import Debugger from './components/Debugger';
import FullscreenOverlay from './components/FullscreenOverlay';
import { Maximize2, FunnelX, LayoutGrid, Replace } from 'lucide-react';
import { generateSortRuleId, generatePerspectiveId, BASE_VIEW_PERSPECTIVE_NAME } from './types/perspective';
import { isFilterRuleActive } from './types/filters';
import { useAnnotations, annotationKey, annotationForRow, rowAnnotationKey } from './hooks/useAnnotations';
import { readCommentLink, withoutCommentLink } from './utils/commentLink';
import type { AnnotationComment } from './hooks/useAnnotations';
import CellCommentDialog from './components/CellCommentDialog';
import CellCommentHoverPopup from './components/CellCommentHoverPopup';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../primitives/dialog';
import { Button } from '../../primitives/button';
import { useT, useLocale } from '@open-mercato/shared/lib/i18n/context';
import { flash } from '../FlashMessages';
import TablePagination from './components/TablePagination';

/**
 * Stable empty default for `defaultGrouping`. A fresh `[]` per render would give
 * every effect that depends on it a new identity each commit — and one of those
 * effects RESETS the table's group rules, so an inline default would silently
 * undo the user's own grouping on the next render.
 */
const EMPTY_GROUP_RULES: GroupRule[] = [];

// Built-in action ids for the drag-selection context menu (handled internally
// in DynamicTable, not dispatched to consumer cellActions handlers).
const SELECTION_COPY_ID = '__cellsel_copy';
const SELECTION_MERGE_ID = '__cellsel_merge';
const SELECTION_UNMERGE_ID = '__cellsel_unmerge';
const SELECTION_ANNOTATE_ID = '__cellsel_annotate';

/** Input types that are buttons/toggles, not places a caret can sit. */
const NON_TEXT_INPUT_TYPES = ['checkbox', 'radio', 'button', 'submit', 'range', 'color', 'file'];

/**
 * Is this element a place the user is typing into?
 *
 * Every grid-level keyboard shortcut that shadows a native text-editing key
 * (`Ctrl+Z`, `Ctrl+D`, `Delete`, `Backspace`) has to defer to the search box,
 * a filter input or an open cell editor. One predicate so a new shortcut
 * cannot get the exemption list subtly wrong.
 */
function isTextEntryTarget(el: HTMLElement | null | undefined): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || el.isContentEditable) return true;
  return tag === 'INPUT' && !NON_TEXT_INPUT_TYPES.includes((el as HTMLInputElement).type);
}

if (typeof window !== 'undefined') {
  // @ts-ignore - CSS import handled by bundler
  import('./styles/DynamicTable.css');
  // @ts-ignore - v2 appearance theme layer (scoped under .hot-appearance-v2)
  import('./styles/DynamicTable.v2.css');
}

// ============================================
// PROPS INTERFACE
// ============================================

export interface DynamicTableProps {
  data?: any[];
  columns?: ColumnDef[];
  colHeaders?: boolean;
  /**
   * Legacy switch for the leading checkbox column. On its own it no longer
   * shows anything: the column is the row-selection column, and it renders only
   * when selection is on (see `rowSelection`).
   */
  rowHeaders?: boolean;
  /**
   * Show the leading checkbox column so users can select rows.
   *
   * Off unless a table asks for it (GT, 2026-10-08: selecting rows is not
   * useful on every list, and an empty checkbox on every row is noise).
   * When omitted, selection is on only for a table with `rowHeaders` that also
   * does something with the selection: an `onSelectionChange` listener or
   * `uiConfig.bulkActions`. `onBulkDelete` alone does not turn it on, because
   * the page hook passes it to every table with `delete`.
   *
   * The bar above the grid appears only while rows are selected AND the table
   * defines an action for it (`onBulkDelete` or `uiConfig.bulkActions`).
   */
  rowSelection?: boolean;
  /**
   * `'auto'` (600 px body), `'fill'`, `'100%'`, `'content'` (as tall as its rows, up to `maxHeight`) or a
   * CSS length. A `DynamicTableSizingProvider` around the table overrides it — see `./sizing`.
   */
  height?: DynamicTableHeight;
  /** With `height="content"`: the tallest the rows region grows before it scrolls. Default `CONTENT_MAX_HEIGHT`. */
  maxHeight?: number | string;
  width?: string | number;
  idColumnName?: string;
  /**
   * Column holding a value that is **unique per visual row**, used as the
   * identity key for checkbox selection. Defaults to `idColumnName`. Set this
   * when `idColumnName` is an entity key that repeats across rows (e.g. a
   * transport grid with one row per leg but `idColumnName='unitId'`), otherwise
   * selecting one row also selects its siblings sharing the same id.
   */
  rowKeyColumn?: string;
  tableName?: string;
  /**
   * The LIST request failed (HEDGE-119) — as opposed to "the list is empty".
   * Both reach this component as `data: []`, so without this flag the zero-row
   * region cannot tell them apart and renders `EmptyState` for a 500. Defaults
   * false; every pre-existing host keeps its current behaviour.
   */
  /**
   * REQUIRED, not optional — HEDGE-123.
   *
   * It was `loadError?: boolean` and defaulted to `false`, which quietly meant
   * "every caller that has not thought about this asserts the fetch succeeded".
   * The hook-driven tables were fixed; six components that fetch their own data
   * and render this component directly were simply never visited, and went on
   * reporting a 500 as "no rows" — a contractor with a failed address request
   * looked like a contractor with no addresses.
   *
   * Optionality is what let that happen silently. Required, the compiler names
   * every site that renders a table, so a new one cannot be added without
   * someone deciding what a failed load looks like. Pass `false` for a table
   * whose rows are local and cannot fail.
   */
  loadError: boolean;
  /** Re-runs the failed list request, from the error state's retry button. */
  onRetryLoad?: () => void;
  /**
   * P2 — the rows for the current view / filter set are loading and the
   * previous ones are not shown (`useDynamicTablePage` sets it while
   * `placeholderData` holds another question's answer). With no rows, the body
   * shows loading rows under the headers instead of `EmptyState`; the toolbar,
   * tabs and filters stay. Defaults false.
   */
  rowsLoading?: boolean;
  /**
   * Stable identifier for this table, used to persist per-user column widths in
   * localStorage across reloads. Scoped to the signed-in user (falling back to
   * the active organization). When omitted, manual column resizes are not
   * remembered. Pass the same id you use for `perspectives` so widths track the
   * table, not the page instance.
   */
  tableId?: string;
  /**
   * Row density. `'sm'` = 36px rows, `'md'` = 44px rows. Omitted uses the
   * 32px default (Figma 220:2935 — the tight v2 baseline).
   */
  density?: 'sm' | 'md';
  /** Zebra-stripe alternate rows with the secondary surface (v2 design). */
  striped?: boolean;
  /**
   * The table OFFERS rows that fit their content, as a switch the person flips in the table's ⋯ menu beside density
   * („Long text: One line / Fit to content”; remembered per person and table, like density). Fitting is the default
   * until the person chooses otherwise. Fitted, each row is measured and is as tall as its tallest cell, never shorter
   * than the density's row height, so a long text in a `wrap` column (`ColumnDef.wrap`) is shown whole. Off by default:
   * no switch, every row keeps the one fixed height and every cell stays on one line, exactly as before.
   *
   * What holds with it on: rows are positioned by their measured heights (the virtualiser measures each mounted row
   * and keys the height by the row's id, so a sort or a filter carries a row's height with it); a row whose cell
   * editor is open keeps its height until the edit ends, so typing never moves the rows below; the column header and
   * the footer are separate from the rows and do not change.
   */
  fitRowsToContent?: boolean;
  /** Called with the selected row IDs whenever the v2 checkbox-column selection changes. */
  onSelectionChange?: (selectedIds: string[]) => void;
  /**
   * Batch-delete the given row IDs. On a table with row selection on (see
   * `rowSelection`), selecting rows reveals the grouped-actions bar with a
   * Delete action. It does not turn row selection on by itself.
   */
  onBulkDelete?: (ids: string[]) => void | Promise<void>;
  /**
   * Fetch the entire dataset (all pages, ignoring the active perspective's
   * filters) for a whole-table export. Supplied by `useDynamicTablePage`. When
   * present, the toolbar Export button exports every row across all columns;
   * when absent it falls back to the currently-loaded page.
   */
  /**
   * Fetch the whole dataset for the toolbar export. MAY REJECT — a page that
   * fails mid-pagination must abort the export, never shorten it (HEDGE-123).
   *
   * The union with {@link ExportAllResult} must stay in step with the identical
   * prop in `types/index.ts`. It did not, briefly: `types/index.ts` was widened
   * for HEDGE-123 and this declaration was not, which broke every host that
   * spreads `{...table.props}` into this component. `packages/ui`'s own tsc
   * cannot catch that — the hosts live in other packages — so the workspace
   * typecheck is the gate that matters for this prop.
   */
  onExportAll?: () => Promise<any[] | ExportAllResult>;
  /** G23.38 — every row of the view, all pages (see `types/index.ts`); the toolbar export prefers it. */
  onExportView?: () => Promise<any[] | ExportAllResult>;
  tableRef: React.RefObject<HTMLDivElement | null>;
  /** Message to display when data is empty (e.g., "No addresses") */
  emptyMessage?: string;
  columnActions?: (column: ColumnDef, colIndex: number) => ContextMenuAction[];
  rowActions?: (rowData: any, rowIndex: number) => ContextMenuAction[];
  cellActions?: (rowData: any, col: ColumnDef, rowIndex: number, colIndex: number) => ContextMenuAction[];
  actionsRenderer?: (rowData: any, rowIndex: number) => React.ReactNode;
  pagination?: PaginationProps;
  /**
   * The dataset-wide search term currently narrowing `data` (the `SearchBar`'s
   * query). Read-only, used for ONE thing: find-and-replace's scope label says
   * "…in 100 loaded rows (filtered by "abc")", so a loaded-page match count can
   * never be mistaken for a dataset count. Omitted → the clause is omitted.
   */
  searchQuery?: string;

  // NEW - Perspective management
  /**
   * Array of perspective configurations to display in the perspective tabs/dropdown.
   * Perspectives define saved views with filters, sorting, column visibility, etc.
   * 
   * VIRTUAL PERSPECTIVES:
   * Perspectives with IDs starting with '__' (double underscore) are considered
   * "virtual" or "system" perspectives. They are hidden from the UI tabs (via
   * PerspectiveTabs.tsx filter) but can still be active to provide functionality
   * like URL-based filtering.
   * 
   * Example virtual perspective: `{ id: '__url_filters__', name: 'Filters from URL', ... }`
   */
  savedPerspectives?: PerspectiveConfig[];
  
  /**
   * The ID of the currently active perspective. When controlled by parent component,
   * the table will sync its internal state (filters, sorting, columns) to match
   * the active perspective.
   * 
   * CONTROLLED MODE:
   * When both `savedPerspectives` and `activePerspectiveId` are provided, the table
   * operates in controlled mode. The parent component manages perspective state and
   * the table syncs to match.
   * 
   * CLEARING PERSPECTIVES:
   * Set to `null` to clear the active perspective. The table will update its internal
   * state but will NOT re-apply the perspective if the parent tries to set it again
   * to the same value (prevents infinite loops when user manually clears filters).
   * 
   * VIRTUAL PERSPECTIVES:
   * Virtual perspective IDs (starting with '__') can be used as `activePerspectiveId`
   * to provide hidden functionality without cluttering the UI.
   */
  activePerspectiveId?: string | null;

  /**
   * The view that opens by default FOR THIS USER (workshop A4). Rendered as a
   * star on the tab and used to disable "Set as my default" on the view that
   * already is one. Per-user by contract: `isDefault` is scoped to `userId`
   * upstream, so this never reflects — or changes — anyone else's choice.
   */
  defaultPerspectiveId?: string | null;

  /**
   * Views colleagues have published as SHARED TEMPLATES. Offered for copying —
   * never applied to anyone automatically. A copy lands in the user's own space
   * and records which template and which version it came from.
   */
  sharedTemplates?: PerspectiveTemplate[];

  /**
   * Whether this user may publish a view as a shared template. Comes from the
   * server's own RBAC answer (`perspectives.role_defaults`), so the affordance
   * is absent exactly when the endpoint would refuse it.
   */
  canPublishTemplates?: boolean;

  /** Roles a template can be published to. Empty unless `canPublishTemplates`. */
  publishableRoles?: Array<{ id: string; name: string }>;

  /** Default columns to hide when no perspective is active */
  defaultHiddenColumns?: string[];

  /**
   * How rows are grouped when no perspective is active — the table's DEFAULT
   * VIEW, and the only way a host can open on a grouping without first writing
   * a saved view into the database.
   *
   * It seeds state exactly as `defaultHiddenColumns` does: on mount and on every
   * reset to the base view. A saved perspective replaces it wholesale, so a view
   * saved with no grouping opens with no grouping — the alternative (merging)
   * would make "ungrouped" a thing a user cannot save.
   *
   * Rules naming a column the table does not declare are dropped rather than
   * applied; see `resolvePerspectiveState`.
   */
  defaultGrouping?: GroupRule[];

  /**
   * ⚠ `DynamicTableProps` IS DECLARED TWICE — here and in `types/index.ts`.
   *
   * They have drifted in BOTH directions, which is how FMS's production build
   * broke: this copy carried `defaultGrouping` and not `renderBody`, the other
   * carried `renderBody` and not `defaultGrouping`, and the component and its
   * consumers each resolved a different one. `tsc` reported a prop that is
   * plainly used as not existing.
   *
   * Reconciled rather than merged: collapsing two ~150-member interfaces is a
   * change worth doing on its own, not while unblocking a deploy. Anything
   * added to one MUST be added to the other until then.
   */
  /** An alternative body renderer — the tile grid. Called only while
   *  `viewMode` is not `'table'`. */
  renderBody?: (ctx: TableBodyRenderContext) => React.ReactNode;

  // DEPRECATED - Keep for backward compatibility (converts to perspectives internally)
  savedFilters?: SavedFilter[];
  activeFilterId?: string | null;
  hiddenColumns?: string[];

  // Debug mode - shows floating event log panel
  debug?: boolean;

  // UI visibility configuration
  uiConfig?: TableUIConfig;

  /** When true, automatically selects the first cell when table receives focus with no existing selection */
  autoSelectOnFocus?: boolean;

  /**
   * When true, Tab navigation enters edit mode on the target cell (Excel-like behavior).
   * When false, Tab only selects the cell without entering edit mode.
   * @default true
   */
  autoEditOnTab?: boolean;

  /**
   * Function to load filter suggestions from the server.
   * When provided, the filter popover will fetch suggestions via this function
   * instead of extracting values from currently loaded data.
   * Recommended for large datasets (1000+ rows) to avoid client-side performance issues.
   */
  loadFilterSuggestions?: LoadFilterSuggestions;

  /**
   * Loads the table's FK lookup sources. When provided, the Configure View
   * drawer shows a "Linked columns" section so the user can attach read-only
   * columns pulled from FK-related records to the active perspective.
   */
  loadLookupSources?: LoadLookupSources;

  /**
   * Loads the table's one-to-many rollup sources. When provided, the Configure
   * View drawer shows a "Summarised columns" section so the user can attach
   * read-only aggregates over child records ("sum of this folder's cost lines")
   * to the active perspective.
   */
  loadRollupSources?: LoadRollupSources;

  /**
   * Date/time format presets this table offers. When provided (non-empty), the
   * Configure View drawer shows a "Date format" selector so each perspective can
   * carry its own display format, and the active choice is published to cell
   * renderers via `useTableDateFormat()`. The `value` strings are opaque host
   * tokens the table stores and round-trips but never interprets. Omit to leave
   * date formatting entirely to the host's renderers.
   */
  dateFormatOptions?: { value: string; label: string }[];

  /**
   * Keyboard shortcuts configuration for row-level actions.
   * Shortcuts only fire when a single cell is selected (not editing, not multi-select).
   */
  keyboardShortcuts?: KeyboardShortcutsConfig;

  /**
   * Callback fired when a keyboard shortcut triggers a row action.
   * Receives the shortcut id, the row data, and the row index.
   */
  onRowAction?: OnRowAction;

  /**
   * Refs to adjacent DynamicTable containers for cross-table navigation.
   * ArrowDown at the last row / ArrowUp at the first row moves focus to
   * `next` / `prev`. Tab past the last editable cell also moves to `next`,
   * and Shift+Tab before the first editable cell moves to `prev`.
   */
  siblingTableRefs?: {
    prev?: React.RefObject<HTMLDivElement | null>;
    next?: React.RefObject<HTMLDivElement | null>;
  };
  /**
   * Callback when a row is clicked. Enables clickable row mode with hover highlighting.
   * The callback receives the row index, row data, and the mouse event.
   * Clicks on interactive elements (buttons, inputs, etc.) are excluded.
   */
  onRowClick?: (rowIndex: number, rowData: any, event: React.MouseEvent) => void;

  /**
   * ID of the row to highlight (same style as hover).
   * When set, the row with matching ID will be visually highlighted and scrolled into view
   * if not already visible. Useful for syncing selection state with external components.
   */
  highlightedRowId?: string | null;

  /**
   * Width in pixels for the actions column.
   * Increase this when you have more action buttons (e.g., 3+ icons).
   * @default 80
   */
  actionsColumnWidth?: number;

  /** Enable cell comments and color annotations */
  enableComments?: boolean;
  /** Entity type for annotations. String or function that resolves per-row (e.g., for mixed transport types). */
  commentsEntityType?: string | ((row: any) => string);
  /**
   * B8a — resolve the annotation target for ONE CELL.
   *
   * Defaults to today's behaviour: `{ entityType: commentsEntityType,
   * rowId: String(row[idColumnName]) }`, so no existing consumer changes.
   *
   * Declare it when a row is not one record. On the transport list a row is a
   * unit-leg: `truckPlate` belongs to the leg, `containerNumber` belongs to the
   * container that rides on both legs, `bookingNumber` to the sea leg. Without
   * this, one comment on the container appeared on every leg of that container
   * — "on się teraz powiela w innych miejscach".
   *
   * MUST be a pure function of `(row, col)`; it is called once per rendered
   * cell and once per row × column when the annotation request is built.
   */
  commentsCellTarget?: (row: Record<string, any>, col: ColumnDef) => { entityType: string; rowId: string; columnKey?: string };
  /** Optional view context label stored as metadata (e.g., "project_sea_containers"). */
  commentsViewContext?: string;
  /** Called after any annotation or comment change (create, update, delete). */
  onAnnotationChange?: () => void;
  /**
   * Server-computed aggregate over the WHOLE filtered dataset (`?aggregate=`).
   * Supplied by `useDynamicTablePage`. When absent, the pinned totals row still
   * renders — folded from the loaded page and labelled as page-scoped, which is
   * the honest answer rather than a silent lie.
   */
  aggregateResult?: AggregateResult | null;
  /** The dataset aggregate request is in flight. */
  aggregateLoading?: boolean;
  /** The dataset aggregate request failed — the footer says so instead of showing 0. */
  aggregateError?: boolean;
}

// ============================================
/**
 * `fields` added to `visible` where the table declares them (after the nearest column before them that is shown), not
 * at the far end: a column's place in the table config is a design decision.
 */
function insertInDeclaredOrder(visible: string[], fields: string[], order: string[]): string[] {
  const next = [...visible];
  for (const field of [...fields].sort((a, b) => order.indexOf(a) - order.indexOf(b))) {
    if (next.includes(field)) continue;
    const at = order.indexOf(field);
    let insertAfter = -1;
    for (let i = at - 1; i >= 0; i--) {
      const pos = next.indexOf(order[i]);
      if (pos >= 0) { insertAfter = pos; break; }
    }
    next.splice(insertAfter + 1, 0, field);
  }
  return next;
}

/** The header's own slot for the "changed view" button when the table has no toolbar and no actions column. */
const HEADER_END_SLOT_WIDTH = 40;

// MAIN DYNAMIC TABLE COMPONENT
// ============================================
const DynamicTable: React.FC<DynamicTableProps> = ({
  data = [],
  columns = [],
  colHeaders = true,
  rowHeaders: rowHeadersProp = false,
  rowSelection,
  height = 'auto',
  maxHeight,
  width = 'auto',
  idColumnName = 'id',
  rowKeyColumn,
  tableName = 'Table Name',
  loadError,
  onRetryLoad,
  rowsLoading = false,
  tableId,
  density,
  striped = false,
  fitRowsToContent = false,
  onSelectionChange,
  onBulkDelete,
  onExportAll,
  onExportView,
  tableRef,
  emptyMessage,
  columnActions,
  rowActions,
  cellActions,
  actionsRenderer,
  pagination,
  searchQuery,
  // New perspective props
  savedPerspectives: propSavedPerspectives,
  activePerspectiveId: controlledActivePerspectiveId,
  defaultPerspectiveId,
  sharedTemplates,
  canPublishTemplates = false,
  publishableRoles,
  defaultHiddenColumns = [],
  defaultGrouping = EMPTY_GROUP_RULES,
  // Deprecated props (backward compatibility)
  savedFilters: deprecatedSavedFilters,
  activeFilterId: deprecatedActiveFilterId,
  hiddenColumns: deprecatedHiddenColumns = [],
  debug = false,
  uiConfig = {},
  autoSelectOnFocus = false,
  autoEditOnTab = true,
  loadFilterSuggestions,
  loadLookupSources,
  loadRollupSources,
  dateFormatOptions,
  keyboardShortcuts,
  onRowAction,
  siblingTableRefs,
  onRowClick,
  highlightedRowId,
  actionsColumnWidth: actionsColumnWidthProp,
  enableComments = false,
  commentsEntityType,
  commentsCellTarget,
  commentsViewContext,
  onAnnotationChange,
  aggregateResult = null,
  aggregateLoading = false,
  aggregateError = false,
  renderBody,
}) => {
  // NOTE: the `appearance` prop is a deprecated no-op — every table renders the
  // v2 design system. The prop is retained in the type only for Tier-3 BC.

  // -------------------- THE PERSON'S OWN LAYOUT (no host views) --------------------
  // A host that keeps views passes `savedPerspectives` / `activePerspectiveId` and writes the person's `__base__` row
  // itself. Every other table with a `tableId` keeps that row on its own (`useOwnBaseView`): hidden, moved and pinned
  // columns, sorting and the view mode come back on the next visit, and nothing is written until the person changes
  // something. `uiConfig.rememberLayout: false` (or the app default) turns it off for a table.
  const appDefaultsForLayout = useContext(DynamicTableDefaultsContext);
  const hostOwnsViews =
    propSavedPerspectives !== undefined
    || deprecatedSavedFilters !== undefined
    || controlledActivePerspectiveId !== undefined
    || deprecatedActiveFilterId !== undefined;
  const ownLayoutEnabled =
    !hostOwnsViews
    && !!tableId
    && (uiConfig.rememberLayout ?? appDefaultsForLayout.rememberLayout ?? true);
  const tOwn = useT();
  const ownColumnKeys = useMemo(() => columns.map((c) => c.data), [columns]);
  const ownDefaultHidden = useMemo(
    () => [...new Set([...defaultHiddenColumns, ...deprecatedHiddenColumns])],
    [defaultHiddenColumns, deprecatedHiddenColumns],
  );
  const ownBase = useOwnBaseView({
    tableId,
    enabled: ownLayoutEnabled,
    allColumns: ownColumnKeys,
    defaultHiddenColumns: ownDefaultHidden,
    saveFailedMessage: tOwn('dynamicTable.views.saveFailed', 'Could not save the view'),
  });

  // -------------------- BACKWARD COMPATIBILITY --------------------
  // Convert deprecated savedFilters to savedPerspectives format
  const savedPerspectives = useMemo<PerspectiveConfig[]>(() => {
    if (ownLayoutEnabled) {
      return ownBase.view ? [ownBase.view] : [];
    }
    if (propSavedPerspectives) {
      return propSavedPerspectives;
    }
    // Convert old savedFilters to perspectives
    if (deprecatedSavedFilters && deprecatedSavedFilters.length > 0) {
      return deprecatedSavedFilters.map(filter => ({
        id: filter.id,
        name: filter.name,
        color: filter.color,
        columns: {
          visible: columns.map(c => c.data),
          hidden: [] as string[],
        },
        filters: filter.rows,
        sorting: [] as SortRule[],
        grouping: [] as GroupRule[],
        aggregations: [] as AggregationRule[],
        lookupColumns: [] as LookupColumnRef[],
      }));
    }
    return [];
  }, [ownLayoutEnabled, ownBase.view, propSavedPerspectives, deprecatedSavedFilters, columns]);

  // Use new prop or deprecated prop. A table that keeps the person's own layout controls its active view itself: the
  // person's `__base__` row once it exists, the table's default (null) until then — never `undefined`, which is what
  // tells the grid "nowhere to save".
  const controlledActiveId = ownLayoutEnabled
    ? (ownBase.view?.id ?? null)
    : controlledActivePerspectiveId !== undefined
      ? controlledActivePerspectiveId
      : deprecatedActiveFilterId;

  // Merge hidden columns from deprecated prop and new prop
  const initialHiddenColumns = useMemo(() => {
    return [...new Set([...defaultHiddenColumns, ...deprecatedHiddenColumns])];
  }, [defaultHiddenColumns, deprecatedHiddenColumns]);

  // -------------------- UI CONFIG --------------------
  const {
    hideToolbar = false,
    hideTitle = false,
    searchSuggestions,
    searchDebounceMs,
    searchPlaceholder,
    formatGroupValue,
    groupRowActions,
    groupsStartCollapsed = false,
    rememberGroupFold = false,
    groupHeaderMinimal = false,
    hideSearch = false,
    hideAddRowButton = false,
    hidePerspectiveTabs: hidePerspectiveTabsExplicit,
    hidePagination = false,
    hideActionsColumn = false,
    topBarStart,
    topBarEnd,
    searchBarEnd,
    searchBarStart,
    beforeBody,
    presetViews,
    enableFullscreen = false,
    onFullscreenChange,
    enableFillHandle = false,
    fillConfirmThreshold = 100,
    // The design's table does not tint read-only columns (gt-demo, 15.09): a
    // grey column read as a stripe the user could not explain.
    readOnlyStyle = 'normal',
    rowHoverStyle = 'default',
    disableBuiltinColumnMenu = false,
    borderless = false,
    cellGrid = false,
    plainHeaders = false,
    columnGroups,
    cellMerge,
    stretchColumns = true,
    onRowMove,
    pinnedBottomRows = 0,
    csvStyle,
    headerClick = 'select',
    bulkBarPlacement = 'header',
    bulkActions,
    selectionFollowsData = false,
    hideExportButton = false,
    exportFileName,
    enableColumnVirtualization = false,
    columnOverscan,
    hideDensityControl = false,
    expandToolbarActions = false,
    toolbarOverflowExtras,
    tableMenuPlacement,
    densityLevel: densityLevelOverride,
    viewModes,
    onViewModeChange,
  } = uiConfig;

  // Row selection (the leading checkbox column) is opt-in — see `rowSelection`.
  // The column exists only for selection, so it renders exactly when selection
  // is on; every `rowHeaders` use below means "the checkbox column is shown".
  const selectable =
    rowSelection ?? (rowHeadersProp && (!!onSelectionChange || (bulkActions?.length ?? 0) > 0));
  // 0.14.58 — a table whose rows can be moved needs the leading column for the ⋮⋮ handle, selection or not.
  const rowHeaders = selectable || typeof onRowMove === 'function';
  // GEPARD-1129 — the leading column's width for this table (`uiConfig.rowHeaderWidth`); default 50, unchanged.
  const rowHeaderWidth = typeof uiConfig.rowHeaderWidth === 'number' && uiConfig.rowHeaderWidth >= 24 && uiConfig.rowHeaderWidth <= 120
    ? Math.round(uiConfig.rowHeaderWidth)
    : ROW_HEADER_WIDTH;

  // -------------------- DENSITY (PER-USER) --------------------
  // One attribute on the container flips a block of CSS custom properties
  // (styles/density.css) and restyles every mounted cell with ZERO React work.
  // `comfortable` is the default and matches today's rendering exactly, so a
  // user who never opens the picker sees no change at all.
  const { density: densityLevel } = useDensityPreference(densityLevelOverride, tableId);
  // `fitRowsToContent` OFFERS the person a switch (the ⋯ menu, beside density): rows that fit their content, the
  // default, or one line. `fitRows` is what the table does now. A table that does not offer it is always one line.
  const { mode: rowFitMode } = useRowFitPreference(tableId, fitRowsToContent);
  const fitRows = fitRowsToContent && rowFitMode === 'fit';
  // NOTE the distinct attribute name. `data-density` is the LEGACY developer
  // prop ('sm' | 'md'), and `DynamicTable.v2.css` carries rules keyed on
  // `:not([data-density])` that define part of today's DEFAULT rendering —
  // reusing that attribute would switch those rules off the moment a user
  // picked `comfortable`, which is the "opting out is a no-op" guarantee,
  // broken. Spread rather than written literally because the attribute name is
  // owned by types/density.ts, not by this file.
  const densityAttribute = useMemo(
    () => ({ [DENSITY_ATTRIBUTE]: densityLevel }) as Record<string, string>,
    [densityLevel],
  );

  // The saved-view row ('Widok domyślny ··· + Dodaj widok') shows only where there is something to switch between:
  // a named view of the person's, a template shared with their role, or a coded preset — or where the table or the
  // app asks for it. The person's own default view (`__base__`) alone never brings it: remembering hidden columns is
  // not a reason to show every table a views bar (owner, 15.11, GEPARD-283). The way back to a changed layout is the
  // toolbar's "changed view" button instead (`ViewChangedButton`).
  const hasPerspectives = !!(propSavedPerspectives || deprecatedSavedFilters);
  const hasNamedViews =
    savedPerspectives.some((p) => !p.isBaseView)
    || (sharedTemplates?.length ?? 0) > 0
    || (presetViews?.items?.length ?? 0) > 0;
  const appTableDefaults = useContext(DynamicTableDefaultsContext);
  const hidePerspectiveTabs = hidePerspectiveTabsExplicit ?? appTableDefaults.hidePerspectiveTabs ?? !hasNamedViews;
  // 0.14.51 — owner 07.12: a list page with no named view yet had no way at all to make one (no bar, and inside a
  // split-view pane no menu either). A table that keeps views and was not told to hide the bar always shows the row
  // with "+ Add view" alone; "Default view" and the other tabs still wait for a named view (15.11 above).
  const addViewOnly =
    hidePerspectiveTabs
    && (hidePerspectiveTabsExplicit ?? appTableDefaults.hidePerspectiveTabs) === undefined
    && hasPerspectives;
  const showPerspectiveRow = !hidePerspectiveTabs || addViewOnly;
  // Where the page's chrome sits (the card, the lead row above the title) still follows what the page IS — a list page
  // whose host keeps views — not whether this person happens to have named views, or every list page would change
  // shape the day someone saves their first view.
  const listPageChrome = !(hidePerspectiveTabsExplicit ?? appTableDefaults.hidePerspectiveTabs ?? !hasPerspectives);

  // Translator + locale are read HERE, above the column build, because the
  // formula column defs need `t` for their per-cell error tooltips and the
  // footer/summary rows need `locale` for number formatting.
  const t = useT();
  const locale = useLocale();
  // Per-pane display choices from a host (split view): zebra rows and the
  // switches the ⚙ panel shows. Null outside a host — nothing changes then.
  const displayHost = useTableDisplayHost();
  // A pane's explicit zebra choice overrides the table's own default in BOTH
  // directions; no choice keeps the default.
  const effectiveStriped = displayHost?.striped ?? striped;
  // The ⚙ switch shows what the grid actually does, not only what the pane
  // stored — a table striped by config reads "on" until the user says otherwise.
  const displayToggles = React.useMemo(
    () =>
      displayHost?.toggles.map((toggle) =>
        toggle.key === 'striped' ? { ...toggle, checked: effectiveStriped } : toggle,
      ) ?? [],
    [displayHost, effectiveStriped],
  );
  // The host's "Dostosuj widok" (split view): an icon beside the ⚙, in the
  // header the table already has — never a row of its own.
  const customizeView = displayHost?.customize;
  const customizeViewButton = customizeView ? (
    <button
      type="button"
      onClick={customizeView.onOpen}
      title={customizeView.label}
      aria-label={customizeView.label}
      aria-haspopup="dialog"
      className="hot-toolbar-overflow-btn"
      data-split-customize-open=""
    >
      <LayoutGrid className="h-4 w-4" />
    </button>
  ) : null;
  // The card wrapper renders unless this is an embedded sub-table with no
  // tabs. A host that hides the tabs row still wants the card.
  const hasCard = listPageChrome || !!displayHost;

  // -------------------- REFS --------------------
  const storeRef = useRef<CellStore | null>(null);
  const dragStateRef = useRef<DragState>({
    isDragging: false,
    type: null,
    start: null,
  });

  // -------------------- CONSTANTS --------------------

  // -------------------- BASE COLUMNS --------------------
  // -------------------- LINKED (LOOKUP) COLUMNS --------------------
  // Read-only columns surfaced from FK-related records, carried by the active
  // perspective. Initialised from the active perspective on mount; updated via
  // the Configure View "Linked columns" section and perspective select.
  const [lookupColumns, setLookupColumns] = useState<LookupColumnRef[]>(() => {
    const activePerspective = controlledActiveId
      ? savedPerspectives.find(p => p.id === controlledActiveId)
      : null;
    return activePerspective?.lookupColumns ?? [];
  });
  const lookupColumnDefs = useMemo(() => buildLookupColumnDefs(lookupColumns), [lookupColumns]);

  // -------------------- ROLLUP (SUMMARISED) COLUMNS --------------------
  // The one-to-many direction: aggregates over the records that point AT this
  // row. Same lifecycle as linked columns — carried by the active perspective,
  // updated by the Configure View "Summarised columns" section. The VALUE is
  // attached to the row by the host's list route (which sees the `rollups`
  // query param the host derives from these refs); the grid only renders it.
  const [rollupColumns, setRollupColumns] = useState<RollupColumnRef[]>(() => {
    const activePerspective = controlledActiveId
      ? savedPerspectives.find(p => p.id === controlledActiveId)
      : null;
    return activePerspective?.rollupColumns ?? [];
  });
  const rollupColumnDefs = useMemo(
    () => buildRollupColumnDefs(rollupColumns, { locale }),
    [rollupColumns, locale],
  );

  // -------------------- CALCULATED (FORMULA) COLUMNS --------------------
  // Same lifecycle as linked columns: carried by the active perspective,
  // initialised on mount, updated by the Configure View "Calculated columns"
  // section and by a perspective switch.
  const [formulas, setFormulas] = useState<FormulaColumnRef[]>(() => {
    const activePerspective = controlledActiveId
      ? savedPerspectives.find(p => p.id === controlledActiveId)
      : null;
    return activePerspective?.formulas ?? [];
  });

  const nativeColumns = useMemo(() => {
    let raw: ColumnDef[];
    if (columns.length > 0) {
      raw = columns;
    } else if (data.length > 0 && typeof data[0] === 'object' && !Array.isArray(data[0])) {
      raw = Object.keys(data[0])
        .filter((k) => k !== '_isNew')
        .map((k) => ({ data: k }));
    } else {
      raw = [];
    }
    // A number reads the way the app's language writes it ("500 000,00" in Polish) unless the
    // column names its own locale — the renderer's en-US default showed "500,000.00" everywhere.
    if (locale) {
      raw = raw.map((c) =>
        c.type === 'numeric' && !c.numericFormat?.locale && !c.numericFormat?.culture
          ? { ...c, numericFormat: { ...c.numericFormat, locale } }
          : c,
      );
    }
    // Virtual columns go LAST and in a fixed order (linked, then summarised) so
    // adding one never shifts the index of a native column.
    if (lookupColumnDefs.length === 0 && rollupColumnDefs.length === 0) return raw;
    return [...raw, ...lookupColumnDefs, ...rollupColumnDefs];
  }, [columns, data, lookupColumnDefs, rollupColumnDefs, locale]);

  // A formula may reference native and linked columns, never another formula —
  // `fields` is therefore derived from the NON-formula set. Memoised per
  // (formulas, fields): the returned defs own the per-row evaluation cache, so
  // rebuilding them on every render would throw that cache away every frame.
  const formulaColumnDefs = useMemo(
    () => buildFormulaColumnDefs(formulas, { fields: fieldMetaFromColumns(nativeColumns), translate: t }),
    [formulas, nativeColumns, t],
  );

  const baseColumns = useMemo(
    () => (formulaColumnDefs.length > 0 ? [...nativeColumns, ...formulaColumnDefs] : nativeColumns),
    [nativeColumns, formulaColumnDefs],
  );

  // -------------------- PERSPECTIVE STATE --------------------
  const initialState = useMemo(() => {
    // Find active perspective
    const activePerspective = controlledActiveId
      ? savedPerspectives.find(p => p.id === controlledActiveId)
      : null;
    return resolvePerspectiveState({
      baseColumns,
      perspective: activePerspective,
      defaultHiddenColumns: initialHiddenColumns,
      defaultGrouping,
    });
  }, []); // Only compute on mount

  const [visibleColumns, setVisibleColumns] = useState<string[]>(initialState.visibleColumns);
  const [hiddenColumns, setHiddenColumns] = useState<string[]>(initialState.hiddenColumns);
  const [filters, setFilters] = useState<FilterRow[]>(initialState.filters);
  // Conditions that actually narrow the rows. One still waiting for its value (added in "Configure view" and left
  // empty) filters nothing, so the toolbar neither names nor counts it (GEPARD-1144).
  const activeFilterCount = useMemo(() => filters.filter(isFilterRuleActive).length, [filters]);
  const [sortRules, setSortRules] = useState<SortRule[]>(initialState.sortRules);
  const [groupRules, setGroupRules] = useState<GroupRule[]>(initialState.groupRules);
  // Which groups are folded: the view's own, or the table's start when the view says nothing (GEPARD-1176).
  const startFold = useMemo<GroupFold>(() => ({ all: groupsStartCollapsed, keys: [] }), [groupsStartCollapsed]);
  // Only a table that asks for it (`rememberGroupFold`) keeps the folding in its views. Anywhere else it is this visit's
  // alone: a group folded in one offer or folder must not hide the lines or the costs of the next one.
  const keepsFold = rememberGroupFold && !groupsStartCollapsed;
  const [groupFold, setGroupFold] = useState<GroupFold>((keepsFold ? initialState.groupFold : undefined) ?? startFold);
  /**
   * How this table draws its rows. Held EXACTLY like `groupRules` — seeded from
   * the active perspective, dispatched upward in PERSPECTIVE_CHANGE, persisted
   * by the host's perspective save. It is a property of the view, so it is
   * state of the same kind, in the same place, saved by the same path. Anything
   * else (a `useState` + `localStorage`, as `RfqBoardPage` does for its Kanban
   * toggle) cannot belong to a saved view.
   */
  const [viewMode, setViewMode] = useState<TableViewMode>(initialState.viewMode ?? 'table');
  const [aggregations, setAggregations] = useState<AggregationRule[]>(initialState.aggregations);
  const [conditionalFormats, setConditionalFormats] = useState<ConditionalFormatRule[]>(
    initialState.conditionalFormats,
  );
  const [dateFormat, setDateFormat] = useState<string | undefined>(initialState.dateFormat);
  /**
   * Columns pinned sticky-left, seeded from the view rather than from nothing.
   *
   * HEDGE-102: this was `useState(new Set())` with no reader and no writer, so
   * a pin lived until the next render of the page and was gone on reload. It is
   * a property of the view — the same kind of state as `viewMode` and
   * `conditionalFormats` above — so it is seeded, applied and saved by the same
   * paths those use.
   */
  const [frozenColumns, setFrozenColumns] = useState<Set<string>>(
    () => new Set(initialState.frozenColumns),
  );
  const [internalActivePerspectiveId, setInternalActivePerspectiveId] = useState<string | null>(
    controlledActiveId ?? null
  );

  // Active perspective ID (controlled or internal)
  const activePerspectiveId = controlledActiveId !== undefined
    ? controlledActiveId
    : internalActivePerspectiveId;

  // `initialState` above is computed on mount only, but `savedPerspectives` and
  // `controlledActiveId` arrive asynchronously — the host fetches them from
  // /api/perspectives/:tableId. So on mount they are empty/null and the grid
  // always initialises to the DEFAULT column set, while the toolbar goes on to
  // render the saved view's tab as active. Without the sync below, that desync
  // persists until the user manually clicks the tab: saved columns, filters and
  // sorting silently never apply, and returning from a detail page looks like
  // the view "reset to Default".
  //
  // Keyed on the perspective ID, never on the `savedPerspectives` array
  // identity — the host rebuilds that array on every refetch, and re-applying
  // on identity change would stomp on the user's in-session edits.
  //
  // THIS IS THE ONLY EFFECT THAT APPLIES A PERSPECTIVE. A second "sync controlled
  // props" effect used to live further down the file, copying the perspective's
  // raw fields without `defaultHiddenColumns`. Both ran on the same commit, so
  // which one won was an effect-ordering accident. Do not add another.
  const appliedPerspectiveRef = useRef<string | null | undefined>(undefined);
  // The config of the view applied (or last followed) under `appliedPerspectiveRef` — what the host's next config for
  // the same view is compared with (#4999 below).
  const appliedViewRef = useRef<PerspectiveConfig | null>(null);
  // Set when the grid itself mints the person's `__base__` row (first sort, hidden or pinned column, view switch on the
  // default tab); used once, by the effect below, to recognise that row when it comes back.
  const ownBaseMintRef = useRef(false);
  useEffect(() => {
    // 0.14.36 (GEPARD-283 sweep, pc2 w1:p1): a host that keeps views may leave the id null on its default tab
    // ("Widok domyślny" — split-view's useSavedViews does, by design). That tab IS the person's own base row when they
    // have one: a column hidden there was written to `__base__` and must come back hidden, not reset to the defaults.
    const baseRow = activePerspectiveId ? null : savedPerspectives.find(p => p.isBaseView) ?? null;
    const appliedKey = activePerspectiveId ?? (baseRow ? `base:${baseRow.id}` : null);
    if (appliedPerspectiveRef.current === appliedKey) {
      /**
       * 0.14.53 (#4999, GEPARD-492 check on build 32): THE HOST FITS THE VIEW AFTER IT WAS APPLIED.
       *
       * A host turns its stored rows into configs against the columns it has, and fits a column the view has never
       * seen in after its nearest neighbour (split-view's `withDefinitionColumns`). That fitted config can arrive a
       * render or two later than the view itself — the columns grow, the definitions load — for the SAME id, and this
       * effect applies a view once per id. So a cold load kept the unfitted view: Płatności' "Rachunek z faktury" and
       * RFS' new columns showed after a view switch and were gone again after a reload.
       *
       * The grid follows the host here, and only by adding: the columns the host's config for this view now shows that
       * the config it applied did not, placed where the host puts them. Nothing is removed or re-hidden, the person's
       * own order and hidden columns stay, nothing is saved. A config that did not change (a refetch) adds nothing, and
       * the grid still adds no column to a named view on its own — that stays the host's call.
       */
      const current = activePerspectiveId
        ? savedPerspectives.find(p => p.id === activePerspectiveId) ?? null
        : baseRow;
      const previous = appliedViewRef.current;
      if (current && previous && current !== previous) {
        appliedViewRef.current = current;
        const known = new Set(baseColumns.map(c => c.data));
        const before = previous.columns.visible;
        const added = current.columns.visible.filter(k => known.has(k) && !before.includes(k));
        if (added.length > 0) {
          const order = current.columns.visible;
          setVisibleColumns(shown => insertInDeclaredOrder(shown, added, order));
          setHiddenColumns(hidden => (hidden.some(k => added.includes(k)) ? hidden.filter(k => !added.includes(k)) : hidden));
        }
      }
      return;
    }
    // Nothing to apply yet: an id is set but its config hasn't loaded. Stay put
    // rather than resetting to defaults, and retry once the fetch lands.
    const perspective = activePerspectiveId
      ? savedPerspectives.find(p => p.id === activePerspectiveId)
      : baseRow;
    if (activePerspectiveId && !perspective) return;

    const next = resolvePerspectiveState({
      baseColumns,
      perspective,
      defaultHiddenColumns: initialHiddenColumns,
      defaultGrouping,
    });
    // The base row the grid itself just wrote (first hidden column, first sort) arrives with what is already on screen:
    // mark it applied and keep the person's live state (their header filters above all) instead of re-applying it.
    // A host that keeps the default tab's id null hands it back as `baseRow`; one that moves the active id onto the
    // saved row (useDynamicTablePage) hands it back as that id — the row then carries no header filter (it is not
    // saved), and applying it would take the funnel's filter off the screen on the person's first sort.
    const ownMint = ownBaseMintRef.current && perspective?.isBaseView === true;
    if (perspective?.isBaseView) ownBaseMintRef.current = false;
    if ((baseRow || ownMint) && appliedPerspectiveRef.current === null) {
      const same = (a: string[], b: string[]) => a.join('|') === b.join('|');
      const sortKey = (rules: SortRule[]) => rules.map((r) => `${r.field}:${r.direction}`).join(',');
      if (same(next.visibleColumns, visibleColumns) && same(next.hiddenColumns, hiddenColumns) && sortKey(next.sortRules) === sortKey(sortRules)) {
        appliedPerspectiveRef.current = appliedKey;
        appliedViewRef.current = perspective ?? null;
        return;
      }
    }
    appliedPerspectiveRef.current = appliedKey;
    appliedViewRef.current = perspective ?? null;
    setVisibleColumns(next.visibleColumns);
    setHiddenColumns(next.hiddenColumns);
    setFilters(next.filters);
    setSortRules(next.sortRules);
    setGroupRules(next.groupRules);
    setViewMode(next.viewMode ?? 'table');
    if (keepsFold) setGroupFold(next.groupFold ?? startFold);
    setAggregations(next.aggregations);
    setLookupColumns(next.lookupColumns);
    setRollupColumns(next.rollupColumns);
    setFormulas(next.formulas);
    setConditionalFormats(next.conditionalFormats);
    setFrozenColumns(new Set(next.frozenColumns));
    setDateFormat(next.dateFormat);
    // Keep the internal mirror in step while the parent controls the id, so a
    // later switch to uncontrolled mode does not resurrect a stale view.
    if (controlledActiveId !== undefined) {
      setInternalActivePerspectiveId(activePerspectiveId ?? null);
    }
    // A table that keeps the person's own layout restores it without its host knowing — so tell the host, with the
    // same event a sort click or a column filter sends: a host that sorts or filters the rows itself (in the browser,
    // or through its route) then shows them the way the restored view says, not only the header arrow. Deferred one
    // task: the host's listener attaches after the grid's first effects.
    if (ownLayoutEnabled && perspective) {
      const config = {
        columns: { visible: next.visibleColumns, hidden: next.hiddenColumns },
        filters: next.filters,
        sorting: next.sortRules,
        grouping: next.groupRules,
      };
      setTimeout(() => {
        const node = tableRef.current;
        if (node) dispatch<PerspectiveChangeEvent>(node, TableEvents.PERSPECTIVE_CHANGE, { config } as PerspectiveChangeEvent);
      }, 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePerspectiveId, controlledActiveId, savedPerspectives, baseColumns, initialHiddenColumns, defaultGrouping, ownLayoutEnabled]);

  /**
   * A COLUMN THAT ARRIVES AFTER THE FIRST RENDER.
   *
   * The effect above applies a view once per active id, so a column the page adds later — one that waits on a
   * feature check ("Weryfikacja 2FA" in Back office › Role waits on `two_factor.admin`) — entered neither list and was
   * simply not drawn, with a "changed view" button on a table nobody touched. The rule is the base view's own
   * (`resolvePerspectiveState`): a column the view has no opinion about takes the table's default — shown, unless the
   * table hides it by default — in its declared place; a column the person hid stays hidden; a named view keeps its
   * columns. Only NEW keys are placed; what the person did to the others is left alone.
   */
  const knownColumnKeysRef = useRef<string[] | null>(null);
  const columnKeysSignature = baseColumns.map((c) => c.data).join('\u0000');
  useEffect(() => {
    const keys = baseColumns.map((c) => c.data);
    const known = knownColumnKeysRef.current;
    knownColumnKeysRef.current = keys;
    if (known === null) return;
    const added = keys.filter((k) => !known.includes(k));
    if (added.length === 0) return;
    const perspective = activePerspectiveId ? savedPerspectives.find((p) => p.id === activePerspectiveId) ?? null : null;
    const resolved = resolvePerspectiveState({
      baseColumns,
      perspective,
      defaultHiddenColumns: initialHiddenColumns,
      defaultGrouping,
    });
    const show = added.filter((k) => resolved.visibleColumns.includes(k));
    const hide = added.filter((k) => !resolved.visibleColumns.includes(k));
    setVisibleColumns((current) => {
      const missing = show.filter((k) => !current.includes(k));
      return missing.length ? insertInDeclaredOrder(current, missing, keys) : current;
    });
    setHiddenColumns((current) => {
      const next = current.filter((k) => !show.includes(k));
      for (const k of hide) if (!next.includes(k)) next.push(k);
      return next.length === current.length && next.every((k, i) => k === current[i]) ? current : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columnKeysSignature]);

  // Display name: use perspective name if selected (except for built-in perspectives starting with '_'), otherwise default tableName
  const displayTableName = useMemo(() => {
    if (activePerspectiveId && !activePerspectiveId.startsWith('_')) {
      const activePerspective = savedPerspectives.find(p => p.id === activePerspectiveId);
      // The base-view row is a personalization of the "Default view" TAB, not a
      // named view — its reserved internal name must never reach the heading.
      if (activePerspective && !activePerspective.isBaseView) {
        return activePerspective.name;
      }
    }
    return tableName;
  }, [activePerspectiveId, savedPerspectives, tableName]);

  // -------------------- MODERN LAYOUT STATE --------------------
  const [configPanelOpen, setConfigPanelOpen] = useState(false);
  const [configPanelInitialSection, setConfigPanelInitialSection] = useState<string | null>(null);
  // Perspective currently open for editing in the Configure View panel. Null when
  // the panel was opened to create a brand-new view ("Add view").
  const [editingPerspectiveId, setEditingPerspectiveId] = useState<string | null>(null);
  /**
   * Whether the Configure View drawer is currently configuring the BASE
   * ("Default view") tab. Explicit state rather than "no view is active",
   * because "Add view" is also reached from that state and must keep demanding
   * a name for the new view.
   */
  const [configureBaseView, setConfigureBaseView] = useState(false);
  /** "Przywróć domyślny…" from the column menu asks first, like the views bar and the "changed view" button. */
  const [confirmLayoutReset, setConfirmLayoutReset] = useState(false);
  /** This user's saved personalization of the base tab, if any. */
  const baseViewPerspective = useMemo(
    () => savedPerspectives.find((p) => p.isBaseView) ?? null,
    [savedPerspectives],
  );

  /**
   * "Zestawy startowe" of the Dostosuj widok wizard: the table's own default
   * first (it also backs "Restore default"), then the user's saved views, then
   * the templates shared with their role. Each is fully resolved here so the
   * drawer only has to push it through its handlers.
   */
  const wizardStarterSets = useMemo(() => {
    if (!configPanelOpen) return [];
    const resolve = (perspective: PerspectiveConfig | null) =>
      resolvePerspectiveState({ baseColumns, perspective, defaultHiddenColumns: initialHiddenColumns, defaultGrouping });
    const sets = [{ id: '__default__', name: t('dynamicTable.perspectives.defaultView', 'Default view'), state: resolve(null) }];
    for (const p of savedPerspectives) {
      if (p.isBaseView) continue;
      sets.push({ id: p.id, name: p.name, state: resolve(p) });
    }
    for (const tpl of sharedTemplates ?? []) {
      sets.push({ id: `template:${tpl.id}`, name: tpl.roleName ? `${tpl.name} (${tpl.roleName})` : tpl.name, state: resolve(tpl) });
    }
    return sets;
  }, [configPanelOpen, baseColumns, savedPerspectives, sharedTemplates, initialHiddenColumns, defaultGrouping, t]);

  // -------------------- COMMENTS STATE --------------------
  const [commentDialog, setCommentDialog] = useState<{
    /**
     * B8a — the target this dialog writes to, resolved from the CELL, not from
     * the row. On a leg-scoped column it is the leg; on a container-scoped
     * column, the container. Carried explicitly so the dialog never has to
     * re-derive it from the row and land on a different record.
     */
    entityType: string;
    rowId: string;
    columnKey: string;
    columnTitle: string;
    rowLabel?: string;
    annotationId?: string | null;
    currentColor?: string | null;
    anchorRect?: DOMRect | null;
    /** GEPARD-310 — the grid row it was opened on (the row's own key), where a comment written now is kept. */
    originRowId?: string;
    /** Bulk cells carry their own scope — one range can span two entity types. */
    bulkCells?: { entityType: string; rowId: string; columnKey: string; originRowId?: string }[];
    /** GEPARD-309 (V-MENTIONS 3) — opened by a link before the table read the cell's comments: the dialog finds them itself. */
    findAnnotation?: boolean;
    /** GEPARD-955 — what the cell and its row showed, sent with a comment written here. */
    cellContext?: CellCommentContext | null;
  } | null>(null);

  // Read-only hover preview of a commented cell's thread (shown on hovering the
  // comment indicator; click opens the full dialog above).
  const [commentHover, setCommentHover] = useState<{
    comments: AnnotationComment[];
    columnTitle?: string;
    anchorRect: DOMRect;
  } | null>(null);


  // -------------------- FULLSCREEN STATE --------------------
  const [isFullscreen, setIsFullscreen] = useState(false);

  // -------------------- COMPUTED COLUMNS (ordered by perspective) --------------------
  const cols = useMemo(() => {
    // Get columns in the order specified by visibleColumns
    const orderedCols: ColumnDef[] = [];
    for (const key of visibleColumns) {
      const col = baseColumns.find(c => c.data === key);
      if (col) {
        orderedCols.push(col);
      }
    }
    return orderedCols;
  }, [baseColumns, visibleColumns]);

  /**
   * B8a — the annotation target of one cell. Everything that reads or writes an
   * annotation goes through this ONE resolver, so the fetch, the render, the
   * dialog and the bulk write can never disagree about which record a comment
   * belongs to.
   */
  const resolveCommentTarget = useCallback(
    (rowData: Record<string, any> | undefined, col: ColumnDef): { entityType: string; rowId: string; columnKey: string } => {
      if (!rowData) return { entityType: '', rowId: '', columnKey: col.data };
      // G23.09 — a table may name the record AND the column its cell is about, so a mark on an invoice's amount in
      // one table is the same mark in every table that shows that invoice's amount (whatever the column is called).
      if (commentsCellTarget) {
        const target = commentsCellTarget(rowData, col);
        return { entityType: target.entityType, rowId: target.rowId, columnKey: target.columnKey || col.data };
      }
      const entityType =
        typeof commentsEntityType === 'function' ? commentsEntityType(rowData) : commentsEntityType || '';
      return { entityType, rowId: String(rowData[idColumnName] ?? ''), columnKey: col.data };
    },
    [commentsCellTarget, commentsEntityType, idColumnName],
  );

  /**
   * Every distinct (entityType, rowId) on screen. Computed over rows × VISIBLE
   * columns because a cell's target may depend on its column: a page showing
   * only leg columns must not request container annotations, and one showing
   * both must request both.
   */
  const annotationTargets = useMemo(() => {
    if (!enableComments) return [] as Array<{ entityType: string; rowId: string }>;
    const seen = new Set<string>();
    const out: Array<{ entityType: string; rowId: string }> = [];
    for (const row of data) {
      for (const col of cols) {
        const target = resolveCommentTarget(row, col);
        if (!target.entityType || !target.rowId) continue;
        const key = `${target.entityType}:${target.rowId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(target);
      }
    }
    return out;
  }, [enableComments, data, cols, resolveCommentTarget]);

  const { annotations, settled: annotationsSettled, refresh: refreshAnnotations } = useAnnotations({
    enabled: enableComments && annotationTargets.length > 0,
    // GEPARD-310 — the table asking, so a comment kept to another table stays there.
    tableId: commentsViewContext,
    targets: annotationTargets,
  });

  // GEPARD-310 — the grid row a comment is written on: the row's own key (`rowKeyColumn`), which tells apart the rows of
  // a table that repeats a record (RFS, Transporty: one row per leg of a container).
  const commentRowKeyColumn = rowKeyColumn ?? idColumnName;
  const commentRowKey = useCallback((rowData: Record<string, any> | undefined): string | undefined => {
    const value = rowData?.[commentRowKeyColumn];
    return value == null || value === '' ? undefined : String(value);
  }, [commentRowKeyColumn]);

  /**
   * The annotation map key for one cell, handed to every row. Stable identity
   * (it only changes when the resolver does) so `VirtualRow`'s `React.memo`
   * survives — a fresh function per render would repaint every mounted row on
   * every keystroke.
   */
  const cellAnnotationKeyAt = useCallback(
    (rowData: Record<string, any>, column: ColumnDef): string | null => {
      const target = resolveCommentTarget(rowData, column);
      if (!target.entityType || !target.rowId) return null;
      const key = annotationKey(target, target.columnKey);
      // A row with comments kept to it (GEPARD-310) reads its own entry; every other row the cell's shared one.
      const rowKey = commentRowKey(rowData);
      if (rowKey && annotations.has(rowAnnotationKey(key, rowKey))) return rowAnnotationKey(key, rowKey);
      return key;
    },
    [resolveCommentTarget, commentRowKey, annotations],
  );

  // Compile the highlighting rule set ONCE per change. `Cell` must never
  // compile: it runs per cell per render, and a 57-column page mounts thousands.
  const compiledFormats = useMemo(
    () => compileConditionalFormats(conditionalFormats, cols),
    [conditionalFormats, cols],
  );

  // -------------------- STORE INITIALIZATION --------------------
  if (!storeRef.current) {
    storeRef.current = createCellStore(data, cols);
  }
  const store = storeRef.current;
  // Merged cells: the rows below are drawn from it, so it is set before them, not in an effect.
  store.setMergeResolver(cellMerge?.columnsOf ?? null);
  // A host may keep its merges beside the rows: when only they change, the rows are the same objects and nothing else
  // would draw them again.
  const mergesDrawn = cellMerge ? JSON.stringify(data.map((row) => (row == null ? null : cellMerge.columnsOf(row) ?? null))) : '';
  const mergesWere = useRef(mergesDrawn);
  useLayoutEffect(() => {
    if (mergesWere.current === mergesDrawn) return;
    mergesWere.current = mergesDrawn;
    store.setSelection(store.getSelection());
    store.bumpStoreRevision();
  }, [mergesDrawn, store]);

  // -------------------- GROUPING --------------------
  // `totalRows` is not optional in practice: without it EVERY subtotal is
  // labelled "this page only", because the hook cannot prove the loaded page is
  // the whole filtered dataset.
  const groupingResult = useGrouping(data, groupRules, cols, aggregations, {
    totalRows: pagination?.total,
    fold: groupFold,
    onFoldChange: setGroupFold,
  });
  const isGrouped = groupingResult.visualRows !== null;
  // What a first write of the default view takes along; nothing while no group was folded or opened.
  const foldToKeep = useMemo(
    () => (keepsFold && (groupFold.all || groupFold.keys.length > 0) ? { groupFold } : {}),
    [groupFold, keepsFold],
  );

  // 0.14.58 (sheet mode) — the ⋮⋮ row handle. Off while grouped: there a data index is not a position on screen.
  const { drag: rowDrag, moveHandle: rowMoveHandle } = useRowReorder({
    onRowMove,
    rowCount: data.length,
    enabled: !isGrouped,
    gridRef: tableRef,
    label: t('dynamicTable.rowMove.handle', 'Move row'),
  });

  /**
   * Is an alternative body renderer drawing the rows right now?
   *
   * When it is, the SPREADSHEET affordances are turned off — the cell-range
   * drag, the fill handle, the clipboard grid, the `role="grid"` semantics.
   * Not because they would crash (every one of them bails when it cannot find a
   * `td[data-row]`), but because leaving them armed would announce a grid with
   * rows and columns to a screen reader that is looking at a wall of tiles.
   *
   * Everything ABOVE and BELOW the body stays: the toolbar, the search box, the
   * filters, the perspective tabs, the selection bar, the pagination. That is
   * what makes the two renderers structurally unable to diverge — they are not
   * two views of the data, they are one view with two bodies.
   */
  // Report the mode the table actually settled on — the initial one, and any
  // restored from a perspective, neither of which goes through the switcher.
  const reportedViewMode = useRef<TableViewMode | null>(null);
  useEffect(() => {
    if (reportedViewMode.current === viewMode) return;
    reportedViewMode.current = viewMode;
    onViewModeChange?.(viewMode);
  }, [viewMode, onViewModeChange]);

  const usingCustomBody = viewMode !== 'table' && !!renderBody;

  // -------------------- OTHER STATE --------------------
  const [rowCount, setRowCount] = useState(store.getRowCount());
  const [storeRevision, setStoreRevision] = useState(0);
  // SINGLE SOURCE OF TRUTH FOR SORT.
  // `sortRules` is the only sort state: it is what the perspective carries, what
  // the Configure View drawer edits, what the column menu writes and what the
  // server query is built from. `sortState` is a pure projection of its primary
  // rule onto the header's column index — never stored, so a header click and a
  // menu sort can no longer disagree (which is what made a sorted column render
  // no indicator at all).
  const sortState = useMemo<SortState>(() => {
    const primary = sortRules[0];
    if (!primary) return { columnIndex: null, direction: null };
    const columnIndex = cols.findIndex((c) => c.data === primary.field);
    if (columnIndex < 0) return { columnIndex: null, direction: null };
    return { columnIndex, direction: primary.direction };
  }, [sortRules, cols]);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  // -------------------- COMPUTED VALUES --------------------
  const { leftOffsets, rightOffsets } = useStickyOffsets(cols, store, rowHeaders, rowHeaderWidth);

  // Only reserve the Actions column when it actually has something to render:
  // row actions (the kebab), a custom actions renderer, or an in-progress new
  // row (whose save button lives in this column). Read-only/display tables with
  // none of these drop the empty column entirely. Recomputed on every render;
  // adding/removing a new row bumps `storeRevision` (see setStoreRevision),
  // which re-renders and re-reads `store.hasNewRows()` so the column toggles.
  // `rowActions` alone is not enough: a table may define it and return nothing
  // for most rows (transports offer an action on tracked sea legs only), which
  // left a wide, empty column on every page. The column appears when at least
  // one loaded row has an action. One cheap call per row, only when the data or
  // the callback changes.
  const anyRowHasActions = useMemo(() => {
    if (!rowActions) return false;
    for (let index = 0; index < data.length; index++) {
      if (rowActions(data[index], index).length > 0) return true;
    }
    return false;
  }, [data, rowActions]);
  const showActionsColumn = !hideActionsColumn && (anyRowHasActions || !!actionsRenderer || store.hasNewRows());
  // A kebab-only column is the design's narrow trailing column; a custom
  // renderer, or a new row's "Save" button, keeps the wider default. Without
  // the checkbox column the draft row's ✕ joins Save here, so it widens again.
  const actionsColumnWidth =
    actionsColumnWidthProp ??
    (store.hasNewRows() && !rowHeaders
      ? 112
      : actionsRenderer || store.hasNewRows()
        ? 80
        : ACTIONS_KEBAB_COLUMN_WIDTH);

  // Sticky-column scroll shadows (v2 affordance — CSS scopes them):
  //  • Actions column gets a LEFT-edge shadow while there's content still to
  //    reveal to the right (not scrolled all the way right).
  //  • First (sticky) column gets a RIGHT-edge shadow while there's content
  //    hidden to the left (i.e. scrolled right at all → can scroll back left).
  const [actionsScrollShadow, setActionsScrollShadow] = useState(false);
  const [firstColScrollShadow, setFirstColScrollShadow] = useState(false);
  // Frozen-column float shadow: ON only once the pinned block has actually
  // reached its sticky point (content scrolling UNDER its right edge) — not
  // while a not-yet-pinned frozen column is still drifting left with the scroll.
  const [frozenColShadow, setFrozenColShadow] = useState(false);
  useEffect(() => {
    const el = tableRef.current;
    if (!el) return;
    // The `querySelector` + `getComputedStyle` + two `getBoundingClientRect`
    // calls below each force a synchronous style/layout flush, and this fires on
    // EVERY scroll event — vertical included, since it is one scroller. That is
    // the same scroll-path DOM work this file documents removing at Defect 7.
    //
    // Two changes keep it off the scroll path: the frozen edge and its sticky
    // target are measured ONCE per effect run (both only change with
    // `frozenColumns` / `cols.length`, which are already dependencies), and the
    // handler itself is coalesced onto an animation frame so a burst of scroll
    // events costs one measurement per painted frame instead of one per event.
    let frozenEdge: HTMLElement | null = null;
    let frozenTarget = 0;
    const measureFrozenEdge = () => {
      frozenEdge = el.querySelector('.hot-headers-sticky [data-frozen-edge="true"]');
      frozenTarget = frozenEdge ? parseFloat(getComputedStyle(frozenEdge).left) || 0 : 0;
    };

    const update = () => {
      const maxScroll = el.scrollWidth - el.clientWidth;
      setActionsScrollShadow(maxScroll > 1 && Math.ceil(el.scrollLeft) < maxScroll - 1);
      setFirstColScrollShadow(el.scrollLeft > 1);
      // The rightmost pinned column is "stuck" when its rendered left equals its
      // sticky target (inline `left`); while drifting it sits further right.
      if (frozenEdge && el.scrollLeft > 1) {
        const rel = frozenEdge.getBoundingClientRect().left - el.getBoundingClientRect().left;
        setFrozenColShadow(rel <= frozenTarget + 1);
      } else {
        setFrozenColShadow(false);
      }
    };

    let frame: number | null = null;
    const onScroll = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        update();
      });
    };

    measureFrozenEdge();
    update();
    el.addEventListener('scroll', onScroll, { passive: true });
    // A resize can add or remove the frozen edge, so re-measure before updating.
    const ro = new ResizeObserver(() => {
      measureFrozenEdge();
      onScroll();
    });
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', onScroll);
      if (frame !== null) cancelAnimationFrame(frame);
      ro.disconnect();
    };
    // isFullscreen: entering/leaving fullscreen re-parents tableContent (the
    // scroller remounts), so re-attach the listener to the new node.
    // frozenColumns: re-measure engagement when the pinned set changes.
  }, [tableRef, cols.length, showActionsColumn, isFullscreen, frozenColumns]);

  // -------------------- "VIEW CHANGED" (no views bar) --------------------
  // While the layout on screen differs from the table's default — a column hidden or moved, a sort, a pinned column,
  // another view mode — a table without the views bar offers the way back in one small button. Header filters are not
  // part of it: they are temporary by contract and have their own "Clear all filters" pill (A2/D6).
  const onDefaultTab = !activePerspectiveId || activePerspectiveId === baseViewPerspective?.id;
  const tableDefaultState = resolvePerspectiveState({
    baseColumns,
    perspective: null,
    defaultHiddenColumns: initialHiddenColumns,
    defaultGrouping,
  });
  const sortKey = (rules: Array<{ field: string; direction: string }>) => rules.map((r) => `${r.field}:${r.direction}`).join(',');
  const tableColumnKeys = baseColumns.map((c) => c.data);
  const layoutDiffers =
    visibleColumns.filter((k) => tableColumnKeys.includes(k)).join('|') !== tableDefaultState.visibleColumns.join('|')
    || sortKey(sortRules) !== sortKey(tableDefaultState.sortRules)
    || sortKey(groupRules) !== sortKey(tableDefaultState.groupRules)
    || [...frozenColumns].sort().join('|') !== [...tableDefaultState.frozenColumns].sort().join('|')
    || (viewMode ?? 'table') !== (tableDefaultState.viewMode ?? 'table')
    || aggregations.length !== tableDefaultState.aggregations.length
    || lookupColumns.length > 0
    || rollupColumns.length > 0
    || formulas.length > 0
    || conditionalFormats.length > 0;
  const userHiddenColumns = baseColumns
    .filter((c) => hiddenColumns.includes(c.data) && !tableDefaultState.hiddenColumns.includes(c.data))
    .map((c) => ({ field: c.data, title: typeof c.title === 'string' && c.title ? c.title : c.data }));
  const showViewChanged = hidePerspectiveTabs && layoutDiffers;
  /**
   * 0.14.33 — with no toolbar the button sits in the header row itself, never over it (pc2 w1:p6: a floating corner
   * icon covered the last column's funnel and ⋮). In the actions column's header when there is one (it is empty);
   * otherwise in a slot of its own after the last column, whose width the columns leave free.
   */
  const headerSlotShown = hideToolbar && showViewChanged;
  const headerSlotWidth = headerSlotShown && !showActionsColumn ? HEADER_END_SLOT_WIDTH : 0;

  const totalWidth = useMemo(() => {
    return (
      cols.reduce((sum, _, idx) => sum + store.getColumnWidth(idx), 0) +
      (rowHeaders ? rowHeaderWidth : 0) +
      (showActionsColumn ? actionsColumnWidth : 0) +
      headerSlotWidth
    );
  }, [cols, store, rowHeaders, rowHeaderWidth, actionsColumnWidth, showActionsColumn, storeRevision, headerSlotWidth]);

  /** Row furniture that sits outside the column widths. */
  const furnitureWidth = (rowHeaders ? rowHeaderWidth : 0) + (showActionsColumn ? actionsColumnWidth : 0) + headerSlotWidth;

  // Stable width getter for the pinned totals row, so its `memo` survives a
  // render that changed nothing it cares about. Widths only move when the store
  // revision does, which is exactly what invalidates this.
  const getColumnWidth = useCallback(
    (colIndex: number) => store.getColumnWidth(colIndex),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store, storeRevision],
  );

  // Page-scoped fallback for the pinned totals: folded with the SAME function
  // the group subtotals use, so the two can never disagree. It is shown
  // immediately (so the footer is never blank) and `FooterTotalsRow` labels it
  // honestly as page-scoped until the server's dataset figure lands.
  const pageAggregates = useMemo(() => {
    if (aggregations.length === 0) return undefined;
    const columnsByField = new Map(cols.map((c) => [c.data, c] as const));
    const indices = data.map((_, i) => i);
    return computeAggregates(data, indices, aggregations, columnsByField);
  }, [data, aggregations, cols]);
  const pageAggregateValues = pageAggregates?.values;
  const pageAggregateBreakdowns = pageAggregates?.breakdowns;

  // When grouped, virtualizer count is visual rows length; otherwise original row count
  // 0.14.70 — pinned rows are the last ones of `data`, drawn below the virtualised body (never while grouped).
  const pinnedCount = isGrouped ? 0 : Math.max(0, Math.min(Math.floor(pinnedBottomRows) || 0, rowCount));
  const virtualizerCount = isGrouped ? groupingResult.visualRows!.length : rowCount - pinnedCount;

  // Row height is the user's density level — the designer's Roomy 48 /
  // Medium 44 / Tight 34, Tight by default. The legacy `density` prop no
  // longer decides it: FMS tables forced 44px through `density="md"`, which is
  // what kept every list page at Medium however the design said otherwise.
  // Row height is the single number CSS cannot own: rows are absolutely
  // positioned by the virtualizer, so JS has to know it.
  // 0.14.58 — a sheet (`cellGrid`) has spreadsheet rows whatever the person's density (GEPARD-1129 mockup: 30 px).
  const dataRowHeight = cellGrid ? SHEET_ROW_HEIGHT : resolveDensityRowHeight(densityLevel);

  // Row selection (v2 checkbox column for bulk / grouped actions).
  // Selection identity must be unique per visual row — fall back to
  // `idColumnName`, but allow consumers to point at a distinct unique column
  // when `idColumnName` is a repeating entity key (see `rowKeyColumn`).
  const selectionColumnName = rowKeyColumn ?? idColumnName;
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(new Set());

  // v2 Actions column shows a kebab (•••) menu built from `rowActions`, unless
  // the consumer supplies a custom `actionsRenderer`.
  const showRowActionsMenu = !!rowActions && !actionsRenderer;
  const pageRowIds = useMemo(
    () => data
      .map((r) => (r == null ? undefined : r[selectionColumnName]))
      .filter((id) => id != null)
      .map((id) => String(id)),
    [data, selectionColumnName]
  );
  // 0.14.62 (GEPARD-1129 B20, p38 21.12): a selected row that leaves the data — deleted by a `uiConfig.bulkActions`
  // action, which the table does not await as it does `onBulkDelete` — is no longer selected, so the bar does not stay
  // on "Selected: 1" for a row that is gone. Opt-in (`uiConfig.selectionFollowsData`): many tables search and filter
  // their own rows and pass what is left as `data`, and there a search must untick nothing. A paged table keeps its
  // selection too: it can span pages.
  useEffect(() => {
    if (!selectionFollowsData || pagination) return;
    setSelectedRowIds((prev) => {
      if (prev.size === 0) return prev;
      const present = new Set(pageRowIds);
      const next = new Set(Array.from(prev).filter((id) => present.has(id)));
      if (next.size === prev.size) return prev;
      onSelectionChange?.(Array.from(next));
      return next;
    });
  }, [pageRowIds, pagination, selectionFollowsData, onSelectionChange]);
  const allSelected = pageRowIds.length > 0 && pageRowIds.every((id) => selectedRowIds.has(id));
  const someSelected = !allSelected && pageRowIds.some((id) => selectedRowIds.has(id));
  const handleToggleRowSelect = useCallback((rowId: string) => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId); else next.add(rowId);
      onSelectionChange?.(Array.from(next));
      return next;
    });
  }, [onSelectionChange]);
  const handleToggleSelectAll = useCallback(() => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      const everySelected = pageRowIds.length > 0 && pageRowIds.every((id) => next.has(id));
      if (everySelected) pageRowIds.forEach((id) => next.delete(id));
      else pageRowIds.forEach((id) => next.add(id));
      onSelectionChange?.(Array.from(next));
      return next;
    });
  }, [pageRowIds, onSelectionChange]);
  // Toggle every row in a group: select all unless they're already all selected.
  const handleToggleGroupSelect = useCallback((groupRowIds: string[]) => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      const everySelected = groupRowIds.length > 0 && groupRowIds.every((id) => next.has(id));
      if (everySelected) groupRowIds.forEach((id) => next.delete(id));
      else groupRowIds.forEach((id) => next.add(id));
      onSelectionChange?.(Array.from(next));
      return next;
    });
  }, [onSelectionChange]);

  // Grouped (bulk) actions — surfaced when >1 row is selected.
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  // Holds the last visible selection count so the bar can finish its close
  // animation showing the real number instead of flashing "1 selected".
  const bulkBarCountRef = useRef(0);
  /**
   * The selection bar's live height (0 closed, ~52 px open, anything between
   * while it animates). A `'content'` table caps its ROWS region at
   * `maxHeight`; without taking the bar off that cap, opening it made the
   * whole table 52 px taller than its slot — on a Pulpit pane the selected
   * row was painted below the totals footer and outside the pane (WIW A5).
   */
  const [bulkBarHeight, setBulkBarHeight] = useState(0);
  const bulkBarObserver = useRef<ResizeObserver | null>(null);
  // A callback ref: the observer lives exactly as long as the bar's element, not one per render.
  const bulkBarRef = useCallback((el: HTMLDivElement | null) => {
    bulkBarObserver.current?.disconnect();
    bulkBarObserver.current = null;
    if (!el) {
      setBulkBarHeight(0);
      return;
    }
    const measure = () => setBulkBarHeight(Math.round(el.getBoundingClientRect().height));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    bulkBarObserver.current = new ResizeObserver(measure);
    bulkBarObserver.current.observe(el);
  }, []);
  const clearSelection = useCallback(() => {
    setSelectedRowIds(new Set());
    onSelectionChange?.([]);
  }, [onSelectionChange]);
  const handleBulkDelete = useCallback(async () => {
    if (!onBulkDelete) return;
    const ids = Array.from(selectedRowIds);
    if (ids.length === 0) return;
    setIsBulkDeleting(true);
    try {
      await onBulkDelete(ids);
      // Resolved → rows deleted; drop the now-stale selection.
      clearSelection();
    } catch {
      // Rejected → cancelled from the confirm modal; keep the selection.
    } finally {
      setIsBulkDeleting(false);
    }
  }, [onBulkDelete, selectedRowIds, clearSelection]);

  // `fitRows` — a measured row's height is cached under the ROW'S ID, not its position, so a sort, a filter
  // or a reload carries each row's height with it instead of handing row 3's height to whatever row is now third.
  // Group header and summary rows are never measured (fixed height) and keep keys of their own. Off, the key stays
  // the virtualiser's default (the index), exactly as before.
  const getRowItemKey = useCallback(
    (index: number): string | number => {
      if (isGrouped) {
        const vr = groupingResult.visualRows![index];
        if (!vr) return index;
        if (vr.type === 'groupHeader') return `gh:${vr.groupKey}`;
        if (vr.type === 'groupSummary') return `gs:${vr.groupKey}`;
        const id = data[vr.dataIndex]?.[selectionColumnName];
        return id == null ? `di:${vr.dataIndex}` : `r:${String(id)}`;
      }
      const id = store.getRowData(index)?.[selectionColumnName];
      return id == null ? index : `r:${String(id)}`;
    },
    // `storeRevision` — the store reorders rows in place (a sort), so the key at an index changes with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isGrouped, groupingResult.visualRows, data, store, selectionColumnName, storeRevision],
  );
  // A row is never shorter than the density's row height, whatever the measurement says — a row caught detached or
  // mid-layout reads 0 px, and stacking the next rows on a 0 px row would overlap them.
  const measureRowElement = useCallback(
    (element: Element, entry: ResizeObserverEntry | undefined, instance: Parameters<typeof measureVirtualElement>[2]) =>
      Math.max(dataRowHeight, measureVirtualElement(element, entry, instance)),
    [dataRowHeight],
  );
  const rowVirtualizer = useVirtualizer({
    count: virtualizerCount,
    getScrollElement: () => tableRef?.current,
    // Group headers share the data-row height so the grouped band lines up
    // with the rest of the rows (same pill height + inter-row gap).
    estimateSize: () => dataRowHeight,
    overscan: 10,
    ...(fitRows ? { getItemKey: getRowItemKey, measureElement: measureRowElement } : {}),
  });

  // `measure()` empties the virtualiser's size cache. With fitted rows that alone would put every MOUNTED row back
  // at the estimate until it happened to resize (a mounted row is measured when it mounts and when its box changes,
  // not when the cache is emptied), so the mounted rows are measured again at once.
  // `getVirtualItems()` first: `measure()` only empties the cache and the virtualiser recomputes the rows' places
  // lazily, so a row measured straight after it is compared with its OLD place's size, reads as unchanged and is
  // dropped — and the next recompute then falls back to the estimate (seen in Chrome: 301 px rows stacked 34 px apart).
  const remeasureRows = useCallback(() => {
    rowVirtualizer.measure();
    if (!fitRows) return;
    rowVirtualizer.getVirtualItems();
    tableRef?.current
      ?.querySelectorAll<HTMLElement>('tbody > tr[data-fit-row][data-index]')
      .forEach((el) => rowVirtualizer.measureElement(el));
  }, [rowVirtualizer, fitRows, tableRef]);

  // Row height is the one density value CSS cannot own (rows are absolutely
  // positioned by the virtualiser, which caches item sizes), so a density
  // switch must invalidate that cache SYNCHRONOUSLY — before paint. The 50ms
  // timer below is for the fullscreen re-parent, which genuinely needs the DOM
  // to settle; using it here would paint one frame of overlapping rows.
  useLayoutEffect(() => {
    remeasureRows();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataRowHeight, fitRows]);

  // Re-measure when fullscreen state or row density changes
  useEffect(() => {
    // Small delay to ensure DOM is ready after fullscreen transition
    const timer = setTimeout(() => {
      remeasureRows();
    }, 50);
    return () => clearTimeout(timer);
  }, [isFullscreen, dataRowHeight, remeasureRows]);

  const virtualRows = rowVirtualizer.getVirtualItems();

  // -------------------- HANDLERS --------------------
  // Anchor Defect 5: these factories return the callbacks that are passed into
  // every mounted `VirtualRow` (`onCellSave`, `onSaveNewRow`, `onCancelNewRow`,
  // `onRowHeaderDoubleClick`). Constructing them in the render body gave each a
  // fresh identity on EVERY render, which defeated `VirtualRow`'s `React.memo`
  // outright — a keystroke in the filter box re-rendered every mounted row and
  // therefore every mounted cell.
  //
  // They are memoised over exactly what they close over. `store`, `tableRef`
  // and `dragStateRef` are stable for the table's lifetime; `cols` changes only
  // on a perspective reorder/show-hide, which genuinely must rebuild them (the
  // handlers index into `cols`). No mutable state is captured, so there is no
  // stale-closure hazard here — a factory that captured React state instead of
  // reading it from the store would need a ref, not a wider dep list.
  const { handleCellSave: handleCellSaveBase } = useMemo(
    () => createCellHandlers(store, cols, tableRef, idColumnName),
    [store, cols, tableRef, idColumnName],
  );
  const hasFormulaColumns = useMemo(() => cols.some((c) => isFormulaColumnKey(c.data)), [cols]);
  // A formula cell reads OTHER columns of its row, but `setCellValue` bumps only
  // the edited cell's revision — so editing an input left the calculated column
  // showing a stale number until something else forced a repaint. Repainting the
  // row is the fix; widening `setCellValue` would make every write pay for a
  // feature almost no view uses. The evaluator's cache is already correct under
  // in-place mutation, so this is purely a repaint trigger.
  const handleCellSave = useCallback(
    (row: number, col: number, newValue: any, clearEditing: boolean = true) => {
      handleCellSaveBase(row, col, newValue, clearEditing);
      if (hasFormulaColumns) store.bumpRowRevisions(row, cols.length);
    },
    [handleCellSaveBase, hasFormulaColumns, store, cols.length],
  );
  const { handleAddRow, handleSaveNewRow, handleCancelNewRow } = useMemo(
    () => createRowHandlers(store, cols, tableRef),
    [store, cols, tableRef],
  );
  const dragHandlers = useMemo(
    () => createDragHandlers(store, cols, dragStateRef),
    [store, cols],
  );
  const { handleMouseDown, handleMouseMove, handleMouseUp, handleDoubleClick } = useMemo(
    () => createMouseHandlers(store, cols, dragStateRef, dragHandlers),
    [store, cols, dragHandlers],
  );

  // Perspective handlers. Created BEFORE the column-header handlers because the
  // header's sort click writes through `handleSortRulesChange` — sort has exactly
  // one owner (see the `sortState` projection above).
  const {
    handleColumnVisibilityChange,
    handleColumnOrderChange,
    handleFiltersChange,
    handleSortRulesChange,
    handleGroupRulesChange,
    handleAggregationsChange,
    handleLookupColumnsChange,
    handleRollupColumnsChange,
    handleFormulasChange,
    handleConditionalFormatsChange,
    handleDateFormatChange,
    handleSavePerspective,
    handlePerspectiveSelect,
    handlePerspectiveRename,
    handlePerspectiveDelete,
    handlePerspectiveDuplicate,
    handlePerspectiveSetDefault,
    handlePerspectivePublish,
    handlePerspectiveTemplateCopy,
  } = useMemo(
    () =>
      createPerspectiveHandlers({
        tableRef,
        columns: baseColumns,
        savedPerspectives,
        activePerspectiveId,
        setVisibleColumns,
        setHiddenColumns,
        setFilters,
        setSortRules,
        setGroupRules,
        setAggregations,
        setLookupColumns,
        setRollupColumns,
        setFormulas,
        setConditionalFormats,
        setFrozenColumns,
        applyGroupFold: keepsFold ? (fold: GroupFold | undefined) => setGroupFold(fold ?? startFold) : undefined,
        setDateFormat,
        setInternalActivePerspectiveId,
        defaultHiddenColumns: initialHiddenColumns,
        defaultGrouping,
        // The grid already shows what it saves: mark the saved row as applied, or the active id moving onto the new
        // row would apply it again over whatever the person did since.
        persistPerspective: ownLayoutEnabled
          ? (perspective: PerspectiveConfig) => { appliedPerspectiveRef.current = ownBase.view?.id ?? perspective.id; ownBase.save(perspective); }
          : undefined,
      }),
    // The `set*` functions are React state setters (stable by contract) plus
    // `setInternalActivePerspectiveId`; only the data inputs can change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tableRef, baseColumns, savedPerspectives, activePerspectiveId, initialHiddenColumns, defaultGrouping, ownLayoutEnabled, ownBase.save, startFold, keepsFold],
  );

  /**
   * "Reset to defaults" on the base tab.
   *
   * EMPTIES this user's base-view row rather than deleting it. The upstream
   * `perspectives` table soft-deletes (sets `deleted_at`) while its unique index
   * on `(user_id, tenant_id, organization_id, table_id, name)` ignores that
   * column — so a deleted row keeps owning the reserved `__base__` name and the
   * NEXT save would fail with a duplicate-key 500, permanently. Verified live
   * before this was written, not assumed.
   *
   * An empty `columnOrder` is exactly "no column personalization": both
   * `apiToDynamicTable` and `resolvePerspectiveState` already fall back to the
   * table's own defaults for it, so the row also does not freeze the user at
   * today's column set the way an explicit list would.
   */
  const handleBaseViewReset = useCallback(() => {
    if (!baseViewPerspective) return;
    handleSavePerspective({
      id: baseViewPerspective.id,
      name: BASE_VIEW_PERSPECTIVE_NAME,
      isBaseView: true,
      columns: { visible: [], hidden: [] },
      filters: [],
      sorting: [],
      // The table's OWN default grouping, not []: an empty list on a base row reads as "the person ungrouped it"
      // (resolvePerspectiveState keeps a base row's grouping), so a reset table opened ungrouped on the next visit
      // with "Widok zmieniony" (GEPARD-283 sweep, pc2 w1:p6: offer pricing, Finanse › Pozycje, bundle drawer).
      grouping: defaultGrouping ?? [],
      aggregations: [],
      lookupColumns: [],
      rollupColumns: [],
      formulas: [],
      conditionalFormats: [],
      dateFormat: undefined,
    });
    // Repaint the coded defaults immediately; the row we just wrote resolves to
    // the same thing once the host refetches.
    const next = resolvePerspectiveState({
      baseColumns,
      perspective: null,
      defaultHiddenColumns: initialHiddenColumns,
      defaultGrouping,
    });
    setVisibleColumns(next.visibleColumns);
    setHiddenColumns(next.hiddenColumns);
    setFilters(next.filters);
    setSortRules(next.sortRules);
    setGroupRules(next.groupRules);
    setAggregations(next.aggregations);
    setLookupColumns(next.lookupColumns);
    setRollupColumns(next.rollupColumns);
    setFormulas(next.formulas);
    setConditionalFormats(next.conditionalFormats);
    setFrozenColumns(new Set(next.frozenColumns));
    if (keepsFold) setGroupFold(startFold);
    setDateFormat(next.dateFormat);
  }, [baseViewPerspective, handleSavePerspective, startFold, keepsFold, baseColumns, initialHiddenColumns, defaultGrouping]);

  /**
   * A sort chosen on the DEFAULT tab (header click, column menu) is part of the person's own default view: written to
   * their `__base__` row like a hidden or moved column, so the rows come back in that order next time (owner, 15.11:
   * "nothing is saved until the person changes the sorting, hides a column…"). A named view keeps its saved sort —
   * changing it there is an edit of the view, done in Configure view, as before. Silent, like every autosave here.
   */
  const persistBaseSort = useCallback((rules: SortRule[]) => {
    if (controlledActiveId === undefined) return;
    const onBase = !activePerspectiveId || activePerspectiveId === baseViewPerspective?.id;
    if (!onBase) return;
    if (baseViewPerspective) {
      handleSavePerspective({ ...baseViewPerspective, sorting: rules }, true);
      return;
    }
    if (activePerspectiveId) return;
    ownBaseMintRef.current = true;
    handleSavePerspective(
      {
        id: generatePerspectiveId(),
        name: BASE_VIEW_PERSPECTIVE_NAME,
        isBaseView: true,
        columns: { visible: visibleColumns, hidden: hiddenColumns },
        // Without the header funnel's rules: they are temporary (see `withoutQuickFilters`).
        filters: withoutQuickFilters(filters),
        sorting: rules,
        grouping: groupRules,
        ...foldToKeep,
        aggregations,
        lookupColumns,
        rollupColumns,
        formulas,
        conditionalFormats,
        frozenColumns: [...frozenColumns],
        dateFormat,
        viewMode,
      },
      true,
    );
  }, [controlledActiveId, activePerspectiveId, baseViewPerspective, handleSavePerspective, visibleColumns, hiddenColumns,
    filters, groupRules, foldToKeep, aggregations, lookupColumns, rollupColumns, formulas, conditionalFormats, frozenColumns,
    dateFormat, viewMode]);

  // Header click / column menu land here (the Configure View drawer edits `sortRules` itself and saves with the view).
  const handleSortDirectionChange = useCallback(
    (colIndex: number, direction: 'asc' | 'desc' | null) => {
      const col = cols[colIndex];
      if (!col) return;
      const rules: SortRule[] = direction === null
        ? []
        : [{ id: generateSortRuleId(), field: col.data, direction }];
      handleSortRulesChange(rules);
      persistBaseSort(rules);
    },
    [cols, handleSortRulesChange, persistBaseSort],
  );

  const { handleColumnSort, handleColumnHeaderDoubleClick, handleColumnHeaderMouseDown } = useMemo(
    () =>
      createColumnHeaderHandlers(
        store,
        cols,
        tableRef,
        sortState,
        handleSortDirectionChange,
        setContextMenu,
        columnActions,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store, cols, tableRef, sortState, handleSortDirectionChange, columnActions],
  );
  // 0.14.71 — `headerClick: 'sort'`: numbers start high → low, text A → Z; the second click reverses, the third clears.
  const handleHeaderSortClick = useCallback(
    (colIndex: number) => {
      const col = cols[colIndex];
      if (!col) return;
      const first: 'asc' | 'desc' = col.type === 'numeric' ? 'desc' : 'asc';
      const next: 'asc' | 'desc' | null =
        sortState.columnIndex !== colIndex || sortState.direction === null
          ? first
          : sortState.direction === first
            ? (first === 'asc' ? 'desc' : 'asc')
            : null;
      handleSortDirectionChange(colIndex, next);
      dispatch<ColumnSortEvent>(tableRef.current as HTMLElement, TableEvents.COLUMN_SORT, {
        columnIndex: colIndex,
        columnName: col.data,
        direction: next,
      });
    },
    [cols, sortState, handleSortDirectionChange, tableRef],
  );
  // `handleRowHeaderDoubleClick` is a `VirtualRow` prop — memoised for the same
  // reason as the cell handlers. NOTE: `rowActions` is consumer-supplied; a
  // consumer that passes an inline arrow re-creates this every render, and also
  // hands `VirtualRow` a fresh `rowActions` prop directly, so the memo is
  // defeated from the outside. That is a consumer-side fix, not a grid one.
  const { handleRowHeaderDoubleClick } = useMemo(
    () => createRowHeaderHandlers(store, tableRef, setContextMenu, rowActions),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store, tableRef, rowActions],
  );
  const { handleContextMenuAction, handleContextMenuClose } = useMemo(
    () =>
      createContextMenuHandlers(store, cols, tableRef, contextMenu, setContextMenu, onRowAction),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store, cols, tableRef, contextMenu, onRowAction],
  );

  // v2 Actions column: the kebab (•••) button opens the same row menu the
  // right-click context menu uses, anchored below the button.
  const handleRowActionsMenu = useCallback((e: React.MouseEvent, rowIndex: number) => {
    if (!rowActions) return;
    const rowData = store.getRowData(rowIndex);
    const actions = rowActions(rowData, rowIndex);
    if (!actions.length) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    // With no room to the right it opens to the left of the ⋯ column, never over it: opened from the button's right edge
    // it lay on the next rows' ⋯, and a click meant for row 3's ⋯ ran row 2's first action (GEPARD-1129 B4).
    setContextMenu({ isOpen: true, position: { x: rect.right, y: rect.bottom + 4, leftOf: rect.left - 4 }, actions, type: 'row', index: rowIndex });
  }, [rowActions, store]);
  // Latest-callback ref so the resize handlers (created here) can persist widths
  // via the persistence hook, which is set up later in the body (it needs the
  // ordered `cols` and must register its apply-effect after store.setColumns).
  const persistColumnWidthRef = useRef<(colIndex: number) => void>(() => {});
  const { handleResizeStart } = useMemo(
    () => createResizeHandlers(store, (colIndex) => persistColumnWidthRef.current(colIndex)),
    [store],
  );
  // Columns the user has manually resized — excluded from badge auto-fit so we
  // never fight a deliberate width.
  const userResizedColsRef = useRef<Set<number>>(new Set());
  // Badge auto-fit cache: stable `col.data` key → fitted width. Model-held, so
  // it answers for unmounted columns and survives a perspective reorder.
  const badgeFitRef = useRef<Map<string, number>>(new Map());

  // Sync columns to store when they change (e.g., perspective reorder/hide/show).
  // This ensures setCellValue uses the correct field mapping. Before the paint and before
  // the fill below: the store's widths are keyed by index, so a view switch painted one
  // frame of the new columns at the old view's widths (owner, 23.10: no width flicker).
  useLayoutEffect(() => {
    store.setColumns(cols);
  }, [cols, store]);

  // -------------------- FILL THE CONTAINER --------------------
  // The sum of the DECLARED widths — what the fill measures against. Re-running
  // the fill when it moves is what makes a hand resize, a badge auto-fit or a
  // restored saved width redistribute whatever is left over.
  const declaredTotalWidth = useMemo(
    () => cols.reduce((sum, _, idx) => sum + store.getBaseColumnWidth(idx), 0) + furnitureWidth,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cols, store, furnitureWidth, storeRevision],
  );

  /**
   * Fill the container when the declared widths do not (see
   * `utils/columnFill.ts` for the arithmetic and, more importantly, for why it
   * IS arithmetic rather than `width: 100%`).
   *
   * The surplus is written into the store as resolved PIXELS, so every column
   * keeps an honest declared width — which is precisely what lets column
   * virtualization stay ON while the grid fills the width. Those two used to be
   * mutually exclusive.
   *
   * No feedback loop, by construction: the target is the scroller's own
   * `clientWidth`, so a filled row can never widen the scroller, and
   * `setColumnStretch` notifies nobody when the distribution did not move.
   */
  const applyColumnFill = useCallback(() => {
    const el = tableRef.current;
    if (!el) return;
    const rigid = new Set<number>();
    cols.forEach((col, idx) => {
      // Pinned / frozen columns keep their exact width (sticky offsets depend
      // on it), and so does any column the user sized by hand.
      if (col.sticky || frozenColumns.has(col.data) || userResizedColsRef.current.has(idx)) {
        rigid.add(idx);
      }
    });
    // `stretchColumns: false` — free space stays empty at the right, as in a spreadsheet; a few px too many still fit.
    const free = el.clientWidth - cols.reduce((sum, _, idx) => sum + store.getBaseColumnWidth(idx), furnitureWidth);
    store.setColumnStretch(
      !stretchColumns && free >= 0 ? new Map() : computeColumnFill({
        widths: cols.map((_, idx) => store.getBaseColumnWidth(idx)),
        rigid,
        noShrink: new Set(cols.flatMap((col, idx) => (badgeFitRef.current.has(col.data) ? [idx] : []))),
        furnitureWidth,
        containerWidth: el.clientWidth,
      }),
    );
  }, [cols, store, frozenColumns, furnitureWidth, tableRef, stretchColumns]);

  useLayoutEffect(() => {
    applyColumnFill();
    const el = tableRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    // Re-run on container resize: a browser-window resize, the split view
    // opening, a sidebar collapsing — all of them change what "full width" is.
    // Applied before the paint the resize belongs to: a state update from an observer
    // otherwise renders a frame later, and that frame shows the columns unfilled.
    const ro = new ResizeObserver(() => flushSync(applyColumnFill));
    ro.observe(el);
    return () => ro.disconnect();
    // `isFullscreen` re-parents the scroller, so the observer must move with it.
  }, [applyColumnFill, declaredTotalWidth, isFullscreen, tableRef]);

  // -------------------- MODERN LAYOUT COLUMN MENU HANDLERS --------------------
  const handleModernSortAsc = useCallback(
    (colIndex: number) => handleSortDirectionChange(colIndex, 'asc'),
    [handleSortDirectionChange],
  );

  const handleModernSortDesc = useCallback(
    (colIndex: number) => handleSortDirectionChange(colIndex, 'desc'),
    [handleSortDirectionChange],
  );

  const handleModernSortClear = useCallback(
    (colIndex: number) => handleSortDirectionChange(colIndex, null),
    [handleSortDirectionChange],
  );

  const handleModernFilterByField = useCallback((colIndex: number) => {
    const col = cols[colIndex];
    if (!col) return;
    // Add a new empty filter row for this field
    const newFilter: FilterRow = {
      id: `filter-${Date.now()}`,
      field: col.data,
      operator: 'contains',
      values: [],
    };
    handleFiltersChange([...filters, newFilter]);
    // Open the configure view panel with filters section expanded. It inherits
    // the CURRENT context: opened from the base tab, saving keeps the user's
    // Default view rather than insisting on a name for it.
    setEditingPerspectiveId(null);
    setConfigureBaseView(!activePerspectiveId || activePerspectiveId === baseViewPerspective?.id);
    setConfigPanelInitialSection('filters');
    setConfigPanelOpen(true);
  }, [cols, filters, handleFiltersChange, activePerspectiveId, baseViewPerspective]);

  /**
   * A16 / ledger 7.11 / HEDGE-7 — write a COLUMN LAYOUT change THROUGH to this
   * user's view.
   *
   * Two entry points land here, and they are the two that change the layout
   * from OUTSIDE the Configure View drawer: a header drag (or its "Move
   * left/right" menu twin) and the column menu's "Hide field". Both used to
   * move `visibleColumns`/`hiddenColumns` only, which is in-memory state, so the
   * change was gone on the next reload and the only way to keep it was to
   * reopen the drawer and press Save. Column layout is per-user personalization
   * (decision of 2026-08-03) and each of these IS the user's explicit act —
   * nothing else should be needed to keep it.
   *
   * The drawer deliberately does NOT come through here: it owns a Save/Cancel
   * pair whose Cancel reverts the live preview, so writing on every toggle
   * would break the contract the panel documents at its snapshot ref.
   *
   * The payload is built from the SAVED row, not from live table state, with
   * only `columns` replaced. That is the whole point: ad-hoc quick filters stay
   * ephemeral (A2/D6), so persisting the grid's current `filters`/`sortRules`
   * here would quietly promote a throwaway funnel tick into the saved view just
   * because the user nudged a column afterwards.
   *
   * With no saved row yet we are necessarily on the base ("Default view") tab —
   * every named view has a row by construction — so we mint the base row the
   * same way `handleBaseViewReset` and the drawer's base-view Save do, carrying
   * ONLY the column layout.
   *
   * WHOSE VIEW THIS TOUCHES (the HEDGE-5 worry, answered): a `perspectives` row
   * is keyed by `(user_id, tenant_id, organization_id, table_id, name)` and the
   * base row is no exception — the reserved `__base__` name is per user. So the
   * shared-looking "Default view" tab is in fact this user's own personalization
   * of it, and an autosave here cannot change what anyone else sees. The only
   * role-scoped rows are `role_perspectives`, written solely by the explicit
   * Publish action.
   */
  const persistColumnLayout = useCallback((visible: string[], hidden: string[]) => {
    // Only when a host actually owns perspectives. `controlledActiveId` is
    // `undefined` exactly when nobody passed `activePerspectiveId` — an
    // uncontrolled grid (a drawer sub-table, a Storybook story) has nowhere to
    // save to, and should not mint a base-view row on the first drag.
    if (controlledActiveId === undefined) return;
    const target = activePerspectiveId
      ? savedPerspectives.find(p => p.id === activePerspectiveId) ?? null
      : baseViewPerspective;
    if (target) {
      handleSavePerspective({ ...target, columns: { visible, hidden } }, true);
      return;
    }
    if (activePerspectiveId) return; // a named view whose row hasn't loaded — don't invent one
    ownBaseMintRef.current = true;
    handleSavePerspective(
      {
        id: generatePerspectiveId(),
        name: BASE_VIEW_PERSPECTIVE_NAME,
        isBaseView: true,
        columns: { visible, hidden },
        // FROM THE LIVE STATE — same rule as the view-mode switch below. A
        // column drag records a column order and a "Hide field" records a
        // column set; neither is a statement that the user wanted their
        // filters, sorting and grouping thrown away, and writing empty literals
        // here made it exactly that. The header funnel's rules are the one
        // exception: they are temporary and stay out of the row.
        filters: withoutQuickFilters(filters),
        sorting: sortRules,
        grouping: groupRules,
        ...foldToKeep,
        aggregations,
        lookupColumns,
        rollupColumns,
        formulas,
        conditionalFormats,
        dateFormat,
        viewMode,
      },
      true,
    );
  }, [activePerspectiveId, controlledActiveId, savedPerspectives, baseViewPerspective, handleSavePerspective,
      filters, sortRules, groupRules, foldToKeep, aggregations, lookupColumns, rollupColumns, formulas,
      conditionalFormats, dateFormat, viewMode]);

  /**
   * HEDGE-102 — write a FREEZE change through to this user's view.
   *
   * Deliberately a sibling of `persistColumnLayout` above rather than a shared
   * generic: the two agree on how to find the target row, and differ on the one
   * thing that matters — which key the freshly minted base row carries. Folding
   * them together would mean a `Partial<PerspectiveConfig>` threaded through a
   * mint block whose whole point is being explicit about what it writes, and
   * that block already carries a comment about what writing empty literals here
   * cost last time.
   *
   * Whose view this touches is the same answer as above and it was checked
   * against the schema, not assumed: `perspectives` is unique on
   * `(user_id, tenant_id, organization_id, table_id, name)` with `user_id NOT
   * NULL`, so the shared-looking "Default view" is this user's own row.
   * `role_perspectives` is the only role-scoped surface and only Publish writes
   * it — one user pinning a column cannot move anyone else's grid.
   */
  const persistFrozenColumns = useCallback((next: Set<string>) => {
    if (controlledActiveId === undefined) return;
    const frozen = [...next];
    const target = activePerspectiveId
      ? savedPerspectives.find(p => p.id === activePerspectiveId) ?? null
      : baseViewPerspective;
    if (target) {
      handleSavePerspective({ ...target, frozenColumns: frozen }, true);
      return;
    }
    if (activePerspectiveId) return; // a named view whose row hasn't loaded — don't invent one
    ownBaseMintRef.current = true;
    handleSavePerspective(
      {
        id: generatePerspectiveId(),
        name: BASE_VIEW_PERSPECTIVE_NAME,
        isBaseView: true,
        columns: { visible: visibleColumns, hidden: hiddenColumns },
        frozenColumns: frozen,
        // Same rule as the column-layout mint: pinning a column is not a
        // statement that the user wanted their filters and sorting discarded.
        // The header funnel's temporary rules stay out, as there.
        filters: withoutQuickFilters(filters),
        sorting: sortRules,
        grouping: groupRules,
        ...foldToKeep,
        aggregations,
        lookupColumns,
        rollupColumns,
        formulas,
        conditionalFormats,
        dateFormat,
        viewMode,
      },
      true,
    );
  }, [activePerspectiveId, controlledActiveId, savedPerspectives, baseViewPerspective,
      handleSavePerspective, visibleColumns, hiddenColumns, filters, sortRules, groupRules, foldToKeep,
      aggregations, lookupColumns, rollupColumns, formulas, conditionalFormats, dateFormat,
      viewMode]);

  /**
   * Fold or open a group. The person's own act, so the view keeps it, silently, like a pinned column: the active saved
   * view, or their default view (GEPARD-1176: a folder's documents by kind opened with every kind unfolded each time).
   * Not on a table whose groups start folded by design (`groupsStartCollapsed`, e.g. collections by client): opening
   * one there is reading, and the next visit starts folded again. Nor on one that did not ask for it (`rememberGroupFold`). The finder's reveal is not saved either.
   */
  const handleGroupToggle = useCallback((groupKey: string) => {
    const next = toggleGroupFold(groupFold, groupKey);
    setGroupFold(next);
    if (controlledActiveId === undefined || !keepsFold) return;
    const target = activePerspectiveId
      ? savedPerspectives.find(p => p.id === activePerspectiveId) ?? null
      : baseViewPerspective;
    if (target) {
      handleSavePerspective({ ...target, groupFold: next }, true);
      return;
    }
    if (activePerspectiveId) return; // a named view whose row hasn't loaded — don't invent one
    ownBaseMintRef.current = true;
    handleSavePerspective(
      {
        id: generatePerspectiveId(),
        name: BASE_VIEW_PERSPECTIVE_NAME,
        isBaseView: true,
        columns: { visible: visibleColumns, hidden: hiddenColumns },
        filters: withoutQuickFilters(filters),
        sorting: sortRules,
        grouping: groupRules,
        aggregations,
        lookupColumns,
        rollupColumns,
        formulas,
        conditionalFormats,
        frozenColumns: [...frozenColumns],
        groupFold: next,
        dateFormat,
        viewMode,
      },
      true,
    );
  }, [groupFold, keepsFold, activePerspectiveId, controlledActiveId, savedPerspectives, baseViewPerspective,
      handleSavePerspective, visibleColumns, hiddenColumns, filters, sortRules, groupRules, aggregations, lookupColumns,
      rollupColumns, formulas, conditionalFormats, frozenColumns, dateFormat, viewMode]);

  /**
   * "Configure view" → Save. The panel knows nothing of the pinned columns and the folded groups, so its save dropped
   * both from the view; they go in as they are on screen.
   */
  const handleConfiguredSave = useCallback((draft: PerspectiveConfig) => {
    handleSavePerspective({ ...draft, frozenColumns: [...frozenColumns], ...foldToKeep });
  }, [handleSavePerspective, frozenColumns, foldToKeep]);

  /**
   * Pin or unpin a column. The user's explicit act, so it saves itself — the
   * same contract the header drag and "Hide field" got in HEDGE-7.
   */
  const handleModernFreezeToggle = useCallback((colIndex: number) => {
    const col = cols[colIndex];
    if (!col) return;
    // `next` is computed OUTSIDE the state updater and the handler depends on
    // `frozenColumns`, so the closure is always the committed value. Persisting
    // from inside the updater would have been tidier to read and wrong: React
    // may invoke an updater twice (StrictMode does in development), and a save
    // is not a pure function of the previous state.
    const next = new Set(frozenColumns);
    if (next.has(col.data)) {
      next.delete(col.data);
    } else {
      next.add(col.data);
    }
    setFrozenColumns(next);
    persistFrozenColumns(next);
  }, [cols, frozenColumns, persistFrozenColumns]);

  /**
   * A16 — commit a header drag (or a "Move left/right" menu click).
   *
   * Both indices address `cols` — the VIEW order. The write happens on
   * `visibleColumns`, the persisted key array, and is done by KEY, not by
   * position: `visibleColumns` may legitimately carry keys that `baseColumns`
   * has not produced a column for yet (a linked or calculated column added by
   * the perspective), and those must survive a reorder untouched.
   *
   * Column order is PER-USER: it lands in the active view's `columns.visible`,
   * which the perspectives API stores against this user's row.
   */
  const handleColumnReorder = useCallback((fromIndex: number, toIndex: number) => {
    const fromCol = cols[fromIndex];
    const toCol = cols[toIndex];
    if (!fromCol || !toCol || fromIndex === toIndex) return;
    const fromKey = fromCol.data;
    const toKey = toCol.data;
    const fi = visibleColumns.indexOf(fromKey);
    const ti = visibleColumns.indexOf(toKey);
    if (fi < 0 || ti < 0 || fi === ti) return;
    const next = visibleColumns.slice();
    next.splice(fi, 1);
    next.splice(ti, 0, fromKey);
    // Goes through the same writer the Configure View drawer uses, so the host
    // gets its PERSPECTIVE_CHANGE and the two entry points cannot drift.
    handleColumnVisibilityChange(next, hiddenColumns);
    persistColumnLayout(next, hiddenColumns);
  }, [cols, visibleColumns, hiddenColumns, handleColumnVisibilityChange, persistColumnLayout]);

  /**
   * HEDGE-7 — "Hide field" in the column menu, written THROUGH to this user's
   * view.
   *
   * This is the reported defect, and it is a MISSING CALL, not a missing
   * mechanism: hiding a column moved `visibleColumns`/`hiddenColumns` and
   * stopped there, so nothing ever reached the server and a reload brought the
   * column straight back. The user got no undo prompt, no dirty marker and no
   * Save button, so the change looked done — which is exactly how the reporter
   * described it ("it went back to the earlier settings", not "I didn't save").
   *
   * It now takes the same route a "Move left" already takes: `persistColumnLayout`,
   * silent, into this user's own perspective row. One writer, three callers.
   *
   * The mirror action — putting the column back — lives in the Configure View
   * drawer's "Hide fields" section and persists on that drawer's Save. It is not
   * routed through here on purpose; see the note on `persistColumnLayout`.
   */
  const handleModernHideField = useCallback((colIndex: number) => {
    const col = cols[colIndex];
    if (!col) return;
    // Idempotent: a double-fire must not push the same key into `hiddenColumns`
    // twice, which would survive the round trip and show up as a duplicate row
    // in the drawer's field list.
    if (!visibleColumns.includes(col.data)) return;
    const newVisible = visibleColumns.filter(k => k !== col.data);
    const newHidden = hiddenColumns.includes(col.data) ? hiddenColumns : [...hiddenColumns, col.data];
    handleColumnVisibilityChange(newVisible, newHidden);
    persistColumnLayout(newVisible, newHidden);
  }, [cols, visibleColumns, hiddenColumns, handleColumnVisibilityChange, persistColumnLayout]);

  /**
   * The view switcher — write the chosen mode THROUGH to this user's view.
   *
   * Deliberately the same mechanism as `persistColumnLayout`, and for the same
   * reason: clicking the switcher IS the user's explicit act, and a mode that
   * is gone on the next reload is not a property of the view, it is a mood.
   *
   * The payload is built from the SAVED row with only `viewMode` replaced —
   * never from live table state — so switching to the grid cannot quietly
   * promote an ad-hoc quick filter into the saved view. Same trap the column
   * drag documents above; same answer.
   *
   * `silent` because one toast per switch is noise, not feedback. A FAILED
   * write is still reported.
   *
   * With no saved row we are on the base ("Default view") tab by construction,
   * so the base row is minted carrying only the mode. With no perspectives at
   * all (an uncontrolled grid — a drawer sub-table, a story) the mode is still
   * applied, just not persisted: there is nowhere to persist it to, and
   * refusing to switch would be worse than forgetting.
   */
  const handleViewModeChange = useCallback((mode: TableViewMode) => {
    setViewMode(mode);
    onViewModeChange?.(mode);
    if (controlledActiveId === undefined) return;
    const target = activePerspectiveId
      ? savedPerspectives.find(p => p.id === activePerspectiveId) ?? null
      : baseViewPerspective;
    if (target) {
      handleSavePerspective({ ...target, viewMode: mode }, true);
      return;
    }
    if (activePerspectiveId) return; // a named view whose row hasn't loaded — don't invent one
    /**
     * Mint the base row FROM THE LIVE STATE, not from empty literals.
     *
     * This used to write `filters: []`, `sorting: []`, `grouping: []` and a bare
     * `dateFormat: undefined` alongside the real column lists — so flipping
     * list↔grid persisted an "everything cleared" view over whatever the user
     * had on screen, and the next perspective read applied it back. Filters and
     * sorting survived the round trip only because the host owns those; the
     * GROUPING did not, and a table that opens grouped lost its sections the
     * first time anyone touched the view switcher.
     *
     * Measured on the documents list: grouped by case in the table, one click
     * to Grid, and `groupRules` came back `[]`.
     *
     * The switcher's job is to record the MODE. Everything else about the view
     * belongs to the view and travels unchanged — except the header funnel's
     * temporary rules, which no silent write keeps.
     */
    ownBaseMintRef.current = true;
    handleSavePerspective(
      {
        id: generatePerspectiveId(),
        name: BASE_VIEW_PERSPECTIVE_NAME,
        isBaseView: true,
        columns: { visible: visibleColumns, hidden: hiddenColumns },
        filters: withoutQuickFilters(filters),
        sorting: sortRules,
        grouping: groupRules,
        ...foldToKeep,
        aggregations,
        lookupColumns,
        rollupColumns,
        formulas,
        conditionalFormats,
        dateFormat,
        viewMode: mode,
      },
      true,
    );
  }, [
    controlledActiveId,
    activePerspectiveId,
    savedPerspectives,
    baseViewPerspective,
    handleSavePerspective,
    visibleColumns,
    hiddenColumns,
    filters,
    sortRules,
    groupRules, foldToKeep,
    aggregations,
    lookupColumns,
    rollupColumns,
    formulas,
    conditionalFormats,
    dateFormat,
  ]);

  /** Keyboard/menu equivalent of the drag: one step left or right. */
  const handleColumnMove = useCallback((colIndex: number, direction: -1 | 1) => {
    const target = colIndex + direction;
    if (target < 0 || target >= cols.length) return;
    handleColumnReorder(colIndex, target);
  }, [cols.length, handleColumnReorder]);

  const handleModernColumnAction = useCallback((actionId: string, colIndex: number) => {
    if (!tableRef?.current) return;
    dispatch(tableRef.current, TableEvents.COLUMN_CONTEXT_MENU_ACTION, {
      columnIndex: colIndex,
      columnName: cols[colIndex]?.data,
      actionId,
    });
  }, [cols, tableRef]);

  // Apply frozen columns as sticky-left by computing adjusted offsets
  const effectiveLeftOffsets = useMemo(() => {
    if (frozenColumns.size === 0) return leftOffsets;
    const offsets = [...leftOffsets];
    let cumulativeOffset = rowHeaders ? rowHeaderWidth : 0;
    // Check existing sticky-left columns first
    for (let i = 0; i < cols.length; i++) {
      if (cols[i].sticky === 'left') {
        cumulativeOffset = (offsets[i] ?? 0) + store.getColumnWidth(i);
      }
    }
    // Apply frozen columns
    for (let i = 0; i < cols.length; i++) {
      if (frozenColumns.has(cols[i].data) && cols[i].sticky !== 'left') {
        offsets[i] = cumulativeOffset;
        cumulativeOffset += store.getColumnWidth(i);
      }
    }
    return offsets;
  }, [frozenColumns, leftOffsets, cols, store, rowHeaders, rowHeaderWidth, storeRevision]);

  // Data key of the RIGHTMOST pinned (sticky-left or frozen) column — its right
  // edge is the boundary the scrolling body slides under, so it carries the
  // float shadow. Derived from the resolved offsets so it covers both natively
  // sticky-left columns and menu-frozen ones.
  const lastFrozenColumnKey = useMemo(() => {
    let key: string | null = null;
    for (let i = 0; i < cols.length; i++) {
      if (effectiveLeftOffsets[i] !== undefined) key = cols[i].data;
    }
    return key;
  }, [effectiveLeftOffsets, cols]);

  // -------------------- COLUMN VIRTUALIZATION --------------------
  // Opt-in (`uiConfig.enableColumnVirtualization`), default OFF. When off, the
  // hook returns a FULL window — every column mounted, no spacers — which is
  // byte-identical to the render this grid has always produced.
  //
  // Pinned columns derive from the SAME two sources as `effectiveLeftOffsets`
  // (`ColumnDef.sticky` + the runtime `frozenColumns` key set), because
  // `position: sticky` needs an element that exists: anything pinned is mounted
  // unconditionally.
  const pinnedColumnIndices = useMemo(
    () => getPinnedColumnIndices(cols, frozenColumns),
    [cols, frozenColumns],
  );

  // The caret and the editor must never land on an unmounted column. Held in
  // STATE rather than read during render so that an arrow key which stays
  // inside the same column costs no DynamicTable render at all — this component
  // deliberately does not subscribe to the selection.
  const [forcedColumnIndices, setForcedColumnIndices] = useState<number[]>([]);

  const getColumnKeyByIndex = useCallback(
    (colIndex: number) => cols[colIndex]?.data ?? colIndex,
    [cols],
  );

  const columnVirtualizer = useColumnVirtualizer({
    enabled: enableColumnVirtualization,
    columnCount: cols.length,
    getColumnWidth,
    getScrollElement: () => tableRef.current,
    pinnedLeftIndices: pinnedColumnIndices.left,
    pinnedRightIndices: pinnedColumnIndices.right,
    forcedIndices: forcedColumnIndices,
    overscan: columnOverscan,
    // The same gutter width `totalWidth` and the painted row header use. When
    // this disagreed (32 vs 50) scrollToColumn revealed a column 18px short of
    // the right edge.
    leadingWidth: rowHeaders ? rowHeaderWidth : 0,
    trailingWidth: showActionsColumn ? actionsColumnWidth : 0,
    widthRevision: storeRevision,
    getColumnKey: getColumnKeyByIndex,
    hasRowHeader: rowHeaders,
    hasActionsColumn: showActionsColumn,
  });

  const columnVirtualizerRef = useRef(columnVirtualizer);
  columnVirtualizerRef.current = columnVirtualizer;

  // Range-operation contract rule 9: MOVING THE SELECTION TO A COLUMN IMPLIES
  // SCROLLING IT INTO VIEW — in the same commit, before any focus attempt.
  //
  // Subscribing to the store rather than patching each `setSelection` /
  // `setEditingCell` call site covers every path there is (keyboard, Tab,
  // double-click, add-row, context menu, a consumer calling the store directly)
  // and cannot be missed by a future one. The callback runs SYNCHRONOUSLY inside
  // the store notification, so `scrollLeft` is written before React re-renders
  // and long before `Cell`'s `setTimeout(0)` focus effect runs.
  //
  // `setEditingCell` has its own channel: it bumps only the two affected cells'
  // revisions, so a selection subscriber cannot see the editor move.
  useEffect(() => {
    if (!enableColumnVirtualization) return;
    let lastKey = '';
    const sync = () => {
      const sel = store.getSelection();
      const editing = store.getEditingCell();
      const next: number[] = [];
      if (sel.anchor) next.push(sel.anchor.col);
      if (sel.focus) next.push(sel.focus.col);
      if (editing) next.push(editing.col);
      const unique = Array.from(new Set(next)).sort((a, b) => a - b);
      const key = unique.join(',');
      if (key !== lastKey) {
        lastKey = key;
        setForcedColumnIndices(unique);
      }
      // No-op when the target is pinned or already visible.
      const target = editing?.col ?? sel.focus?.col ?? sel.anchor?.col;
      if (target != null) columnVirtualizerRef.current.scrollToColumn(target);
    };
    sync();
    const offSelection = store.subscribeToSelection(sync);
    const offEditing = store.subscribeToEditing(sync);
    return () => {
      offSelection();
      offEditing();
    };
  }, [store, enableColumnVirtualization]);

  /**
   * The VERTICAL companion to the column scroll above: moving the selection to
   * a row implies scrolling that row into view.
   *
   * `Ctrl/Cmd+Shift+ArrowDown` extends to the far edge of the data block, which
   * on a 50-row page is always outside the ~29 mounted rows. Without this the
   * extension is correct in the model and invisible on screen — and a keyboard
   * gesture whose result you cannot see is worse than one that does nothing.
   *
   * Bails out for a row that is already MOUNTED rather than relying on
   * `align: 'auto'`: the virtualizer issues a `scrollTo` either way, and an
   * unconditional scroll on every click would fight the column scroll-into-view
   * above and make a drag-select jitter.
   */
  useEffect(() => {
    let lastRow = -1;
    const sync = () => {
      const editing = store.getEditingCell();
      const sel = store.getSelection();
      // A whole-column selection (a header click) spans every row; its focus
      // is the LAST row by construction, and following it scrolled the grid to
      // the bottom on every header click. There is no row to keep in view.
      if (!editing && sel.type === 'colRange') return;
      const target = editing?.row ?? sel.focus?.row ?? sel.anchor?.row;
      if (target == null || target < 0 || target >= store.getRowCount()) return;
      if (target === lastRow) return;
      lastRow = target;
      // MOUNTED is not VISIBLE: with overscan the next ~10 rows below the edge
      // are always mounted, so a mounted-only bail let ArrowDown walk the caret
      // off-screen for ten rows before anything scrolled (measured: caret
      // hidden after 38 of 80 arrow presses on a 100-row grid). A mounted row
      // is measured against the band rows are actually visible in — below the
      // sticky header, above the bottom edge and a sticky footer — and the
      // scroller moves just enough. Looked up by `data-row` (the DATA index),
      // so grouped views measure the right row too. A drag-select's focus is
      // always under the pointer, hence visible, so a drag never auto-scrolls.
      const scroller = tableRef.current;
      const rowEl = scroller?.querySelector<HTMLElement>(`tr[data-row="${target}"]`);
      // 0.14.70 — a pinned row is always in view; the rows above it end where the pinned block begins.
      if (rowEl?.closest('.hot-pinned-bottom')) return;
      if (scroller && rowEl) {
        const view = scroller.getBoundingClientRect();
        const header = scroller.querySelector<HTMLElement>('.hot-headers-sticky');
        const footer = scroller.querySelector<HTMLElement>('.hot-footer-totals');
        const pinned = scroller.querySelector<HTMLElement>('.hot-pinned-bottom');
        const bandTop = Math.max(view.top, header ? header.getBoundingClientRect().bottom : view.top);
        const bandBottom =
          view.top + scroller.clientHeight -
          (footer && getComputedStyle(footer).position === 'sticky' ? footer.offsetHeight : 0) -
          (pinned ? pinned.offsetHeight : 0);
        const row = rowEl.getBoundingClientRect();
        if (row.top < bandTop) scroller.scrollTop -= bandTop - row.top;
        else if (row.bottom > bandBottom) scroller.scrollTop += row.bottom - bandBottom;
        return;
      }
      rowVirtualizer.scrollToIndex(target, { align: 'auto' });
    };
    const offSelection = store.subscribeToSelection(sync);
    const offEditing = store.subscribeToEditing(sync);
    return () => {
      offSelection();
      offEditing();
    };
  }, [store, rowVirtualizer]);

  const keyboardHandler = useKeyboardNavigation(store, cols.length, cols, autoEditOnTab, handleCellSave, siblingTableRefs);
  const shortcutHandler = useRowActionShortcuts(store, keyboardShortcuts, onRowAction);

  // Row click handler using event delegation
  const handleTableClick = useCallback((e: React.MouseEvent) => {
    if (!onRowClick) return;

    const target = e.target as HTMLElement;

    // Skip group header rows
    if (target.closest('tr[data-group-header]')) return;

    // Don't trigger row click if clicking on action buttons, inputs, etc.
    if (target.closest('button, input, select, textarea, a, [data-no-row-click]')) return;

    // A picker cell's click opens its editor (handlers `pendingPickerOpen`), not the row.
    const cell = target.closest('td[data-col]');
    if (cell && columnOpensOnClick(cols[parseInt(cell.getAttribute('data-col') || '', 10)])) return;

    // Find the row element
    const row = target.closest('tr[data-row]');
    if (!row) return;

    const rowIndex = parseInt(row.getAttribute('data-row') || '', 10);
    if (isNaN(rowIndex)) return;

    const rowData = store.getRowData(rowIndex);
    if (rowData) {
      onRowClick(rowIndex, rowData, e);
    }
  }, [store, onRowClick, cols]);

  /**
   * Every cell of a selection, as annotation TARGETS.
   *
   * Iterates the bounds arithmetically — a cell whose column is outside the
   * virtualization window is still part of the range. De-duplicated on
   * `entityType:rowId:columnKey`, which is also the annotations table's unique
   * key: a range covering both legs of one container resolves the container's
   * columns to the SAME target twice, and the batch endpoint rejects the
   * duplicate. That de-duplication is now correct rather than accidental —
   * before B8a it collapsed two genuinely different legs into one cell.
   */
  const collectBulkCells = useCallback(
    (bounds: { startRow: number; endRow: number; startCol: number; endCol: number }) => {
      const cells: { entityType: string; rowId: string; columnKey: string; originRowId?: string }[] = [];
      const seen = new Set<string>();
      for (let r = bounds.startRow; r <= bounds.endRow; r++) {
        const rData = store.getRowData(r);
        if (!rData) continue;
        for (let c = bounds.startCol; c <= bounds.endCol; c++) {
          const cConfig = cols[c];
          if (!cConfig) continue;
          const target = resolveCommentTarget(rData, cConfig);
          if (!target.entityType || !target.rowId) continue;
          const key = annotationKey(target, target.columnKey);
          if (seen.has(key)) continue;
          seen.add(key);
          cells.push({ entityType: target.entityType, rowId: target.rowId, columnKey: target.columnKey, originRowId: commentRowKey(rData) });
        }
      }
      return cells;
    },
    [store, cols, resolveCommentTarget, commentRowKey],
  );

  // Resolve a comment-indicator (or any element inside a cell) to its cell
  // coordinates + the annotation backing it. Used by the hover preview and the
  // click-to-open-dialog paths.
  const resolveCommentCell = useCallback((el: Element) => {
    const cell = el.closest('td[data-row][data-col]') as HTMLElement | null;
    if (!cell) return null;
    const rowIndex = parseInt(cell.getAttribute('data-row') || '', 10);
    const colIndex = parseInt(cell.getAttribute('data-col') || '', 10);
    if (Number.isNaN(rowIndex) || Number.isNaN(colIndex)) return null;
    const rowData = store.getRowData(rowIndex);
    const col = cols[colIndex];
    if (!rowData || !col) return null;
    // B8a — the target comes from the CELL. `rowId` is the target's id, which
    // on a leg-scoped column is the leg and on a container-scoped column the
    // container, NOT the row's id column.
    const target = resolveCommentTarget(rowData, col);
    if (!target.rowId || !target.entityType) return null;
    return {
      rowIndex,
      colIndex,
      rowData,
      col,
      entityType: target.entityType,
      rowId: target.rowId,
      columnKey: target.columnKey,
      annotation: annotationForRow(annotations, annotationKey(target, target.columnKey), commentRowKey(rowData)),
      originRowId: commentRowKey(rowData),
      cell,
    };
  }, [store, cols, resolveCommentTarget, annotations, commentRowKey]);

  // Track the cell under the pointer so it can offer the comment affordance
  // (ledger 8.1 — hover used to paint a selection box and nothing else).
  //
  // Written to the STORE, never to React state: `setHoveredCell` repaints the
  // cell left and the cell entered and nothing else, while a `useState` here
  // would re-render every mounted row on every pointer move. Piggy-backs on the
  // container's existing delegated mouseover, so no new listener is added.
  const handleCellHoverOver = useCallback((e: React.MouseEvent) => {
    if (!enableComments || !commentsEntityType) return;
    const td = (e.target as HTMLElement).closest?.('td.hot-cell[data-row][data-col]') as HTMLElement | null;
    if (!td || td.hasAttribute('data-actions-cell')) { store.setHoveredCell(null); return; }
    const row = Number(td.getAttribute('data-row'));
    const col = Number(td.getAttribute('data-col'));
    if (Number.isNaN(row) || Number.isNaN(col)) { store.setHoveredCell(null); return; }
    store.setHoveredCell({ row, col });
  }, [enableComments, commentsEntityType, store]);

  // Hover the comment indicator → show a read-only preview of its thread.
  const handleCommentHoverOver = useCallback((e: React.MouseEvent) => {
    if (!enableComments || !commentsEntityType) return;
    const indicator = (e.target as HTMLElement).closest?.('.cell-comment-indicator');
    if (!indicator) return;
    const info = resolveCommentCell(indicator);
    if (!info?.annotation || info.annotation.comments.length === 0) return;
    setCommentHover({
      comments: info.annotation.comments,
      columnTitle: info.col.title || info.col.data,
      anchorRect: indicator.getBoundingClientRect(),
    });
  }, [enableComments, commentsEntityType, resolveCommentCell]);

  const handleCommentHoverOut = useCallback((e: React.MouseEvent) => {
    const indicator = (e.target as HTMLElement).closest?.('.cell-comment-indicator');
    if (!indicator) return;
    // mouseout bubbles from the icon's children — only close when truly leaving.
    const related = e.relatedTarget as Node | null;
    if (related && indicator.contains(related)) return;
    setCommentHover(null);
  }, []);

  // Open comment dialog on Shift+Click (or a direct click on the comment icon)
  // when comments are enabled.
  // Called from onMouseDown so it runs BEFORE handleMouseDown resets the selection.
  // Returns true if it handled the event (caller should skip normal mousedown).
  const handleCommentMouseDown = useCallback((e: React.MouseEvent): boolean => {
    if (!enableComments || !commentsEntityType) return false;
    // Direct click on the comment indicator opens the full thread dialog — no
    // modifier required (the icon is the affordance).
    const indicator = (e.target as HTMLElement).closest?.('.cell-comment-indicator');
    if (indicator) {
      const info = resolveCommentCell(indicator);
      if (info) {
        e.preventDefault();
        e.stopPropagation();
        setCommentHover(null);
        setCommentDialog({
          entityType: info.entityType,
          rowId: info.rowId,
          columnKey: info.columnKey,
          columnTitle: info.col.title || info.col.data,
          rowLabel: info.rowData.name || info.rowData.title || undefined,
          annotationId: info.annotation?.id || null,
          currentColor: info.annotation?.color || null,
          anchorRect: (info.cell as HTMLElement).getBoundingClientRect(),
          originRowId: info.originRowId,
          cellContext: cellContextFromDom(info.cell, cols, info.colIndex),
        });
        return true;
      }
    }
    if (!e.shiftKey) return false;

    const target = e.target as HTMLElement;
    const cell = target.closest('td[data-row][data-col]');
    if (!cell) return false;

    const rowIndex = parseInt(cell.getAttribute('data-row') || '', 10);
    const colIndex = parseInt(cell.getAttribute('data-col') || '', 10);
    if (isNaN(rowIndex) || isNaN(colIndex)) return false;

    const rowData = store.getRowData(rowIndex);
    const colConfig = cols[colIndex];
    if (!rowData || !colConfig) return false;

    const cellTarget = resolveCommentTarget(rowData, colConfig);
    if (!cellTarget.entityType || !cellTarget.rowId) return false;

    // Check if there's a multi-cell selection — must read BEFORE handleMouseDown resets it
    const bounds = store.getSelectionBounds();
    const isMultiCell = bounds && !store.isOneCell(bounds);

    if (isMultiCell && bounds) {
      const bulkCells = collectBulkCells(bounds);
      if (bulkCells.length > 1) {
        e.preventDefault();
        e.stopPropagation();
        setCommentDialog({
          entityType: cellTarget.entityType,
          rowId: cellTarget.rowId,
          columnKey: cellTarget.columnKey,
          columnTitle: colConfig.title || colConfig.data,
          anchorRect: (cell as HTMLElement).getBoundingClientRect(),
          bulkCells,
        });
        return true;
      }
    }

    // Single cell — open comment dialog (also prevent mousedown from resetting)
    e.preventDefault();
    e.stopPropagation();

    const annotation = annotationForRow(annotations, annotationKey(cellTarget, cellTarget.columnKey), commentRowKey(rowData));

    setCommentDialog({
      entityType: cellTarget.entityType,
      rowId: cellTarget.rowId,
      columnKey: cellTarget.columnKey,
      columnTitle: colConfig.title || colConfig.data,
      rowLabel: rowData.name || rowData.title || undefined,
      annotationId: annotation?.id || null,
      currentColor: annotation?.color || null,
      anchorRect: (cell as HTMLElement).getBoundingClientRect(),
      originRowId: commentRowKey(rowData),
      cellContext: cellContextFromDom(cell, cols, colIndex),
    });
    return true;
  }, [enableComments, commentsEntityType, store, cols, resolveCommentTarget, collectBulkCells, annotations, commentRowKey]);

  // ── Cell-range selection: committed dotted outline + drag-end context menu ──
  // The dotted outline and the Copy/Comment menu appear ONLY when a drag finishes
  // on a multi-cell range. `rangePhase` drives the `data-range-phase` attribute
  // the CSS keys off of: 'committed' (fade in) → 'exiting' (fade out) → cleared.
  const [rangePhase, setRangePhase] = useState<'idle' | 'committed' | 'exiting'>('idle');
  const rangePhaseRef = useRef<'idle' | 'committed' | 'exiting'>('idle');
  const rangeExitTimerRef = useRef<number | null>(null);
  const applyRangePhase = useCallback((p: 'idle' | 'committed' | 'exiting') => {
    rangePhaseRef.current = p;
    setRangePhase(p);
  }, []);

  // Clear the selection, fading a committed outline out first (opacity 1→0).
  const clearSelectionAnimated = useCallback(() => {
    if (rangePhaseRef.current === 'committed') {
      applyRangePhase('exiting');
      if (rangeExitTimerRef.current) window.clearTimeout(rangeExitTimerRef.current);
      rangeExitTimerRef.current = window.setTimeout(() => {
        store.setSelection({ type: null, anchor: null, focus: null });
        applyRangePhase('idle');
        rangeExitTimerRef.current = null;
      }, 170);
    } else {
      store.setSelection({ type: null, anchor: null, focus: null });
      applyRangePhase('idle');
    }
  }, [store, applyRangePhase]);

  const copySelectionToClipboard = useCallback(() => {
    const cells = store.getCellsInSelection();
    const bounds = store.getSelectionBounds();
    if (!cells.length || !bounds) return;
    const text = selectionToTsv(cells, bounds);
    // Marching ants go up IMMEDIATELY — Excel's marquee appears with the
    // gesture, not a round-trip later, and `navigator.clipboard.writeText` is
    // async. They are taken back down in the failure branch, so an outline
    // claiming the clipboard holds this block never outlives a rejected write.
    store.setClipboardMarker({ mode: 'copy', bounds });
    void navigator.clipboard?.writeText(text)
      .then(() => flash(t('dynamicTable.cellMenu.copied', 'Copied to clipboard'), 'success'))
      .catch(() => {
        store.setClipboardMarker(null);
        flash(t('dynamicTable.cellMenu.copyFailed', 'Could not copy to clipboard'), 'error');
      });
  }, [store, t]);

  // Ctrl/Cmd+C copy. The base handler copies a cell-range selection; when there's
  // no range but rows are checkbox-selected, fall back to copying those rows
  // (visible columns, in page order) as TSV. Either way, flash success.
  const copyRowSelectionText = useCallback((): string | null => {
    if (selectedRowIds.size === 0) return null;
    const rowCount = store.getRowCount();
    const lines: string[] = [];
    for (let r = 0; r < rowCount; r++) {
      const rowData = store.getRowData(r);
      if (!rowData) continue;
      const id = String(rowData[selectionColumnName] ?? '');
      if (!id || !selectedRowIds.has(id)) continue;
      lines.push(cols.map((_, c) => String(store.getCellValue(r, c) ?? '')).join('\t'));
    }
    return lines.length ? lines.join('\n') : null;
  }, [store, selectedRowIds, selectionColumnName, cols]);

  const handleCopied = useCallback((bounds: SelectionBounds | null) => {
    // Excel's marquee. `bounds` is null for the checkbox-row fallback, which
    // has no rectangle to draw around — that path copies rows, not a range.
    if (bounds) store.setClipboardMarker({ mode: 'copy', bounds });
    flash(t('dynamicTable.cellMenu.copied', 'Copied to clipboard'), 'success');
  }, [store, t]);

  const handleCopy = useCopyHandler(store, tableRef, {
    getFallbackText: copyRowSelectionText,
    onCopy: handleCopied,
  });

  // Shared serializer: turn an extracted table into a downloaded CSV/Excel file.
  // The xlsx serializer is imported lazily so the CSV path never loads SheetJS.
  const serializeAndDownload = useCallback(async (table: ExtractedTable, format: ExportFormat) => {
    if (table.rows.length === 0) {
      flash(t('dynamicTable.export.empty', 'No rows to export'), 'info');
      return;
    }
    const stem = exportFileName?.trim() || slugifyFileName(displayTableName);
    try {
      if (format === 'csv') {
        const blob = new Blob([toCsv(table, csvStyle)], { type: 'text/csv;charset=utf-8' });
        downloadBlob(blob, `${stem}.csv`);
      } else {
        const XLSX = await import('xlsx');
        downloadBlob(toXlsxBlob(table, XLSX), `${stem}.xlsx`);
      }
      flash(t('dynamicTable.export.success', 'Export ready'), 'success');
    } catch {
      flash(t('dynamicTable.export.failed', 'Could not export'), 'error');
    }
  }, [exportFileName, displayTableName, t, csvStyle]);

  // Toolbar export: THE VIEW (G23.38, GT 23.10 [01:27:03]–[01:28:05] "ten
  // widok, który widzicie, to to powinno być eksport … żeby tam się dało
  // zaznaczyć, które chcemy konkretnie"). Its columns in its order; the ticked
  // rows when some are ticked; otherwise every row of the view — all its pages
  // re-read with its filters, search and sort (`onExportView`), or the rows the
  // table holds, as shown, when the page gives no fetch. It used to write every
  // column of the whole table, filters ignored. A page with only `onExportAll`
  // keeps that fetch (its rows), now in the view's columns.
  const [isExportingAll, setIsExportingAll] = useState(false);
  const handleExportAll = useCallback(async (format: ExportFormat) => {
    if (isExportingAll) return;
    if (selectedRowIds.size > 0) {
      await serializeAndDownload(extractExportRows(store, cols, selectedRowIds, selectionColumnName), format);
      return;
    }
    const fetchRows = onExportView ?? onExportAll;
    if (!fetchRows) {
      await serializeAndDownload(extractExportRows(store, cols, new Set(), selectionColumnName), format);
      return;
    }
    setIsExportingAll(true);
    try {
      const outcome = await fetchRows();

      // HEDGE-123 — a file is only written for a result proven complete.
      //
      // `onExportAll` may reject (a page failed, or came back unreadable) — the
      // catch below turns that into a visible error and NO download, which is
      // the point: a failure the user can see and retry, instead of a short
      // file they cannot. It may also resolve carrying its own counts, for the
      // case where rows were fetched but completeness could not be proven.
      // A bare array still means complete, so hosts predating this are unchanged.
      const counted: ExportAllResult | null =
        outcome != null && !Array.isArray(outcome) ? (outcome as ExportAllResult) : null;
      const rows = counted ? counted.rows : (outcome as any[]);

      if (counted && !counted.complete) {
        // Deliberately NOT a download. Handing over a file here would restore
        // exactly the defect this replaces — the numbers exist precisely so the
        // user is told what is missing rather than shown a plausible file.
        flash(
          t(
            'dynamicTable.export.incomplete',
            'Export stopped early and was NOT saved — {reason}. Try again.',
            { reason: counted.reason ?? 'the full table could not be read' },
          ),
          'error',
        );
        return;
      }

      await serializeAndDownload(extractExportRowsFromData(rows ?? [], cols), format);
    } catch (err) {
      // Name the failure. "Could not export" alone left a user unable to say
      // whether it was their filter, the network, or the server.
      const detail = err instanceof Error && err.message ? err.message : null;
      flash(
        detail
          ? t('dynamicTable.export.failedDetail', 'Could not export — {detail}', { detail })
          : t('dynamicTable.export.failed', 'Could not export'),
        'error',
      );
    } finally {
      setIsExportingAll(false);
    }
  }, [isExportingAll, selectedRowIds, store, cols, selectionColumnName, onExportView, onExportAll, serializeAndDownload, t]);

  const openAnnotateForSelection = useCallback(() => {
    if (!enableComments || !commentsEntityType) return;
    const bounds = store.getSelectionBounds();
    if (!bounds) return;
    const anchorCell = tableRef.current?.querySelector(
      `td[data-row="${bounds.endRow}"][data-col="${bounds.endCol}"]`
    ) as HTMLElement | null;
    // MODEL FALLBACK. Under column virtualization the range's bottom-right cell
    // may not be mounted, and an `undefined` rect drops the dialog into the
    // middle of the viewport instead of next to the selection. Column x comes
    // from the prefix-sum geometry (which answers for unmounted columns), row y
    // from the row height — the two facts the DOM was being asked for.
    const anchorRect = anchorCell?.getBoundingClientRect() ?? (() => {
      const el = tableRef.current;
      if (!el) return undefined;
      const box = el.getBoundingClientRect();
      const geo = columnVirtualizer.geometry;
      const x = box.left + (geo.starts[bounds.endCol] ?? 0) - el.scrollLeft;
      // Fitted rows have heights of their own: the row's measured place, not index × row height.
      const fitted = fitRows ? rowVirtualizer.measurementsCache[bounds.endRow] : undefined;
      const y = box.top + (fitted ? fitted.start : bounds.endRow * dataRowHeight) - el.scrollTop;
      const width = store.getColumnWidth(bounds.endCol);
      return new DOMRect(x, y, width, fitted ? fitted.size : dataRowHeight);
    })();
    const firstRowData = store.getRowData(bounds.startRow);
    const firstCol = cols[bounds.startCol];
    if (!firstRowData || !firstCol) return;
    const firstTarget = resolveCommentTarget(firstRowData, firstCol);
    if (!firstTarget.entityType || !firstTarget.rowId) return;

    const isMultiCell = !store.isOneCell(bounds);
    if (isMultiCell) {
      const bulkCells = collectBulkCells(bounds);
      if (bulkCells.length > 1) {
        setCommentDialog({
          entityType: firstTarget.entityType,
          rowId: firstTarget.rowId,
          columnKey: firstTarget.columnKey,
          columnTitle: firstCol.title || firstCol.data,
          anchorRect,
          bulkCells,
        });
        return;
      }
    }
    const annotation = annotationForRow(annotations, annotationKey(firstTarget, firstTarget.columnKey), commentRowKey(firstRowData));
    setCommentDialog({
      entityType: firstTarget.entityType,
      rowId: firstTarget.rowId,
      columnKey: firstTarget.columnKey,
      columnTitle: firstCol.title || firstCol.data,
      rowLabel: firstRowData.name || firstRowData.title || undefined,
      annotationId: annotation?.id || null,
      currentColor: annotation?.color || null,
      anchorRect,
      originRowId: commentRowKey(firstRowData),
      cellContext: cellContextFromDom(
        tableRef.current?.querySelector(`td[data-row="${bounds.startRow}"][data-col="${bounds.startCol}"]`),
        cols,
        bounds.startCol,
      ),
    });
  }, [enableComments, commentsEntityType, store, cols, resolveCommentTarget, collectBulkCells, annotations, columnVirtualizer, dataRowHeight, commentRowKey, fitRows, rowVirtualizer]);

  // After a drag finishes on a multi-cell range, commit the outline.
  //
  // This used to ALSO pop the cell context menu at the cursor, unprompted, on
  // every range drag — so selecting cells to read them threw a menu over the
  // data you had just selected. Copy is `Ctrl/⌘+C` (and the bulk bar, and
  // right-click), so the popup was interrupting to offer something the
  // keyboard already does. Right-click still opens the same menu, which is
  // where Comment / colour remains discoverable.
  const handleMouseUpWithMenu = useCallback(() => {
    handleMouseUp();
    const bounds = store.getSelectionBounds();
    const isRange = !!bounds && !store.isOneCell(bounds);
    if (isRange) applyRangePhase('committed');
  }, [handleMouseUp, store, applyRangePhase]);

  // ---- Fill handle (drag-to-fill) ----
  // A fill drag starts on the bottom-right nub of the SELECTION — any size
  // (`[data-fill-handle]`). Excel fills a RECTANGLE in four directions and each
  // source line continues its own series; so does this. Distinct from
  // range-select, which starts on the cell body. Opt-in via
  // `uiConfig.enableFillHandle`.
  //
  // The geometry (axis lock, back-drag, direction) is NOT computed here — it
  // lives in `utils/fillGeometry.ts` as a pure function, because rules a user
  // notices must be provable without a browser.
  const fillStateRef = useRef<{
    source: SelectionBounds;
    pointer: { row: number; col: number };
    modifier: boolean;
  } | null>(null);
  // A large write held back for confirmation. Deliberately a WRITE BATCH, not a
  // fill-shaped triple: the same dialog now guards a big paste, and a second
  // confirmation flow is how the two would drift apart.
  const [pendingWrite, setPendingWrite] = useState<{
    writes: CellWrite[];
    origin: CellWriteOrigin;
    /**
     * Carried through the dialog rather than re-derived from `origin`: a
     * back-drag clear IS the fill handle and must honour `disableFill`, while a
     * Delete-key clear is an ordinary edit and must not. Same origin, different
     * answer — so the answer travels with the batch.
     */
    respectDisableFill?: boolean;
  } | null>(null);

  /**
   * Seed values for one fill line, read by INDEX into the full column array.
   * Never by DOM query: a column may be unmounted by column virtualization and
   * still be part of the source block.
   */
  const readFillSeed = useCallback(
    (cells: Array<{ row: number; col: number }>, seedColIndex: number): FillSeed => {
      const column = cols[seedColIndex];
      const values = cells.map(({ row, col }) => {
        const raw = store.getCellValue(row, col);
        // A boolean column may be backed by a non-boolean value (a timestamp
        // rendered as a checkbox). Seed the boolean STATE so the per-cell save
        // coerces and persists exactly like a manual toggle would.
        return cols[col]?.type === 'boolean' ? Boolean(raw) : raw;
      });
      return { values, column };
    },
    [cols, store],
  );

  /** Re-derive the preview rectangle for the current pointer and modifier. */
  const paintFillPreview = useCallback(() => {
    const fs = fillStateRef.current;
    if (!fs) return;
    // Two passes, deliberately: the axis decides which line is the seed, and the
    // seed decides the default mode. Pass 1 is geometry only, so the mode it is
    // handed is discarded; pass 2 re-labels it with the truth.
    const geometry = computeFillPreview(fs.source, fs.pointer, {
      modifier: false,
      defaultMode: 'series',
    });
    const [firstLine] = buildFillLines(geometry);
    let defaultMode: FillMode = 'copy';
    if (firstLine && firstLine.seedCells.length > 0) {
      defaultMode = detectFillPattern(readFillSeed(firstLine.seedCells, firstLine.seedCol)).defaultMode;
    }
    const mode = fs.modifier ? invertFillMode(defaultMode) : defaultMode;
    store.setFillPreview({ ...geometry, mode });
  }, [store, readFillSeed]);

  const handleFillMouseDown = useCallback((e: React.MouseEvent): boolean => {
    if (!enableFillHandle) return false;
    if (!(e.target as HTMLElement).closest('[data-fill-handle]')) return false;
    const bounds = store.getSelectionBounds();
    if (!bounds) return false;
    // Selection SIZE is unconstrained — an N×M block is a legitimate source.
    // Fillability is a property of the block, not of one corner cell: a source
    // containing a read-only column still fills, that column's writes are just
    // rejected and reported. This mirrors the store's `isFillOrigin`, which is
    // what put the nub on screen in the first place.
    const anyFillable = (() => {
      for (let c = bounds.startCol; c <= bounds.endCol; c++) {
        const col = cols[c];
        if (col && !isColumnReadOnly(col) && !col.disableFill) return true;
      }
      return false;
    })();
    if (!anyFillable) return false;
    fillStateRef.current = {
      source: bounds,
      pointer: { row: bounds.endRow, col: bounds.endCol },
      modifier: e.altKey || e.ctrlKey,
    };
    paintFillPreview();
    e.preventDefault();
    return true;
  }, [enableFillHandle, store, cols, paintFillPreview]);

  const handleFillMouseMove = useCallback((e: React.MouseEvent) => {
    const fs = fillStateRef.current;
    if (!fs) return;
    const cell = document.elementFromPoint(e.clientX, e.clientY)?.closest('td');
    if (!cell) return;
    // A 2D drag crosses the row-header gutter and the actions column, neither of
    // which is a data cell. Reading `data-col` off them yields NaN or an index
    // outside the column array, so they are rejected outright — the preview
    // simply stops updating rather than jumping to column 0.
    if (cell.hasAttribute('data-row-header') || cell.hasAttribute('data-actions-cell')) return;
    const row = parseInt(cell.getAttribute('data-row') || '', 10);
    const col = parseInt(cell.getAttribute('data-col') || '', 10);
    if (Number.isNaN(row) || Number.isNaN(col)) return;
    if (col < 0 || col >= cols.length) return;
    fs.pointer = { row, col };
    // Excel lets the modifier be pressed or released MID-drag, so it is tracked
    // continuously and the preview badge follows.
    fs.modifier = e.altKey || e.ctrlKey;
    paintFillPreview();
  }, [cols, paintFillPreview]);

  /**
   * THE multi-cell write. Fill, paste, cut, clear, find-&-replace and import all
   * come through here — a second write path is how the grid ends up with two
   * undo behaviours and two rejection tables.
   *
   * No `beginUndoGroup()` here: `applyCellWrites` already opens exactly one
   * group around the whole batch, and a second group NESTS and destroys the
   * outer one, which would turn a 30x4 paste back into 120 separate Ctrl+Z's.
   *
   * No caller-side `disableFill` filtering either: `applyCellWrites` rejects it
   * when (and only when) `origin === 'fill'`. A paste or a replace MUST still
   * write those columns — `disableFill` excludes identity fields from the DRAG
   * HANDLE, it does not make them read-only.
   *
   * `tableRef.current` is read INSIDE the callback so the batch events reach the
   * live container even if it remounted (fullscreen re-parents it).
   */
  /**
   * Bumped after every multi-cell write. `CellStore` bumps revisions PER CELL,
   * so nothing at this level can observe a batch landing — and find-and-replace
   * has to re-scan after its own Replace All, or it goes on reporting
   * counts for text it just changed. One counter covers every write path
   * (paste, cut, clear, fill, replace, and the large-write dialog).
   */
  const [writeRevision, setWriteRevision] = useState(0);

  const writeCells = useCallback(
    (
      writes: readonly CellWrite[],
      origin: CellWriteOrigin,
      respectDisableFill?: boolean,
    ): CellWriteReport => {
      const report = applyCellWrites(
        {
          store,
          columns: cols,
          handleCellSave,
          coerce: coerceCellValue,
          element: tableRef.current,
          idColumnName,
        },
        writes,
        { origin, respectDisableFill },
      );
      if (report.written > 0) setWriteRevision((n) => n + 1);
      return report;
    },
    [store, cols, handleCellSave, idColumnName, tableRef],
  );

  /**
   * Say what happened. A batch that silently drops 12 of 40 cells is the single
   * worst failure mode of a paste, so rejections are always surfaced — counted
   * by reason, never as a generic "some cells failed".
   */
  const reportWrite = useCallback((report: CellWriteReport) => {
    if (report.rejected.length === 0) {
      if (report.written > 0) {
        // Name the gesture back to the user: "Cleared 12 cells" after Delete
        // reads as confirmation, "Updated 12 cells" reads as a surprise.
        const applied = report.origin === 'cut'
          ? t('dynamicTable.cut.done', 'Cut {count} cells', { count: report.written })
          : report.origin === 'clear'
            ? t('dynamicTable.clear.done', 'Cleared {count} cells', { count: report.written })
            : t('dynamicTable.write.applied', 'Updated {count} cells', { count: report.written });
        flash(applied, 'success');
      }
      return;
    }
    const parts: string[] = [];
    const r = report.rejectedByReason;
    if (r.readOnly) parts.push(t('dynamicTable.write.rejectedReadOnly', '{count} read-only', { count: r.readOnly }));
    if (r.notCoercible) parts.push(t('dynamicTable.write.rejectedNotCoercible', '{count} wrong type', { count: r.notCoercible }));
    if (r.notInSource) parts.push(t('dynamicTable.write.rejectedNotInSource', '{count} not an allowed value', { count: r.notInSource }));
    if (r.required) parts.push(t('dynamicTable.write.rejectedRequired', '{count} required', { count: r.required }));
    if (r.merged) parts.push(t('dynamicTable.write.rejectedMerged', '{count} more values for a merged cell', { count: r.merged }));
    if (r.outOfRange) parts.push(t('dynamicTable.write.rejectedOutOfRange', '{count} outside the table', { count: r.outOfRange }));
    flash(
      t('dynamicTable.write.partial', 'Updated {written} cells; skipped {skipped} ({reasons})', {
        written: report.written,
        skipped: report.rejected.length,
        reasons: parts.join(', '),
      }),
      report.written > 0 ? 'info' : 'error',
    );
  }, [t]);

  /** Run a batch now, or hold it for confirmation when it is large. */
  const submitWrites = useCallback((writes: CellWrite[], origin: CellWriteOrigin) => {
    if (writes.length === 0) return;
    // The threshold counts CELLS (rows x columns), not rows — a 40-row paste
    // across 6 columns is 240 persist requests, and that is what the user is
    // being asked about.
    if (writes.length > fillConfirmThreshold) {
      setPendingWrite({ writes, origin });
      return;
    }
    reportWrite(writeCells(writes, origin));
  }, [fillConfirmThreshold, reportWrite, writeCells]);

  /**
   * Turn the preview rectangle into writes and hand them to the ONE write
   * primitive.
   *
   * The undo rule this must not break: `applyCellWrites` opens exactly ONE
   * group around the whole batch. The per-line loop below GENERATES VALUES, it
   * does not write — iterating lines and calling the writer once per line would
   * produce one undo entry per column, so an n-column fill would need n Ctrl+Z's.
   */
  const commitFill = useCallback(() => {
    const fs = fillStateRef.current;
    if (!fs) return;
    fillStateRef.current = null;

    const preview = store.getFillPreview();
    if (!preview) { store.setFillPreview(null); return; }

    // Back-drag: the cells the user dragged back over are EMPTIED. Not a special
    // path — same primitive, same single undo entry, same persistence.
    if (preview.clearing && preview.cleared) {
      const writes: CellWrite[] = cellsInRect(preview.cleared).map(({ row, col }) => ({
        row,
        col,
        value: null,
      }));
      if (writes.length === 0) { store.setFillPreview(null); return; }
      if (writes.length > fillConfirmThreshold) {
        setPendingWrite({ writes, origin: 'clear', respectDisableFill: true });
        return;
      }
      reportWrite(writeCells(writes, 'clear', true));
      store.setFillPreview(null);
      return;
    }

    // Each source LINE continues its own series: one line per source column on a
    // vertical fill, one per source row on a horizontal one. That is Excel's
    // rule and it is what stops a multi-column drag smearing one column's
    // sequence sideways.
    const writes: CellWrite[] = [];
    for (const line of buildFillLines(preview)) {
      if (line.targets.length === 0) continue;
      const seed = readFillSeed(line.seedCells, line.seedCol);
      const pattern = detectFillPattern(seed);
      const mode = fs.modifier ? invertFillMode(pattern.defaultMode) : pattern.defaultMode;
      const values = generateFill(seed, line.targets.length, preview.backwards ? -1 : 1, mode);
      line.targets.forEach((cell, i) => {
        writes.push({ row: cell.row, col: cell.col, value: values[i] });
      });
    }

    if (writes.length === 0) { store.setFillPreview(null); return; }
    if (writes.length > fillConfirmThreshold) {
      // Keep the dashed preview up while the user confirms the large write.
      setPendingWrite({ writes, origin: 'fill' });
      return;
    }
    reportWrite(writeCells(writes, 'fill'));
    store.setFillPreview(null);
  }, [store, fillConfirmThreshold, writeCells, reportWrite, readFillSeed]);

  const confirmPendingWrite = useCallback(() => {
    if (pendingWrite) {
      reportWrite(
        writeCells(pendingWrite.writes, pendingWrite.origin, pendingWrite.respectDisableFill),
      );
    }
    setPendingWrite(null);
    store.setFillPreview(null);
  }, [pendingWrite, writeCells, reportWrite, store]);

  const cancelPendingWrite = useCallback(() => {
    setPendingWrite(null);
    store.setFillPreview(null);
  }, [store]);

  // ---- In-grid Find & Replace ----
  /**
   * Bring a match into view under virtualization.
   *
   * Three things have to happen in order, and skipping any one of them lands the
   * user on the wrong cell:
   *  1. a match inside a COLLAPSED GROUP expands that group first —
   *     `dataIndexToVisualIndex` silently returns the raw data index for a row
   *     that is not visible, which would scroll to an unrelated row;
   *  2. the ROW is scrolled by the virtualizer, which is the only thing that
   *     knows where an unmounted row lives;
   *  3. the COLUMN is scrolled through the column virtualizer's `scrollToColumn`,
   *     which answers from the PREFIX-SUM GEOMETRY — not from a `<td>`.
   *
   * (3) used to be `querySelector('td[data-row][data-col]')?.scrollIntoView()`
   * in a `requestAnimationFrame`. That is an indices→element read, which the
   * range-operation contract forbids for exactly the reason it failed here: a
   * match in a column outside the mounted window has no `<td>`, so the lookup
   * returned null and the bar made a cell active at x=1179 in a 966px
   * viewport with `scrollLeft` still 0 (ledger row 1.24). `scrollToColumn` is
   * model-driven and therefore answers for unmounted columns, and it runs
   * SYNCHRONOUSLY — mounting the column is a consequence of the scroll, not a
   * precondition for it.
   */
  const scrollToCell = useCallback((row: number, col: number) => {
    const groupKey = groupingResult.groupKeyOfDataIndex(row);
    if (groupKey && groupingResult.collapsedGroups.has(groupKey)) {
      groupingResult.toggleGroup(groupKey);
    }
    const visualIndex = groupingResult.visualRows
      ? groupingResult.dataIndexToVisualIndex(row)
      : row;
    rowVirtualizer.scrollToIndex(visualIndex, { align: 'center' });
    columnVirtualizerRef.current.scrollToColumn(col, { align: 'auto' });
  }, [groupingResult, rowVirtualizer]);

  /**
   * GEPARD-309 — a link that names a cell (a mention's notification: `commentTable`, `commentEntity`, `commentRow`,
   * `commentColumn`, `commentAt`, `comment`) opens THIS table there, when it is that table. Once the rows and the first
   * read of the comments are in: scroll to the row (the one the comment was written on, else the first row of that
   * record) and the column, mark the cell, blink it, open its comments. The link's parameters then leave the address,
   * so a reload does not open it again. A hidden column: the row, and the comments beside it.
   *
   * V-MENTIONS 3 (RFS 17.11: the comments opened seconds late, sometimes not at all): it does not wait for the table's
   * own read of the comments. RFS reads them for four kinds of record at once (teczka, container, container leg, leg),
   * each one request, and the link waited for all of them — after the rows, ~1.5 s on a quiet server, much longer on a
   * busy one. Now it opens as soon as the commented row is among the rows: the dialog finds the cell's comments itself
   * with one read (`findAnnotation`). Only "the row is not here" still waits for that read — the rows a page shows first
   * may not yet resolve to their records (RFS re-renders them a moment later), and saying "not in this view" then would
   * end the link for good.
   */
  const commentLinkDone = useRef<string | null>(null);
  // The link's timers (open the comments, end the blink) are cleared when the table goes away (CHECK #3223 P5) — not
  // when the effect re-runs, which it does as the comments load, and must not cancel the opening it scheduled.
  const commentLinkTimers = useRef<number[]>([]);
  // The link has done its work in this table (the comments opened, or the row was said to be missing).
  const commentLinkFinished = useRef(false);
  useEffect(() => () => {
    for (const id of commentLinkTimers.current) window.clearTimeout(id);
    commentLinkTimers.current = [];
    // V-MENTIONS 3: an opening cancelled before it ran is taken up again by the next mount. The RFS page mounts its table
    // with the rows already in, so the link is handled at mount — and React's development StrictMode unmounts and mounts
    // it once more right away, clearing the opening while this ref still said "done": the comments never opened.
    if (!commentLinkFinished.current) commentLinkDone.current = null;
  }, []);
  useEffect(() => {
    if (!enableComments || !commentsEntityType || !commentsViewContext || typeof window === 'undefined') return;
    const link = readCommentLink(window.location.search);
    if (!link || link.table !== commentsViewContext || commentLinkDone.current === link.signature) return;
    const total = store.getRowCount();
    if (total === 0) return; // the rows are not in yet
    const probe = { data: link.columnKey } as ColumnDef;
    let rowIndex = -1;
    for (let r = 0; r < total; r++) {
      const rowData = store.getRowData(r);
      const target = resolveCommentTarget(rowData, cols.find((c) => c.data === link.columnKey) ?? probe);
      if (target.entityType !== link.entityType || target.rowId !== link.rowId) continue;
      if (rowIndex < 0) rowIndex = r;
      if (!link.at || commentRowKey(rowData) === link.at) { rowIndex = r; break; }
    }
    // Not found: wait while the table's first read of the comments is out (the rows may not be final yet).
    if (rowIndex < 0 && annotationsSettled === 0) return;
    commentLinkDone.current = link.signature;
    // The link leaves the address only once it has done its work — the comments open, or the row is said to be missing.
    // V-MENTIONS 3: the RFS page mounts its table again right after the first rows; a link taken out of the address by
    // the first table, whose opening its unmount then cancelled (CHECK #3223 P5), left the second one nothing to open.
    const leaveAddress = () => {
      commentLinkFinished.current = true;
      try {
        window.history.replaceState(window.history.state, '', withoutCommentLink(window.location.href));
      } catch {
        // An address that cannot be rewritten only means a reload opens the cell again.
      }
    };
    if (rowIndex < 0) {
      leaveAddress();
      // The rows and their comments are in, and the commented row is not among them: filtered out, on another page,
      // or gone (CHECK #3223 P2) — said once, instead of a link that silently does nothing.
      flash(t('dynamicTable.comments.linkRowMissing', 'The commented row is not in this view — it may be filtered out or on another page'), 'info');
      return;
    }
    const colIndex = cols.findIndex((c) => c.data === link.columnKey);
    const rowData = store.getRowData(rowIndex);
    const column = colIndex >= 0 ? cols[colIndex] : probe;
    const target = resolveCommentTarget(rowData, column);
    const annotation = annotationForRow(annotations, annotationKey(target, target.columnKey), commentRowKey(rowData));
    scrollToCell(rowIndex, Math.max(colIndex, 0));
    if (colIndex >= 0) store.setSelection({ type: 'range', anchor: { row: rowIndex, col: colIndex }, focus: { row: rowIndex, col: colIndex } });
    // The cell mounts once the scroll lands: blink it and anchor the comments to it then.
    commentLinkTimers.current.push(window.setTimeout(() => {
      const cell = tableRef.current?.querySelector<HTMLElement>(`td[data-row="${rowIndex}"][data-col="${Math.max(colIndex, 0)}"]`) ?? null;
      if (cell && colIndex >= 0) {
        cell.classList.add('hot-cell-flash');
        commentLinkTimers.current.push(window.setTimeout(() => cell.classList.remove('hot-cell-flash'), 2600));
      }
      setCommentDialog({
        entityType: target.entityType,
        rowId: target.rowId,
        columnKey: target.columnKey,
        columnTitle: column.title || column.data,
        rowLabel: rowData?.name || rowData?.title || undefined,
        annotationId: annotation?.id || null,
        currentColor: annotation?.color || null,
        anchorRect: cell?.getBoundingClientRect() ?? null,
        originRowId: commentRowKey(rowData),
        // Not read by the table yet (its read may still be on its way): the dialog finds the cell's comments itself.
        findAnnotation: !annotation,
        cellContext: colIndex >= 0 ? cellContextFromDom(cell, cols, colIndex) : null,
      });
      leaveAddress();
    }, 120));
  }, [enableComments, commentsEntityType, commentsViewContext, annotationsSettled, annotations, store, cols, data, resolveCommentTarget, commentRowKey, scrollToCell, tableRef, t]);

  /**
   * Drive the dataset-wide `SearchBar` from inside the grid, through the
   * machinery that already exists — the dataset filters and the page reloads.
   * Its one caller today is the zero-result state's "clear the search" link.
   */
  const handleSearchWholeDataset = useCallback((query: string) => {
    if (!tableRef.current) return;
    dispatch(tableRef.current, TableEvents.SEARCH, { query, timestamp: Date.now() });
  }, [tableRef]);

  /**
   * Clear the dataset-wide search from the zero-result state (ledger 2.20).
   *
   * Goes through the SAME `TableEvents.SEARCH` dispatch the SearchBar uses, so
   * the input box empties too — `SearchBar` mirrors a search dispatched by
   * anyone else. Anything that reached in and reset host state directly would
   * leave the box still showing the dead term.
   */
  const handleClearSearch = useCallback(() => {
    handleSearchWholeDataset('');
  }, [handleSearchWholeDataset]);


  /**
   * Ctrl/Cmd+V. Reads the RICH flavour first (`text/html`) and only falls back
   * to TSV — Excel's `text/plain` mangles any cell containing a tab or a
   * newline, and its HTML flavour does not.
   *
   * Geometry follows Excel: the grid lands at the selection's top-left corner;
   * when the selection is an exact multiple of the copied block in both
   * directions the block is TILED to fill it (that is how "copy one row, select
   * ten, paste" is expected to behave). Cells that would land past the last row
   * or column are still submitted — `applyCellWrites` reports them as
   * `outOfRange` and the user is told, rather than the paste silently shrinking.
   */
  const handlePaste = useCallback((e: ClipboardEvent) => {
    const container = tableRef.current;
    if (!container || !(e.target instanceof Node) || !container.contains(e.target)) return;
    // An open editor owns its own input — never hijack a paste into a text box.
    if (store.getEditingCell()) return;
    const bounds = store.getSelectionBounds();
    if (!bounds) return;

    const grid = parseClipboardGrid({
      html: e.clipboardData?.getData('text/html'),
      text: e.clipboardData?.getData('text/plain'),
    });
    // Never fail silently: "I pressed Ctrl+V and nothing happened" is
    // indistinguishable from a broken grid.
    if (grid.source === 'empty') {
      flash(t('dynamicTable.paste.empty', 'The clipboard has nothing to paste'), 'info');
      return;
    }
    e.preventDefault();

    const selRows = bounds.endRow - bounds.startRow + 1;
    const selCols = bounds.endCol - bounds.startCol + 1;
    const tile =
      selRows >= grid.rowCount &&
      selCols >= grid.colCount &&
      selRows % grid.rowCount === 0 &&
      selCols % grid.colCount === 0;
    const spanRows = tile ? selRows : grid.rowCount;
    const spanCols = tile ? selCols : grid.colCount;

    const writes: CellWrite[] = [];
    for (let dr = 0; dr < spanRows; dr++) {
      for (let dc = 0; dc < spanCols; dc++) {
        writes.push({
          row: bounds.startRow + dr,
          col: bounds.startCol + dc,
          value: grid.rows[dr % grid.rowCount]?.[dc % grid.colCount] ?? '',
        });
      }
    }
    submitWrites(writes, 'paste');
    // Excel ends the marquee on paste. Ours must too — and here it is also a
    // correctness matter: the paste refetches, which can re-order rows under
    // an index-addressed rectangle.
    store.setClipboardMarker(null);
  }, [store, tableRef, submitWrites, t]);

  /**
   * Every cell of a rectangle, as writes of one value.
   *
   * Range-operation contract: the bounds are walked ARITHMETICALLY, so a
   * selection that spans columns scrolled out of the mounted window (column
   * virtualization is live on `/backend/invoicing`) clears exactly the same
   * cells as one that does not. Nothing here asks the DOM what exists.
   *
   * Out-of-range cells are deliberately still submitted — `applyCellWrites`
   * reports them rather than the operation silently shrinking.
   */
  const rectWrites = useCallback((
    bounds: { startRow: number; endRow: number; startCol: number; endCol: number },
    value: unknown,
  ): CellWrite[] => {
    const writes: CellWrite[] = [];
    for (let r = bounds.startRow; r <= bounds.endRow; r++) {
      for (let c = bounds.startCol; c <= bounds.endCol; c++) {
        writes.push({ row: r, col: c, value });
      }
    }
    return writes;
  }, []);

  /**
   * Delete / Backspace on a selection: CLEAR CONTENTS, never delete rows.
   *
   * `null` (not `''`) is the cleared value — `coerceCellValue` maps both to
   * `null` for typed columns, but `null` is also right for the untyped ones,
   * where `''` would persist an empty string into a nullable field.
   *
   * Read-only columns and `required` fields are rejected BY the write
   * primitive and reported by `reportWrite` — a clear that quietly skips half
   * its cells is the failure mode this replaces.
   */
  const clearSelectionContents = useCallback(() => {
    const bounds = store.getSelectionBounds();
    if (!bounds) return false;
    submitWrites(rectWrites(bounds, null), 'clear');
    return true;
  }, [store, rectWrites, submitWrites]);

  /**
   * Ctrl/Cmd+X. Copy, then clear the source — ONE undo entry, because the clear
   * is a single `applyCellWrites` batch and the copy writes nothing.
   *
   * The clipboard is written FIRST and synchronously, inside the native `cut`
   * event: `navigator.clipboard.writeText` would resolve after the clear and a
   * failure there would leave the data gone with nothing to paste back.
   */
  const handleCut = useCallback((e: ClipboardEvent) => {
    const container = tableRef.current;
    if (!container || !(e.target instanceof Node) || !container.contains(e.target)) return;
    // An open editor owns its own cut — never hijack one out of a text box.
    if (store.getEditingCell()) return;
    const bounds = store.getSelectionBounds();
    const cells = store.getCellsInSelection();
    if (!bounds || cells.length === 0 || !e.clipboardData) return;

    e.clipboardData.setData('text/plain', selectionToTsv(cells, bounds));
    e.preventDefault();
    submitWrites(rectWrites(bounds, null), 'cut');
    // The ants mark WHAT IS ON THE CLIPBOARD and where it came from. The source
    // is already empty by this line — see the note above `handleCut` for why
    // this grid clears on cut rather than on paste.
    store.setClipboardMarker({ mode: 'cut', bounds });
  }, [store, tableRef, rectWrites, submitWrites]);

  // ---- Undo / redo ----
  // Replays the inverse edit through the normal save path, so the reverse also
  // persists (PATCH/POST) and is itself redoable. `suppressed` stops the replay
  // from being re-recorded. Rows are resolved by stable id (they survive the
  // post-edit refetch); rows no longer present are skipped.
  const applyUndoEntry = useCallback((entry: { changes: { rowId: any; colKey: string; oldValue: any; newValue: any }[] }, useOldValue: boolean) => {
    store.setUndoSuppressed(true);
    try {
      for (const ch of entry.changes) {
        const rowIdx = store.findRowIndexById(idColumnName, ch.rowId);
        const colIdx = cols.findIndex((c) => c.data === ch.colKey);
        if (rowIdx >= 0 && colIdx >= 0) {
          handleCellSave(rowIdx, colIdx, useOldValue ? ch.oldValue : ch.newValue, false);
        }
      }
    } finally {
      store.setUndoSuppressed(false);
    }
  }, [store, cols, idColumnName, handleCellSave]);

  const undo = useCallback(() => {
    const entry = store.popUndo();
    if (!entry) return;
    applyUndoEntry(entry, true);
    store.pushRedo(entry);
    flash(t('dynamicTable.undo.undone', 'Undone'), 'info');
  }, [store, applyUndoEntry, t]);

  const redo = useCallback(() => {
    const entry = store.popRedo();
    if (!entry) return;
    applyUndoEntry(entry, false);
    store.pushUndo(entry);
    flash(t('dynamicTable.undo.redone', 'Redone'), 'info');
  }, [store, applyUndoEntry, t]);

  // ---- Merged cells (`uiConfig.cellMerge`) ----
  // What the selection allows now: neighbouring cells of one or more rows → merged row by row; a merged cell → split.
  const cellMergeRef = useRef(cellMerge);
  cellMergeRef.current = cellMerge;
  const selectionMergeActions = useCallback((): CellMergeActions => {
    const config = cellMergeRef.current;
    const bounds = store.getSelectionBounds();
    const { type } = store.getSelection();
    if (!config || !bounds || (type !== 'range' && type !== 'cell')) return {};
    const rows = Array.from({ length: bounds.endRow - bounds.startRow + 1 }, (_, i) => bounds.startRow + i)
      .map((rowIndex) => ({ rowIndex, rowData: store.getRowData(rowIndex) }))
      .filter(({ rowData }) => rowData != null);
    const inRange = cols.slice(bounds.startCol, bounds.endCol + 1);
    const keys = inRange.map((c) => c.data);
    const spansOf = (rowIndex: number) => {
      const spans = new Map<number, string[]>();
      for (let c = bounds.startCol; c <= bounds.endCol; c++) {
        const span = store.getMergeSpan(rowIndex, c);
        if (span) spans.set(span.start, cols.slice(span.start, span.end + 1).map((x) => x.data));
      }
      return [...spans.values()];
    };
    const mergeable = keys.length < 2 ? [] : rows.filter(({ rowIndex, rowData }) => {
      const first = store.getMergeSpan(rowIndex, bounds.startCol);
      if (first && first.start === bounds.startCol && first.end === bounds.endCol) return false;
      return config.canMerge
        ? config.canMerge(keys, rowData)
        : inRange.every((c) => !isCellReadOnly(c, rowData, rowIndex) && (c.type ?? 'text') === (inRange[0].type ?? 'text'));
    });
    const merged = rows.map((row) => ({ ...row, columns: spansOf(row.rowIndex) })).filter((row) => row.columns.length > 0);
    return {
      ...(mergeable.length > 0 ? {
        merge: () => config.onMerge(keys, mergeable.map(({ rowIndex, rowData }) => ({ rowIndex, rowData, ...mergedValue(keys.map((key) => rowData[key])) }))),
      } : {}),
      ...(merged.length > 0 ? { unmerge: () => config.onUnmerge(merged) } : {}),
    };
  }, [store, cols]);
  const offersMergeActions = !!cellMerge?.onActionsChange;
  const mergeActionsNow = useRef(selectionMergeActions);
  mergeActionsNow.current = selectionMergeActions;
  // Told once per change, whatever else re-renders: a host that keeps the actions in its state renders on every call, and
  // one that builds its columns while rendering would otherwise be told again for ever.
  const mergeActionsTold = useRef('falsefalse');
  useEffect(() => {
    if (!offersMergeActions) return;
    const tell = () => {
      const now = mergeActionsNow.current();
      const state = `${!!now.merge}${!!now.unmerge}`;
      if (state === mergeActionsTold.current) return;
      mergeActionsTold.current = state;
      // The actions read the selection when they are used, not when they were offered.
      cellMergeRef.current?.onActionsChange?.({
        ...(now.merge ? { merge: () => mergeActionsNow.current().merge?.() } : {}),
        ...(now.unmerge ? { unmerge: () => mergeActionsNow.current().unmerge?.() } : {}),
      });
    };
    tell();
    // The rows too: a merge just made is in them a moment after it is drawn.
    const stop = [store.subscribeToSelection(tell), store.subscribeToStore(tell)];
    return () => stop.forEach((off) => off());
  }, [offersMergeActions, store, mergesDrawn]);

  // Intercept the built-in selection actions; defer everything else to the
  // normal cell/row/column dispatch.
  const handleMenuActionClick = useCallback((actionId: string) => {
    // Copy → drop the selection (the user is done with it). Comment/colour keeps
    // it (the dialog needs the visible context); it's cleared on dialog close.
    if (actionId === SELECTION_COPY_ID) { copySelectionToClipboard(); setContextMenu(null); clearSelectionAnimated(); return; }
    if (actionId === SELECTION_ANNOTATE_ID) { openAnnotateForSelection(); setContextMenu(null); return; }
    if (actionId === SELECTION_MERGE_ID) { setContextMenu(null); selectionMergeActions().merge?.(); store.focusTable(); return; }
    if (actionId === SELECTION_UNMERGE_ID) { setContextMenu(null); selectionMergeActions().unmerge?.(); store.focusTable(); return; }
    handleContextMenuAction(actionId);
  }, [copySelectionToClipboard, openAnnotateForSelection, handleContextMenuAction, clearSelectionAnimated, selectionMergeActions, store]);

  // Right-click on a cell ALWAYS opens the context menu — even on a single cell
  // (the drag-end menu in handleMouseUpWithMenu only fires for multi-cell ranges).
  // The clicked cell is selected first so the built-in Copy / Comment actions
  // operate on it; built-in actions are merged with any consumer `cellActions`.
  const handleCellContextMenu = useCallback((e: React.MouseEvent, rowIndex: number, colIndex: number) => {
    const rowData = store.getRowData(rowIndex);
    const col = cols[colIndex];
    if (!col) return;
    // Select the right-clicked cell only when it isn't already inside the current
    // selection — otherwise a right-click on a multi-cell range would collapse it
    // to the single cell and Copy/Comment would lose the range.
    const bounds = store.getSelectionBounds();
    const insideSelection = !!bounds
      && rowIndex >= bounds.startRow && rowIndex <= bounds.endRow
      && colIndex >= bounds.startCol && colIndex <= bounds.endCol;
    if (!insideSelection) {
      store.setSelection({ type: 'range', anchor: { row: rowIndex, col: colIndex }, focus: { row: rowIndex, col: colIndex } });
    }
    const actions: ContextMenuAction[] = [
      { id: SELECTION_COPY_ID, label: t('dynamicTable.cellMenu.copy', 'Copy') },
    ];
    if (enableComments && commentsEntityType) {
      actions.push({ id: SELECTION_ANNOTATE_ID, label: t('dynamicTable.cellMenu.annotate', 'Comment / colour') });
    }
    const mergeActions = selectionMergeActions();
    if (mergeActions.merge) actions.push({ id: SELECTION_MERGE_ID, label: t('dynamicTable.cellMenu.merge', 'Merge cells') });
    if (mergeActions.unmerge) actions.push({ id: SELECTION_UNMERGE_ID, label: t('dynamicTable.cellMenu.unmerge', 'Unmerge cells') });
    if (cellActions) actions.push(...cellActions(rowData, col, rowIndex, colIndex));
    e.preventDefault();
    setContextMenu({ isOpen: true, position: { x: e.clientX, y: e.clientY }, actions, type: 'cell', index: rowIndex, colIndex });
  }, [cellActions, store, cols, enableComments, commentsEntityType, t, selectionMergeActions]);

  // Stable identity so CellCommentDialog's outside-click listener isn't churned
  // (re-added with a delay) on every parent render — otherwise the first click
  // outside clears the selection but the dialog needs a second click to close.
  // Closing it both drops the selection AND closes the dialog in one click.
  const handleCommentDialogClose = useCallback(() => {
    setCommentDialog(null);
    clearSelectionAnimated();
  }, [clearSelectionAnimated]);

  // Wrap keyboard handler for React event system
  // Shortcuts are checked first; if one matches, skip normal navigation
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    // Undo / redo. Cmd/Ctrl+Z (undo), Cmd/Ctrl+Shift+Z or Ctrl+Y (redo). Never
    // hijacked while a cell editor / search box / textarea has focus — there the
    // input's own native undo must win.
    const key = e.key.toLowerCase();
    const metaOrCtrl = e.ctrlKey || e.metaKey;
    // B9 — Shift+F2 opens the comment dialog for the current selection. Excel's
    // own "Insert/Edit Comment" chord, adopted verbatim: the workshop finding
    // was that the feature existed but nobody (including its author) could find
    // the way in, so it gets the shortcut users already have in their fingers.
    if (e.key === 'F2' && e.shiftKey && enableComments && commentsEntityType) {
      if (!isTextEntryTarget(e.target as HTMLElement) && !store.getEditingCell()) {
        e.preventDefault();
        openAnnotateForSelection();
        return;
      }
    }
    if (metaOrCtrl && (key === 'z' || key === 'y')) {
      const isTextEntry = isTextEntryTarget(e.target as HTMLElement);
      if (!isTextEntry && !store.getEditingCell()) {
        e.preventDefault();
        if (key === 'y' || (key === 'z' && e.shiftKey)) redo();
        else undo();
        return;
      }
    }
    // Cmd/Ctrl + D with checkbox-selected rows → bulk delete, identical to the
    // grouped-actions bar's Delete button (so the consumer's confirm modal still
    // applies). preventDefault also suppresses the browser's bookmark-page
    // default. Plain Delete/Backspace is deliberately NOT used — in spreadsheets
    // those clear cell contents, not the row. Guarded so it never fires from a
    // text entry (search box, cell editor).
    const isDeleteCombo = e.key.toLowerCase() === 'd' && (e.ctrlKey || e.metaKey);
    if (isDeleteCombo && selectable && onBulkDelete && selectedRowIds.size > 0) {
      if (!isTextEntryTarget(e.target as HTMLElement) && !store.getEditingCell()) {
        e.preventDefault();
        void handleBulkDelete();
        return;
      }
    }
    // Plain Delete / Backspace on a selection CLEARS CONTENTS — the spreadsheet
    // meaning. The ROW is never touched: bulk row deletion stays on Cmd/Ctrl+D
    // and the grouped-actions bar, both of which route through the consumer's
    // confirm modal.
    if ((e.key === 'Delete' || e.key === 'Backspace') && !metaOrCtrl && !e.altKey) {
      if (!isTextEntryTarget(e.target as HTMLElement) && !store.getEditingCell()) {
        // preventDefault only when there IS something to clear, so Backspace
        // outside a selection still bubbles (it is "back" on some browsers).
        if (clearSelectionContents()) {
          e.preventDefault();
          return;
        }
      }
    }
    // Ctrl+H (control key only — Cmd+H hides the application on macOS) opens
    // FIND AND REPLACE, which is Excel's binding on both platforms. It is an
    // accelerator, never the only path: the same tool is one click away in the
    // toolbar, because a shortcut nobody can discover may as well not exist.
    //
    // Ctrl+F belongs to the BROWSER. Every list carries a Search box in the
    // toolbar that filters the whole dataset server-side; an in-grid finder
    // searching only the loaded page was a second, weaker search stacked under
    // the real one, so it was removed rather than kept behind a flag.
    // The rung below the bar and above "exit editing": Escape dismisses the
    // MARCHING ANTS first, exactly as Excel cancels its marquee before it does
    // anything else. Skipped while an editor is open — there the first Escape
    // still belongs to the edit session.
    if (e.key === 'Escape' && !store.getEditingCell() && store.getClipboardMarker()) {
      e.preventDefault();
      store.setClipboardMarker(null);
      return;
    }
    // Enter on a cell whose column mounts NO editor. `useKeyboardNavigation`
    // already refuses to open the edit session (without that guard the cell
    // blanks and every arrow key afterwards is swallowed — ledger 1.27); this
    // rung exists only to say WHY nothing happened, because a key that silently
    // does nothing is indistinguishable from a broken grid. Raised here rather
    // than in the hook because `flash` and the translations live at this level.
    if (e.key === 'Enter' && !e.shiftKey && !metaOrCtrl && !store.getEditingCell()) {
      const b = store.getSelectionBounds();
      if (b && b.startRow === b.endRow && b.startCol === b.endCol && typeof cols[b.startCol]?.readOnly === 'function'
        && isCellReadOnly(cols[b.startCol], store.getRowData(b.startRow), b.startRow)) {
        // Read-only for this row only (0.14.35): say so, the same way a read-only column does.
        e.preventDefault();
        flash(t('dynamicTable.cell.readOnlyCell', 'This cell is read-only'), 'info');
        return;
      }
      if (b && store.isOneCell(b) && !columnMountsEditor(cols[b.startCol])) {
        e.preventDefault();
        flash(
          t('dynamicTable.cell.readOnlyColumn', '"{column}" is read-only', {
            column: String(cols[b.startCol]?.title ?? cols[b.startCol]?.data ?? ''),
          }),
          'info',
        );
        return;
      }
    }
    if (shortcutHandler(e.nativeEvent)) return;
    keyboardHandler(e.nativeEvent);
  }, [keyboardHandler, shortcutHandler, selectable, onBulkDelete, selectedRowIds, store, handleBulkDelete, undo, redo, clearSelectionContents, enableComments, commentsEntityType, openAnnotateForSelection, cols, t]);

  // Auto-select cell on focus (when enabled and no existing selection).
  // Reads optional data-focus-direction / data-focus-trigger attributes set
  // by the cross-table arrow and Tab handlers.
  const handleFocus = useCallback(() => {
    const direction = tableRef.current?.getAttribute('data-focus-direction');
    const trigger = tableRef.current?.getAttribute('data-focus-trigger');
    if (direction) tableRef.current?.removeAttribute('data-focus-direction');
    if (trigger) tableRef.current?.removeAttribute('data-focus-trigger');

    if (store.getRowCount() === 0) {
      // Empty table: if Tab-triggered, forward to the next sibling in the
      // same direction so empty tables are transparently skipped.
      if (trigger === 'tab') {
        const nextSibling = direction === 'up'
          ? siblingTableRefs?.prev?.current
          : siblingTableRefs?.next?.current;
        if (nextSibling) {
          nextSibling.setAttribute('data-focus-direction', direction || 'down');
          nextSibling.setAttribute('data-focus-trigger', 'tab');
          nextSibling.focus();
        }
      }
      return;
    }

    if (!autoSelectOnFocus || store.getSelection().anchor) return;

    const rowCount = store.getRowCount();
    const targetRow = direction === 'up' ? rowCount - 1 : 0;
    store.setSelection({
      type: 'range',
      anchor: { row: targetRow, col: 0 },
      focus: { row: targetRow, col: 0 },
    });
  }, [autoSelectOnFocus, store, tableRef, siblingTableRefs]);

  // Returns true when the target element sits inside a modal dialog that
  // does NOT contain this table.  Modal dialogs (delete confirmations,
  // forms) are rendered as sibling portals — keeping selection while
  // they're open is correct because they return focus to the table on
  // close via onCloseAutoFocus.  Drawers/Sheets also carry
  // `role="dialog"` but they *contain* the table, so they must NOT be
  // exempted (sibling tables inside the same drawer need independent
  // selection clearing).
  const isInsideExternalDialog = useCallback((el: HTMLElement): boolean => {
    const dialog = el.closest('[role="dialog"]');
    if (!dialog) return false;
    return !dialog.contains(tableRef?.current);
  }, [tableRef]);

  // Clear selection when DOM focus leaves the table container.
  // This ensures that when a user clicks on another table (or any element
  // outside this table), the stale selection is removed so only the newly
  // focused table shows a highlight.  We skip clearing when focus moves to
  // portal-rendered popups (date pickers, dropdowns, entity search) that
  // logically belong to this table even though they live outside its DOM.
  const handleBlur = useCallback((e: React.FocusEvent) => {
    const relatedTarget = e.relatedTarget as HTMLElement | null;
    // Focus left the window entirely (e.g. alt-tab) — keep selection.
    if (!relatedTarget) return;
    // Focus stayed inside our table container — nothing to clear.
    if (tableRef?.current?.contains(relatedTarget)) return;
    // Focus moved to a portal popup (Radix dropdown/popover, editor popup
    // like calendar or dropdown, context menu) that belongs to this table —
    // keep selection.
    if (relatedTarget.closest('[data-radix-popper-content-wrapper]') ||
        relatedTarget.closest('.hot-editor-popup') ||
        relatedTarget.closest('.hot-context-menu') ||
        relatedTarget.closest('.context-menu') ||
        // The find-and-replace bar renders OUTSIDE the grid container (it has
        // grid. Without this exemption, clicking into it would clear the very
        // selection the active match just established.
        relatedTarget.closest('.hot-comment-popover')) return;
    // Focus moved to a modal dialog (delete confirmation, form, etc.)
    // that does NOT contain this table — keep selection; the dialog will
    // return focus on close via onCloseAutoFocus.
    if (isInsideExternalDialog(relatedTarget)) return;

    store.clearEditing();
    clearSelectionAnimated();
  }, [store, tableRef, isInsideExternalDialog, clearSelectionAnimated]);

  // -------------------- FULLSCREEN HANDLERS --------------------
  // No width bookkeeping here any more. Entering fullscreen used to scale every
  // column by `windowWidth / currentTotal` and exiting used to restore the
  // saved map — which overwrote the user's own widths on the way in and could
  // resurrect stale ones on the way out. The fill effect above already does the
  // job properly: the scroller resizes, its `ResizeObserver` fires, and the
  // surplus is redistributed across the columns that are allowed to take it.
  const handleEnterFullscreen = () => {
    setIsFullscreen(true);
    onFullscreenChange?.(true);
  };

  const handleExitFullscreen = () => {
    setIsFullscreen(false);
    onFullscreenChange?.(false);
  };

  // -------------------- EFFECTS --------------------
  // Register table container ref with store for focus management
  useEffect(() => {
    store.setTableRef(tableRef);
  }, [store, tableRef]);

  // Sync data to store.
  // Skip when the store contains unsaved new rows to prevent wiping
  // in-progress edits (e.g., dropdown selections in insert mode).
  useEffect(() => {
    if (store.hasNewRows()) return;
    store.setData(data);
  }, [data, store]);

  // Persist manual column-width changes per user (localStorage). Saved widths are
  // applied in a pre-paint layout effect (no layout shift on reload), and the
  // store preserves widths across setColumns() so perspective reorder/show-hide
  // keeps them.
  const { persistResize } = useColumnWidthPersistence({ tableId, store, cols, userResizedColsRef });
  persistColumnWidthRef.current = persistResize;

  // Subscribe to store-level changes (row add/remove, column resize)
  useEffect(() => {
    return store.subscribeToStore(() => {
      setRowCount(store.getRowCount());
      setStoreRevision(prev => prev + 1);
    });
  }, [store]);

  // `fitContent` columns: as wide as their longest text, following the data. Before the paint, so an edit and the new
  // width show together. A column the person sized by hand keeps their width.
  useLayoutEffect(() => {
    if (!cols.some((col) => col.fitContent)) return;
    const measure = textMeasurer(tableRef.current?.querySelector('tbody td.hot-cell') ?? null);
    cols.forEach((col, idx) => {
      const range = fitContentRange(col);
      if (!range || userResizedColsRef.current.has(idx)) return;
      const width = fitContentWidth(data.map((row) => row?.[col.data]), range, measure);
      if (width !== store.getBaseColumnWidth(idx)) store.setColumnWidth(idx, width);
    });
  }, [data, cols, store, tableRef, storeRevision]);

  // Auto-fit badge columns to their widest badge. Unlike text (which ellipses),
  // status/type pills must never be clipped — so the column grows to fit the
  // longest badge instead.
  //
  // The measurement has to touch the DOM (a consumer's custom renderer can emit
  // any label, so there is no string in the model to measure), but everything
  // else is model-driven — see `utils/badgeAutoFit.ts` for the full rationale.
  // Two properties matter and are deliberate:
  //
  //  - What we read is INTRINSIC: `badge.scrollWidth` is the pill's own content
  //    width. It does not depend on the cell's current width, the scroll
  //    position, or which columns happen to be mounted. The old code compared it
  //    against `td.clientWidth`, which made the answer geometry-coupled — under
  //    column virtualization that is a scroll-coupled layout feedback loop
  //    (column widens on mount → offsets shift → another column mounts → …).
  //  - The result is cached by the stable `col.data` key and re-applied to
  //    whatever index that key currently occupies, INCLUDING columns that are
  //    not mounted. So `store.getColumnWidth(i)` answers for every `i`, and a
  //    fitted width follows its column through a perspective reorder.
  //
  // Grow-only and idempotent: once a column is wide enough it produces no write,
  // so no write can trigger another pass. Skips columns the user resized by
  // hand. This effect is NOT subscribed to scroll and must never become so.
  useEffect(() => {
    const root = tableRef.current;
    if (!root) return;
    const raf = requestAnimationFrame(() => {
      const cache = badgeFitRef.current;
      root.querySelectorAll<HTMLElement>('td.hot-cell .cell-badge').forEach((badge) => {
        const td = badge.closest('td[data-col]') as HTMLElement | null;
        if (!td) return;
        const colIndex = parseInt(td.getAttribute('data-col') || '', 10);
        // Cache by the stable data key, never the index — a reorder must not
        // move one column's fitted width onto another.
        const key = cols[colIndex]?.data;
        if (!key) return;
        const hasComment = td.getAttribute('data-has-comment') === 'true';
        recordBadgeFit(cache, key, badgeFitWidth(badge.scrollWidth, hasComment));
      });
      // In stretch mode this raises the column's flex-basis + min-width
      // (Cell.tsx), so the badge column no longer shrinks below the badge;
      // in fixed mode it simply widens the column.
      planBadgeWidths(
        cache,
        cols,
        // The DECLARED width, never the painted one: the fill surplus is not
        // the column's own width, and comparing against it would let a badge
        // stay clipped the moment the container narrows and the surplus goes.
        (col) => store.getBaseColumnWidth(col),
        (col) => userResizedColsRef.current.has(col),
      ).forEach(({ col, width }) => store.setColumnWidth(col, width));
    });
    return () => cancelAnimationFrame(raf);
  }, [data, cols, store, tableRef, annotations]);

  // Colour-block adjacency (the `data-cb-{above,below,left,right}` attributes)
  // used to be discovered here by running `querySelectorAll` over the rendered
  // cells on every scroll event. That effect is GONE — anchor Defect 7. It read
  // facts about the data out of the DOM, so it was wrong for any neighbour
  // outside the virtualization window (a painted gap and a rounded corner in
  // the middle of a colour run, moving as you scroll) and it put a full-grid
  // DOM query on the scroll path. Adjacency is now computed in the model by
  // `utils/colorAdjacency.ts` and passed to `Cell` as props. Do not reinstate a
  // DOM scan; throttling one would not make it correct.

  // Scroll highlighted row into view when highlightedRowId changes.
  // Only scrolls if the row is not already visible.
  useEffect(() => {
    if (!highlightedRowId || !tableRef?.current) return;

    // Find the row index by ID
    const rowIndex = data.findIndex(row => row[idColumnName] === highlightedRowId);
    if (rowIndex === -1) return;

    // Use the virtualizer to scroll to this row
    // scrollToIndex brings the row into view with 'auto' behavior (minimal scroll)
    rowVirtualizer.scrollToIndex(rowIndex, { align: 'center', behavior: 'smooth' });
  }, [highlightedRowId, data, idColumnName, rowVirtualizer]);

  // Keyboard navigation is now handled via onKeyDown prop on the table container
  // This ensures React synthetic events fire before the handler, allowing editors to save first

  // Copy handler
  useEffect(() => {
    document.addEventListener('copy', handleCopy);
    return () => document.removeEventListener('copy', handleCopy);
  }, [handleCopy]);

  // Cut handler — the native `cut` event, not a Ctrl+X keybinding, so the
  // clipboard write is a user-gesture write the browser actually permits and
  // the OS-level Edit > Cut menu item works too.
  useEffect(() => {
    document.addEventListener('cut', handleCut);
    return () => document.removeEventListener('cut', handleCut);
  }, [handleCut]);

  // Paste handler — same document-level attachment as copy, and the handler
  // itself checks the event target is inside THIS table, so several grids on
  // one page never fight over a paste.
  useEffect(() => {
    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, [handlePaste]);

  // Global mouse up for drag end
  useEffect(() => {
    const handleGlobalMouseUp = () => {
      // Commit a fill that was released outside the table container. The
      // container's own onMouseUp commits first when released inside it, after
      // which fillStateRef is null and this is a no-op (no double-commit).
      if (fillStateRef.current) {
        commitFill();
      }
      if (dragStateRef.current.isDragging) {
        dragHandlers.handleDragEnd();
      }
    };

    document.addEventListener('mouseup', handleGlobalMouseUp);
    return () => document.removeEventListener('mouseup', handleGlobalMouseUp);
  }, [dragHandlers, commitFill]);

  // Click outside handler to clear selection.
  // When multiple DynamicTables coexist inside a dialog/drawer, clicking on
  // another table must clear THIS table's selection.  Portal-rendered popups
  // (date pickers, dropdowns, context menus) are excluded so interacting with
  // them doesn't accidentally clear the selection.
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;

      // Click is inside our own table container — keep selection.
      if (tableRef?.current?.contains(target)) {
        return;
      }

      // Click is inside a Radix portal popup, context menu, or there's an active
      // editor popup anywhere in the DOM. For editor popups, we check existence
      // (not containment) because clicking OUTSIDE the popup to close it should
      // let the editor's own click-outside handler save the value first.
      if (target.closest('[data-radix-popper-content-wrapper]') ||
          target.closest('.hot-context-menu') ||
          target.closest('.context-menu') ||
          target.closest('.hot-comment-popover') ||
          document.querySelector('.hot-editor-popup')) {
        return;
      }

      // Click landed inside a modal dialog that does NOT contain this
      // table (e.g., delete confirmation overlay) — keep selection.
      // Drawers/Sheets also have `role="dialog"` but they *contain* the
      // table, so clicks inside the same drawer still clear selection.
      if (isInsideExternalDialog(target)) {
        return;
      }

      // If there's an active editing cell, defer clearing so the editor's blur
      // handler has a chance to save the value first. mousedown fires before blur,
      // so without this delay the editor unmounts before onBlur can call onSave.
      const editingCell = store.getEditingCell();
      if (editingCell) {
        setTimeout(() => {
          store.clearEditing();
          clearSelectionAnimated();
        }, 0);
      } else {
        store.clearEditing();
        clearSelectionAnimated();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [store, tableRef, isInsideExternalDialog, clearSelectionAnimated]);

  // Dispatch FILTER_CHANGE when filters change (backward compatibility)
  useEffect(() => {
    if (!tableRef?.current) return;
    dispatch<FilterChangeEvent>(
      tableRef.current,
      TableEvents.FILTER_CHANGE,
      { filters, savedFilterId: activePerspectiveId },
    );
  }, [filters, activePerspectiveId, tableRef]);

  /**
   * Dispatch PERSPECTIVE_CHANGE event whenever table configuration changes.
   * 
   * PURPOSE:
   * Notifies parent components and event listeners when the table's perspective
   * settings change (filters, sorting, column visibility). This enables:
   * - Parent components to sync URL parameters with active filters
   * - External state management to track table configuration
   * - Analytics/logging of user interactions with the table
   * 
   * IMPORTANT:
   * Parent components handling this event should be careful not to create infinite
   * loops. Common patterns:
   * - Extract only sorting changes: `if (payload.config.sorting) { ... }`
   * - Use refs to track initialization state before updating controlled props
   * - Avoid re-setting `activePerspectiveId` in response to this event unless
   *   implementing specific logic like URL sync
   * 
   * This event fires for ALL config changes, not just user interactions. It will
   * fire when:
   * - User adds/removes filters via UI
   * - User clicks column headers to sort
   * - User shows/hides columns
   * - Parent component applies a perspective via `activePerspectiveId` prop
   *   (via the perspective sync effect above)
   * 
   * See the `useDynamicTablePage` hook's PERSPECTIVE_CHANGE handling for an example of safe usage.
   */
  useEffect(() => {
    if (!tableRef?.current) return;
    dispatch<PerspectiveChangeEvent>(
      tableRef.current,
      TableEvents.PERSPECTIVE_CHANGE,
      {
        config: {
          columns: { visible: visibleColumns, hidden: hiddenColumns },
          filters,
          sorting: sortRules,
          grouping: groupRules,
          aggregations,
          lookupColumns,
          rollupColumns,
          formulas,
          conditionalFormats,
          dateFormat,
          viewMode,
        },
      },
    );
  }, [visibleColumns, hiddenColumns, filters, sortRules, groupRules, aggregations, lookupColumns, rollupColumns, formulas, conditionalFormats, dateFormat, viewMode, tableRef]);

  // -------------------- EVENT HANDLERS --------------------
  useEventHandlers({
    [TableEvents.CELL_SAVE_START]: (payload) => {
      store.setSaveState(payload.rowIndex, payload.colIndex, 'saving');
    },
    [TableEvents.CELL_SAVE_SUCCESS]: (payload) => {
      store.setSaveState(payload.rowIndex, payload.colIndex, 'success');
      setTimeout(() => store.setSaveState(payload.rowIndex, payload.colIndex, null), 2000);
    },
    [TableEvents.CELL_SAVE_ERROR]: (payload) => {
      store.setSaveState(payload.rowIndex, payload.colIndex, 'error');
      setTimeout(() => store.setSaveState(payload.rowIndex, payload.colIndex, null), 3000);
    },
    [TableEvents.NEW_ROW_SAVE_SUCCESS]: (payload) => {
      store.markRowAsSaved(payload.rowIndex, payload.savedRowData);
    },
    [TableEvents.NEW_ROW_SAVE_ERROR]: (payload) => {
      console.error('Failed to save new row:', payload.error);
      // Ledger 4.10 — "Save silently does nothing". The host flashes the reason,
      // but the GRID said nothing at all: the draft row sat there looking
      // identical to one that had never been submitted, so the only way to tell
      // a rejected create from a slow one was to reload. Paint the failure on
      // the row and put the caret back in the first cell, which is the field
      // every rejection so far has been about (an empty required name).
      if (store.isNewRow(payload.rowIndex)) {
        store.setSaveState(payload.rowIndex, 0, 'error');
        setTimeout(() => store.setSaveState(payload.rowIndex, 0, null), 3000);
        store.setEditingCell(payload.rowIndex, 0);
      }
    },
  }, tableRef);

  // -------------------- RENDER --------------------

  // The settings menu (export, row height, fullscreen): among the toolbar's actions, or, when the app asks
  // for it, as a settings button apart from the page's action buttons — at the end of the tabs row after the
  // pagination, or, for a table without a tabs row, at the very end of the toolbar behind a divider (a roles
  // matrix whose only action is "Save"). A split-view host keeps its own toolbar menus.
  const tableDefaults = useContext(DynamicTableDefaultsContext)
  const tableMenuApart = (tableMenuPlacement ?? tableDefaults.tableMenuPlacement) === 'pagination'
    && !hideToolbar && !expandToolbarActions && !displayHost
  const tableMenuInTabsRow = tableMenuApart && (showPerspectiveRow || (!!pagination && !hidePagination))
  // With no views bar, the table menu is where the views live: "Configure view…" for every table, "Add view…" where the
  // host keeps named views (a list page) — a person who wants a second view still has a way to make one.
  const viewMenuActions = hidePerspectiveTabs && !displayHost
  const tableMenu = (look: 'more' | 'settings') => (
    <ToolbarOverflow
      onConfigureView={viewMenuActions ? openConfigureBaseView : undefined}
      onAddView={viewMenuActions && hostOwnsViews && controlledActiveId !== undefined
        ? () => { setEditingPerspectiveId(null); setConfigureBaseView(false); setConfigPanelInitialSection(null); setConfigPanelOpen(true); }
        : undefined}
      onExport={hideExportButton ? undefined : handleExportAll}
      exportDisabled={isExportingAll}
      showDensity={!hideDensityControl && !displayHost}
      showRowFit={fitRowsToContent && !displayHost}
      densityTableKey={tableId}
      onFullscreen={enableFullscreen && !isFullscreen ? handleEnterFullscreen : undefined}
      extras={toolbarOverflowExtras}
      look={look}
      commentVisibilityTableId={enableComments && commentsEntityType ? commentsViewContext : undefined}
    />
  )

  // The host's sizing (a board slot) wins over the table's own: a registered list page shown as a
  // widget asks for 'fill', and its slot wants 'content'.
  const sizing = useContext(DynamicTableSizingContext)
  const requestedHeight = sizing?.height ?? height
  // 'fill' is as tall as the rows, capped at the scroll pane's bottom: a list page with three rows ends
  // after them instead of standing a screen of empty grid tall (owner, 23.10: every table sized to its
  // content where it can be). Past the pane the rows scroll inside it, as they did.
  const heightMode = requestedHeight === 'fill' ? 'content' : requestedHeight
  const isContentHeight = heightMode === 'content'
  const contentMaxHeight = requestedHeight === 'fill' ? 'fill' : (sizing?.maxHeight ?? maxHeight ?? CONTENT_MAX_HEIGHT)
  // A `'fill'` cap stops the whole table at its scroll pane's bottom (a split-view pane), measured like `'fill'`.
  const isPaneCapped = isContentHeight && contentMaxHeight === 'fill'
  // Determine if we should fill available height
  const shouldFillHeight = heightMode === '100%'
  const measuresPane = isPaneCapped
  const outerContainerRef = useRef<HTMLDivElement>(null)
  const [fillHeight, setFillHeight] = useState<number | null>(null)

  // A table capped at its scroll pane ('fill', or 'content' up to 'fill') measures the space down to the
  // pane's visible bottom. This avoids relying on CSS flex chain from parent containers.
  useLayoutEffect(() => {
    if (!measuresPane || isFullscreen) return
    const el = outerContainerRef.current
    if (!el) return
    // Find the nearest SCROLL-PANE ancestor (e.g. the app shell's scroll
    // container). Fill to ITS visible bottom, not the raw viewport — otherwise
    // the table runs under page chrome (app-shell footer) that lives below the
    // pane and the table's own footer ends up below the fold.
    let scrollPane: HTMLElement | null = el.parentElement
    while (scrollPane && scrollPane !== document.body) {
      const oy = getComputedStyle(scrollPane).overflowY
      if (oy === 'auto' || oy === 'scroll') break
      scrollPane = scrollPane.parentElement
    }
    const measure = () => {
      const rect = el.getBoundingClientRect()
      // Use the pane's CLIENT-area bottom (`top + clientHeight`), not
      // getBoundingClientRect().bottom: clientHeight is the stable laid-out
      // inner height and excludes transient content overflow, so the measure
      // doesn't overshoot while the flex layout is still settling.
      const paneBottom = scrollPane && scrollPane !== document.body
        // Less its bottom padding, which is inside that box: sized over it, the table made the page itself scroll by
        // exactly that padding and the page's scrollbar took 15px from the table (GEPARD-411; the workspace does the same).
        ? Math.min(window.innerHeight, Math.round(scrollPane.getBoundingClientRect().top) + scrollPane.clientHeight - (parseFloat(getComputedStyle(scrollPane).paddingBottom) || 0))
        : window.innerHeight
      setFillHeight(Math.max(Math.floor(paneBottom - rect.top), 200))
    }
    measure()
    window.addEventListener('resize', measure)
    // Re-measure when the pane (or container) resizes — the app-shell panes
    // settle a few px after the first layout pass, which the one-shot measure
    // above would otherwise miss (leaving the footer a few px below the fold).
    const ro = new ResizeObserver(measure)
    if (scrollPane && scrollPane !== document.body) ro.observe(scrollPane)
    return () => {
      window.removeEventListener('resize', measure)
      ro.disconnect()
    }
  }, [measuresPane, isFullscreen])

  // 'content' follows its rows until the person starts working in the page. From their first click
  // or key on, the table never gets shorter while mounted: a search, a filter, an emptied result or a
  // sort must not move the page under the pointer (owner, 23.10). It still grows when its rows need
  // the room, up to the cap. A new window width lets go and holds the height the new layout gives.
  useLayoutEffect(() => {
    if (!isContentHeight || isFullscreen || typeof ResizeObserver === 'undefined') return
    const frame = outerContainerRef.current
    const rowsRegion = tableRef.current
    if (!frame) return
    // The rows region holds too, so its well (the grid's own background) keeps its size; a pane-capped
    // table's rows region gives way to the pane instead.
    const held = [frame, ...(rowsRegion && !isPaneCapped ? [rowsRegion] : [])]
    const floors = new Map<HTMLElement, number>()
    let width = frame.clientWidth
    const hold = (el: HTMLElement) => {
      const height = el.offsetHeight
      if (height <= (floors.get(el) ?? 0)) return
      floors.set(el, height)
      el.style.minHeight = `${height}px`
    }
    const letGo = () => {
      for (const el of held) el.style.minHeight = ''
      floors.clear()
    }
    const arm = () => {
      if (floors.size === 0) held.forEach(hold)
    }
    const ro = new ResizeObserver(() => {
      if (floors.size === 0) return
      if (frame.clientWidth !== width) {
        width = frame.clientWidth
        letGo()
        held.forEach(hold)
        return
      }
      held.forEach(hold)
    })
    held.forEach((el) => ro.observe(el))
    document.addEventListener('pointerdown', arm, true)
    document.addEventListener('keydown', arm, true)
    window.addEventListener('resize', letGo)
  return () => {
      ro.disconnect()
      document.removeEventListener('pointerdown', arm, true)
      document.removeEventListener('keydown', arm, true)
      window.removeEventListener('resize', letGo)
      letGo()
    }
  }, [isContentHeight, isPaneCapped, isFullscreen, tableRef])

  const hasBulkBar = selectable && (!!onBulkDelete || (bulkActions?.length ?? 0) > 0)
  // 0.14.58 — `bulkBarPlacement: 'above'` keeps the column headers and puts the bar in the band above the table.
  const bulkBarOverHeader = !usingCustomBody && colHeaders && bulkBarPlacement !== 'above'
  const bulkBarOpen = selectedRowIds.size >= 1
  if (bulkBarOpen) bulkBarCountRef.current = selectedRowIds.size
  // Over the header row the bar is exactly as tall as that row, read before the paint that shows it.
  useLayoutEffect(() => {
    if (!bulkBarOpen || !bulkBarOverHeader) return
    const header = tableRef.current?.querySelector<HTMLElement>('.hot-headers-sticky')
    if (header && header.offsetHeight > 0) {
      outerContainerRef.current?.style.setProperty('--hot-bulk-bar-height', `${header.offsetHeight}px`)
    }
  }, [bulkBarOpen, bulkBarOverHeader, tableRef])
  const renderBulkBar = (overHeader: boolean) => (
    <div
      // Only the band takes room; it is what the rows region's cap gives way to.
      ref={overHeader ? undefined : bulkBarRef}
      className={`hot-bulk-bar-wrap${overHeader ? ' hot-bulk-bar-over-header' : ''}${bulkBarOpen ? ' is-open' : ''}`}
      aria-hidden={!bulkBarOpen}
    >
      <div className="hot-bulk-bar-inner">
        <BulkActionsBar
          count={bulkBarOpen ? selectedRowIds.size : bulkBarCountRef.current}
          busy={isBulkDeleting}
          onDelete={onBulkDelete ? handleBulkDelete : undefined}
          onClear={clearSelection}
          actions={bulkActions}
          selectedIds={Array.from(selectedRowIds)}
          placement={bulkBarPlacement === 'above' && !overHeader ? 'above' : undefined}
        />
      </div>
    </div>
  )

  // Table content shared between normal and fullscreen modes
  // One structure everywhere (owner 03.11, second pass): title + search on the first row, views + pagination under
  // it — also in a widget or a pane. The one-row variant is switched off; kept as a flag for a later decision.
  const tabsInToolbar = false

  // -------------------- "VIEW CHANGED" (no views bar) --------------------
  // While the layout on screen differs from the table's default — a column hidden or moved, a sort, a pinned column,
  // another view mode — a table without the views bar offers the way back in one small toolbar button. Header filters
  // are not part of it: they are temporary by contract and have their own "Clear all filters" pill (A2/D6).
  /** Bring hidden columns back where the table declares them, and keep that like any other column change. */
  const showColumns = (fields: string[]) => {
    const visible = insertInDeclaredOrder(visibleColumns, fields, baseColumns.map((c) => c.data));
    const hidden = hiddenColumns.filter((c) => !fields.includes(c));
    handleColumnVisibilityChange(visible, hidden);
    persistColumnLayout(visible, hidden);
  };
  const openConfigureBaseView = () => {
    setEditingPerspectiveId(onDefaultTab ? null : activePerspectiveId);
    setConfigureBaseView(onDefaultTab);
    setConfigPanelInitialSection(null);
    setConfigPanelOpen(true);
  };
  /** Back to the table's default: the person's row emptied (never deleted — see `handleBaseViewReset`), the host told. */
  const resetToTableDefault = () => {
    if (baseViewPerspective) {
      handleBaseViewReset();
    } else {
      setVisibleColumns(tableDefaultState.visibleColumns);
      setHiddenColumns(tableDefaultState.hiddenColumns);
      setSortRules(tableDefaultState.sortRules);
      setGroupRules(tableDefaultState.groupRules);
      setAggregations(tableDefaultState.aggregations);
      setLookupColumns(tableDefaultState.lookupColumns);
      setRollupColumns(tableDefaultState.rollupColumns);
      setFormulas(tableDefaultState.formulas);
      setConditionalFormats(tableDefaultState.conditionalFormats);
      setFrozenColumns(new Set(tableDefaultState.frozenColumns));
      if (keepsFold) setGroupFold(startFold);
      setViewMode(tableDefaultState.viewMode ?? 'table');
    }
    const node = tableRef.current;
    if (node) {
      dispatch<PerspectiveChangeEvent>(node, TableEvents.PERSPECTIVE_CHANGE, {
        config: {
          columns: { visible: tableDefaultState.visibleColumns, hidden: tableDefaultState.hiddenColumns },
          sorting: tableDefaultState.sortRules,
          grouping: tableDefaultState.groupRules,
          ...(baseViewPerspective ? { filters: tableDefaultState.filters } : {}),
        },
      } as PerspectiveChangeEvent);
    }
  };
  const viewChangedButton = showViewChanged ? (
    <ViewChangedButton
      hiddenColumns={userHiddenColumns}
      onShow={showColumns}
      onConfigure={openConfigureBaseView}
      onReset={onDefaultTab ? resetToTableDefault : undefined}
    />
  ) : null;

  const perspectiveTabsNode = (
    <PerspectiveTabs
      savedPerspectives={savedPerspectives}
      activePerspectiveId={activePerspectiveId}
      onPerspectiveSelect={handlePerspectiveSelect}
      onPerspectiveRename={handlePerspectiveRename}
      onPerspectiveDelete={handlePerspectiveDelete}
      onPerspectiveDuplicate={handlePerspectiveDuplicate}
      onPerspectiveSetDefault={handlePerspectiveSetDefault}
      defaultPerspectiveId={defaultPerspectiveId}
      sharedTemplates={sharedTemplates}
      publishableRoles={canPublishTemplates ? publishableRoles : undefined}
      onPerspectivePublish={canPublishTemplates ? handlePerspectivePublish : undefined}
      onPerspectiveTemplateCopy={handlePerspectiveTemplateCopy}
      onPerspectiveEdit={(id) => {
        // Load the perspective's config into the working state, then open
        // the panel pre-populated for editing. Saving with the same name
        // updates it in place (save upserts by name).
        // GEPARD-835 (14.12): the view already on screen is NOT loaded again — that reset the working state to the
        // saved one, so a filter just set with a column's funnel vanished as the panel opened and "Save view" wrote
        // the old filters back. Its panel opens on what the person sees, as "Default view" › Configure already does.
        if (id !== activePerspectiveId) handlePerspectiveSelect(id);
        setEditingPerspectiveId(id);
        setConfigureBaseView(false);
        setConfigPanelInitialSection(null);
        setConfigPanelOpen(true);
      }}
      onConfigureBaseView={() => {
        // Configure the BASE tab, not a new view: the drawer's Save
        // then personalizes "Default view" for this user instead of
        // demanding a name for something they already have.
        setEditingPerspectiveId(null);
        setConfigureBaseView(true);
        setConfigPanelInitialSection(null);
        setConfigPanelOpen(true);
      }}
      onBaseViewReset={handleBaseViewReset}
      onAddPerspective={() => { setEditingPerspectiveId(null); setConfigureBaseView(false); setConfigPanelInitialSection(null); setConfigPanelOpen(true); }}
      presetViews={presetViews}
      addOnly={addViewOnly}
    />
  )

  const tableContent = (
    <div
      ref={outerContainerRef}
      className={`hot-container ${shouldFillHeight ? 'flex flex-col flex-1' : isPaneCapped ? 'flex flex-col' : ''}${borderless ? ' hot-borderless' : ''} hot-appearance-v2`}
      data-range-phase={rangePhase === 'idle' ? undefined : rangePhase}
      data-readonly-style={readOnlyStyle}
      data-density={density || undefined}
      {...densityAttribute}
      data-fit-rows={fitRows ? 'true' : undefined}
      data-striped={effectiveStriped ? 'true' : undefined}
      // 0.14.58 (sheet mode) — spreadsheet grid lines, blank empties; the row drag in progress.
      data-cell-grid={cellGrid ? 'true' : undefined}
      data-row-dragging={rowDrag ? 'true' : undefined}
      // 0.14.60 — the row kebab only on its row's hover (`uiConfig.rowActionsOnHover`).
      data-row-actions-hover={uiConfig.rowActionsOnHover ? 'true' : undefined}
      // What the container holds, as attributes — NOT discovered by CSS
      // `:has(.hot-toolbar)` / `:has(.hot-card)`. A container-level `:has()`
      // with a descendant argument makes every DOM insertion inside the grid
      // (i.e. every row the virtualiser mounts while scrolling) a candidate
      // for re-matching the container. React already knows the answer.
      data-has-toolbar={!hideToolbar ? 'true' : undefined}
      data-has-card={hasCard ? 'true' : undefined}
      data-content-height={isContentHeight && !isFullscreen ? 'true' : undefined}
      data-pane-capped={isPaneCapped && !isFullscreen ? 'true' : undefined}
      data-actions-scroll-shadow={actionsScrollShadow ? 'true' : undefined}
      data-firstcol-scroll-shadow={firstColScrollShadow ? 'true' : undefined}
      data-frozen-shadow={frozenColShadow ? 'true' : undefined}
      data-clickable-rows={onRowClick ? 'true' : undefined}
      data-row-hover-style={onRowClick ? rowHoverStyle : undefined}
      style={{
        height: isFullscreen ? '100%' : (shouldFillHeight ? '100%' : isContentHeight ? undefined : heightMode),
        width: isFullscreen ? '100%' : width,
        position: 'relative',
        ...(shouldFillHeight && { minHeight: 0 }),
        ...(isPaneCapped && !isFullscreen && fillHeight && { maxHeight: fillHeight }),
      }}
    >
      {/* Toolbar row 1 (Figma 220:2935): [title  search] … [add  actions  expand].
          Title + search sit on the left; the add-row "+", the consumer slot
          (searchBarEnd, e.g. the page's primary button) and the fullscreen
          toggle are right-aligned on the SAME line. */}
      {/* Lead row: a custom `topBarStart` (e.g. category tabs) gets its own line
          ABOVE the title on full list pages (those with perspective tabs), so
          the title + search + buttons row stays uncluttered. Embedded sub-tables
          (no perspective tabs) keep topBarStart inline in the toolbar below. */}
      {!hideToolbar && topBarStart && listPageChrome && (
        <div className="hot-toolbar-lead-row">{topBarStart}</div>
      )}

      {/* Card wrapper (v2): on full list pages the toolbar + perspective tabs +
          grid sit on a single white, rounded card floating on the page canvas;
          the lead row (category tabs) above stays OUTSIDE this card. Embedded
          sub-tables (no perspective tabs) use `display:contents` so the wrapper
          is inert and they keep rendering flush. */}
      {/* A host that hides the tabs row still wants the card: the tabs are a
          user choice there, not a sign that this is an embedded sub-table. */}
      <div className={!hasCard ? 'contents' : `hot-card${shouldFillHeight ? ' flex flex-col flex-1 min-h-0' : isPaneCapped ? ' flex flex-col min-h-0 grow' : ''}`}>

      {/* Toolbar hidden inside a host: the ⚙ and ⋯ float in the corner on
          hover, or hiding the toolbar would hide the way to bring it back. */}
      {hideToolbar && displayHost && (
        <div className="hot-pane-float-actions" data-pane-float-actions="">
          {customizeViewButton}
          <TableSettingsMenu densityTableKey={tableId} toggles={displayToggles} showDensity={!hideDensityControl} showRowFit={fitRowsToContent} />
          <ToolbarOverflow showDensity={false} extras={toolbarOverflowExtras} />
        </div>
      )}

      {!hideToolbar && (
        <div className="hot-toolbar" data-tabs-inline={tabsInToolbar ? 'true' : undefined}>
          {/* Custom slot: top bar start (inline only for embedded tables) */}
          {!listPageChrome && topBarStart}

          {!hideTitle && (
            <h3 className="hot-toolbar-title">{displayTableName}</h3>
          )}

          {tabsInToolbar && showPerspectiveRow && <div className="hot-tabs-row hot-tabs-row--inline">{perspectiveTabsNode}</div>}

          {!hideSearch && (
            <SearchBar
              tableRef={tableRef}
              placeholder={searchPlaceholder ?? t('dynamicTable.search.placeholder', 'Search...')}
              debounceMs={searchDebounceMs}
              renderSuggestions={searchSuggestions}
              initialValue={searchQuery}
            />
          )}

          {/* Spacer */}
          <div className="hot-toolbar-spacer" />

          {tabsInToolbar && pagination && !hidePagination && (
            <div className="hot-tabs-row hot-tabs-row--inline"><TablePagination pagination={pagination} /></div>
          )}

          <div className="hot-toolbar-actions">
            {/* A13 — WHICH filters are running, and the one-click way out of
                any single one of them. Rendered here, immediately before the
                clear-all, so the chips and their clear-all read as one group;
                it adds no toolbar row — the strip scrolls inside this one. */}
            <ActiveFilterChips
              filters={filters}
              columns={baseColumns}
              onRemove={(filterId) => handleFiltersChange(filters.filter((f) => f.id !== filterId))}
            />
            {/* The one place that answers "am I actually seeing everything?"
                for the whole grid, and the one-click way back to everything.
                These rules are TEMPORARY and are never written to the saved
                view (A2/D6). */}
            {activeFilterCount > 0 && (
              <button
                type="button"
                className="hot-clear-filters-btn"
                onClick={() => handleFiltersChange([])}
                title={t(
                  'dynamicTable.quickFilter.clearAllHint',
                  'These filters are temporary and are not saved with the view',
                )}
                data-clear-all-filters=""
              >
                <FunnelX className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="text-body-regular-xs">
                  {t('dynamicTable.quickFilter.clearAll', 'Clear all filters ({count})', {
                    count: activeFilterCount,
                  })}
                </span>
              </button>
            )}
            {/* A function gets the filter pair, so a header can narrow the
                table in BOTH view modes — see `SearchBarRenderContext`. */}
            {typeof searchBarStart === 'function'
              ? searchBarStart({ data, filters, setFilters: handleFiltersChange })
              : searchBarStart}
            {!hideAddRowButton && (
              <button
                onClick={handleAddRow}
                className="hot-add-row-btn"
                title={t('dynamicTable.toolbar.addRow', 'Add new row')}
              >
                +
              </button>
            )}
            {searchBarEnd}
            {/* Export, row height and fullscreen are SECONDARY controls. Each
                one used to spend toolbar width on every table in the app,
                crowding the primary action a page actually cares about. They
                now sit behind one overflow button by default; a table that
                wants them one click away sets `expandToolbarActions`. */}
            {/* View switcher — list / grid. Sits with density, export and
                fullscreen because it is the same KIND of control: it changes
                how you are looking at the rows, not which rows you are looking
                at. Rendered ahead of the overflow menu so it is never buried:
                a mode you cannot see you are in is worse than no mode. */}
            {viewModes && viewModes.length > 1 && (
              <ViewModeSwitch
                options={viewModes}
                value={viewMode}
                onChange={handleViewModeChange}
              />
            )}
            {viewChangedButton}
            {expandToolbarActions ? (
              <>
                {customizeViewButton}
                {!hideExportButton && (
                  <ExportMenu variant="toolbar" onExport={handleExportAll} disabled={isExportingAll} />
                )}
                {!hideDensityControl && <DensityControl variant="toolbar" tableKey={tableId} />}
                {enableFullscreen && !isFullscreen && (
                  <button onClick={handleEnterFullscreen} className="fullscreen-toggle-btn" title={t('dynamicTable.toolbar.fullscreen', 'Fullscreen')}>
                    <Maximize2 className="w-4 h-4" />
                  </button>
                )}
              </>
            ) : (
              <>
              {customizeViewButton}
              {displayHost && (
                <TableSettingsMenu densityTableKey={tableId} toggles={displayToggles} showDensity={!hideDensityControl} showRowFit={fitRowsToContent} />
              )}
              {!tableMenuApart && tableMenu('more')}
              </>
            )}
          </div>

          {/* Custom slot: top bar end */}
          {topBarEnd}
          {tableMenuApart && !tableMenuInTabsRow && <div className="hot-toolbar-menu-end">{tableMenu('settings')}</div>}
        </div>
      )}

      {/* Toolbar row 2 (Figma 220:2935): [perspective tabs] … [pagination].
          Pagination is right-aligned on the tabs line (no bottom footer). A table without a search box (a pane, a
          widget) carries them on its title row instead — one row (FMS UX 03.11). */}
      {!tabsInToolbar && (showPerspectiveRow || (pagination && !hidePagination)) && (
        <div className="hot-tabs-row">
          {showPerspectiveRow && perspectiveTabsNode}
          <div className="hot-tabs-row-spacer" />
          {pagination && !hidePagination && (
            <TablePagination pagination={pagination} />
          )}
          {tableMenuInTabsRow && <div className="hot-tabs-row-menu">{tableMenu('settings')}</div>}
        </div>
      )}

      {/* HEDGE-165 — the failed load that still has rows to show.
          `LoadErrorState` below is gated on `rowCount === 0`, so until this bar
          existed `loadError === true && rowCount > 0` rendered NOTHING: the
          rows `placeholderData` is holding stayed on screen with no indication
          that they answer the previous request rather than the current one.
          Sits above the column headers so it is visible wherever the body is
          scrolled to. Mounted only in that state — nothing on the healthy path
          moves, and no table pays for a permanently-mounted live region. */}
      {loadError && rowCount > 0 && (
        <StaleDataBar tableName={tableName} onRetry={onRetryLoad} />
      )}

      {/* Grouped-actions bar — shown while ≥1 row is selected, and ONLY on a
          table that defines something to do with the selection (`onBulkDelete`
          or `uiConfig.bulkActions`). A bar that can only count and deselect is
          noise (GT, 2026-10-08), so there are no built-in Copy / Export buttons:
          Ctrl/Cmd+C still copies the selected rows. A grid with column headers
          gets it OVER the header row (below, just above the rows region); a
          custom body has no header row, so there it is a band between the
          perspective tabs and the body. `bulkBarCountRef` freezes the last
          visible count so the text doesn't flash "0 selected" mid-collapse. */}
      {hasBulkBar && !bulkBarOverHeader && renderBulkBar(false)}

      {/* A full-width band between the toolbar and the body — the folder row
          in the documents module. Rendered for BOTH view modes. */}
      {beforeBody ? (
        <div className="hot-before-body">
          {typeof beforeBody === 'function'
            ? beforeBody({ data, filters, setFilters: handleFiltersChange })
            : beforeBody}
        </div>
      ) : null}

      {/* The selection bar over the column headers: it takes the header row's place instead of
          pushing the rows down, so ticking a row moves nothing (owner, 23.10: a table must not
          resize while someone works in it). */}
      {hasBulkBar && bulkBarOverHeader && renderBulkBar(true)}

      {/* Table Container */}
      <div
        ref={tableRef}
        /* The spreadsheet container is focusable so it can receive Escape and
           the arrow keys. A tile grid's tiles are the focusable things. */
        tabIndex={usingCustomBody ? undefined : 0}
        data-fill-enabled={!usingCustomBody && enableFillHandle ? 'true' : undefined}
        /* P5 — the density guardrail. The perf harness reads these when
           present and falls back to counting mounted <th>s when they are
           absent, so WITHOUT them a successful column virtualization reports
           as a "57 → 21 column loss", i.e. exactly the regression the product
           owner forbade. They must never be derived from the mounted window. */
        data-dt-columns={cols.length}
        data-dt-rows={data.length}
        data-column-window={`${columnVirtualizer.startIndex}:${columnVirtualizer.endIndex}`}
        data-column-virtualized={columnVirtualizer.virtualized ? 'true' : undefined}
        /* aria-colcount counts ALL columns, never the mounted subset — a grid
           whose rendered cells are a subset is required to declare it, which is
           what makes the per-cell aria-colindex meaningful. */
        /* An alternative body is not a grid of cells. Announcing one — with a
           column count and a row count that address nothing on screen — is
           worse than announcing nothing. */
        role={usingCustomBody ? 'presentation' : 'grid'}
        aria-colcount={usingCustomBody ? undefined : columnVirtualizer.ariaColCount}
        aria-rowcount={usingCustomBody ? undefined : virtualizerCount}
        className={`hot-virtual-container ${shouldFillHeight ? 'flex-1' : ''}${usingCustomBody ? ' hot-custom-body' : ''}`}
        onFocus={usingCustomBody ? undefined : handleFocus}
        onBlur={usingCustomBody ? undefined : handleBlur}
        onClick={usingCustomBody ? undefined : (e) => {
          handleTableClick(e);
        }}
        onMouseDown={usingCustomBody ? undefined : (e) => {
          // Skip normal mouse handlers on group header rows
          if ((e.target as HTMLElement).closest('tr[data-group-header]')) return;
          // Comment handler runs first — if it opens the dialog, skip normal mousedown
          if (handleCommentMouseDown(e)) return;
          // Fill handle: a drag starting on the corner nub fills instead of
          // selecting. Leaves the source selection intact; skips normal mousedown.
          if (handleFillMouseDown(e)) return;
          // A new drag starts here: drop any committed outline + selection menu so
          // the dotted border only re-appears once THIS drag finishes.
          if (rangePhaseRef.current !== 'idle') applyRangePhase('idle');
          setContextMenu(null);
          handleMouseDown(e);
          // Focus the table container so it can receive keyboard events (e.g., Escape)
          // But not when clicking inside the currently editing cell — that would steal
          // focus from the editor input, killing the edit session.
          const editingCell = store.getEditingCell();
          if (editingCell) {
            const cell = (e.target as HTMLElement).closest('td');
            const clickRow = parseInt(cell?.getAttribute('data-row') || '', 10);
            const clickCol = parseInt(cell?.getAttribute('data-col') || '', 10);
            if (clickRow === editingCell.row && clickCol === editingCell.col) {
              return;
            }
          }
          // preventScroll: focusing this tabIndex=0 scroll container would
          // otherwise make the browser scroll it fully into view. When the
          // table sits partly below the fold (e.g. a banner above it pushing
          // it down), that scroll fires on the first mousedown and shifts the
          // page out from under the cursor — so the click misses its target
          // and the user has to click a second time. See cross-table focus
          // forwarding which already relies on explicit scroll control.
          tableRef.current?.focus({ preventScroll: true });
        }}
        onMouseMove={usingCustomBody ? undefined : (e) => {
          if (fillStateRef.current) { handleFillMouseMove(e); return; }
          handleMouseMove(e);
        }}
        onMouseUp={usingCustomBody ? undefined : () => {
          if (fillStateRef.current) { commitFill(); return; }
          handleMouseUpWithMenu();
        }}
        onMouseOver={usingCustomBody ? undefined : (e) => { handleCellHoverOver(e); handleCommentHoverOver(e); }}
        onMouseOut={usingCustomBody ? undefined : handleCommentHoverOut}
        onMouseLeave={usingCustomBody ? undefined : () => store.setHoveredCell(null)}
        onDoubleClick={usingCustomBody ? undefined : handleDoubleClick}
        onKeyDown={usingCustomBody ? undefined : handleKeyDown}
        style={{
          // 'content': no height of its own — the header and the rows give it one, up to the cap.
          height: isFullscreen ? 'calc(100% - 90px)' : (shouldFillHeight || isContentHeight ? undefined : (typeof heightMode === 'string' && heightMode !== 'auto' ? heightMode : '600px')),
          // Less the open selection bar, so the TABLE keeps its height when a row is ticked.
          ...(isContentHeight && !isPaneCapped && !isFullscreen && {
            maxHeight: bulkBarHeight > 0
              ? `calc(${typeof contentMaxHeight === 'number' ? `${contentMaxHeight}px` : contentMaxHeight} - ${bulkBarHeight}px)`
              : contentMaxHeight,
          }),
          // The sticky totals footer covers the scroller's last ~33 px: keyboard moves and
          // scrollIntoView stop a row above it, not under it.
          ...(aggregations.length > 0 && { scrollPaddingBottom: 40 }),
          // Capped by the pane: the rows region gives way first, so the toolbar and footer stay in view. It also grows
          // into the height the table holds while someone works in it, so a search that leaves one row does not shrink
          // the grid inside the held frame (M23.26, owner call 23.10: 215 → 85 px on e-Kancelaria).
          ...(isPaneCapped && !isFullscreen && { flex: '1 1 auto', minHeight: 0 }),
          overflow: 'auto',
          position: 'relative',
          outline: 'none',
          ...(shouldFillHeight && { minHeight: 0 }),
        }}
      >
        {usingCustomBody ? (
          renderBody!({
            data,
            columns: cols,
            visualRows: groupingResult.visualRows,
            groupRules,
            collapsedGroups: groupingResult.collapsedGroups,
            toggleGroup: handleGroupToggle,
            selectedRowIds,
            rowKeyColumn: selectionColumnName,
            selectable,
            toggleRowSelect: handleToggleRowSelect,
            toggleGroupSelect: handleToggleGroupSelect,
            clearSelection,
            searchQuery,
            filters,
            setFilters: handleFiltersChange,
            filterCount: activeFilterCount,
            clearSearch: handleClearSearch,
            clearFilters: handleFiltersChange ? () => handleFiltersChange([]) : undefined,
          })
        ) : (
          <>
            {/* Column Headers */}
            {colHeaders && (
              <ColumnHeaders
                columns={cols}
                rowHeaders={rowHeaders}
                leftOffsets={effectiveLeftOffsets}
                rightOffsets={rightOffsets}
                totalWidth={totalWidth}
                sortState={sortState}
                actionsColumnWidth={actionsColumnWidth}
                showActionsColumn={showActionsColumn}
                onSort={handleColumnSort}
                onResizeStart={(e, colIndex) => { userResizedColsRef.current.add(colIndex); handleResizeStart(e, colIndex); }}
                onDoubleClick={handleColumnHeaderDoubleClick}
                onMouseDown={(e) => {
                  // 0.14.71 — a header that sorts on click selects its column only with Shift.
                  if (headerClick === 'sort' && !e.shiftKey && !plainHeaders) return;
                  handleColumnHeaderMouseDown(e, dragHandlers.handleDragStart);
                }}
                onHeaderSortClick={headerClick === 'sort' && !plainHeaders ? handleHeaderSortClick : undefined}
                onMouseMove={handleMouseMove}
                /* 0.14.58 — plain headers: the title only, so neither header layout's controls are drawn. */
                plain={plainHeaders}
                columnGroups={columnGroups}
                modernLayout={!disableBuiltinColumnMenu && !plainHeaders}
                minimalColumnMenu={disableBuiltinColumnMenu && !plainHeaders}
                onSortAsc={handleModernSortAsc}
                onSortDesc={handleModernSortDesc}
                onSortClear={handleModernSortClear}
                onFilterByField={handleModernFilterByField}
                /* A1 — the header quick filter writes straight into the same
                   ephemeral `filters` state the Configure View drawer edits.
                   Nothing extra persists it, which is the A2/D6 guarantee. */
                filters={filters}
                onFiltersChange={handleFiltersChange}
                loadFilterSuggestions={loadFilterSuggestions}
                onFreezeToggle={handleModernFreezeToggle}
                onHideField={handleModernHideField}
                headerEndSlot={headerSlotShown ? viewChangedButton : null}
                headerEndSlotWidth={headerSlotWidth}
                hiddenColumnsToShow={userHiddenColumns}
                onShowColumns={showColumns}
                onResetLayout={onDefaultTab && layoutDiffers ? () => setConfirmLayoutReset(true) : undefined}
                /* A16 — reorder from the header itself, not only from the
                   Configure View drawer. Per-user, like every other view
                   preference. */
                onColumnReorder={plainHeaders ? undefined : handleColumnReorder}
                onColumnMove={handleColumnMove}
                frozenColumns={frozenColumns}
                lastFrozenColumnKey={lastFrozenColumnKey}
                columnActions={columnActions}
                onColumnAction={handleModernColumnAction}
                selectable={selectable}
                allSelected={allSelected}
                someSelected={someSelected}
                onToggleSelectAll={handleToggleSelectAll}
                columnWindow={columnVirtualizer}
              />
            )}

            {/* Virtual Body */}
            <table className="hot-table" style={{ width: `${totalWidth}px` }}>
              <tbody
                style={{
                  display: 'block',
                  height: `${rowVirtualizer.getTotalSize()}px`,
                  position: 'relative',
                }}
              >
                {virtualRows.map((virtualItem) => {
                  // When grouped, dispatch between GroupHeaderRow and VirtualRow
                  if (isGrouped) {
                    const vr = groupingResult.visualRows![virtualItem.index];
                    if (vr.type === 'groupHeader') {
                      const groupRowIds = vr.memberDataIndices
                        .map((idx) => {
                          const r = data[idx];
                          return r == null ? undefined : r[selectionColumnName];
                        })
                        .filter((id) => id != null)
                        .map((id) => String(id));
                      const groupSelected = groupRowIds.length > 0 && groupRowIds.every((id) => selectedRowIds.has(id));
                      const groupSomeSelected = !groupSelected && groupRowIds.some((id) => selectedRowIds.has(id));
                      return (
                        <GroupHeaderRow
                          key={`gh-${vr.groupKey}`}
                          visualRow={vr}
                          virtualItem={virtualItem}
                          totalWidth={totalWidth}
                          columns={cols}
                          onToggle={handleGroupToggle}
                          selectable={selectable}
                          selected={groupSelected}
                          someSelected={groupSomeSelected}
                          onToggleSelect={() => handleToggleGroupSelect(groupRowIds)}
                          formatGroupValue={formatGroupValue}
                          minimal={groupHeaderMinimal}
                          actions={groupRowActions?.({
                            field: vr.field,
                            value: vr.value,
                            count: vr.count,
                            rowIds: groupRowIds,
                            rows: vr.memberDataIndices.map((idx) => data[idx]).filter((r) => r != null),
                          })}
                        />
                      );
                    }
                    if (vr.type === 'groupSummary') {
                      return (
                        <GroupSummaryRow
                          key={`gs-${vr.groupKey}`}
                          visualRow={vr}
                          virtualItem={virtualItem}
                          columns={cols}
                          rowHeaders={rowHeaders}
                          leftOffsets={effectiveLeftOffsets}
                          rightOffsets={rightOffsets}
                          actionsColumnWidth={actionsColumnWidth}
                          showActionsColumn={showActionsColumn}
                          totalWidth={totalWidth}
                          aggregations={aggregations}
                          label={t('dynamicTable.aggregation.summaryRowLabel', 'Sum')}
                          locale={locale}
                          storeRevision={storeRevision}
                          columnWindow={columnVirtualizer}
                        />
                      );
                    }
                    // dataRow — use dataIndex for the store
                    return (
                      <VirtualRow
                        // fitted rows: one element per ROW (the virtualiser's id key), so an element never shows another
                        // row of the same height unmeasured after a sort — see the non-grouped rows below
                        key={fitRows ? String(virtualItem.key) : `dr-${vr.dataIndex}`}
                        rowIndex={vr.dataIndex}
                        columns={cols}
                        virtualRow={virtualItem}
                        rowHeaders={rowHeaders}
                        leftOffsets={effectiveLeftOffsets}
                        lastFrozenColumnKey={lastFrozenColumnKey}
                        rightOffsets={rightOffsets}
                        actionsColumnWidth={actionsColumnWidth}
                        showActionsColumn={showActionsColumn}
                        totalWidth={totalWidth}
                        storeRevision={storeRevision}
                        onSaveNewRow={handleSaveNewRow}
                        onCancelNewRow={handleCancelNewRow}
                        onRowHeaderDoubleClick={handleRowHeaderDoubleClick}
                        onCellSave={handleCellSave}
                        onCellContextMenu={handleCellContextMenu}
                        actionsRenderer={actionsRenderer}
                        showRowActionsMenu={showRowActionsMenu}
                        rowActions={rowActions}
                        onRowActionsMenu={handleRowActionsMenu}
                        highlightedRowId={highlightedRowId}
                        idColumnName={idColumnName}
                        rowKeyColumn={selectionColumnName}
                        annotations={enableComments ? annotations : undefined}
                        commentsEnabled={enableComments && !!commentsEntityType}
                        annotationKeyAt={enableComments ? cellAnnotationKeyAt : undefined}
                        selectable={selectable}
                        selectedRowIds={selectedRowIds}
                        onToggleRowSelect={handleToggleRowSelect}
                        compiledFormats={compiledFormats}
                        columnWindow={columnVirtualizer}
                        measureRef={fitRows ? rowVirtualizer.measureElement : undefined}
                        minRowHeight={dataRowHeight}
                        fitOffered={fitRowsToContent}
                      />
                    );
                  }

                  // Not grouped — standard rendering
                  return (
                    <VirtualRow
                      // Fitted rows are keyed by the ROW (the virtualiser's id key), not by the slot. Keyed by slot, a sort
                      // left an element showing another row of the same height: its box did not change, so nothing
                      // measured it, and the new row sat at the estimate — rows overlapped (seen in Chrome on 268 lines).
                      // Keyed by row, an element appears with its row and is measured as it mounts.
                      key={fitRows ? String(virtualItem.key) : virtualItem.index}
                      rowIndex={virtualItem.index}
                      columns={cols}
                      virtualRow={virtualItem}
                      rowHeaders={rowHeaders}
                      leftOffsets={effectiveLeftOffsets}
                      lastFrozenColumnKey={lastFrozenColumnKey}
                      rightOffsets={rightOffsets}
                      actionsColumnWidth={actionsColumnWidth}
                      showActionsColumn={showActionsColumn}
                      totalWidth={totalWidth}
                      storeRevision={storeRevision}
                      onSaveNewRow={handleSaveNewRow}
                      onCancelNewRow={handleCancelNewRow}
                      onRowHeaderDoubleClick={handleRowHeaderDoubleClick}
                      onCellSave={handleCellSave}
                      onCellContextMenu={handleCellContextMenu}
                      actionsRenderer={actionsRenderer}
                      showRowActionsMenu={showRowActionsMenu}
                      rowActions={rowActions}
                      onRowActionsMenu={handleRowActionsMenu}
                      highlightedRowId={highlightedRowId}
                      idColumnName={idColumnName}
                      rowKeyColumn={selectionColumnName}
                      annotations={enableComments ? annotations : undefined}
                      commentsEnabled={enableComments && !!commentsEntityType}
                      annotationKeyAt={enableComments ? cellAnnotationKeyAt : undefined}
                      selectable={selectable}
                      selectedRowIds={selectedRowIds}
                      onToggleRowSelect={handleToggleRowSelect}
                      compiledFormats={compiledFormats}
                      columnWindow={columnVirtualizer}
                      moveHandle={rowMoveHandle}
                      isMoveSource={rowDrag?.from === virtualItem.index}
                      dropEdge={dropEdgeFor(rowDrag, virtualItem.index, data.length)}
                      measureRef={fitRows ? rowVirtualizer.measureElement : undefined}
                      minRowHeight={dataRowHeight}
                      fitOffered={fitRowsToContent}
                    />
                  );
                })}
              </tbody>
            </table>

            {/* 0.14.70 — pinned rows (a report's total): the last `pinnedCount` rows of `data`, outside the virtualiser
                and sticky to the bottom of the scroller like the header is to the top, so a long list never hides
                them. Same VirtualRow, so the columns' renderers, formats and alignment are the ones every row uses. */}
            {pinnedCount > 0 && (
              <div
                className="hot-pinned-bottom"
                data-pinned-bottom={pinnedCount}
                style={{
                  position: 'sticky',
                  bottom: 0,
                  zIndex: 4,
                  width: `${totalWidth}px`,
                  background: 'var(--m3-surface-container-lowest)',
                  borderTop: '1px solid var(--m3-outline-variant)',
                }}
              >
                <table className="hot-table" style={{ width: `${totalWidth}px` }}>
                  <tbody style={{ display: 'block', height: `${pinnedCount * dataRowHeight}px`, position: 'relative' }}>
                    {Array.from({ length: pinnedCount }, (_, k) => {
                      const index = rowCount - pinnedCount + k;
                      const item = { index, key: `pinned-${index}`, start: k * dataRowHeight, end: (k + 1) * dataRowHeight, size: dataRowHeight, lane: 0 };
                      return (
                        <VirtualRow
                          key={item.key}
                          rowIndex={index}
                          columns={cols}
                          virtualRow={item}
                          rowHeaders={rowHeaders}
                          leftOffsets={effectiveLeftOffsets}
                          lastFrozenColumnKey={lastFrozenColumnKey}
                          rightOffsets={rightOffsets}
                          actionsColumnWidth={actionsColumnWidth}
                          showActionsColumn={showActionsColumn}
                          totalWidth={totalWidth}
                          storeRevision={storeRevision}
                          onSaveNewRow={handleSaveNewRow}
                          onCancelNewRow={handleCancelNewRow}
                          onRowHeaderDoubleClick={handleRowHeaderDoubleClick}
                          onCellSave={handleCellSave}
                          onCellContextMenu={handleCellContextMenu}
                          actionsRenderer={actionsRenderer}
                          showRowActionsMenu={showRowActionsMenu}
                          rowActions={rowActions}
                          onRowActionsMenu={handleRowActionsMenu}
                          highlightedRowId={highlightedRowId}
                          idColumnName={idColumnName}
                          rowKeyColumn={selectionColumnName}
                          annotations={enableComments ? annotations : undefined}
                          commentsEnabled={enableComments && !!commentsEntityType}
                          annotationKeyAt={enableComments ? cellAnnotationKeyAt : undefined}
                          selectable={selectable}
                          selectedRowIds={selectedRowIds}
                          onToggleRowSelect={handleToggleRowSelect}
                          compiledFormats={compiledFormats}
                          columnWindow={columnVirtualizer}
                          minRowHeight={dataRowHeight}
                        />
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Ledger 2.20 — the zero-result state.
                A search that matches nothing used to leave the header row and
                several hundred pixels of nothing: no message, no icon, and no
                way back other than finding the search box again and emptying it
                by hand. The headers STAY (they are the context that tells you
                which table you emptied); the panel sits under them, says which
                of the three reasons applies, and offers the undo for that
                reason. */}
            {/* HEDGE-119 — a FAILED load is not an empty table.
                `loadError` wins over `EmptyState` because both arrive here as
                `rowCount === 0`: a rejected query leaves `data` undefined and
                the grid holds zero rows either way. Deciding by row count
                alone is what made a 500 read as "Nothing here yet". */}
            {rowCount === 0 && (rowsLoading
              ? (
                  <div className="hot-rows-loading" role="status" aria-busy="true" aria-label={t('dynamicTable.rowsLoading', 'Loading…')} data-rows-loading="">
                    <TableSkeleton rows={6} toolbar={false} colHeaders={false} rowHeaders={false} actions={false} />
                  </div>
                )
              : loadError
              ? <LoadErrorState tableName={tableName} onRetry={onRetryLoad} />
              : <EmptyState
                  emptyMessage={emptyMessage}
                  searchQuery={searchQuery}
                  filterCount={activeFilterCount}
                  onClearSearch={handleClearSearch}
                  onClearFilters={handleFiltersChange ? () => handleFiltersChange([]) : undefined}
                />)}

            {/* Pinned totals. Rendered OUTSIDE the virtualiser deliberately: a
                row inside the rows container scrolls away with them, and a
                footer that scrolls away is not a footer. It is sticky to the
                bottom of this scroller exactly as the header is to the top. */}
            {aggregations.length > 0 && (
              <FooterTotalsRow
                columns={cols}
                aggregations={aggregations}
                result={aggregateResult}
                pageValues={pageAggregateValues}
                pageBreakdowns={pageAggregateBreakdowns}
                pageRowCount={data.length}
                loading={aggregateLoading}
                error={aggregateError}
                getColumnWidth={getColumnWidth}
                rowHeaders={rowHeaders}
                leftOffsets={effectiveLeftOffsets}
                rightOffsets={rightOffsets}
                actionsColumnWidth={actionsColumnWidth}
                showActionsColumn={showActionsColumn}
                totalWidth={totalWidth}
                locale={locale}
                columnWindow={columnVirtualizer}
              />
            )}
          </>
        )}
      </div>

      </div>{/* /hot-card */}

      <PerspectiveDeleteDialog
        variant="baseReset"
        name={confirmLayoutReset ? 'base' : null}
        onCancel={() => setConfirmLayoutReset(false)}
        onConfirm={() => { setConfirmLayoutReset(false); resetToTableDefault(); }}
      />

      {/* Configure View Side Panel */}
      {(
        <ConfigureViewPanel
          starterSets={wizardStarterSets}
          viewLabel={
            savedPerspectives.find((p) => p.id === editingPerspectiveId)?.name ??
            (configureBaseView
              ? t('dynamicTable.perspectives.defaultView', 'Default view')
              : t('dynamicTable.configureView.newView', 'New view'))
          }
          isOpen={configPanelOpen}
          onOpenChange={setConfigPanelOpen}
          columns={baseColumns}
          visibleColumns={visibleColumns}
          hiddenColumns={hiddenColumns}
          filters={filters}
          sortRules={sortRules}
          groupRules={groupRules}
          aggregations={aggregations}
          lookupColumns={lookupColumns}
          rollupColumns={rollupColumns}
          formulas={formulas}
          conditionalFormats={conditionalFormats}
          sampleRow={data[0]}
          loadedRows={data}
          dateFormat={dateFormat}
          viewMode={viewMode}
          dateFormatOptions={dateFormatOptions}
          onColumnVisibilityChange={handleColumnVisibilityChange}
          onFiltersChange={handleFiltersChange}
          onSortRulesChange={handleSortRulesChange}
          onGroupRulesChange={handleGroupRulesChange}
          onAggregationsChange={handleAggregationsChange}
          onLookupColumnsChange={handleLookupColumnsChange}
          onRollupColumnsChange={handleRollupColumnsChange}
          onFormulasChange={handleFormulasChange}
          onConditionalFormatsChange={handleConditionalFormatsChange}
          onDateFormatChange={handleDateFormatChange}
          onSavePerspective={handleConfiguredSave}
          activePerspectiveId={activePerspectiveId}
          editingPerspective={savedPerspectives.find((p) => p.id === editingPerspectiveId) ?? null}
          baseViewPerspective={baseViewPerspective}
          isBaseViewMode={configureBaseView}
          allowNamedViews={!ownLayoutEnabled}
          loadFilterSuggestions={loadFilterSuggestions}
          loadLookupSources={loadLookupSources}
          loadRollupSources={loadRollupSources}
          initialExpandedSection={configPanelInitialSection}
        />
      )}

      {/* Large-write confirmation — every written cell triggers a persist
          request, so the same dialog guards a big fill, paste, cut and clear.
          The title names the gesture: "Fill cells?" on a Delete would read as
          the wrong operation about to run. */}
      <Dialog open={!!pendingWrite} onOpenChange={(open) => { if (!open) cancelPendingWrite(); }}>
        <DialogContent className="hot-dialog">
          <DialogHeader>
            <DialogTitle>
              {pendingWrite?.origin === 'paste'
                ? t('dynamicTable.paste.confirmTitle', 'Paste into these cells?')
                : pendingWrite?.origin === 'cut'
                  ? t('dynamicTable.cut.confirmTitle', 'Cut these cells?')
                  : pendingWrite?.origin === 'clear'
                    ? t('dynamicTable.clear.confirmTitle', 'Clear these cells?')
                    : t('dynamicTable.fill.confirmTitle', 'Fill cells?')}
            </DialogTitle>
            <DialogDescription>
              {t('dynamicTable.write.confirmBody', 'This will overwrite {count} cells.', {
                count: pendingWrite?.writes.length ?? 0,
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={cancelPendingWrite}>{t('dynamicTable.fill.cancel', 'Cancel')}</Button>
            <Button onClick={confirmPendingWrite}>
              {pendingWrite?.origin === 'paste'
                ? t('dynamicTable.paste.confirm', 'Paste')
                : pendingWrite?.origin === 'cut'
                  ? t('dynamicTable.cut.confirm', 'Cut')
                  : pendingWrite?.origin === 'clear'
                    ? t('dynamicTable.clear.confirm', 'Clear')
                    : t('dynamicTable.fill.confirm', 'Fill')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cell Comment Dialog */}
      {enableComments && commentsEntityType && commentDialog && (
        <CellCommentDialog
          isOpen={true}
          onClose={handleCommentDialogClose}
          /* Resolved when the dialog was opened, from the cell that opened it. */
          entityType={commentDialog.entityType}
          viewContext={commentsViewContext}
          rowId={commentDialog.rowId}
          columnKey={commentDialog.columnKey}
          columnTitle={commentDialog.columnTitle}
          rowLabel={commentDialog.rowLabel}
          annotationId={commentDialog.annotationId}
          currentColor={commentDialog.currentColor}
          onAnnotationChange={() => { refreshAnnotations(); onAnnotationChange?.(); }}
          anchorRect={commentDialog.anchorRect}
          bulkCells={commentDialog.bulkCells}
          originRowId={commentDialog.originRowId}
          findAnnotation={commentDialog.findAnnotation}
          cellContext={commentDialog.cellContext}
        />
      )}

      {/* Cell Comment hover preview (read-only) — suppressed while the editable
          dialog is open. */}
      {enableComments && commentsEntityType && commentHover && !commentDialog && (
        <CellCommentHoverPopup
          comments={commentHover.comments}
          columnTitle={commentHover.columnTitle}
          anchorRect={commentHover.anchorRect}
        />
      )}

      {/* Context Menu */}
      {contextMenu && (
        <ContextMenu
          isOpen={contextMenu.isOpen}
          position={contextMenu.position}
          actions={contextMenu.actions}
          onClose={handleContextMenuClose}
          onActionClick={handleMenuActionClick}
        />
      )}

      {/* Debugger */}
      {debug && <Debugger tableRef={tableRef} />}
    </div>
  );

  return (
      // Reset for the subtree: a grid nested in this one (a drawer's sub-table)
      // must not pick up the pane's display settings.
      <TableDisplayContext.Provider value={null}>
      <TableDateFormatContext.Provider value={dateFormat}>
      <RowHeaderWidthContext.Provider value={rowHeaderWidth}>
      <CellStoreContext.Provider value={store}>
        {isFullscreen ? (
          <FullscreenOverlay
            isOpen={isFullscreen}
            onClose={handleExitFullscreen}
            tableName={displayTableName}
          >
            {tableContent}
          </FullscreenOverlay>
        ) : (
          tableContent
        )}
      </CellStoreContext.Provider>
      </RowHeaderWidthContext.Provider>
      </TableDateFormatContext.Provider>
      </TableDisplayContext.Provider>
  );
};

/** Width of the trailing column when it only holds the row kebab. */
const ACTIONS_KEBAB_COLUMN_WIDTH = 44;

export default DynamicTable;
