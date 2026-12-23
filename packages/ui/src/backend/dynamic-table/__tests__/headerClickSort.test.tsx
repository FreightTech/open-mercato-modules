/**
 * @jest-environment jsdom
 *
 * 0.14.71 — `uiConfig.headerClick: 'sort'`: a click on a column header sorts by it, as a report does.
 * Numbers start high → low, text A → Z; the second click reverses; the third clears. Shift+click still selects the
 * column, a double click no longer opens the column menu (it stays under ⋮), and the default changes nothing.
 */
import * as React from 'react'
import { render, fireEvent, act } from '@testing-library/react'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import DynamicTable from '../DynamicTable'
import { TableEvents, type ColumnDef } from '../types/index'

jest.mock('@freighttech/ui/backend/utils/apiCall', () => ({ apiCall: jest.fn().mockResolvedValue({ ok: false }) }))

const columns: ColumnDef[] = [
  { data: 'client', title: 'Client', width: 200 },
  { data: 'revenue', title: 'Revenue', width: 160, type: 'numeric' },
]
const rows = [
  { id: '1', client: 'Beta', revenue: 10 },
  { id: '2', client: 'Alfa', revenue: 30 },
]

const sorts: Array<{ columnName: string; direction: string | null }> = []

function Harness({ headerClick }: { headerClick?: 'select' | 'sort' }) {
  const tableRef = React.useRef<HTMLDivElement | null>(null)
  React.useEffect(() => {
    const el = tableRef.current
    if (!el) return
    const on = (e: Event) => sorts.push((e as CustomEvent).detail)
    el.addEventListener(TableEvents.COLUMN_SORT, on)
    return () => el.removeEventListener(TableEvents.COLUMN_SORT, on)
  }, [])
  return (
    <I18nProvider locale="en" dict={{}}>
      <DynamicTable {...({ data: rows, columns, tableRef, height: 300, tableId: 't.sort', uiConfig: headerClick ? { headerClick } : {} } as any)} />
    </I18nProvider>
  )
}

beforeAll(() => {
  const rect = { width: 1200, height: 300, top: 0, left: 0, right: 1200, bottom: 300, x: 0, y: 0, toJSON() {} }
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', { configurable: true, value: () => rect })
  for (const [prop, value] of [['clientHeight', 300], ['offsetHeight', 300], ['clientWidth', 1200], ['offsetWidth', 1200]] as const) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, get: () => value })
  }
})
beforeEach(() => {
  sorts.length = 0
  window.localStorage.clear()
})

const header = (title: string) => Array.from(document.querySelectorAll('th.hot-col-header')).find((th) => th.textContent?.startsWith(title)) as HTMLElement
const titleOf = (title: string) => header(title).querySelector('span') as HTMLElement
const press = (el: HTMLElement, init: MouseEventInit = {}) => {
  act(() => {
    fireEvent.mouseDown(el, { button: 0, ...init })
    fireEvent.mouseUp(el, { button: 0, ...init })
    fireEvent.click(el, { button: 0, ...init })
  })
}

describe("headerClick: 'sort'", () => {
  it('sorts a number column high → low, then low → high, then clears', () => {
    render(<Harness headerClick="sort" />)
    press(titleOf('Revenue'))
    press(titleOf('Revenue'))
    press(titleOf('Revenue'))
    expect(sorts.map((s) => [s.columnName, s.direction])).toEqual([['revenue', 'desc'], ['revenue', 'asc'], ['revenue', null]])
  })

  it('sorts a text column A → Z first', () => {
    render(<Harness headerClick="sort" />)
    press(titleOf('Client'))
    expect(sorts.map((s) => [s.columnName, s.direction])).toEqual([['client', 'asc']])
  })

  it('does not select the column on a plain click; Shift+click selects it and does not sort', () => {
    render(<Harness headerClick="sort" />)
    press(titleOf('Client'))
    expect(header('Client').getAttribute('data-in-col-range')).not.toBe('true')
    sorts.length = 0
    press(titleOf('Revenue'), { shiftKey: true })
    expect(sorts).toEqual([])
    expect(header('Revenue').getAttribute('data-in-col-range')).toBe('true')
  })

  it('sorts once on a real double click (click, click detail 2, dblclick)', () => {
    render(<Harness headerClick="sort" />)
    const el = titleOf('Revenue')
    act(() => {
      fireEvent.mouseDown(el, { button: 0, detail: 1 })
      fireEvent.click(el, { button: 0, detail: 1 })
      fireEvent.mouseDown(el, { button: 0, detail: 2 })
      fireEvent.click(el, { button: 0, detail: 2 })
      fireEvent.doubleClick(el, { button: 0, detail: 2 })
    })
    expect(sorts.map((s) => [s.columnName, s.direction])).toEqual([['revenue', 'desc']])
  })

  it('does not sort from the funnel, the ⋮ or the width grip', () => {
    render(<Harness headerClick="sort" />)
    for (const control of ['.hot-col-funnel', '.hot-col-kebab', '.hot-col-resize-handle']) {
      const el = header('Client').querySelector(control) as HTMLElement
      expect(el).not.toBeNull()
      press(el)
    }
    expect(sorts).toEqual([])
  })

  it('opens no column menu on a double click', () => {
    render(<Harness headerClick="sort" />)
    act(() => { fireEvent.doubleClick(titleOf('Client')) })
    expect(document.querySelector('.hot-col-menu')).toBeNull()
  })
})

describe('headerClick by default', () => {
  it('selects the column and does not sort', () => {
    render(<Harness />)
    press(titleOf('Client'))
    expect(sorts).toEqual([])
    expect(header('Client').getAttribute('data-in-col-range')).toBe('true')
  })
})
