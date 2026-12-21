# DynamicTable

A high-performance, feature-rich data table component for React with virtualization, inline editing, event-driven architecture, and extensive customization options.

## Table of Contents

- [Features](#features)
- [Installation](#installation)
- [Basic Usage](#basic-usage)
- [Props](#props)
- [UI Customization](#tableuiconfig)
- [Column Configuration](#column-configuration)
- [Perspectives](#perspectives)
- [Events System](#events-system)
- [Custom Renderers](#custom-renderers)
- [Conditional Cell Styling](#conditional-cell-styling)
- [Custom Editors](#custom-editors)
- [Pagination](#pagination)
- [Context Menus](#context-menus)
- [Debug Mode](#debug-mode)
- [Keyboard Navigation](#keyboard-navigation)
- [Examples](#examples)

## Features

- **Virtualized rendering** - Efficiently handles large datasets using `@tanstack/react-virtual`
- **Inline editing** - Double-click to edit cells with type-specific editors
- **Event-driven architecture** - Decoupled communication via custom events
- **Column types** - Text, numeric, date, dropdown, and boolean
- **Custom renderers** - Full control over cell rendering
- **Conditional cell styling** - Dynamic CSS classes based on cell values (e.g., status colors, thresholds)
- **Custom editors** - Define custom editing experiences
- **Sticky columns** - Pin columns to left or right
- **Column resizing** - Drag to resize columns with immediate visual feedback
- **Perspectives** - Save and switch between table views with custom columns, filters, and sorting
- **Column visibility** - Show/hide columns via the Columns popover
- **Column reordering** - Drag-and-drop to reorder columns
- **Multi-sort** - Sort by multiple columns with priority ordering
- **Filtering** - Build complex filters with debounced input
- **Column quick filter** - Excel-style AutoFilter funnel in every column header: search a checkbox
  list of distinct values, apply, clear. Ad-hoc and deliberately **never saved**
- **Pagination** - Built-in pagination support
- **Context menus** - Right-click menus for rows and columns
- **Keyboard navigation** - Arrow keys, Enter, Escape support
- **Copy support** - Ctrl+C to copy selected cells
- **Row/column/range selection** - Click and drag to select
- **New row creation** - Add new rows with save/cancel actions
- **Save state indicators** - Visual feedback for saving, success, and error states
- **Debug mode** - Built-in event debugger panel with all events including perspectives
- **Flexible UI customization** - Hide/show components, move toolbar position, add custom content slots
- **Content slots** - Inject custom React components into top bar and bottom bar
- **Fullscreen mode** - Expand tables to fill the viewport with automatic column width scaling

## Installation

```tsx
import { DynamicTable } from '@open-mercato/ui/backend/dynamic-table';
```

## Basic Usage

```tsx
import React, { useRef } from 'react';
import { DynamicTable } from '@open-mercato/ui/backend/dynamic-table';

const MyTable = () => {
  const tableRef = useRef<HTMLDivElement>(null);

  const data = [
    { id: 1, name: 'John Doe', email: 'john@example.com', age: 30 },
    { id: 2, name: 'Jane Smith', email: 'jane@example.com', age: 25 },
  ];

  const columns = [
    { data: 'id', title: 'ID', width: 60, readOnly: true },
    { data: 'name', title: 'Name', width: 150 },
    { data: 'email', title: 'Email', width: 200 },
    { data: 'age', title: 'Age', width: 80, type: 'numeric' },
  ];

  return (
    <DynamicTable
      tableRef={tableRef}
      data={data}
      columns={columns}
      tableName="Users"
      height={400}
    />
  );
};
```

## Props

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `tableRef` | `RefObject<HTMLDivElement>` | **required** | Ref to the table container (used for event dispatching) |
| `data` | `any[]` | `[]` | Array of row data objects |
| `columns` | `ColumnDef[]` | `[]` | Column definitions (auto-generated from data if not provided) |
| `colHeaders` | `boolean` | `true` | Show column headers |
| `rowHeaders` | `boolean` | `false` | Legacy switch for the checkbox column; shows nothing on its own (see `rowSelection`) |
| `rowSelection` | `boolean` | see note | Show the checkbox column so users can select rows. Off unless set; when omitted it is on only for a table with `rowHeaders` that also has `onSelectionChange` or `uiConfig.bulkActions`. The bar above the grid appears only while rows are selected AND the table defines an action (`onBulkDelete` or `uiConfig.bulkActions`) — there are no built-in Copy/Export buttons |
| `height` | `string \| number` | `'auto'` | Table height |
| `width` | `string \| number` | `'auto'` | Table width |
| `idColumnName` | `string` | `'id'` | Name of the ID column (included in edit events) |
| `tableName` | `string` | `'Table Name'` | Default display name (changes to perspective name when one is selected) |
| `columnActions` | `(column, colIndex) => ContextMenuAction[]` | - | Column context menu actions |
| `rowActions` | `(rowData, rowIndex) => ContextMenuAction[]` | - | Row context menu actions |
| `pagination` | `PaginationProps` | - | Pagination configuration |
| `savedPerspectives` | `PerspectiveConfig[]` | `[]` | Pre-saved perspective configurations |
| `activePerspectiveId` | `string \| null` | - | Currently active perspective ID |
| `defaultHiddenColumns` | `string[]` | `[]` | Array of column `data` values to hide by default |
| `debug` | `boolean` | `false` | Enable debug mode with event log panel |
| `uiConfig` | `TableUIConfig` | `{}` | UI visibility configuration (see below) |
| `fitRowsToContent` | `boolean` | `false` | Offers the person a switch (⋯ menu, beside density) between one-line rows and rows that grow to fit their content, fitting by default; the columns with `wrap: true` wrap their text (see [Rows that fit their content](#rows-that-fit-their-content)) |

### Deprecated Props (Backward Compatible)

| Prop | Type | Description |
|------|------|-------------|
| `savedFilters` | `SavedFilter[]` | Use `savedPerspectives` instead |
| `activeFilterId` | `string \| null` | Use `activePerspectiveId` instead |
| `hiddenColumns` | `string[]` | Use `defaultHiddenColumns` instead |

### TableUIConfig

Control which UI elements are visible and customize the layout:

```typescript
interface TableUIConfig {
  // Visibility options
  hideToolbar?: boolean;        // Hide entire toolbar (title, search, buttons)
  hideTitle?: boolean;          // Hide just the title
  hideSearch?: boolean;         // Hide just the search bar
  hideAddRowButton?: boolean;   // Hide the "Add Row" button
  hidePerspectiveTabs?: boolean;// Hide the saved-view tabs (unset: shown only when there are named views)
  rememberLayout?: boolean;     // Remember each person's layout per tableId (default true)
  hidePagination?: boolean;     // Hide the pagination controls
  hideActionsColumn?: boolean;  // Hide the Actions column
  hideExportButton?: boolean;   // Hide the toolbar Export button

  // Custom content slots
  topBarStart?: React.ReactNode;    // Content at the start of top bar (before title)
  topBarEnd?: React.ReactNode;      // Content at the end of top bar (after search/add button)
  searchBarStart?: React.ReactNode; // First item in the search-row actions
  searchBarEnd?: React.ReactNode;   // Content at the right end of the search row

  // Fullscreen mode
  enableFullscreen?: boolean;       // Show fullscreen toggle button (default: false)
  onFullscreenChange?: (isFullscreen: boolean) => void;  // Callback when fullscreen state changes
}
```

> **Removed in 0.13.0.** Nine flags were destructured and never read by any render
> path: `hideFilterButton`, `hideBottomBar`, `toolbarPosition`, `hideColumnsButton`,
> `hideFilterPopover`, `hideSortButton`, `hideGroupButton`, `bottomBarStart`,
> `bottomBarEnd`. They belonged to the popover toolbar, which no longer exists —
> the v2 layout uses the column menu and the Configure View drawer instead.
> Deleting them is source-breaking but behaviour-neutral: nothing read them.

#### Hiding the Actions Column

For read-only tables or when you don't need row actions:

```tsx
<DynamicTable
  uiConfig={{ hideActionsColumn: true }}
  /* ... */
/>
```

#### Adding Custom Content

Add custom buttons or content to the top bar or the search row:

```tsx
<DynamicTable
  uiConfig={{
    // Add a button to the right side of the top bar
    topBarEnd: (
      <Button onClick={() => setDrawerOpen(true)}>
        <Plus className="h-4 w-4 mr-1" />
        New Item
      </Button>
    ),
    // Add custom content to the right end of the search row
    searchBarEnd: (
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm">Import</Button>
      </div>
    ),
  }}
  /* ... */
/>
```

#### Minimal Table for Detail Views

For embedding tables in detail pages or drawers:

```tsx
<DynamicTable
  uiConfig={{
    hideToolbar: true,
    hideSearch: true,
    hideAddRowButton: true,
    hidePerspectiveTabs: true,
    hidePagination: true,
    hideActionsColumn: true,
  }}
  height={100}
  /* ... */
/>
```

#### Fullscreen Mode

Enable fullscreen mode to allow users to expand the table to fill the entire viewport:

```tsx
<DynamicTable
  uiConfig={{
    enableFullscreen: true,
    onFullscreenChange: (isFullscreen) => {
      console.log('Fullscreen:', isFullscreen);
    },
  }}
  /* ... */
/>
```

When fullscreen is enabled:
- A maximize button appears in the toolbar (after search)
- Clicking it opens the table in a full-viewport overlay
- Column widths are automatically scaled proportionally to fill the available width
- Exit fullscreen via ESC key, the minimize button in the header, or pressing the close button
- Original column widths are restored when exiting fullscreen
- All table functionality (filtering, sorting, editing, perspectives) works in fullscreen mode

## Column Configuration

### ColumnDef Interface

```typescript
interface ColumnDef {
  data: string;                    // Property name in row data
  title?: string;                  // Header display text
  width?: number;                  // Column width in pixels
  type?: 'text' | 'numeric' | 'date' | 'dropdown' | 'boolean';
  readOnly?: boolean;              // Prevent editing
  sticky?: 'left' | 'right';       // Pin column to side
  wrap?: boolean | number;         // With the table's fitRowsToContent: the text wraps, the row grows to it; a number = at most that many lines
  fitContent?: boolean | { min?: number; max?: number }; // As wide as the column's longest text, following the data
  source?: any[];                  // Options for dropdown type
  renderer?: (value, rowData, col, rowIndex, colIndex) => ReactNode;
  editor?: (value, onChange, onSave, onCancel, rowData, col, rowIndex, colIndex) => ReactNode;
  cellClassName?: (value, rowData, rowIndex, colIndex) => string | undefined;  // Conditional styling
}
```

### Column Types

#### Text (default)
```tsx
{ data: 'name', title: 'Name', type: 'text' }
```

#### Numeric
```tsx
{ data: 'age', title: 'Age', type: 'numeric' }
```

#### Date
```tsx
{ data: 'startDate', title: 'Start Date', type: 'date' }
```

#### Dropdown
```tsx
// Simple array
{
  data: 'status',
  title: 'Status',
  type: 'dropdown',
  source: ['Active', 'Inactive', 'Pending']
}

// Object array with value/label
{
  data: 'country',
  title: 'Country',
  type: 'dropdown',
  source: [
    { value: 'US', label: 'United States' },
    { value: 'UK', label: 'United Kingdom' },
  ]
}
```

#### Boolean
```tsx
{ data: 'active', title: 'Active', type: 'boolean' }
```

### Sticky Columns

```tsx
const columns = [
  { data: 'id', title: 'ID', sticky: 'left' },   // Pinned to left
  { data: 'name', title: 'Name' },
  { data: 'actions', title: '', sticky: 'right' } // Pinned to right
];
```

### Rows that fit their content

By default every row has the one height of the user's density and every cell is one line, cut with „…”. A table whose
long texts must be read whole (a goods description of a thousand characters, its translation) sets `fitRowsToContent`
and marks those columns `wrap`. The table then offers the person a switch in its ⋯ menu, below density: **Long text —
One line / Fit to content** (keys `dynamicTable.rowFit.label` / `.line` / `.fit`; the heading's fallback is not „Row
height” because that is density's fallback). Fitting is the default; the choice is remembered per person and per table (`tableId`) in
localStorage, exactly like density (`fms.dt.rowFit:<user>:<tableId>`), and flipping it re-lays the rows out at once.
A pane's settings menu (split view) offers the same choice; the expanded toolbar (`expandToolbarActions`) does not.

```tsx
<DynamicTable
  fitRowsToContent
  columns={[
    { data: 'code', title: 'Code', width: 120 },
    { data: 'description', title: 'Description', width: 240, wrap: true },
  ]}
  /* … */
/>
```

- A row is as tall as its tallest cell and never shorter than the density's row height. Only the `wrap` columns wrap;
  every other cell keeps its one line. A wrapped text keeps its own line breaks and wraps a line too long for the
  column.
- Rows stay virtualised: each mounted row is measured, and its height is kept under the row's id (`rowKeyColumn`, else
  `idColumnName`), so a sort, a filter or a reload carries it with the row.
- A row whose cell editor is open keeps its height until the edit ends, so typing never moves the rows below it; the
  row is measured again with its new text after the save or the cancel.
- The column header and the footer are not rows and do not change. Saved views store no row height.
- A custom `renderer` keeps its one-line text marked with Tailwind's `truncate`: one line with „…” where the cell does
  not wrap (no flag, or „One line”), wrapped in a wrapping cell. Text styled one-line by other means does not wrap.
- With the switch at „One line” the table renders as one without the flag (its rows only keep `data-index`).
- Off (the default), none of this applies: no switch, rows keep the fixed height, nothing is measured and no cell wraps,
  even on a column that says `wrap`.

`wrap: 2` shows at most two lines and ends a longer text with „…”, the whole of it on hover (0.14.63).

## Columns as wide as their text (0.14.63)

`fitContent: { min: 120, max: 280 }` makes a column as wide as its longest value needs on one line, between the two, and
follows the data without mounting the grid anew. A width the person dragged stays. By default a table narrower than its
container still stretches its columns to fill it; `uiConfig.stretchColumns: false` leaves them at their own widths, with
the free space at the right, as in a spreadsheet.

## Merged cells (0.14.63)

`uiConfig.cellMerge` lets a person merge neighbouring cells of one row into one ("one rate for 20DC and 40DC"): select
them, right-click, **Merge cells** / **Unmerge cells**. The host keeps which columns are merged and applies both:

```tsx
uiConfig={{
  cellMerge: {
    columnsOf: (row) => row.merges,                       // [['size20', 'size40']]
    canMerge: (columns) => columns.every(isRateColumn),   // default: all editable and of one type
    onMerge: (columns, rows) => setRows(/* the merge AND rows[i].value into every one of `columns`, in one step */),
    onUnmerge: (rows) => setRows(/* drop rows[i].columns; the cells keep their value */),
    onActionsChange: ({ merge, unmerge }) => …,           // for a button of your own (keep the focus: preventDefault on mousedown)
  },
}}
```

- **One value in every column.** Typing, paste, fill, Delete and undo write each merged column, so a total, an export or a
  PDF that knows nothing of merges reads the right value. The merge keeps the first filled value from the left;
  `rows[i].replaced` names the different ones it takes the place of, for a message.
- **One cell** for the arrows, Tab, Enter and the selection. Two different values pasted onto it: the left one is written,
  the other is counted as skipped.
- **Neighbours only, within one row.** A view that hides or moves one of the columns shows those still side by side merged.
  Rows cannot be merged: they sort, move and go on their own.

## Column quick filter (Excel AutoFilter)

Every filterable column header carries a funnel. Clicking it opens a dropdown anchored to that
header with a search box over a checkbox list of the column's distinct values; applying writes an
`is_any_of` rule for that column.

```tsx
<DynamicTable
  columns={columns}
  data={rows}
  // Values for the tick list. Same prop the Configure View drawer uses — supply it
  // once and both pickers work. Without it the funnel falls back to the distinct
  // values of the LOADED page and says so in the dropdown.
  loadFilterSuggestions={async (field, query) => {
    const res = await apiCall(`/api/my-module/filter-suggestions?field=${field}&query=${query}`)
    return res.result?.items ?? []
  }}
/>
```

The value source degrades in three documented steps:

1. a column that declares `source` uses that enum directly (labels shown, raw values stored);
2. otherwise the module's `loadFilterSuggestions` loader is called with the typed needle, debounced
   and superseded (`useSuggestionFetch` — the one implementation both value pickers share);
3. otherwise the distinct values of the currently loaded rows, labelled as a page sample.

Calculated (`formula__*`) columns get no funnel: they are evaluated in the browser after the page
arrives, so a server-side rule on them would match nothing.

### These filters are never saved

Header filters are **ad-hoc by contract**. They live in `DynamicTable`'s `useState` and reach the
server only as query parameters; nothing writes them to a perspective. This is a product decision
from the INF workshop (A2/D6) — a user who filters ten times a day does not want ten saved views —
and it is pinned by `TC-APP-363`, which applies a header filter, reloads and asserts it is gone.

The UI states it rather than relying on the user to know: the dropdown carries a "Temporary — not
saved with the view" footnote, the filtered header takes a **dashed** accent underline, and the
toolbar's "Clear all filters (n)" pill has a dashed border. Saved filters (Configure View →
perspective) keep the solid treatment.

A filtered column keeps its funnel glyph lit for as long as the rule is live, whichever surface
authored it — that is the "am I actually seeing everything?" guarantee (workshop A13).

## Read-only per row (0.14.35)

`ColumnDef.readOnly` takes `true` (the whole column, unchanged) or a predicate `(row, rowIndex) => boolean`:

```ts
{ data: 'boardColumn', title: 'Kolumna', type: 'dropdown', source, readOnly: (row) => row.definedByModule }
```

A cell whose predicate is true opens **no** editor — double-click, Enter (it says "This cell is read-only"), Tab, a
one-click picker, not even a custom `editor` — refuses paste, fill, cut and Delete/Backspace clear (reported as
`readOnly` in the batch result), and draws with the read-only cell style. The column's other rows stay editable.
`isCellReadOnly(column, row, rowIndex)` answers it for one cell; `ColumnReadOnly` is the type. A predicate that throws
counts as read-only.

## Every table remembers the person's layout (0.14.32)

A table with a `tableId` remembers what each person did to it — hidden, moved and pinned columns, the sort chosen
from the header or the column menu, the view mode — and opens that way next time:

- **Who keeps it.** A host that keeps views (`savedPerspectives` + `activePerspectiveId`, e.g. `useDynamicTablePage`
  or a split-view pane) writes the person's own `__base__` row as before, now including the default tab's sort. Any
  other table keeps that same row itself (`hooks/useOwnBaseView.ts`): `GET /api/perspectives/<tableId>` once, and
  `POST` with `name: '__base__'` only when the person changes something. Nothing is written on load.
- **Per person.** The perspectives service scopes rows by user; only the explicit Publish action shares a view.
- **No views bar for it.** The saved-view row shows only when there is something to switch between — a named view, a
  template shared with the person's role, or `presetViews` — or when the table or the app asks for it
  (`uiConfig.hidePerspectiveTabs` / `DynamicTableDefaults.hidePerspectiveTabs`). The `__base__` row alone never shows it.
- **The way back.** While the layout differs from the table's default, the toolbar shows one small "changed view"
  button (`ViewChangedButton`): the hidden columns with "Show" / "Show all", Configure view, and Restore default (the
  row is emptied, never deleted — see `handleBaseViewReset`). With no views bar, the table menu also offers
  "Configure view…" and, where the host keeps named views, "Add view…".
- **No toolbar (0.14.33).** A table with `uiConfig.hideToolbar` shows the same button, small, in the header's corner
  while the layout differs. And every column's menu offers "Show hidden columns (n)" (each with Show, plus Show all)
  and "Restore default…" whenever the person hid columns beyond the table's defaults — in every table.
- **Header filters stay temporary** (A2/D6): they are not part of the "changed view" check.
- **Opt out:** `uiConfig.rememberLayout: false`, or `DynamicTableDefaults.rememberLayout: false` for a whole app.

## Perspectives

Perspectives allow users to save and switch between different table views. Each perspective includes:

- **Column visibility** - Which columns are shown/hidden
- **Column order** - The display order of visible columns
- **Filters** - Active filter rules
- **Sorting** - Multi-column sort configuration

### Perspective Toolbar

The toolbar displays three buttons:
- **Columns** - Toggle column visibility and reorder via drag-drop
- **Filter** - Build filter rules with field, operator, and value (with 500ms debounce)
- **Sort** - Configure multi-column sorting with priority

When changes are made, a **Save Perspective** button appears to save the current configuration.

### PerspectiveConfig Interface

```typescript
interface PerspectiveConfig {
  id: string;
  name: string;
  color?: FilterColor;  // 'blue' | 'green' | 'teal' | 'purple' | 'pink' | 'red' | 'orange' | 'yellow'
  columns: {
    visible: string[];  // Column data keys in display order
    hidden: string[];   // Hidden column data keys
  };
  filters: FilterRow[];
  sorting: SortRule[];
}

interface SortRule {
  id: string;
  field: string;
  direction: 'asc' | 'desc';
}

interface FilterRow {
  id: string;
  field: string;
  operator: FilterOperator;
  values: any[];
}
```

### Dynamic Table Title

When a perspective is selected, the table title automatically changes to the perspective name. When "All" is selected (no active perspective), it shows the default `tableName` prop.

### Perspective Tabs

At the bottom of the table, tabs allow switching between:
- **All** - Default view with all columns, no filters, no sorting
- **Saved perspectives** - Click to apply, double-click to rename, X to delete

### Managing Perspectives

```tsx
const [savedPerspectives, setSavedPerspectives] = useState<PerspectiveConfig[]>([]);
const [activePerspectiveId, setActivePerspectiveId] = useState<string | null>(null);

useEventHandlers({
  [TableEvents.PERSPECTIVE_SAVE]: async (payload) => {
    // Save to API
    const saved = await api.savePerspective(payload.perspective);
    setSavedPerspectives(prev => [...prev, saved]);
    setActivePerspectiveId(saved.id);
  },

  [TableEvents.PERSPECTIVE_SELECT]: (payload) => {
    setActivePerspectiveId(payload.id);
    // payload.config contains the full perspective if selected, null if "All"
  },

  [TableEvents.PERSPECTIVE_RENAME]: async (payload) => {
    await api.renamePerspective(payload.id, payload.newName);
    setSavedPerspectives(prev =>
      prev.map(p => p.id === payload.id ? { ...p, name: payload.newName } : p)
    );
  },

  [TableEvents.PERSPECTIVE_DELETE]: async (payload) => {
    await api.deletePerspective(payload.id);
    setSavedPerspectives(prev => prev.filter(p => p.id !== payload.id));
    if (activePerspectiveId === payload.id) {
      setActivePerspectiveId(null);
    }
  },

  [TableEvents.PERSPECTIVE_CHANGE]: (payload) => {
    // Called when columns, filters, or sorting change
    // payload.config contains the changed parts
    console.log('Perspective changed:', payload.config);
  },
}, tableRef);

<DynamicTable
  savedPerspectives={savedPerspectives}
  activePerspectiveId={activePerspectiveId}
  defaultHiddenColumns={['internalId', 'createdAt']}
  /* ... */
/>
```

## Events System

DynamicTable uses a custom event system for decoupled communication. Events are dispatched on the table container element and can be listened to using the provided hooks.

### Available Events

```typescript
const TableEvents = {
  // Cell editing
  CELL_EDIT_SAVE: 'table:cell:edit:save',
  CELL_SAVE_START: 'table:cell:save:start',
  CELL_SAVE_SUCCESS: 'table:cell:save:success',
  CELL_SAVE_ERROR: 'table:cell:save:error',

  // New row
  NEW_ROW_SAVE: 'table:new:row:save',
  NEW_ROW_SAVE_START: 'table:new:row:save:start',
  NEW_ROW_SAVE_SUCCESS: 'table:new:row:save:success',
  NEW_ROW_SAVE_ERROR: 'table:new:row:save:error',

  // Perspectives
  PERSPECTIVE_SAVE: 'table:perspective:save',
  PERSPECTIVE_SELECT: 'table:perspective:select',
  PERSPECTIVE_RENAME: 'table:perspective:rename',
  PERSPECTIVE_DELETE: 'table:perspective:delete',
  PERSPECTIVE_CHANGE: 'table:perspective:change',

  // Filtering (legacy - still emitted for backward compatibility)
  FILTER_CHANGE: 'table:filter:change',
  FILTER_SAVE: 'table:filter:save',
  FILTER_SELECT: 'table:filter:select',
  FILTER_RENAME: 'table:filter:rename',
  FILTER_DELETE: 'table:filter:delete',

  // Sorting & Search
  COLUMN_SORT: 'table:column:sort',
  SEARCH: 'table:search',

  // Context menus
  COLUMN_CONTEXT_MENU_ACTION: 'table:column:context:action',
  ROW_CONTEXT_MENU_ACTION: 'table:row:context:action',
};
```

### Event Payloads

#### CellEditSaveEvent
```typescript
interface CellEditSaveEvent {
  rowIndex: number;
  colIndex: number;
  oldValue: any;
  newValue: any;
  prop: string;      // Column data property name
  rowData: any;      // Full row data
  id?: string;       // Row ID (from idColumnName)
}
```

#### NewRowSaveEvent
```typescript
interface NewRowSaveEvent {
  rowIndex: number;
  rowData: any;
}
```

#### PerspectiveSaveEvent
```typescript
interface PerspectiveSaveEvent {
  perspective: PerspectiveConfig;  // Full perspective config ready for API
}
```

#### PerspectiveSelectEvent
```typescript
interface PerspectiveSelectEvent {
  id: string | null;
  config: PerspectiveConfig | null;
}
```

#### PerspectiveChangeEvent
```typescript
interface PerspectiveChangeEvent {
  config: Partial<PerspectiveConfig>;  // Only changed parts
}
```

#### ColumnSortEvent
```typescript
interface ColumnSortEvent {
  columnIndex: number;
  columnName: string;
  direction: 'asc' | 'desc' | null;
}
```

#### FilterChangeEvent
```typescript
interface FilterChangeEvent {
  filters: FilterRow[];
  savedFilterId?: string | null;
}
```

### Listening to Events

Use the `useEventHandlers` hook to listen to multiple events:

```tsx
import { useEventHandlers, dispatch, TableEvents } from '@open-mercato/ui/backend/dynamic-table';

const MyTable = () => {
  const tableRef = useRef<HTMLDivElement>(null);

  useEventHandlers({
    [TableEvents.CELL_EDIT_SAVE]: async (payload) => {
      dispatch(tableRef.current!, TableEvents.CELL_SAVE_START, {
        rowIndex: payload.rowIndex,
        colIndex: payload.colIndex,
      });

      const result = await saveToApi(payload);

      if (result.ok) {
        dispatch(tableRef.current!, TableEvents.CELL_SAVE_SUCCESS, {
          rowIndex: payload.rowIndex,
          colIndex: payload.colIndex,
        });
      } else {
        dispatch(tableRef.current!, TableEvents.CELL_SAVE_ERROR, {
          rowIndex: payload.rowIndex,
          colIndex: payload.colIndex,
          error: result.error,
        });
      }
    },

    [TableEvents.PERSPECTIVE_SAVE]: async (payload) => {
      await api.savePerspective(payload.perspective);
    },

    [TableEvents.COLUMN_SORT]: (payload) => {
      console.log('Sort:', payload.columnName, payload.direction);
    },

    [TableEvents.SEARCH]: (payload) => {
      console.log('Search:', payload.query);
    },
  }, tableRef);

  return <DynamicTable tableRef={tableRef} /* ... */ />;
};
```

### Dispatching Events

```tsx
import { dispatch, TableEvents } from '@open-mercato/ui/backend/dynamic-table';

// Dispatch a save success event
dispatch(tableRef.current!, TableEvents.CELL_SAVE_SUCCESS, {
  rowIndex: 0,
  colIndex: 1,
});
```

## Custom Renderers

Custom renderers allow you to control how cell values are displayed:

```tsx
const columns = [
  {
    data: 'salary',
    title: 'Salary',
    renderer: (value: number) => `$${value.toLocaleString()}`,
  },
  {
    data: 'status',
    title: 'Status',
    renderer: (value: string, rowData: any) => (
      <span style={{
        padding: '2px 8px',
        borderRadius: 4,
        background: value === 'Active' ? '#d1fae5' : '#fee2e2',
        color: value === 'Active' ? '#059669' : '#dc2626',
      }}>
        {value}
      </span>
    ),
  },
];
```

### Renderer Function Signature

```typescript
renderer: (
  value: any,           // Cell value
  rowData: any,         // Full row data object
  col: ColumnDef,       // Column definition
  rowIndex: number,     // Row index
  colIndex: number      // Column index
) => React.ReactNode;
```

## Conditional Cell Styling

Use the `cellClassName` property on column definitions to dynamically apply CSS classes based on cell values. This is useful for highlighting cells based on status, thresholds, or business rules.

### Basic Usage

```tsx
const columns: ColumnDef[] = [
  {
    data: 'status',
    title: 'Status',
    cellClassName: (value) => {
      switch (value) {
        case 'active': return 'cell-green';
        case 'pending': return 'cell-yellow';
        case 'failed': return 'cell-red';
        default: return '';
      }
    },
  },
];
```

### cellClassName Function Signature

```typescript
cellClassName: (
  value: any,           // Cell value
  rowData: any,         // Full row data object
  rowIndex: number,     // Row index
  colIndex: number      // Column index
) => string | undefined;
```

### Built-in Color Classes

The following CSS classes are available for common status indicators:

| Class | Background | Text Color | Use Case |
|-------|------------|------------|----------|
| `cell-green` | Light green | Dark green | Success, on-time, active |
| `cell-yellow` | Light yellow | Dark yellow | Warning, pending, attention |
| `cell-red` | Light red | Dark red | Error, delayed, critical |
| `cell-green-subtle` | Very light green | Dark green | Subtle success indicator |
| `cell-yellow-subtle` | Very light yellow | Dark yellow | Subtle warning indicator |
| `cell-red-subtle` | Very light red | Dark red | Subtle error indicator |
| `cell-green-bold` | Solid green | White | Strong success emphasis |
| `cell-yellow-bold` | Solid yellow | White | Strong warning emphasis |
| `cell-red-bold` | Solid red | White | Strong error emphasis |

### Example: ETA/ATA Shipment Tracking

A common use case is highlighting shipment dates based on delay status:

```tsx
// Helper function to determine delay status
const getDelayStatus = (eta: string, ata: string | null): string | null => {
  if (!eta) return null;

  const etaDate = new Date(eta);
  const compareDate = ata ? new Date(ata) : new Date();
  const diffDays = Math.floor(
    (compareDate.getTime() - etaDate.getTime()) / (1000 * 60 * 60 * 24)
  );

  if (diffDays <= 0) return 'on-time';   // Early or on schedule
  if (diffDays <= 2) return 'warning';   // 1-2 days late
  return 'delayed';                       // More than 2 days late
};

const columns: ColumnDef[] = [
  { data: 'id', title: 'Shipment ID', width: 120 },
  { data: 'origin', title: 'Origin', width: 120 },
  { data: 'destination', title: 'Destination', width: 120 },
  {
    data: 'eta',
    title: 'ETA',
    type: 'date',
    cellClassName: (value, rowData) => {
      const status = getDelayStatus(value, rowData.ata);
      switch (status) {
        case 'on-time': return 'cell-green';
        case 'warning': return 'cell-yellow';
        case 'delayed': return 'cell-red';
        default: return '';
      }
    },
  },
  {
    data: 'ata',
    title: 'ATA',
    type: 'date',
    cellClassName: (value, rowData) => {
      if (!value) return ''; // No ATA yet
      const status = getDelayStatus(rowData.eta, value);
      switch (status) {
        case 'on-time': return 'cell-green';
        case 'warning': return 'cell-yellow';
        case 'delayed': return 'cell-red';
        default: return '';
      }
    },
  },
  {
    data: 'status',
    title: 'Status',
    cellClassName: (value) => {
      switch (value) {
        case 'Delivered': return 'cell-green-subtle';
        case 'Delivered Late': return 'cell-red-subtle';
        case 'In Transit': return 'cell-yellow-subtle';
        case 'Delayed': return 'cell-red';
        default: return '';
      }
    },
  },
];
```

### Example: Numeric Thresholds

Highlight values based on numeric thresholds:

```tsx
{
  data: 'stock',
  title: 'Stock Level',
  type: 'numeric',
  cellClassName: (value) => {
    if (value === 0) return 'cell-red-bold';      // Out of stock
    if (value < 10) return 'cell-red';            // Critical
    if (value < 50) return 'cell-yellow';         // Low
    return 'cell-green';                          // OK
  },
}
```

### Custom CSS Classes

You can define your own CSS classes and use them with `cellClassName`:

```css
/* In your CSS file */
.cell-priority-high {
  background-color: #fef2f2 !important;
  color: #991b1b;
  font-weight: 600;
}

.cell-priority-low {
  background-color: #f0fdf4 !important;
  color: #166534;
}
```

```tsx
{
  data: 'priority',
  title: 'Priority',
  cellClassName: (value) => value === 'high' ? 'cell-priority-high' : 'cell-priority-low',
}
```

### Combining with Custom Renderers

You can use both `cellClassName` and `renderer` on the same column:

```tsx
{
  data: 'amount',
  title: 'Amount',
  type: 'numeric',
  cellClassName: (value) => value < 0 ? 'cell-red' : 'cell-green',
  renderer: (value) => `$${Math.abs(value).toLocaleString()}`,
}
```

## Custom Editors

Custom editors allow you to define custom editing experiences:

```tsx
const columns = [
  {
    data: 'color',
    title: 'Color',
    editor: (value, onChange, onSave, onCancel) => (
      <div style={{ display: 'flex', gap: 4 }}>
        {['red', 'green', 'blue'].map(color => (
          <button
            key={color}
            onClick={() => { onChange(color); onSave(); }}
            style={{
              width: 24,
              height: 24,
              background: color,
              border: value === color ? '2px solid black' : 'none',
            }}
          />
        ))}
        <button onClick={onCancel}>Cancel</button>
      </div>
    ),
  },
];
```

### Editor Function Signature

```typescript
editor: (
  value: any,                        // Current cell value
  onChange: (newValue: any) => void, // Update value
  onSave: () => void,                // Commit changes
  onCancel: () => void,              // Cancel editing
  rowData: any,                      // Full row data
  col: ColumnDef,                    // Column definition
  rowIndex: number,                  // Row index
  colIndex: number                   // Column index
) => React.ReactNode;
```

## Pagination

```tsx
const [currentPage, setCurrentPage] = useState(1);
const [limit, setLimit] = useState(25);
const totalPages = Math.ceil(totalCount / limit);

<DynamicTable
  data={paginatedData}
  pagination={{
    currentPage,
    totalPages,
    limit,
    limitOptions: [10, 25, 50, 100],
    onPageChange: (page) => setCurrentPage(page),
    onLimitChange: (newLimit) => {
      setLimit(newLimit);
      setCurrentPage(1);
    },
  }}
/>
```

### PaginationProps Interface

```typescript
interface PaginationProps {
  currentPage: number;
  totalPages: number;
  limit: number;
  limitOptions?: number[];
  onPageChange: (page: number) => void;
  onLimitChange: (limit: number) => void;
}
```

## Context Menus

### Column Context Menu

Double-click on column headers to show custom actions:

```tsx
const columnActions = (column: ColumnDef, colIndex: number): ContextMenuAction[] => [
  { id: 'sort-asc', label: 'Sort Ascending', icon: '↑' },
  { id: 'sort-desc', label: 'Sort Descending', icon: '↓' },
  { id: 'separator', label: '', separator: true },
  { id: 'hide', label: 'Hide Column' },
];

useEventHandlers({
  [TableEvents.COLUMN_CONTEXT_MENU_ACTION]: (payload) => {
    if (payload.actionId === 'hide') {
      // Handle hiding column
    }
  },
}, tableRef);

<DynamicTable columnActions={columnActions} /* ... */ />
```

### Row Context Menu

Double-click on row headers to show custom actions:

```tsx
const rowActions = (rowData: any, rowIndex: number): ContextMenuAction[] => [
  { id: 'edit', label: 'Edit Row' },
  { id: 'duplicate', label: 'Duplicate' },
  { id: 'separator', label: '', separator: true },
  { id: 'delete', label: 'Delete Row' },
];

useEventHandlers({
  [TableEvents.ROW_CONTEXT_MENU_ACTION]: (payload) => {
    if (payload.actionId === 'delete') {
      await deleteRow(payload.rowData.id);
    }
  },
}, tableRef);

<DynamicTable rowActions={rowActions} rowHeaders={true} /* ... */ />
```

### ContextMenuAction Interface

```typescript
interface ContextMenuAction {
  id: string;
  label: string;
  icon?: string;
  disabled?: boolean;
  separator?: boolean;  // Renders a divider line
}
```

## Debug Mode

Enable debug mode to see a floating event log panel:

```tsx
<DynamicTable debug={true} /* ... */ />
```

Features:
- Click the bug icon (bottom-right) to open/close the panel
- All table events are logged in real-time, including perspective events
- Click any event to expand and see the full payload
- Color-coded events for easy identification
- Clear button to reset the log

Events tracked in debug mode:
- Cell events (edit, save start/success/error)
- New row events
- Perspective events (save, select, rename, delete, change)
- Filter events (legacy)
- Sort and search events
- Context menu actions

## Keyboard Navigation

| Key | Action |
|-----|--------|
| Arrow keys | Navigate between cells |
| Enter | Start editing / Confirm edit |
| Escape | Cancel editing |
| Tab | Move to next cell |
| Shift+Tab | Move to previous cell |
| Ctrl+C | Copy selected cells |

## Examples

### Complete Example with Perspectives

```tsx
import React, { useState, useRef } from 'react';
import {
  DynamicTable,
  useEventHandlers,
  dispatch,
  TableEvents,
  ColumnDef,
  PerspectiveConfig,
} from '@open-mercato/ui/backend/dynamic-table';

const EmployeeTable = () => {
  const tableRef = useRef<HTMLDivElement>(null);
  const [data, setData] = useState([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [totalCount, setTotalCount] = useState(0);
  const [savedPerspectives, setSavedPerspectives] = useState<PerspectiveConfig[]>([]);
  const [activePerspectiveId, setActivePerspectiveId] = useState<string | null>(null);

  const columns: ColumnDef[] = [
    { data: 'id', title: 'ID', width: 60, readOnly: true, sticky: 'left' },
    { data: 'name', title: 'Name', width: 150 },
    { data: 'email', title: 'Email', width: 200 },
    { data: 'department', title: 'Department', type: 'dropdown', source: ['Engineering', 'Sales', 'HR'] },
    { data: 'country', title: 'Country', width: 120 },
    { data: 'startDate', title: 'Start Date', type: 'date', width: 120 },
    { data: 'salary', title: 'Salary', type: 'numeric', renderer: (v) => `$${v?.toLocaleString()}` },
    { data: 'status', title: 'Status', type: 'dropdown', source: ['Active', 'Inactive', 'On Leave'] },
  ];

  useEventHandlers({
    // Cell editing
    [TableEvents.CELL_EDIT_SAVE]: async (payload) => {
      dispatch(tableRef.current!, TableEvents.CELL_SAVE_START, payload);
      try {
        await api.updateEmployee(payload.id, { [payload.prop]: payload.newValue });
        dispatch(tableRef.current!, TableEvents.CELL_SAVE_SUCCESS, payload);
      } catch (error) {
        dispatch(tableRef.current!, TableEvents.CELL_SAVE_ERROR, { ...payload, error: error.message });
      }
    },

    // New row
    [TableEvents.NEW_ROW_SAVE]: async (payload) => {
      try {
        const saved = await api.createEmployee(payload.rowData);
        dispatch(tableRef.current!, TableEvents.NEW_ROW_SAVE_SUCCESS, {
          rowIndex: payload.rowIndex,
          savedRowData: saved,
        });
      } catch (error) {
        dispatch(tableRef.current!, TableEvents.NEW_ROW_SAVE_ERROR, {
          rowIndex: payload.rowIndex,
          error: error.message,
        });
      }
    },

    // Perspectives
    [TableEvents.PERSPECTIVE_SAVE]: async (payload) => {
      const saved = await api.savePerspective(payload.perspective);
      setSavedPerspectives(prev => [...prev, saved]);
      setActivePerspectiveId(saved.id);
    },

    [TableEvents.PERSPECTIVE_SELECT]: (payload) => {
      setActivePerspectiveId(payload.id);
    },

    [TableEvents.PERSPECTIVE_RENAME]: async (payload) => {
      await api.renamePerspective(payload.id, payload.newName);
      setSavedPerspectives(prev =>
        prev.map(p => p.id === payload.id ? { ...p, name: payload.newName } : p)
      );
    },

    [TableEvents.PERSPECTIVE_DELETE]: async (payload) => {
      await api.deletePerspective(payload.id);
      setSavedPerspectives(prev => prev.filter(p => p.id !== payload.id));
      if (activePerspectiveId === payload.id) {
        setActivePerspectiveId(null);
      }
    },

    // Sorting
    [TableEvents.COLUMN_SORT]: (payload) => {
      fetchData({ sort: payload.columnName, order: payload.direction });
    },

    // Search
    [TableEvents.SEARCH]: (payload) => {
      fetchData({ search: payload.query });
    },

    // Filter changes (from perspective)
    [TableEvents.FILTER_CHANGE]: (payload) => {
      fetchData({ filters: payload.filters });
    },
  }, tableRef);

  return (
    <DynamicTable
      tableRef={tableRef}
      data={data}
      columns={columns}
      tableName="Employees"
      height={600}
      rowHeaders={true}
      idColumnName="id"
      pagination={{
        currentPage,
        totalPages: Math.ceil(totalCount / limit),
        limit,
        limitOptions: [10, 25, 50, 100],
        onPageChange: setCurrentPage,
        onLimitChange: (l) => { setLimit(l); setCurrentPage(1); },
      }}
      savedPerspectives={savedPerspectives}
      activePerspectiveId={activePerspectiveId}
      defaultHiddenColumns={['createdAt', 'updatedAt']}
      columnActions={(col) => [
        { id: 'sort-asc', label: 'Sort A-Z' },
        { id: 'sort-desc', label: 'Sort Z-A' },
      ]}
      rowActions={(row) => [
        { id: 'edit', label: 'Edit' },
        { id: 'delete', label: 'Delete' },
      ]}
      debug={process.env.NODE_ENV === 'development'}
    />
  );
};
```

## Exports

```tsx
// Main component
export { DynamicTable } from './DynamicTable';

// Skeleton loader
export { TableSkeleton } from './components/TableSkeleton';

// Debugger (standalone)
export { Debugger } from './components/Debugger';

// Store
export { createCellStore } from './store';
export type { CellStore } from './store';

// Hooks
export {
  CellStoreContext,
  useCellStore,
  useCellState,
  useStoreRevision,
  useSelectionRevision,
  useSelection,
  useDragHandling,
  useKeyboardNavigation,
  useCopyHandler,
  useStickyOffsets,
} from './hooks';

// Events
export { dispatch, useMediator, useListener, useEventHandlers } from './events/events';

// Types
export * from './types';
export * from './types/perspective';

// Validators
export * from './validators';
```
