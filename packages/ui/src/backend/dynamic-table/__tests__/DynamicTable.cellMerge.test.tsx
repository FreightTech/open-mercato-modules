/**
 * @jest-environment jsdom
 *
 * `uiConfig.cellMerge` — merged cells on the real grid (GEPARD-1129 B9: "one rate for 20DC and 40DC").
 *
 * The load-bearing assertions:
 *  • ONE CELL. A merged run is drawn once, as wide as its columns together; one step goes in, one goes out, one
 *    editor opens, and the selection takes the whole of it.
 *  • ONE VALUE, IN EVERY COLUMN. Whatever writes the cell — typing, paste, Delete, undo — writes each of its columns, so
 *    data read without knowing of merges is right. One Ctrl+Z takes it back.
 *  • NOTHING LOST IN SILENCE. Two different values pasted onto a merged cell: the left one stays, the other is counted.
 *  • WITHOUT THE OPTION nothing is merged and nothing is offered.
 */
import * as React from 'react'
import { render, fireEvent, act, screen, createEvent } from '@testing-library/react'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import DynamicTable from '../DynamicTable'
import { TableEvents } from '../types/index'
import type { CellMergeActions, CellMergeConfig, CellMergeRow, ColumnDef } from '../types/index'
import { apiCall } from '@freighttech/ui/backend/utils/apiCall'
import { flash } from '../../FlashMessages'

jest.mock('@freighttech/ui/backend/utils/apiCall', () => ({ apiCall: jest.fn() }))
jest.mock('../../FlashMessages', () => ({ flash: jest.fn() }))

const columns: ColumnDef[] = [
  { data: 'pol', title: 'POL', width: 100, type: 'text' },
  { data: 's20', title: '20DC', width: 70, type: 'text' },
  { data: 's40', title: '40DC', width: 80, type: 'text' },
  { data: 'cur', title: 'Wal.', width: 50, type: 'text' },
]
type Row = { id: string; pol: string; s20: string; s40: string; cur: string; merges?: string[][] }
const start = (): Row[] => [
  { id: 'r0', pol: 'AAA', s20: '900', s40: '900', cur: 'USD', merges: [['s20', 's40']] },
  { id: 'r1', pol: 'BBB', s20: '100', s40: '200', cur: 'EUR' },
  { id: 'r2', pol: 'CCC', s20: '', s40: '300', cur: 'PLN' },
]

let rows: Row[] = []
let actions: CellMergeActions = {}
let told = 0
const saves: string[] = []
const asked: Array<{ columns: string[]; rows: CellMergeRow[] }> = []

function Host({ off, canMerge, uiConfig, freshColumns }: { off?: boolean; canMerge?: CellMergeConfig['canMerge']; uiConfig?: object; freshColumns?: boolean }) {
  const [data, setData] = React.useState(start)
  const [, setOffered] = React.useState<CellMergeActions>({})
  rows = data
  const tableRef = React.useRef<HTMLDivElement | null>(null)
  React.useEffect(() => {
    const el = tableRef.current!
    const onSave = (e: Event) => { const d = (e as CustomEvent).detail; saves.push(`${d.id}.${d.prop}=${d.newValue}`) }
    el.addEventListener(TableEvents.CELL_EDIT_SAVE, onSave)
    return () => el.removeEventListener(TableEvents.CELL_EDIT_SAVE, onSave)
  }, [])
  const cellMerge: CellMergeConfig = {
    columnsOf: (row: Row) => row.merges,
    onMerge: (keys, merged) => {
      asked.push({ columns: keys, rows: merged })
      setData((was) => was.map((row, i) => {
        const m = merged.find((x) => x.rowIndex === i)
        return m ? { ...row, ...Object.fromEntries(keys.map((k) => [k, m.value])), merges: [keys] } : row
      }))
    },
    onUnmerge: (split) => setData((was) => was.map((row, i) => (split.some((x) => x.rowIndex === i) ? { ...row, merges: undefined } : row))),
    onActionsChange: (now) => { actions = now; told += 1; setOffered(now) },
    canMerge,
  }
  return React.createElement(I18nProvider as any, { locale: 'en', dict: {} },
    React.createElement(DynamicTable as any, {
      data, columns: freshColumns ? columns.map((c) => ({ ...c })) : columns, tableRef, height: 400, rowHeaders: false, autoEditOnTab: false,
      uiConfig: { hideToolbar: true, stretchColumns: false, ...(off ? {} : { cellMerge }), ...uiConfig },
    }))
}

