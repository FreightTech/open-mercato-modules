/**
 * GEPARD-1144 (22.12): a condition added in ⋯ › "Configure view…" and left without its value ("Opóźnienie" with
 * nothing picked) filters nothing — the server drops it — yet the toolbar showed it as a running filter ("Remove
 * filter: …" chip, "Clear all filters (1)") and "Save view" wrote it into the view. Such a condition is not an active
 * filter: no chip, no count, not saved; the drawer marks it "Fill in a value" in red instead.
 */
import * as React from 'react'
import { render, act, fireEvent, waitFor } from '@testing-library/react'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import DynamicTable from '../DynamicTable'
import ActiveFilterChips from '../components/ActiveFilterChips'
import { TableEvents } from '../types/index'
import type { ColumnDef, FilterRow } from '../types/index'
import type { PerspectiveConfig, PerspectiveSaveEvent } from '../types/perspective'
import { applyFilters, isFilterRuleActive } from '../types/filters'
import { apiCall } from '@freighttech/ui/backend/utils/apiCall'

jest.mock('@freighttech/ui/backend/utils/apiCall', () => ({ apiCall: jest.fn() }))
jest.mock('@freighttech/ui/backend/FlashMessages', () => ({ flash: jest.fn() }))
const mockApiCall = apiCall as unknown as jest.Mock

const columns: ColumnDef[] = [
  { data: 'leg', title: 'Odcinek' },
  { data: 'delay', title: 'Opóźnienie' },
]
const rows = [
  { id: '1', leg: '1', delay: 'on_track' },
  { id: '2', leg: '2', delay: 'late' },
]
const emptyDelay: FilterRow = { id: 'f-empty', field: 'delay', operator: 'is_any_of', values: [] }
const filledLeg: FilterRow = { id: 'f-leg', field: 'leg', operator: 'is_any_of', values: ['2'] }

const view = (filters: FilterRow[]): PerspectiveConfig => ({
  id: 'v-1',
  name: 'Moje',
  columns: { visible: ['leg', 'delay'], hidden: [] },
  filters,
  sorting: [],
})

function Grid(props: Record<string, unknown>) {
  const tableRef = React.useRef<HTMLDivElement | null>(null)
  const onSave = props.onSave as (e: PerspectiveSaveEvent) => void
  React.useEffect(() => {
    const el = tableRef.current
    if (!el) return
    const l = (e: Event) => onSave((e as CustomEvent).detail as PerspectiveSaveEvent)
    el.addEventListener(TableEvents.PERSPECTIVE_SAVE, l)
    return () => el.removeEventListener(TableEvents.PERSPECTIVE_SAVE, l)
  }, [onSave])
  return React.createElement(DynamicTable as any, { data: rows, columns, tableRef, height: 400, tableId: 'host.table', ...props })
}

function mount(saved: PerspectiveConfig) {
  const saves: PerspectiveSaveEvent[] = []
  const utils = render(
    React.createElement(
      I18nProvider as any,
      { locale: 'en', dict: {} },
      React.createElement(Grid, { savedPerspectives: [saved], activePerspectiveId: saved.id, onSave: (e: PerspectiveSaveEvent) => saves.push(e) }),
    ),
  )
  return { ...utils, saves }
}

function configure(viewId: string) {
  const menu = document.querySelector<HTMLElement>(`[data-testid="perspective-tab-menu-${viewId}"]`)
  if (!menu) throw new Error(`no view menu on ${viewId}`)
  act(() => { fireEvent.click(menu) })
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((m) => /configure view/i.test(m.textContent ?? ''))
  if (!item) throw new Error('no "Configure view…"')
  act(() => { fireEvent.click(item) })
}

function clickButton(label: RegExp) {
  const button = [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => label.test((b.textContent ?? '').trim()))
  if (!button) throw new Error(`no button ${label}`)
  act(() => { fireEvent.click(button) })
}

const chips = () => [...document.querySelectorAll<HTMLElement>('[data-filter-chip]')].map((c) => c.getAttribute('data-filter-chip'))
const clearAll = () => document.querySelector<HTMLElement>('[data-clear-all-filters]')

