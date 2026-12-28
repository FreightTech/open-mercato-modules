/**
 * 0.14.73 — a report's number column filters "between … and …", greater / less than; a text column "contains" and
 * "is empty" — from the header funnel (`ColumnDef.quickFilter: 'conditions'`). Before, a number column offered only a
 * list of single amounts, and the funnel opened on "greater than 100000" showed 100000 as a ticked value.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as React from 'react'
import { render, fireEvent, act, cleanup } from '@testing-library/react'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import ColumnHeaders from '../components/ColumnHeaders'
import ActiveFilterChips from '../components/ActiveFilterChips'
import ConfigureViewFilters from '../components/ConfigureViewFilters'
import { parseTypedNumber } from '../components/ColumnFilterPopover'
import { getOperatorsForColumn } from '../types/filters'
import { CellStoreContext } from '../hooks/index'
import { createCellStore } from '../store/index'
import type { ColumnDef, FilterRow } from '../types/index'

const columns: ColumnDef[] = [
  { data: 'net', title: 'Net', type: 'numeric', quickFilter: 'conditions' },
  { data: 'client', title: 'Client', quickFilter: 'conditions' },
  { data: 'plain', title: 'Plain', type: 'numeric' },
  { data: 'etd', title: 'ETD', type: 'date', quickFilter: 'conditions' },
  { data: 'status', title: 'Status', source: ['open', 'done'], quickFilter: 'conditions' },
]

function open(field: string, filters: FilterRow[] = [], values: string[] = ['10', '20']) {
  const onFiltersChange = jest.fn()
  const store = createCellStore([], columns)
  render(
    React.createElement(
      I18nProvider as any,
      { locale: 'en', dict: {} },
      React.createElement(
        CellStoreContext.Provider as any,
        { value: store },
        React.createElement(ColumnHeaders as any, {
          columns, rowHeaders: false, leftOffsets: [], rightOffsets: [], totalWidth: 800,
          sortState: { columnIndex: null, direction: null }, actionsColumnWidth: 80, modernLayout: true,
          onSort: () => {}, onResizeStart: () => {}, onDoubleClick: () => {}, onMouseDown: () => {}, onMouseMove: () => {},
          filters, onFiltersChange, loadFilterSuggestions: async () => values,
        }),
      ),
    ),
  )
  const index = columns.findIndex((c) => c.data === field)
  fireEvent.click(document.querySelector(`th[data-col="${index}"] .hot-col-funnel`)!)
  return onFiltersChange
}
const kind = () => document.querySelector('.hot-quick-filter')!.getAttribute('data-quick-filter-kind')
const input = (name: string) => document.querySelector(`[data-quick-filter-range="${name}"] input`) as HTMLInputElement
const apply = () => document.querySelector('[data-quick-filter-apply]') as HTMLButtonElement
const type = (name: string, value: string) => fireEvent.change(input(name), { target: { value } })
const pick = (label: string) => {
  fireEvent.click(document.querySelector('[data-quick-filter-operator]')!)
  const option = Array.from(document.querySelectorAll('[role="option"]')).find((o) => o.textContent?.trim() === label)
  if (!option) throw new Error(`no option ${label}`)
  fireEvent.mouseDown(option)
  fireEvent.click(option)
}
const settle = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 300)) }) }
afterEach(cleanup)

describe('a number column', () => {
  it('opens on "between" and commits two plain numbers, as people type them', () => {
    const changed = open('net')
    expect(kind()).toBe('conditions')
    type('from', '1 004,35')
    type('to', '2000')
    fireEvent.click(apply())
    expect(changed).toHaveBeenCalledWith([{ id: 'quick:net', field: 'net', operator: 'is_between', values: ['1004.35', '2000'] }])
  })

  it('one end alone is a filter, and keeps its place', () => {
    const changed = open('net')
    type('to', '-50')
    fireEvent.click(apply())
    expect(changed.mock.calls[0][0][0]).toMatchObject({ operator: 'is_between', values: ['', '-50'] })
  })

  it('a text that is no number is refused, not sent', () => {
    const changed = open('net')
    type('from', '12abc')
    expect(apply().disabled).toBe(true)
    expect(document.querySelector('[data-quick-filter-invalid]')).not.toBeNull()
    fireEvent.keyDown(input('from'), { key: 'Enter' })
    expect(changed).not.toHaveBeenCalled()
  })

  it('opened on "greater than 100000" it shows that rule, and Apply keeps it', () => {
    const changed = open('net', [{ id: 'a', field: 'net', operator: 'greater_than', values: ['100000'] }])
    expect(input('single').value).toBe('100000')
    fireEvent.click(apply())
    expect(changed.mock.calls[0][0]).toEqual([{ id: 'quick:net', field: 'net', operator: 'greater_than', values: ['100000'] }])
  })

  it('"is empty" takes no value', () => {
    const changed = open('net')
    pick('is empty')
    expect(document.querySelectorAll('[data-quick-filter-range]')).toHaveLength(0)
    fireEvent.click(apply())
    expect(changed.mock.calls[0][0]).toEqual([{ id: 'quick:net', field: 'net', operator: 'is_empty', values: [] }])
  })
})

describe('a text column', () => {
  it('opens on the tick list, with the condition above it', async () => {
    const changed = open('client', [], ['Alfa', 'Beta'])
    await settle()
    fireEvent.click(document.querySelector('[data-quick-filter-value="Beta"]')!)
    fireEvent.click(apply())
    expect(changed.mock.calls[0][0]).toEqual([{ id: 'quick:client', field: 'client', operator: 'is_any_of', values: ['Beta'] }])
  })

  it('"is not any of" keeps its operator', async () => {
    const changed = open('client', [], ['Alfa', 'Beta'])
    pick('is not any of')
    await settle()
    fireEvent.click(document.querySelector('[data-quick-filter-value="Alfa"]')!)
    fireEvent.click(apply())
    expect(changed.mock.calls[0][0][0]).toMatchObject({ operator: 'is_not_any_of', values: ['Alfa'] })
  })

  it('"contains" takes a text', () => {
    const changed = open('client')
    pick('contains')
    type('single', ' trans ')
    fireEvent.click(apply())
    expect(changed.mock.calls[0][0][0]).toMatchObject({ operator: 'contains', values: ['trans'] })
  })
})

describe('the other columns', () => {
  it.each([['plain', 'values'], ['etd', 'date'], ['status', 'values']])('%s keeps its editor (%s)', (field, expected) => {
    open(field)
    expect(kind()).toBe(expected)
  })

  it('a tick list opened on another kind of rule ticks nothing, and Apply leaves that rule alone', async () => {
    const changed = open('plain', [{ id: 'a', field: 'plain', operator: 'greater_than', values: ['100000'] }])
    await settle()
    expect(document.querySelector('[data-quick-filter-value="100000"]')).toBeNull()
    fireEvent.click(apply())
    expect(changed).not.toHaveBeenCalled()
  })

  it('"between" is offered on a number column only when it opted in', () => {
    expect(getOperatorsForColumn(columns[0]).map((o) => o.value)).toContain('is_between')
    expect(getOperatorsForColumn(columns[2]).map((o) => o.value)).not.toContain('is_between')
    expect(getOperatorsForColumn(columns[1]).map((o) => o.value)).not.toContain('is_between')
  })
})

describe('the chip says the condition', () => {
  const chip = (operator: string, values: string[], locale = 'en') => {
    const { container } = render(
      React.createElement(I18nProvider as any, { locale, dict: {} },
        React.createElement(ActiveFilterChips, { filters: [{ id: 'x', field: 'net', operator, values }], columns, onRemove: () => {} })),
    )
    const text = container.querySelector('.hot-filter-chip-value')?.textContent
    cleanup()
    return text
  }
  it.each([
    ['greater_than', ['100000'], '> 100,000'],
    ['less_than', ['5'], '< 5'],
    ['is_between', ['1', '9'], '1 – 9'],
    ['is_between', ['', '9'], '≤ 9'],
    ['is_between', ['1', ''], '≥ 1'],
    ['contains', ['abc'], 'contains abc'],
    ['is_not_any_of', ['a', 'b'], 'is not any of a, b'],
    ['is_in_last', ['7', 'days'], 'last 7 days'],
    ['is_any_of', ['a', 'b'], 'a, b'],
  ])('%s %j → %s', (operator, values, expected) => {
    expect(chip(operator, values)).toBe(expected)
  })
  it('an amount reads as the column prints it, in the language of the app', () => {
    expect(chip('is_between', ['1000.5', '50000'], 'pl')?.replace(/[  ]/g, ' ')).toBe('1 000,5 – 50 000')
  })
})

it('"Configure view": between two numbers has two number fields, each writing its own end', () => {
  const onFiltersChange = jest.fn()
  const { container } = render(
    React.createElement(I18nProvider as any, { locale: 'en', dict: {} },
      React.createElement(ConfigureViewFilters, { columns, filters: [{ id: 'x', field: 'net', operator: 'is_between', values: ['1', '9'] }], onFiltersChange })),
  )
  const fields = Array.from(container.querySelectorAll('input.hot-config-filter-input')) as HTMLInputElement[]
  expect(fields.map((f) => [f.type, f.value])).toEqual([['number', '1'], ['number', '9']])
  fireEvent.change(fields[1]!, { target: { value: '12' } })
  expect(onFiltersChange.mock.calls.at(-1)[0][0].values).toEqual(['1', '12'])
  cleanup()
})

it('the condition above a list of values keeps its height — the list scrolls, not the condition', () => {
  open('client')
  expect(document.querySelector('.hot-quick-filter-chooser [data-quick-filter-operator]')).toBeTruthy()
  const css = readFileSync(join(__dirname, '../styles/DynamicTable.css'), 'utf8')
  expect(css).toMatch(/\.hot-quick-filter-chooser \{\s*flex: 0 0 auto;/)
  cleanup()
})

it('a typed number', () => {
  expect(['1500', '1 500,50', '1500.5', '\u221220', ',5', '1\u00a0004,35'].map(parseTypedNumber)).toEqual([1500, 1500.5, 1500.5, -20, 0.5, 1004.35])
  expect(['', 'abc', '1,2,3', '1.2.3', '-'].map(parseTypedNumber)).toEqual([null, null, null, null, null])
})
