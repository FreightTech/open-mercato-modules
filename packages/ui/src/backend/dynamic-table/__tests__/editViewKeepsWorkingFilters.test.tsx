/**
 * GEPARD-835 (GT 14.12, e-Kancelaria): a filter set with a column's funnel, then ⋯ › "Configure view…" › "Save view" on a
 * NAMED view. Opening the panel used to load the view's saved config again (handlePerspectiveSelect), so the funnel's
 * filter vanished as the panel opened and "Save view" wrote the old filters back. "Default view" › Configure never did
 * that (onConfigureBaseView). The view already on screen now opens its panel on what the person sees; another view's ⋯
 * still loads that view first.
 */
import * as React from 'react'
import { render, act, fireEvent, waitFor } from '@testing-library/react'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import DynamicTable from '../DynamicTable'
import { TableEvents } from '../types/index'
import type { ColumnDef } from '../types/index'
import type { PerspectiveConfig, PerspectiveSaveEvent } from '../types/perspective'
import { apiCall } from '@freighttech/ui/backend/utils/apiCall'

jest.mock('@freighttech/ui/backend/utils/apiCall', () => ({ apiCall: jest.fn() }))
jest.mock('@freighttech/ui/backend/FlashMessages', () => ({ flash: jest.fn() }))
const mockApiCall = apiCall as unknown as jest.Mock

const columns: ColumnDef[] = [
  { data: 'leg', title: 'Odcinek' },
  { data: 'carrier', title: 'Przewoźnik' },
]
const rows = [
  { id: '1', leg: '1', carrier: 'LO' },
  { id: '2', leg: '2', carrier: 'AF' },
]
const mine: PerspectiveConfig = { id: 'v-1', name: 'Moje', columns: { visible: ['leg', 'carrier'], hidden: [] }, filters: [], sorting: [] }
const other: PerspectiveConfig = {
  id: 'v-2',
  name: 'Inne',
  columns: { visible: ['leg', 'carrier'], hidden: [] },
  filters: [{ id: 'f-saved', field: 'leg', operator: 'is_any_of', values: ['2'] } as never],
  sorting: [],
}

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

function mount(activePerspectiveId: string) {
  const saves: PerspectiveSaveEvent[] = []
  const utils = render(
    React.createElement(
      I18nProvider as any,
      { locale: 'en', dict: {} },
      React.createElement(Grid, { savedPerspectives: [mine, other], activePerspectiveId, onSave: (e: PerspectiveSaveEvent) => saves.push(e) }),
    ),
  )
  return { ...utils, saves }
}

/** The funnel on a column's header: tick one value and apply — a filter of the working state only. */
async function funnel(container: HTMLElement, field: string, value: string) {
  const th = container.querySelector<HTMLElement>(`th[data-col="${columns.findIndex((c) => c.data === field)}"]`)
  const button = th?.querySelector<HTMLElement>('.hot-col-funnel')
  if (!button) throw new Error(`no funnel on ${field}`)
  act(() => { fireEvent.click(button) })
  const box = await waitFor(() => {
    const el = document.querySelector<HTMLInputElement>(`[data-quick-filter-value="${value}"]`)
    if (!el) throw new Error(`no value ${value}`)
    return el
  })
  act(() => { fireEvent.click(box) })
  const apply = document.querySelector<HTMLButtonElement>('[data-quick-filter-apply]')
  if (apply) act(() => { fireEvent.click(apply) })
}

/** ⋯ of the named tab (its id) › "Configure view…". */
function configure(viewId: string) {
  const menu = document.querySelector<HTMLElement>(`[data-testid="perspective-tab-menu-${viewId}"]`)
  if (!menu) throw new Error(`no view menu on ${viewId}`)
  act(() => { fireEvent.click(menu) })
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((m) => /configure view/i.test(m.textContent ?? ''))
  if (!item) throw new Error('no "Configure view…"')
  act(() => { fireEvent.click(item) })
}

function saveView() {
  const button = [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => /^\s*save view\s*$/i.test(b.textContent ?? ''))
  if (!button) throw new Error('no "Save view"')
  act(() => { fireEvent.click(button) })
}

const carrierRule = (filters: unknown) =>
  (filters as Array<{ field: string; values?: unknown[] }> | undefined)?.find((f) => f.field === 'carrier')

beforeEach(() => {
  mockApiCall.mockReset()
  mockApiCall.mockResolvedValue({ ok: true, result: { perspectives: [], rolePerspectives: [], defaultPerspectiveId: null } })
})

describe('GEPARD-835 — "Configure view…" on the named view on screen keeps the funnel\'s filter', () => {
  it('the panel saves the filter just set with the funnel', async () => {
    const { container, saves } = mount('v-1')
    await funnel(container, 'carrier', 'LO')
    configure('v-1')
    saveView()
    await waitFor(() => expect(saves.length).toBeGreaterThan(0))
    const saved = saves[saves.length - 1].perspective
    expect(saved.name).toBe('Moje')
    expect(carrierRule(saved.filters)?.values).toEqual(['LO'])
  })

  it('another view\'s ⋯ still opens that view as saved (its own filters, not the screen\'s)', async () => {
    const { container, saves } = mount('v-1')
    await funnel(container, 'carrier', 'LO')
    configure('v-2')
    saveView()
    await waitFor(() => expect(saves.length).toBeGreaterThan(0))
    const saved = saves[saves.length - 1].perspective
    expect(saved.name).toBe('Inne')
    expect(carrierRule(saved.filters)).toBeUndefined()
    expect((saved.filters as Array<{ field: string }>).map((f) => f.field)).toEqual(['leg'])
  })
})