beforeEach(() => {
  mockApiCall.mockReset()
  mockApiCall.mockResolvedValue({ ok: true, result: { perspectives: [], rolePerspectives: [], defaultPerspectiveId: null } })
})

describe('GEPARD-1144 — a filter condition without its value is not an active filter', () => {
  it('a condition added in "Configure view…" and left empty gets no chip and no count; the drawer says "Fill in a value"', async () => {
    const { saves } = mount(view([]))
    configure('v-1')
    clickButton(/^add condition$/i)

    // The drawer has the new row, marked in red.
    const missing = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-filter-missing]')
      if (!el) throw new Error('no "Fill in a value" on the empty condition')
      return el
    })
    expect(missing.textContent).toBe('Fill in a value')
    expect(missing.className).toContain('hot-config-filter-missing')

    // The toolbar shows no running filter for it.
    expect(chips()).toEqual([])
    expect(clearAll()).toBeNull()

    // "Save view" does not write it into the view as a filter.
    clickButton(/^save view$/i)
    await waitFor(() => expect(saves.length).toBeGreaterThan(0))
    expect(saves[saves.length - 1].perspective.filters).toEqual([])
  })

  it('a view restored with an empty condition next to a filled one: one chip, "(1)", and the save keeps only the filled one', async () => {
    const { saves } = mount(view([emptyDelay, filledLeg]))
    await waitFor(() => expect(chips()).toEqual(['leg']))
    expect(clearAll()?.textContent).toMatch(/\(1\)/)
    // The view's tab hint counts the same way (a view saved with an empty condition before 0.14.65).
    const tab = [...document.querySelectorAll<HTMLElement>('[title]')].find((el) => el.textContent?.trim().startsWith('Moje'))
    expect(tab?.getAttribute('title')).toBe('1 filters')

    configure('v-1')
    // The filled rule shows no hint; the empty one does.
    expect([...document.querySelectorAll('[data-filter-missing]')].map((e) => e.getAttribute('data-filter-missing'))).toEqual(['f-empty'])
    clickButton(/^save view$/i)
    await waitFor(() => expect(saves.length).toBeGreaterThan(0))
    expect(saves[saves.length - 1].perspective.filters).toEqual([filledLeg])
  })

  it('the chip strip alone ignores a rule without a value', () => {
    const { container } = render(
      React.createElement(
        I18nProvider as any,
        { locale: 'en', dict: {} },
        React.createElement(ActiveFilterChips, { filters: [emptyDelay], columns, onRemove: () => {} }),
      ),
    )
    expect(container.querySelector('[data-filter-chip]')).toBeNull()
  })

  it('isFilterRuleActive: value-less operators are active, value operators need a value, relative needs its count', () => {
    expect(isFilterRuleActive({ operator: 'is_any_of', values: [] })).toBe(false)
    expect(isFilterRuleActive({ operator: 'contains', values: [''] })).toBe(false)
    expect(isFilterRuleActive({ operator: 'contains', values: ['  '] })).toBe(false)
    expect(isFilterRuleActive({ operator: 'equals', values: [null] })).toBe(false)
    expect(isFilterRuleActive({ operator: 'is_between', values: ['', ''] })).toBe(false)
    expect(isFilterRuleActive({ operator: 'is_in_next', values: ['', 'days'] })).toBe(false)
    expect(isFilterRuleActive({ operator: 'is_any_of', values: ['late'] })).toBe(true)
    expect(isFilterRuleActive({ operator: 'is_between', values: ['', '2026-12-31'] })).toBe(true)
    expect(isFilterRuleActive({ operator: 'is_in_next', values: ['7', 'days'] })).toBe(true)
    expect(isFilterRuleActive({ operator: 'is_empty', values: [] })).toBe(true)
    expect(isFilterRuleActive({ operator: 'is_today', values: [] })).toBe(true)
  })

  it('local rows: an empty "any of" no longer hides every row', () => {
    expect(applyFilters(rows, [{ field: 'delay', operator: 'is_any_of', values: [] }], columns)).toHaveLength(2)
    expect(applyFilters(rows, [{ field: 'delay', operator: 'is_any_of', values: ['late'] }], columns)).toHaveLength(1)
  })
})