beforeAll(() => {
  const rect = { width: 1200, height: 600, top: 0, left: 0, right: 1200, bottom: 600, x: 0, y: 0, toJSON() {} }
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', { configurable: true, value: () => rect })
  for (const [prop, value] of [['clientHeight', 600], ['clientWidth', 1200], ['offsetWidth', 1200], ['offsetHeight', 600]] as const) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, get: () => value })
  }
})
beforeEach(() => {
  window.localStorage.clear()
  ;(apiCall as unknown as jest.Mock).mockReset().mockResolvedValue({ ok: false })
  ;(flash as jest.Mock).mockClear()
  saves.length = 0
  asked.length = 0
  actions = {}
  told = 0
})

const cell = (row: number, col: number) => document.querySelector<HTMLElement>(`td[data-row="${row}"][data-col="${col}"]`)
const grid = () => document.querySelector<HTMLElement>('.hot-virtual-container')!
const press = (key: string, more: object = {}) => fireEvent.keyDown(grid(), { key, ...more })
const click = (row: number, col: number) => { fireEvent.mouseDown(cell(row, col)!, { button: 0 }); fireEvent.mouseUp(cell(row, col)!, { button: 0 }) }
const selected = () => [...document.querySelectorAll<HTMLElement>('td[data-in-range="true"]')].map((c) => `${c.dataset.row},${c.dataset.col}`).join(' ')
const paste = (text: string) => {
  const event = createEvent.paste(grid(), { clipboardData: { getData: () => text, types: ['text/plain'], files: [], items: [] } })
  fireEvent(grid(), event)
}

describe('a merged cell is one cell', () => {
  it('is drawn once, as wide as its columns, and says so to a screen reader', () => {
    render(<Host />)
    expect(cell(0, 2)).toBeNull()
    expect(cell(0, 1)!.style.width).toBe('150px')
    expect(cell(0, 1)!.getAttribute('aria-colspan')).toBe('2')
    expect(cell(0, 1)!.textContent).toBe('900')
    // The other rows keep their own two cells.
    expect(cell(1, 1)!.style.width).toBe('70px')
    expect(cell(1, 2)!.style.width).toBe('80px')
  })

  it('is one step for the arrows and Tab, both ways', () => {
    render(<Host />)
    click(0, 0)
    press('ArrowRight'); expect(selected()).toBe('0,1')
    press('ArrowRight'); expect(selected()).toBe('0,3')
    press('ArrowLeft'); expect(selected()).toBe('0,1')
    press('ArrowLeft'); expect(selected()).toBe('0,0')
    press('Tab'); press('Tab'); expect(selected()).toBe('0,3')
    press('Tab', { shiftKey: true }); expect(selected()).toBe('0,1')
  })

  it('does not move a person going down a column to another one', () => {
    render(<Host />)
    click(1, 2)
    press('ArrowUp'); expect(selected()).toBe('0,1')
    press('ArrowDown'); expect(selected()).toBe('1,2')
  })

  it('is taken whole by a range that touches it, as in a spreadsheet', () => {
    render(<Host />)
    click(1, 1)
    press('ArrowUp', { shiftKey: true })
    expect(selected()).toBe('0,1 1,1 1,2')
    const edges = (row: number, col: number) => ['left', 'right'].filter((side) => cell(row, col)!.getAttribute(`data-range-${side}`) === 'true').join()
    expect(edges(0, 1)).toBe('left,right')
  })
})

describe('a merged cell holds one value, in each of its columns', () => {
  it('typing writes them all, and one Ctrl+Z takes it back', () => {
    render(<Host />)
    click(0, 1)
    press('Enter')
    const input = cell(0, 1)!.querySelector<HTMLInputElement>('input, textarea')!
    fireEvent.change(input, { target: { value: '950' } })
    fireEvent.blur(input)
    expect(saves).toEqual(['r0.s20=950', 'r0.s40=950'])
    expect(cell(0, 1)!.textContent).toBe('950')
    saves.length = 0
    press('z', { ctrlKey: true })
    expect(new Set(saves)).toEqual(new Set(['r0.s20=900', 'r0.s40=900']))
    expect(cell(0, 1)!.textContent).toBe('900')
  })

  it('Delete empties them all', () => {
    render(<Host />)
    click(0, 1)
    press('Delete')
    expect(rows[0].s20 ?? '').toBe('')
    expect(rows[0].s40 ?? '').toBe('')
  })

  it('cleared together with its neighbour, both come back with ONE Ctrl+Z', () => {
    render(<Host />)
    click(0, 0)
    press('ArrowRight', { shiftKey: true })
    press('Delete')
    expect([rows[0].pol, rows[0].s20, rows[0].s40].map((v) => v ?? '')).toEqual(['', '', ''])
    press('z', { ctrlKey: true })
    expect(rows[0]).toMatchObject({ pol: 'AAA', s20: '900', s40: '900' })
  })

  it('two different values pasted onto it: the left one stays, the other is counted, not lost in silence', () => {
    render(<Host />)
    click(0, 1)
    act(() => paste('700\t800'))
    expect(saves).toEqual(['r0.s20=700', 'r0.s40=700'])
    expect((flash as jest.Mock).mock.calls.at(-1)![0]).toMatch(/skipped 1 .*merged cell/)
  })

  it('the same value for both columns pastes with nothing skipped', () => {
    render(<Host />)
    click(0, 1)
    act(() => paste('700\t700'))
    expect(saves).toEqual(['r0.s20=700', 'r0.s40=700'])
    expect((flash as jest.Mock).mock.calls.at(-1)![0]).not.toMatch(/skipped/)
  })
})

