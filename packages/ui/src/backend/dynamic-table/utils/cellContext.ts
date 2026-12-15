/**
 * What a cell and its row showed when a comment was written on it (FMS komunikacja, GEPARD-955): the cell's own text
 * and up to eight other cells of the same row, each with its column's title. The comment carries it to the people it
 * mentions, so they see what it is about even without access to the table.
 *
 * Read from the rendered row — what the person saw, formatted as the grid formats it — not from the row's raw data.
 * Columns scrolled out of view are not rendered and so are not included; the actions cell never is.
 */
export type CellCommentContext = {
  value: string | null
  row: Array<{ label: string; value: string }>
}

/** The limits the FMS comment API accepts (annotations `createCommentSchema.cellContext`). */
export const CELL_CONTEXT_LIMITS = { value: 200, label: 120, rowValue: 120, rowCells: 8 } as const

function clip(raw: string | null | undefined, max: number): string {
  const text = (raw ?? '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

export function cellContextFromDom(
  cell: Element | null | undefined,
  cols: ReadonlyArray<{ title?: string; data: string }>,
  colIndex: number,
): CellCommentContext | null {
  if (!cell) return null
  const value = clip(cell.textContent, CELL_CONTEXT_LIMITS.value) || null
  const row: CellCommentContext['row'] = []
  const tr = cell.closest('tr')
  if (tr) {
    for (const td of Array.from(tr.querySelectorAll('td[data-col]'))) {
      if (row.length >= CELL_CONTEXT_LIMITS.rowCells) break
      if (td.hasAttribute('data-actions-cell')) continue
      const index = Number(td.getAttribute('data-col'))
      if (!Number.isInteger(index) || index === colIndex) continue
      const col = cols[index]
      if (!col) continue
      const text = clip(td.textContent, CELL_CONTEXT_LIMITS.rowValue)
      if (!text) continue
      const label = clip(col.title || col.data, CELL_CONTEXT_LIMITS.label)
      if (!label) continue
      row.push({ label, value: text })
    }
  }
  return { value, row }
}
