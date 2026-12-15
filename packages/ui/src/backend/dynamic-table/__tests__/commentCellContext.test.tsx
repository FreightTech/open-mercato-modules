import * as React from 'react'
import { render, fireEvent, waitFor } from '@testing-library/react'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import DynamicTable from '../DynamicTable'
import { cellContextFromDom } from '../utils/cellContext'
import type { ColumnDef } from '../types/index'

/**
 * GEPARD-955 (FMS komunikacja, Karol 11.12): a comment written on a cell carries what the cell and its row showed, so
 * the person it mentions sees what it is about under the message — even without access to the table. The grid reads
 * it from the rendered row (what was on screen) and the dialog sends it with the comment as `cellContext`.
 */

const columns: ColumnDef[] = [
  { data: 'number', title: 'Teczka' },
  { data: 'client', title: 'Klient' },
  { data: 'eta', title: 'ETA' },
]
const rows = [{ id: 'f1', number: 'WAW/0001', client: 'Testowy Klient', eta: '' }]

type Call = { url: string; init?: { method?: string; body?: string } }
const calls: Call[] = []

jest.mock('../../FlashMessages', () => ({ flash: jest.fn() }))
jest.mock('../../utils/apiCall', () => ({
  apiCall: jest.fn(async (url: string, init?: Call['init']) => {
    calls.push({ url, init })
    const parsed = new URL(url, 'http://localhost')
    if (parsed.pathname === '/api/annotations/annotations' && !init?.method) {
      return {
        ok: true,
        status: 200,
        result: { items: [{ id: 'ann-client', entityType: 'folder', rowId: 'f1', columnKey: 'client', color: null, assignees: [], comments: [{ id: 'c0', userId: 'u', content: 'pierwszy', audience: 'internal' }] }] },
      }
    }
    return { ok: true, status: 201, result: { id: 'new-id' } }
  }),
}))

beforeAll(() => {
  const rect = { width: 1200, height: 600, top: 0, left: 0, right: 1200, bottom: 600, x: 0, y: 0, toJSON() {} }
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', { configurable: true, value: () => rect })
  for (const [prop, value] of [['clientHeight', 600], ['offsetHeight', 600], ['clientWidth', 1200], ['offsetWidth', 1200]] as const) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, get: () => value })
  }
})

beforeEach(() => {
  calls.length = 0
})

function Grid() {
  const tableRef = React.useRef<HTMLDivElement | null>(null)
  return React.createElement(I18nProvider as any, { locale: 'en', dict: {} }, React.createElement(DynamicTable as any, {
    data: rows, columns, tableRef, rowHeaders: true, height: 300, idColumnName: 'id', enableComments: true, commentsEntityType: 'folder',
  }))
}

const indicatorIn = (row: number, col: number) =>
  document.querySelector(`td.hot-cell[data-row="${row}"][data-col="${col}"]`)?.querySelector('.cell-comment-indicator:not(.cell-comment-indicator-ghost)') as HTMLElement | null

describe('GEPARD-955 — a cell comment carries what the cell and its row showed', () => {
  it('sends the cell value and the other non-empty cells of the row with their column titles', async () => {
    render(React.createElement(Grid))
    await waitFor(() => expect(indicatorIn(0, 1)).not.toBeNull())
    fireEvent.mouseDown(indicatorIn(0, 1)!)
    await waitFor(() => expect(document.querySelector('textarea')).not.toBeNull())
    fireEvent.change(document.querySelector('textarea')!, { target: { value: 'sprawdź klienta' } })
    fireEvent.keyDown(document.querySelector('textarea')!, { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(calls.some((c) => c.init?.method === 'POST' && c.url.includes('/comments'))).toBe(true))
    const body = JSON.parse(calls.find((c) => c.init?.method === 'POST' && c.url.includes('/comments'))!.init!.body!)
    expect(body.cellContext).toEqual({ value: 'Testowy Klient', row: [{ label: 'Teczka', value: 'WAW/0001' }] })
  })
})

describe('cellContextFromDom', () => {
  const table = (cells: string[], extra = '') => {
    document.body.innerHTML = `<table><tr>${cells.map((c, i) => `<td data-col="${i}">${c}</td>`).join('')}${extra}</tr></table>`
    return document.querySelectorAll('td')
  }
  const cols = Array.from({ length: 12 }, (_, i) => ({ data: `c${i}`, title: i === 2 ? '' : `Kol ${i}` }))

  it('is null without a cell', () => {
    expect(cellContextFromDom(null, cols, 0)).toBeNull()
  })

  it('leaves out the cell itself, empty cells and the actions cell; falls back to the column key for a title', () => {
    const tds = table(['  WAW/0001 ', '', 'x', 'y'], '<td data-col="4" data-actions-cell>Akcje</td>')
    expect(cellContextFromDom(tds[3], cols, 3)).toEqual({ value: 'y', row: [{ label: 'Kol 0', value: 'WAW/0001' }, { label: 'c2', value: 'x' }] })
  })

  it('keeps at most eight cells and clips long text to what the server takes', () => {
    const tds = table(Array.from({ length: 12 }, (_, i) => (i === 0 ? 'a'.repeat(300) : `v${i}`)))
    const ctx = cellContextFromDom(tds[0], cols, 0)!
    expect(ctx.value).toHaveLength(200)
    expect(ctx.value!.endsWith('…')).toBe(true)
    expect(ctx.row).toHaveLength(8)
    expect(ctx.row[0]).toEqual({ label: 'Kol 1', value: 'v1' })
  })

  it('an empty cell has no value', () => {
    const tds = table(['', 'v'])
    expect(cellContextFromDom(tds[0], cols, 0)).toEqual({ value: null, row: [{ label: 'Kol 1', value: 'v' }] })
  })
})
