import * as React from 'react'
import { render, fireEvent, act, screen } from '@testing-library/react'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import DynamicTable from '../DynamicTable'
import type { ColumnDef, ColumnGroup } from '../types/index'
import { columnGroupCells } from '../components/ColumnHeaders'
import { rowMoveTarget, dropEdgeFor } from '../hooks/useRowReorder'

/**
 * 0.14.58 — SHEET MODE (GEPARD-1129). The sea-freight offer is a sheet like Excel: grid lines, plain headers, group
 * titles over the size columns and rows moved by a ⋮⋮ handle. Four opt-in switches in `uiConfig`; a table that sets
 * none of them must render exactly as before (the first block pins that).
 */

const columns: ColumnDef[] = [
  { data: 'item', title: 'Pozycja' },
  { data: 'upTo', title: 'Do (t)', type: 'numeric', align: 'right' },
  { data: 'c20', title: '20DC', type: 'numeric', align: 'right' },
  { data: 'c40', title: '40HC', type: 'numeric', align: 'right' },
  { data: 'bl', title: 'B/L', type: 'numeric', align: 'right' },
  { data: 'note', title: 'Uwagi' },
]

const rows = [
  { id: 'a', item: 'Pozycja A', upTo: null, c20: 100, c40: 200, bl: null, note: '' },
  { id: 'b', item: 'Pozycja B', upTo: null, c20: null, c40: null, bl: 50, note: '' },
  { id: 'c', item: 'Pozycja C', upTo: 10, c20: 300, c40: null, bl: null, note: 'próg' },
]

const groups: ColumnGroup[] = [
  { label: 'waga', columns: ['upTo'] },
  { label: 'za kontener', columns: ['c20', 'c40'] },
  { label: 'za B/L', columns: ['bl'] },
]

function Harness(props: Record<string, unknown>) {
  const tableRef = React.useRef<HTMLDivElement | null>(null)
  return React.createElement(
    I18nProvider as any,
    { locale: 'en', dict: {} },
    React.createElement(DynamicTable as any, { data: rows, columns, tableRef, height: 400, ...props }),
  )
}
const harness = (props: Record<string, unknown> = {}) => React.createElement(Harness, props)

// jsdom reports every box as 0x0, so the row virtualiser would mount nothing.
const RECT = { width: 1200, height: 600, top: 0, left: 0, right: 1200, bottom: 600, x: 0, y: 0, toJSON() {} }
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', { configurable: true, value: () => RECT })
  for (const [prop, value] of [
    ['clientHeight', 600],
    ['offsetHeight', 600],
    ['clientWidth', 1200],
    ['offsetWidth', 1200],
  ] as const) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, get: () => value })
  }
})

const container = () => document.querySelector<HTMLElement>('.hot-container')!
const headerCell = (title: string) =>
  Array.from(document.querySelectorAll<HTMLElement>('th.hot-col-header')).find((th) => th.textContent?.includes(title))!
// 0.14.60: the row is picked up on its leading (checkbox) cell — no ⋮⋮ button.
const handles = () => Array.from(document.querySelectorAll<HTMLElement>('td.hot-row-header[data-row-move="true"]'))
const checkbox = (i: number) => bodyRow(i).querySelector<HTMLInputElement>('td.hot-row-header input.hot-row-select')!
const bodyRow = (i: number) => document.querySelector<HTMLElement>(`.hot-virtual-container tr[data-row="${i}"]`)!

describe('sheet mode is opt-in — a table without it renders as before', () => {
  it('no grid attribute, no group row, no handle, no leading column; the header keeps its ⋮ and funnel', () => {
    render(harness({ onFiltersChange: jest.fn() }))
    expect(container().getAttribute('data-cell-grid')).toBeNull()
    expect(document.querySelector('tr.hot-col-group-row')).toBeNull()
    expect(handles()).toHaveLength(0)
    expect(document.querySelectorAll('td.hot-row-header')).toHaveLength(0)
    expect(headerCell('Pozycja').querySelector('.hot-col-kebab')).not.toBeNull()
  })
})