describe('merging and splitting', () => {
  const pick = (row: number) => { click(row, 1); press('ArrowRight', { shiftKey: true }) }

  it('a right-click on two neighbouring cells offers it; the first value stays and the lost one is named', () => {
    render(<Host />)
    pick(1)
    fireEvent.contextMenu(cell(1, 2)!)
    fireEvent.click(screen.getByText('Merge cells'))
    expect(asked[0].columns).toEqual(['s20', 's40'])
    expect(asked[0].rows).toMatchObject([{ rowIndex: 1, value: '100', replaced: ['200'] }])
    expect(cell(1, 2)).toBeNull()
    expect(cell(1, 1)!.textContent).toBe('100')
    expect(selected()).toBe('1,1')
  })

  it('an empty cell never wins over a filled one', () => {
    render(<Host />)
    pick(2)
    act(() => actions.merge!())
    expect(rows[2]).toMatchObject({ s20: '300', s40: '300' })
    expect(asked[0].rows[0].replaced).toEqual([])
  })

  it('a merged cell offers splitting, and both cells keep the value', () => {
    render(<Host />)
    click(0, 1)
    fireEvent.contextMenu(cell(0, 1)!)
    expect(screen.queryByText('Merge cells')).toBeNull()
    fireEvent.click(screen.getByText('Unmerge cells'))
    expect(cell(0, 1)!.textContent).toBe('900')
    expect(cell(0, 2)!.textContent).toBe('900')
  })

  it('tells the host what the selection allows, for a button of its own', () => {
    render(<Host />)
    click(1, 0)
    expect(actions).toEqual({})
    pick(1)
    expect(Object.keys(actions)).toEqual(['merge'])
    act(() => { click(0, 1) })
    expect(Object.keys(actions)).toEqual(['unmerge'])
    // Several rows at once: each is merged for itself, the one already merged left as it is.
    act(() => { click(0, 1); press('ArrowDown', { shiftKey: true }) })
    expect(Object.keys(actions).sort()).toEqual(['merge', 'unmerge'])
    act(() => actions.merge!())
    expect(asked[0].rows.map((r) => r.rowIndex)).toEqual([1])
  })

  it('tells it once per change, to a host that builds its columns while rendering and keeps the actions in its state', () => {
    // The offer sheet does both: told again on every render, it never stopped ("Maximum update depth exceeded").
    render(<Host freshColumns />)
    expect(told).toBe(0)
    act(() => pick(1))
    expect(told).toBe(1)
    act(() => actions.merge!())
    expect(cell(1, 1)!.textContent).toBe('100')
    expect(told).toBe(2)
    expect(Object.keys(actions)).toEqual(['unmerge'])
  })

  it('is not offered where the host says no', () => {
    render(<Host canMerge={(keys) => keys.every((k) => k.startsWith('s'))} />)
    click(1, 2)
    press('ArrowRight', { shiftKey: true })
    expect(actions).toEqual({})
  })
})

describe('without the option', () => {
  it('nothing is merged and nothing is offered', () => {
    render(<Host off />)
    expect(cell(0, 1)!.textContent).toBe('900')
    expect(cell(0, 2)!.textContent).toBe('900')
    expect(document.querySelector('[data-merged-to]')).toBeNull()
    click(1, 1)
    press('ArrowRight', { shiftKey: true })
    fireEvent.contextMenu(cell(1, 1)!)
    expect(screen.queryByText('Merge cells')).toBeNull()
  })
})
