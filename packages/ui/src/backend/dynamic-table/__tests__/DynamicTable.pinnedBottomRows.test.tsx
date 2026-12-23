/**
 * @jest-environment jsdom
 *
 * 0.14.70 — `uiConfig.pinnedBottomRows`: a report's total row stays at the bottom of the scroll area.
 *
 * What a person sees, asserted on the real grid:
 *  • the last N rows of `data` are drawn in the sticky block below the body, not among the scrolling rows;
 *  • drawn with the column's own renderer (a report formats its numbers there, not in the data);
 *  • the virtualised body no longer counts them, so a long list scrolls under them instead of past them;
 *  • default 0 changes nothing, and grouping turns it off (a data index is not a position there).
 */

import * as React from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import DynamicTable from '../DynamicTable'
import { apiCall } from '@freighttech/ui/backend/utils/apiCall'
import type { ColumnDef } from '../types/index'
import { downloadBlob } from '../utils/exportTable'

jest.mock('../utils/exportTable', () => {
  const actual = jest.requireActual('../utils/exportTable')
  return { ...actual, downloadBlob: jest.fn() }
})

jest.mock('@freighttech/ui/backend/utils/apiCall', () => ({
  apiCall: jest.fn(),
}))
const mockApiCall = apiCall as unknown as jest.Mock

const columns: ColumnDef[] = [
  { data: 'client', title: 'Client', width: 200 },
  { data: 'profit', title: 'Profit', width: 120, type: 'numeric', renderer: (v: unknown) => <span data-fmt="">{`${v} zł`}</span> },
]

const rows = [
  ...Array.from({ length: 40 }, (_, r) => ({ id: `r${r}`, client: `Client ${r}`, profit: r })),
  { id: 'total', client: 'Suma', profit: 780 },
]

function Harness(props: { uiConfig?: Record<string, unknown>; defaultGrouping?: unknown }) {
  const tableRef = React.useRef<HTMLDivElement | null>(null)
  return (
    <I18nProvider locale="en" dict={{}}>
      <DynamicTable {...({ data: rows, columns, tableRef, height: 400, ...props } as any)} />
    </I18nProvider>
  )
}

// jsdom gives every box a 0×0 rect, so the row virtualiser mounts nothing. Same stub the other mount tests use.
beforeAll(() => {
  const rect = { width: 1200, height: 300, top: 0, left: 0, right: 1200, bottom: 300, x: 0, y: 0, toJSON() {} }
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', { configurable: true, value: () => rect })
  for (const [prop, value] of [
    ['clientHeight', 300],
    ['offsetHeight', 300],
    ['clientWidth', 1200],
    ['offsetWidth', 1200],
  ] as const) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, get: () => value })
  }
})

beforeEach(() => {
  ;(downloadBlob as jest.Mock).mockClear()
  mockApiCall.mockReset()
  mockApiCall.mockResolvedValue({ ok: false })
})

const pinned = () => document.querySelector('.hot-pinned-bottom') as HTMLElement | null
const bodyRows = () => Array.from(document.querySelectorAll('tbody tr[data-row]')).filter((tr) => !tr.closest('.hot-pinned-bottom'))

describe('pinnedBottomRows', () => {
  it('draws the last row in the sticky block, with the column renderer, and not among the scrolling rows', () => {
    render(<Harness uiConfig={{ pinnedBottomRows: 1 }} />)
    const block = pinned()
    expect(block).not.toBeNull()
    expect(block!.style.position).toBe('sticky')
    expect(block!.style.bottom).toBe('0px')
    const tr = block!.querySelector('tr[data-row]') as HTMLElement
    expect(tr.getAttribute('data-row')).toBe('40')
    expect(tr.textContent).toContain('Suma')
    expect(tr.querySelector('[data-fmt]')?.textContent).toBe('780 zł')
    expect(bodyRows().some((r) => r.getAttribute('data-row') === '40')).toBe(false)
    expect(bodyRows().length).toBeGreaterThan(0)
  })

  it('takes the pinned rows out of the virtualised body height', () => {
    const { unmount } = render(<Harness />)
    const full = (document.querySelector('.hot-table tbody') as HTMLElement).style.height
    unmount()
    render(<Harness uiConfig={{ pinnedBottomRows: 1 }} />)
    const body = (document.querySelector('.hot-table tbody') as HTMLElement).style.height
    expect(parseFloat(body)).toBe(parseFloat(full) - parseFloat((pinned()!.querySelector('tbody') as HTMLElement).style.height))
  })

  it('changes nothing by default', () => {
    render(<Harness />)
    expect(pinned()).toBeNull()
  })

  it('exports the pinned row as the last line of the CSV, like any row of data', async () => {
    render(<Harness uiConfig={{ pinnedBottomRows: 1 }} />)
    fireEvent.click(await screen.findByRole('button', { name: /more table actions/i }))
    fireEvent.click(document.querySelector('[data-toolbar-export]') as HTMLElement)
    fireEvent.click(document.querySelector('[data-toolbar-export-format="csv"]') as HTMLElement)
    await waitFor(() => expect(downloadBlob as jest.Mock).toHaveBeenCalled())
    const blob = (downloadBlob as jest.Mock).mock.calls[0][0] as Blob
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.readAsText(blob)
    })
    const lines = text.trim().split(/\r?\n/)
    expect(lines).toHaveLength(rows.length + 1)
    expect(lines[lines.length - 1]).toContain('Suma')
  })

  it('pins nothing while rows are grouped, and the last row is not drawn twice', () => {
    render(<Harness uiConfig={{ pinnedBottomRows: 1 }} defaultGrouping={[{ id: 'g', field: 'client', direction: 'asc' }]} />)
    expect(pinned()).toBeNull()
    expect(document.querySelectorAll('tr[data-row="40"]').length).toBeLessThanOrEqual(1)
  })

  it('never pins more rows than there are', () => {
    render(<Harness uiConfig={{ pinnedBottomRows: 500 }} />)
    expect(pinned()!.querySelectorAll('tr[data-row]').length).toBe(rows.length)
  })
})
