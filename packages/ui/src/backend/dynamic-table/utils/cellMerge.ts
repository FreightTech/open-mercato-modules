import type { ColumnDef } from '../types/index';

/**
 * MERGED CELLS (0.14.63, GEPARD-1129 B9) — the arithmetic.
 *
 * A merge is a run of neighbouring columns of ONE row that show and hold one value ("one rate for 20DC and 40DC").
 * The host owns which columns are merged (`uiConfig.cellMerge.columnsOf(row)`, by `ColumnDef.data` key); the table
 * draws the run as one cell and every write to it goes to each of its columns. So a merged row's data is complete on
 * its own: a total, an export or a PDF that knows nothing of merges reads the right value in every column.
 *
 * A merge is drawn only while its columns stand next to each other: a view that hides or moves one of them shows the
 * columns that are still neighbours merged, and a column left alone as a plain cell with the same value.
 */

/** A merged run: view-order column indices, both ends included. `end > start` always. */
export interface MergeSpan {
  start: number;
  end: number;
}

/** The merges of one row, as lists of `ColumnDef.data` keys. */
export type MergedColumns = ReadonlyArray<readonly string[]> | null | undefined;

const NONE: ReadonlyMap<number, MergeSpan> = new Map();

/** Every column index inside a merge → its span, for the columns as the view orders them. */
export function mergeSpans(groups: MergedColumns, columns: readonly Pick<ColumnDef, 'data' | 'sticky'>[]): ReadonlyMap<number, MergeSpan> {
  if (!groups || groups.length === 0) return NONE;
  const spans = new Map<number, MergeSpan>();
  for (const group of groups) {
    if (group.length < 2) continue;
    const keys = new Set(group);
    let start = -1;
    for (let i = 0; i <= columns.length; i++) {
      const column = columns[i];
      // A run ends at a column of another merge, too: the first merge naming a column keeps it. It never crosses the
      // edge of the pinned columns, which do not scroll with the rest.
      const inside = !!column && keys.has(column.data) && !spans.has(i);
      if (start >= 0 && (!inside || columns[start].sticky !== column.sticky)) {
        if (i - start > 1) {
          const span = { start, end: i - 1 };
          for (let c = start; c < i; c++) spans.set(c, span);
        }
        start = -1;
      }
      if (inside && start < 0) start = i;
    }
  }
  return spans.size > 0 ? spans : NONE;
}

const isBlank = (value: unknown) => value === null || value === undefined || value === '';

/**
 * What a merge of these cells keeps: the first value from the left (as Excel's upper-left cell, but an empty cell never
 * wins over a filled one), and the other, different values it replaces.
 */
export function mergedValue(values: readonly unknown[]): { value: unknown; replaced: unknown[] } {
  const filled = values.filter((v) => !isBlank(v));
  const value = filled.length > 0 ? filled[0] : (values[0] ?? null);
  return { value, replaced: filled.filter((v) => String(v) !== String(value)) };
}
