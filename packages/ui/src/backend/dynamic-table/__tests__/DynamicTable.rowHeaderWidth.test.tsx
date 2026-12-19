import * as React from 'react'
import { render } from '@testing-library/react'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import DynamicTable from '../DynamicTable'
import { computeStickyOffsets, ROW_HEADER_WIDTH } from '../hooks/index'
import type { ColumnDef } from '../types/index'

/**
 * GEPARD-1129 — `uiConfig.rowHeaderWidth`: one table's leading checkbox / ⋮⋮ column at its own width (the sea offer
 * sheet asks 44, A2d), every piece of the grid's geometry agreeing — the row's cell, the header's corner and the
 * offset of a column pinned after it; a table that does not set it keeps 50. Made-up rows.
 */
const columns: ColumnDef[] = [
  { data: 'client', title: 'Client', width: 200, sticky: 'left' },
  { data: 'amount', title: 'Amount', type: 'numeric', width: 120 },
]
const rows = [
  { id: '1', client: 'Klient A', amount: 100 },
  { id: '2', client: 'Klient B', amount: 250 },
]

beforeAll(() => {
  const rect = { width: 1200, height: 600, top: 0, left: 0, right: 1200, bottom: 600, x: 0, y: 0, toJSON() {} }
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', { configurable: true, value: () => rect })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 })
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1200 })
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 1200 })
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 600 })
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
})

const mount = (uiConfig?: Record<string, unknown>) => render(
  <I18nProvider locale="en" dict={{}}>
    <DynamicTable
      tableRef={React.createRef<HTMLDivElement>()}
      data={rows}
      columns={columns}
      idColumnName="id"
      tableName="Test"
      height="content"
      colHeaders
      rowSelection
      onRowMove={() => {}}
      uiConfig={{ hideToolbar: true, hideBottomBar: true, ...(uiConfig ?? {}) } as never}
    />
  </I18nProvider>,
)
const widths = (container: HTMLElement) => ({
  cell: (container.querySelector('td.hot-row-header') as HTMLElement | null)?.style.width,
  corner: (container.querySelector('th.hot-row-header') as HTMLElement | null)?.style.width,
})

describe('DynamicTable — uiConfig.rowHeaderWidth (GEPARD-1129)', () => {
  it('without it: 50 px, as every table had', () => {
    const { container } = mount()
    expect(widths(container)).toEqual({ cell: '50px', corner: '50px' })
  })

  it('44: the row header cell and the header corner are 44 px', () => {
    const { container } = mount({ rowHeaderWidth: 44 })
    expect(widths(container)).toEqual({ cell: '44px', corner: '44px' })
  })

  it('a column pinned after it starts at its width; out of range or not a number = 50', () => {
    const store = { getColumnWidth: (i: number) => [200, 120][i] ?? 100 } as never
    expect(computeStickyOffsets(columns, store, true, 44).leftOffsets[0]).toBe(44)
    expect(computeStickyOffsets(columns, store, true).leftOffsets[0]).toBe(ROW_HEADER_WIDTH)
    const { container } = mount({ rowHeaderWidth: 500 })
    expect(widths(container)).toEqual({ cell: '50px', corner: '50px' })
  })
})
