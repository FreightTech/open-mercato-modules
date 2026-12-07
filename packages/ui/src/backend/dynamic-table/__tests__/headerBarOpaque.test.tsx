/**
 * GEPARD-491 (owner 07.12, RFS follow-up): scrolled down, the rows showed THROUGH the column header row — the header
 * titles ran into the container rows under them.
 *
 * Measured in Storybook (DynamicTable story, 1000 px wide, scrolled down and sideways): the sticky header bar
 * `.hot-headers-sticky` is a block inside the scroller, so it is only as wide as the scroller's VISIBLE width, while
 * the header row is as wide as all the columns. The v2 header cells have no fill of their own (the bar paints them),
 * so every header cell past the first screen width was see-through: the "Status" header showed the "Inactive" badge
 * of the row under it.
 *
 * Two guards, both needed: the bar spans the whole header row (it also paints the gap under the row), and a header
 * cell paints the same surface itself, so nothing depends on where the bar ends.
 */
import * as React from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { render } from '@testing-library/react'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import DynamicTable from '../DynamicTable'
import type { ColumnDef } from '../types/index'

jest.mock('@freighttech/ui/backend/utils/apiCall', () => ({
  apiCall: jest.fn().mockResolvedValue({ ok: false }),
}))

// Ten columns of 200 px — far wider than the 1200 px scroller below, so the grid scrolls sideways.
const columns: ColumnDef[] = Array.from({ length: 10 }, (_, i) => ({ data: `c${i}`, title: `Column ${i}`, width: 200 }))
const pinned: ColumnDef[] = columns.map((c, i) => (i < 2 ? { ...c, sticky: 'left' as const } : c))
const rows = Array.from({ length: 5 }, (_, r) => Object.fromEntries([['id', `r${r}`], ...columns.map((c) => [c.data, `${c.data}-${r}`])]))

function Harness(props: Record<string, unknown>) {
  const tableRef = React.useRef<HTMLDivElement | null>(null)
  return React.createElement(
    I18nProvider as any,
    { locale: 'en', dict: {} },
    React.createElement(DynamicTable as any, { data: rows, columns, tableRef, height: 400, colHeaders: true, ...props }),
  )
}

beforeAll(() => {
  const rect = { width: 1200, height: 600, top: 0, left: 0, right: 1200, bottom: 600, x: 0, y: 0, toJSON() {} }
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', { configurable: true, value: () => rect })
  for (const [prop, value] of [
    ['clientHeight', 600],
    ['offsetHeight', 600],
    ['clientWidth', 1200],
    ['offsetWidth', 1200],
  ] as const) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, get: () => value })
  }
})

describe('the sticky header bar spans the whole header row (GEPARD-491)', () => {
  for (const [label, props] of [
    ['plain', {}],
    ['row checkboxes and two pinned columns', { rowSelection: true, columns: pinned }],
    ['with row actions', { rowActions: () => [{ id: 'edit', label: 'Edit' }] }],
  ] as const) {
    it(`${label}: the bar is as wide as the header row, never narrower than the scroller`, () => {
      const { container } = render(React.createElement(Harness, props))
      const bar = container.querySelector<HTMLElement>('.hot-headers-sticky')!
      const row = container.querySelector<HTMLElement>('.hot-headers-sticky tr')!
      expect(bar).not.toBeNull()
      const rowWidth = parseFloat(row.style.width)
      expect(rowWidth).toBeGreaterThan(1200) // the grid really is wider than the scroller
      expect(bar.style.width).toBe(`${rowWidth}px`)
      expect(bar.style.minWidth).toBe('100%')
    })
  }
})

describe('a header cell paints the header surface itself (GEPARD-491)', () => {
  const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')
  const rulesOf = (file: string) =>
    [...strip(readFileSync(join(__dirname, '../styles', file), 'utf8')).matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, sel, body]) => ({
      selectors: sel.split(/,(?![^(]*\))/).map((s) => s.trim()),
      body,
    }))
  const v2 = rulesOf('DynamicTable.v2.css')
  const HEADER_CELL = '.hot-appearance-v2.hot-container .hot-table th.hot-col-header'
  const HEADER_ROW_CELL = '.hot-appearance-v2.hot-container .hot-table th.hot-row-header'

  it('no v2 rule leaves a header cell transparent', () => {
    for (const sel of [HEADER_CELL, HEADER_ROW_CELL]) {
      const seeThrough = v2.filter((r) => r.selectors.includes(sel) && /background(-color)?:\s*transparent/.test(r.body))
      expect([sel, seeThrough.length]).toEqual([sel, 0])
    }
  })

  it('the LAST v2 rule that sets a header cell background paints the grid surface (the bar\'s colour)', () => {
    for (const sel of [HEADER_CELL, HEADER_ROW_CELL]) {
      const painted = v2.filter((r) => r.selectors.includes(sel) && /background(-color)?:/.test(r.body))
      expect(painted.length).toBeGreaterThan(0)
      expect(painted[painted.length - 1].body).toMatch(/background(-color)?:\s*var\(--m3-surface-container-lowest\)/)
    }
  })

  it('the bar itself stays opaque in both stylesheets', () => {
    const base = rulesOf('DynamicTable.css').filter((r) => r.selectors.includes('.hot-headers-sticky'))
    expect(base.map((r) => r.body).join(';')).toMatch(/background:\s*var\(--m3-surface-container-lowest\)/)
    const bar = v2.filter((r) => r.selectors.includes('.hot-appearance-v2 .hot-headers-sticky') && /background/.test(r.body))
    expect(bar.map((r) => r.body).join(';')).toMatch(/background:\s*var\(--m3-surface-container-lowest\)/)
  })

  it('the surface token is defined for the light and the dark theme', () => {
    const m3 = strip(readFileSync(join(__dirname, '../../../theme/m3.css'), 'utf8'))
    expect((m3.match(/--m3-surface-container-lowest:\s*[^;]+;/g) ?? []).length).toBeGreaterThanOrEqual(2)
  })
})