describe('uiConfig.cellGrid', () => {
  it('marks the container so the grid lines and blank empties apply', () => {
    render(harness({ uiConfig: { cellGrid: true } }))
    expect(container().getAttribute('data-cell-grid')).toBe('true')
  })

  it('the stylesheet keys every sheet rule on the opt-in (blank empties only under data-cell-grid)', () => {
    // CSS does not run in jsdom; the rule that switches the v2 '—' off must stay scoped, or every table loses it.
    const css = require('fs').readFileSync(require('path').join(__dirname, '../styles/DynamicTable.v2.css'), 'utf8') as string
    const sheet = css.slice(css.indexOf('0.14.58 — SHEET MODE'))
    expect(sheet).toMatch(/\[data-cell-grid="true"\] \.hot-cell > \.cell-content:empty::after \{\s*content: none;/)
    for (const rule of sheet.split('}').map((r) => r.trim()).filter((r) => r.includes('border') && r.includes('td'))) {
      if (rule.includes('data-drop-edge') || rule.includes('data-row-moving') || rule.includes('data-row-move')) continue
      expect(rule).toContain('[data-cell-grid="true"]')
    }
  })
})

describe('uiConfig.cellGrid — row height', () => {
  const rowHeight = () => bodyRow(0).style.height
  it('a sheet has 30 px rows whatever the density; any other table keeps the density row (34 px dense)', () => {
    const { unmount } = render(harness({ uiConfig: { cellGrid: true } }))
    expect(rowHeight()).toBe('30px')
    expect(bodyRow(1).style.transform).toBe('translateY(30px)')
    unmount()
    render(harness({ uiConfig: { densityLevel: 'comfortable', cellGrid: true } }))
    expect(rowHeight()).toBe('30px')
  })

  it('without cellGrid the row follows the density', () => {
    const { unmount } = render(harness())
    expect(rowHeight()).toBe('34px')
    unmount()
    render(harness({ uiConfig: { densityLevel: 'comfortable' } }))
    expect(rowHeight()).toBe('48px')
  })
})

describe('uiConfig.bulkBarPlacement and bulk action menus', () => {
  const bar = () => screen.queryByRole('toolbar', { name: /bulk actions/i })
  const tick = (i: number) => fireEvent.click(bodyRow(i).querySelector('input.hot-row-select')!)

  it("default: the bar sits over the header row, with its leading checkbox and '1 selected'", () => {
    render(harness({ rowSelection: true, uiConfig: { bulkActions: [{ id: 'dup', label: 'Duplikuj', onClick: jest.fn() }] } }))
    tick(0)
    expect(bar()!.closest('.hot-bulk-bar-wrap')!.classList.contains('hot-bulk-bar-over-header')).toBe(true)
    expect(bar()!.querySelector('.hot-bulk-bar-checkbox')).not.toBeNull()
    expect(bar()!.textContent).toContain('1 selected')
    expect(bar()!.getAttribute('data-placement')).toBeNull()
  })

  it("'above': a band above the table, 'Selected: N', the actions, 'Deselect' at the end", () => {
    const onClick = jest.fn()
    render(harness({ rowSelection: true, uiConfig: { bulkBarPlacement: 'above', bulkActions: [{ id: 'dup', label: 'Duplikuj', onClick }] } }))
    tick(0)
    tick(2)
    const b = bar()!
    expect(b.getAttribute('data-placement')).toBe('above')
    expect(b.closest('.hot-bulk-bar-wrap')!.classList.contains('hot-bulk-bar-over-header')).toBe(false)
    // The band comes before the grid, not inside its header.
    expect(b.closest('.hot-virtual-container')).toBeNull()
    expect(b.querySelector('.hot-bulk-bar-checkbox')).toBeNull()
    expect(b.querySelector('.hot-bulk-bar-count')!.textContent).toBe('Selected: 2')
    const buttons = Array.from(b.querySelectorAll('button')).map((x) => x.textContent)
    expect(buttons).toEqual(['Duplikuj', 'Deselect'])
    fireEvent.click(screen.getByRole('button', { name: 'Duplikuj' }))
    expect(onClick).toHaveBeenCalledWith(['a', 'c'])
    fireEvent.click(screen.getByRole('button', { name: 'Deselect' }))
    expect(bodyRow(0).querySelector<HTMLInputElement>('input.hot-row-select')!.checked).toBe(false)
    expect(bodyRow(2).querySelector<HTMLInputElement>('input.hot-row-select')!.checked).toBe(false)
  })

  it('a bulk action with a menu opens its items; an item runs with the selected ids and closes the menu', () => {
    const msc = jest.fn()
    const maersk = jest.fn()
    render(
      harness({
        rowSelection: true,
        uiConfig: {
          bulkBarPlacement: 'above',
          bulkActions: [
            {
              id: 'carrier',
              label: 'Zmień armatora',
              menu: [
                { id: 'a1', label: 'Armator 1', onClick: msc },
                { id: 'a2', label: 'Armator 2', onClick: maersk, disabled: () => true },
              ],
            },
          ],
        },
      }),
    )
    tick(1)
    const trigger = screen.getByRole('button', { name: 'Zmień armatora' })
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu')
    expect(screen.queryByRole('menuitem', { name: 'Armator 1' })).toBeNull()
    fireEvent.click(trigger)
    expect(screen.getByRole('menuitem', { name: 'Armator 2' })).toBeDisabled()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Armator 1' }))
    expect(msc).toHaveBeenCalledWith(['b'])
    expect(maersk).not.toHaveBeenCalled()
    expect(screen.queryByRole('menuitem', { name: 'Armator 1' })).toBeNull()
  })

  it('a menu with no items shows its button disabled', () => {
    render(harness({ rowSelection: true, uiConfig: { bulkActions: [{ id: 'basis', label: 'Zmień przelicznik', menu: [] }] } }))
    tick(0)
    expect(screen.getByRole('button', { name: 'Zmień przelicznik' })).toBeDisabled()
  })
})

describe('uiConfig.plainHeaders', () => {
  it('shows the title only: no ⋮, funnel, sort button or column drag', () => {
    render(harness({ uiConfig: { plainHeaders: true }, onFiltersChange: jest.fn() }))
    const th = headerCell('20DC')
    expect(th.textContent).toBe('20DC')
    expect(th.querySelector('.hot-col-kebab')).toBeNull()
    expect(th.querySelector('.hot-col-funnel')).toBeNull()
    expect(th.querySelector('.hot-col-sort-btn')).toBeNull()
    expect(th.getAttribute('data-reorderable')).toBeNull()
  })

  it('also drops the classic ⇅ of a table with the built-in menu turned off', () => {
    render(harness({ uiConfig: { plainHeaders: true, disableBuiltinColumnMenu: true } }))
    expect(document.querySelector('.hot-col-sort-btn')).toBeNull()
    expect(document.querySelector('.hot-col-kebab')).toBeNull()
  })

  it('a double-click on a header opens no column menu', () => {
    const columnActions = jest.fn(() => [{ id: 'x', label: 'Akcja kolumny' }])
    render(harness({ uiConfig: { plainHeaders: true, disableBuiltinColumnMenu: true }, columnActions }))
    fireEvent.doubleClick(headerCell('Uwagi'))
    expect(columnActions).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('Akcja kolumny')
  })

  it('without it the classic header still has its ⇅', () => {
    render(harness({ uiConfig: { disableBuiltinColumnMenu: true } }))
    expect(document.querySelector('.hot-col-sort-btn')).not.toBeNull()
  })
})

describe('uiConfig.columnGroups', () => {
  it('draws a group row: one cell per run of a group, an empty cell for a column in no group', () => {
    render(harness({ uiConfig: { columnGroups: groups } }))
    const row = document.querySelector('tr.hot-col-group-row')!
    expect(row).not.toBeNull()
    const cells = Array.from(row.querySelectorAll<HTMLElement>('th.hot-col-group'))
    expect(cells.map((c) => c.textContent)).toEqual(['', 'waga', 'za kontener', 'za B/L', ''])
    expect(cells.map((c) => c.getAttribute('colspan'))).toEqual(['1', '1', '2', '1', '1'])
    // The run is as wide as its columns, so the title sits over them.
    const widthOf = (title: string) => parseFloat(headerCell(title).style.width)
    expect(parseFloat(cells[2].style.width)).toBe(widthOf('20DC') + widthOf('40HC'))
    // The group row sits above the header row, in the same sticky header.
    const thead = row.parentElement!
    expect(thead.firstElementChild).toBe(row)
  })

  it('gives the group row a leading cell when the table has the checkbox column, so the cells line up', () => {
    render(harness({ uiConfig: { columnGroups: groups }, rowSelection: true }))
    const row = document.querySelector('tr.hot-col-group-row')!
    expect(row.firstElementChild!.classList.contains('hot-row-header')).toBe(true)
  })

  it('an empty list draws no group row', () => {
    render(harness({ uiConfig: { columnGroups: [] } }))
    expect(document.querySelector('tr.hot-col-group-row')).toBeNull()
  })

  it('columnGroupCells: a pinned column and a spacer break a run; a column in two groups belongs to the first', () => {
    const cols = columns
    const order = [
      { type: 'column' as const, index: 0 },
      { type: 'column' as const, index: 1 },
      { type: 'column' as const, index: 2 },
      { type: 'spacer' as const, key: 's', width: 80 },
      { type: 'column' as const, index: 3 },
      { type: 'column' as const, index: 4 },
    ]
    const twoGroups: ColumnGroup[] = [
      { label: 'A', columns: ['upTo', 'c20', 'c40', 'bl'] },
      { label: 'B', columns: ['bl'] },
    ]
    expect(columnGroupCells(cols, twoGroups, order, () => false)).toEqual([
      { type: 'none', from: 0, to: 0 },
      { type: 'group', label: 'A', from: 1, to: 2 },
      { type: 'spacer', key: 's', width: 80 },
      { type: 'group', label: 'A', from: 3, to: 4 },
    ])
    expect(columnGroupCells(cols, twoGroups, order.slice(0, 3), (i) => i === 1)).toEqual([
      { type: 'none', from: 0, to: 0 },
      { type: 'group', label: 'A', from: 1, to: 1 },
      { type: 'group', label: 'A', from: 2, to: 2 },
    ])
  })
})

describe('uiConfig.onRowMove', () => {
  it('makes the leading cell of every row the handle, even without selection — and draws no ⋮⋮ button (owner 20.12)', () => {
    render(harness({ uiConfig: { onRowMove: jest.fn() } }))
    expect(handles()).toHaveLength(rows.length)
    // 0.14.62 (B20): no browser tooltip on the cell (it covered the row below); the label is the row number's description.
    expect(handles()[0].getAttribute('title')).toBeNull()
    expect(handles()[0].querySelector('.hot-row-number')!.getAttribute('aria-description')).toBe('Move row')
    expect(document.querySelectorAll('.hot-row-move, button.hot-row-move')).toHaveLength(0)
    expect(document.querySelectorAll('td.hot-row-header input.hot-row-select')).toHaveLength(0)
  })

  it('with selection the checkbox cell itself is the handle: the checkbox and nothing beside it', () => {
    render(harness({ uiConfig: { onRowMove: jest.fn() }, rowSelection: true }))
    const cell = bodyRow(1).querySelector('td.hot-row-header')!
    expect(cell.getAttribute('data-row-move')).toBe('true')
    expect(cell.querySelector('input.hot-row-select')).not.toBeNull()
    expect(cell.querySelectorAll('button')).toHaveLength(0)
    expect(checkbox(1).getAttribute('aria-keyshortcuts')).toBe('Alt+ArrowUp Alt+ArrowDown')
    expect(cell.getAttribute('title')).toBeNull()
    expect(checkbox(1).getAttribute('aria-description')).toBe('Move row')
  })

  it('Alt+↑ / Alt+↓ on the checkbox move the row by one, never past either end; plain arrows do not', () => {
    const onRowMove = jest.fn()
    render(harness({ uiConfig: { onRowMove }, rowSelection: true }))
    fireEvent.keyDown(checkbox(0), { key: 'ArrowDown', altKey: true })
    expect(onRowMove).toHaveBeenLastCalledWith(0, 1)
    fireEvent.keyDown(checkbox(2), { key: 'ArrowUp', altKey: true })
    expect(onRowMove).toHaveBeenLastCalledWith(2, 1)
    onRowMove.mockClear()
    fireEvent.keyDown(checkbox(0), { key: 'ArrowUp', altKey: true })
    fireEvent.keyDown(checkbox(2), { key: 'ArrowDown', altKey: true })
    fireEvent.keyDown(checkbox(1), { key: 'ArrowDown' })
    fireEvent.keyDown(checkbox(1), { key: 'Enter' })
    expect(onRowMove).not.toHaveBeenCalled()
  })

  describe('dragging from the checkbox cell', () => {
    const realElementFromPoint = document.elementFromPoint
    let under: Element | null = null
    beforeEach(() => {
      under = null
      document.elementFromPoint = (() => under) as typeof document.elementFromPoint
    })
    afterEach(() => {
      document.elementFromPoint = realElementFromPoint
    })
    // Every box is RECT (top 0, height 600): above 300 is the upper half of whatever row is under the pointer.
    // jsdom has no PointerEvent; a MouseEvent of the pointer type carries `button` and the coordinates.
    const press = (el: Element) =>
      act(() => {
        el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 10, clientY: 10 }))
      })
    const pointer = (type: string, clientY: number, clientX = 10) =>
      act(() => {
        const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY })
        window.dispatchEvent(e)
      })

    it('a press is not a drag until the pointer moves more than 4 px', () => {
      const onRowMove = jest.fn()
      render(harness({ uiConfig: { onRowMove } }))
      press(handles()[0])
      expect(container().getAttribute('data-row-dragging')).toBeNull()
      under = bodyRow(0).querySelector('td.hot-cell')
      pointer('pointermove', 13, 12) // 3.6 px
      expect(container().getAttribute('data-row-dragging')).toBeNull()
      pointer('pointerup', 13, 12)
      expect(onRowMove).not.toHaveBeenCalled()
    })

    it('reports where the row lands and shows the drop line meanwhile', () => {
      const onRowMove = jest.fn()
      render(harness({ uiConfig: { onRowMove } }))
      press(handles()[0])
      under = bodyRow(2).querySelector('td.hot-cell')
      pointer('pointermove', 400) // lower half of the last row → after it
      expect(container().getAttribute('data-row-dragging')).toBe('true')
      expect(bodyRow(0).getAttribute('data-row-moving')).toBe('true')
      expect(bodyRow(2).getAttribute('data-drop-edge')).toBe('bottom')

      pointer('pointerup', 400)
      expect(onRowMove).toHaveBeenCalledWith(0, 2)
      expect(container().getAttribute('data-row-dragging')).toBeNull()
      expect(document.querySelector('[data-drop-edge]')).toBeNull()
    })

    it('moving up lands before the row under the pointer', () => {
      const onRowMove = jest.fn()
      render(harness({ uiConfig: { onRowMove } }))
      press(handles()[2])
      under = bodyRow(0).querySelector('td.hot-cell')
      pointer('pointermove', 100)
      expect(bodyRow(0).getAttribute('data-drop-edge')).toBe('top')
      pointer('pointerup', 100)
      expect(onRowMove).toHaveBeenCalledWith(2, 0)
    })

    it('a drop where the row already is, or a cancelled drag, moves nothing', () => {
      const onRowMove = jest.fn()
      render(harness({ uiConfig: { onRowMove } }))
      press(handles()[1])
      under = bodyRow(1).querySelector('td.hot-cell')
      pointer('pointermove', 100)
      expect(document.querySelector('[data-drop-edge]')).toBeNull()
      pointer('pointerup', 100)

      press(handles()[0])
      under = bodyRow(2).querySelector('td.hot-cell')
      pointer('pointermove', 400)
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      })
      pointer('pointerup', 400)
      expect(onRowMove).not.toHaveBeenCalled()
      expect(container().getAttribute('data-row-dragging')).toBeNull()
    })

    it('the click that ends a drag on the checkbox does not tick it; a click without a drag does', () => {
      const onRowMove = jest.fn()
      const onSelectionChange = jest.fn()
      render(harness({ uiConfig: { onRowMove }, rowSelection: true, onSelectionChange }))
      press(checkbox(0))
      under = bodyRow(2).querySelector('td.hot-cell')
      pointer('pointermove', 400)
      pointer('pointerup', 400)
      expect(onRowMove).toHaveBeenCalledWith(0, 2)
      act(() => { fireEvent.click(checkbox(0)) })
      expect(checkbox(0).checked).toBe(false)

      // The swallow is one click, gone by the next task: a plain press + click ticks the checkbox.
      return new Promise<void>((resolve) => setTimeout(() => {
        press(checkbox(1))
        pointer('pointerup', 10)
        act(() => { fireEvent.click(checkbox(1)) })
        expect(checkbox(1).checked).toBe(true)
        resolve()
      }, 5))
    })
  })

  it('offers no handle while rows are grouped', () => {
    render(harness({ uiConfig: { onRowMove: jest.fn() }, defaultGrouping: [{ id: 'g', field: 'note', direction: 'asc' }] }))
    expect(handles()).toHaveLength(0)
  })

  it('rowMoveTarget / dropEdgeFor: slots are between rows, the index is after the row is lifted out', () => {
    expect(rowMoveTarget(0, 0)).toBeNull()
    expect(rowMoveTarget(0, 1)).toBeNull()
    expect(rowMoveTarget(0, 2)).toBe(1)
    expect(rowMoveTarget(0, 3)).toBe(2)
    expect(rowMoveTarget(2, 0)).toBe(0)
    expect(dropEdgeFor({ from: 0, slot: 2 }, 2, 3)).toBe('top')
    expect(dropEdgeFor({ from: 0, slot: 3 }, 2, 3)).toBe('bottom')
    expect(dropEdgeFor({ from: 0, slot: 1 }, 1, 3)).toBeUndefined()
    expect(dropEdgeFor(null, 0, 3)).toBeUndefined()
  })
})

describe('uiConfig.rowActionsOnHover (0.14.60)', () => {
  const rowActions = () => [{ id: 'dup', label: 'Duplikuj', onClick: jest.fn() }]
  it('marks the container and keeps the kebab in a narrow trailing column', () => {
    render(harness({ rowActions, actionsColumnWidth: 24, uiConfig: { rowActionsOnHover: true } }))
    expect(container().getAttribute('data-row-actions-hover')).toBe('true')
    const cell = bodyRow(0).querySelector<HTMLElement>('td.hot-actions-cell')!
    expect(cell.style.width).toBe('24px')
    expect(cell.querySelector('button.hot-row-actions-btn')).not.toBeNull()
  })
  it('without it the kebab shows as before', () => {
    render(harness({ rowActions }))
    expect(container().getAttribute('data-row-actions-hover')).toBeNull()
  })
  it('the stylesheet hides the kebab until its row is hovered or it has the keyboard', () => {
    const fs = require('fs') as typeof import('fs')
    const path = require('path') as typeof import('path')
    const css = fs.readFileSync(path.join(__dirname, '../styles/DynamicTable.v2.css'), 'utf8')
    expect(css).toMatch(/\[data-row-actions-hover="true"\] \.hot-row-actions-btn \{[^}]*opacity: 0;/)
    expect(css).toMatch(/\[data-row-actions-hover="true"\] tr:hover \.hot-row-actions-btn,/)
  })
})
