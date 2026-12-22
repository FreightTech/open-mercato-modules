/**
 * #6434 (test on 22.12): "Widok domyślny" remembered a header funnel filter although the funnel says
 * "Tymczasowy — nie zapisuje się w widoku". Steps: Default view → funnel on a column → tick a value → Apply → sort
 * by a header → "Clear all filters" → F5: the filter was back.
 *
 * Mechanism: a person who has no `__base__` row yet gets one on their first silent write of the default view (a sort
 * from the header, a hidden, moved or pinned column, the list/grid switch). That row was built from the live grid,
 * the funnel's temporary `quick:…` rule included, and F5 applied it again. Clearing the filters is not a write, so
 * it stayed.
 *
 * Now: the minted row carries no `quick:…` rule, and the funnel's filter stays on screen after the write — for a host
 * that keeps the default tab's id null and for one that moves the active id onto the saved row (useDynamicTablePage).
 */
import * as React from 'react'
import { render, act, fireEvent, waitFor } from '@testing-library/react'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import DynamicTable from '../DynamicTable'
import { TableEvents } from '../types/index'
import type { ColumnDef, FilterRow } from '../types/index'
import type { PerspectiveConfig, PerspectiveSaveEvent } from '../types/perspective'
import { BASE_VIEW_PERSPECTIVE_NAME } from '../types/perspective'
import { isQuickFilterRow, withoutQuickFilters, quickFilterId } from '../components/ColumnHeaders'

jest.mock('@freighttech/ui/backend/utils/apiCall', () => ({ apiCall: jest.fn() }))
jest.mock('@freighttech/ui/backend/FlashMessages', () => ({ flash: jest.fn() }))

const columns: ColumnDef[] = [
  { data: 'office', title: 'Office' },
  { data: 'client', title: 'Client' },
  { data: 'amount', title: 'Amount' },
]
const rows = [
  { id: '1', office: 'NORTH', client: 'Acme', amount: 10 },
  { id: '2', office: 'SOUTH', client: 'Globex', amount: 20 },
  { id: '3', office: 'NORTH', client: 'Initech', amount: 30 },
]

type Log = { saves: PerspectiveConfig[]; filters: FilterRow[] | null }

/**
 * A host that keeps views the way the real ones do. On a save it hands the row back with the server's id: either
 * leaving the default tab's id null (split-view's useSavedViews) or moving the active id onto it first and delivering
 * the row on the refetch after (useDynamicTablePage).
 */
function mount(opts: { movesId: boolean; saved?: PerspectiveConfig[]; active?: string | null }) {
  const log: Log = { saves: [], filters: null }
  let deliver: () => void = () => {}
  function Host() {
    const tableRef = React.useRef<HTMLDivElement | null>(null)
    const [saved, setSaved] = React.useState<PerspectiveConfig[]>(opts.saved ?? [])
    const [active, setActive] = React.useState<string | null>(opts.active ?? null)
    React.useEffect(() => {
      const el = tableRef.current
      if (!el) return
      const onSave = (e: Event) => {
        const { perspective } = (e as CustomEvent<PerspectiveSaveEvent>).detail
        log.saves.push(perspective)
        const row = { ...perspective, id: 'srv-base' }
        if (opts.movesId) setActive('srv-base')
        deliver = () => setSaved([row])
      }
      const onFilter = (e: Event) => {
        log.filters = (e as CustomEvent<{ filters: FilterRow[] }>).detail.filters
      }
      el.addEventListener(TableEvents.PERSPECTIVE_SAVE, onSave)
      el.addEventListener(TableEvents.FILTER_CHANGE, onFilter)
      return () => {
        el.removeEventListener(TableEvents.PERSPECTIVE_SAVE, onSave)
        el.removeEventListener(TableEvents.FILTER_CHANGE, onFilter)
      }
    }, [])
    return React.createElement(DynamicTable as any, {
      data: rows,
      columns,
      tableRef,
      height: 400,
      tableId: 'host.table',
      savedPerspectives: saved,
      activePerspectiveId: active,
      uiConfig: {
        viewModes: [
          { mode: 'table', label: 'List', icon: null },
          { mode: 'grid', label: 'Grid', icon: null },
        ],
      },
    })
  }
  const utils = render(React.createElement(I18nProvider as any, { locale: 'en', dict: {} }, React.createElement(Host)))
  return { ...utils, log, deliver: () => act(() => { deliver() }) }
}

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
  if (!apply) throw new Error('no apply button')
  act(() => { fireEvent.click(apply) })
}

function menu(container: HTMLElement, field: string, label: RegExp) {
  if (label.source === 'view-switch') {
    const grid = document.querySelector<HTMLElement>('[data-view-mode="grid"]')
    if (!grid) throw new Error('no view switch')
    act(() => { fireEvent.click(grid) })
    return
  }
  const th = container.querySelector<HTMLElement>(`th.hot-col-header[data-col="${columns.findIndex((c) => c.data === field)}"]`)
  const kebab = th?.querySelector<HTMLElement>('.hot-col-kebab')
  if (!kebab) throw new Error(`no column menu on ${field}`)
  act(() => { kebab.click() })
  const item = [...document.querySelectorAll<HTMLElement>('.hot-col-menu-item')].find((b) => label.test(b.textContent ?? ''))
  if (!item) throw new Error(`no ${label} in the column menu`)
  act(() => { item.click() })
}

/** The columns whose funnel shows a filter, or null before the headers are drawn. */
function filteredHeaders(container: HTMLElement): string[] | null {
  const funnels = [...container.querySelectorAll<HTMLElement>('th.hot-col-header .hot-col-funnel')]
  if (funnels.length === 0) return null
  return funnels
    .filter((f) => f.hasAttribute('data-filtered'))
    .map((f) => columns[Number(f.closest('th')?.getAttribute('data-col'))]?.data)
}

const quick = (filters: FilterRow[] | null) => (filters ?? []).filter(isQuickFilterRow).map((f) => f.field)

const writes: Array<[string, RegExp]> = [
  ['a sort from the header menu', /^sort/i],
  ['a hidden column', /hide field/i],
  ['a pinned column', /freeze column/i],
  ['the list / grid switch', /view-switch/],
]

describe.each([
  ['a host that keeps the default id null', false],
  ['a host that moves the active id onto the saved row (useDynamicTablePage)', true],
])('%s', (_name, movesId) => {
  it.each(writes)('%s writes the default view without the funnel filter, and the filter stays on screen', async (_w, label) => {
    const { container, log, deliver } = mount({ movesId })
    await funnel(container, 'office', 'NORTH')
    expect(quick(log.filters)).toEqual(['office'])

    menu(container, 'client', label)

    expect(log.saves).toHaveLength(1)
    const row = log.saves[0]
    expect(row.isBaseView).toBe(true)
    expect(row.name).toBe(BASE_VIEW_PERSPECTIVE_NAME)
    expect(row.filters).toEqual([])

    // The host hands the row back (the refetch): the person's filter is still on, nothing re-applied over it.
    deliver()
    expect(quick(log.filters)).toEqual(['office'])
    expect(filteredHeaders(container)).toEqual(['office'])
    expect(log.saves).toHaveLength(1)
  })
})

it('F5 on the row such a write left: the funnel filter does not come back', async () => {
  const first = mount({ movesId: true })
  await funnel(first.container, 'office', 'NORTH')
  menu(first.container, 'client', /^sort/i)
  const row = { ...first.log.saves[0], id: 'srv-base' }
  first.unmount()

  // The grid's first FILTER_CHANGE fires before a host's listener attaches, so read the screen: the funnel.
  const again = mount({ movesId: true, saved: [row], active: 'srv-base' })
  await waitFor(() => expect(filteredHeaders(again.container)).not.toBeNull())
  expect(filteredHeaders(again.container)).toEqual([])
})

it('a base row that already exists keeps its own filters on a later write (unchanged)', async () => {
  const savedFilter = { id: 'f-1', field: 'amount', operator: 'is_any_of', values: ['20'] } as unknown as FilterRow
  const base: PerspectiveConfig = {
    id: 'srv-base',
    name: BASE_VIEW_PERSPECTIVE_NAME,
    isBaseView: true,
    columns: { visible: ['office', 'client', 'amount'], hidden: [] },
    filters: [savedFilter],
    sorting: [],
  }
  const { container, log } = mount({ movesId: true, saved: [base], active: 'srv-base' })
  await funnel(container, 'office', 'NORTH')
  menu(container, 'client', /hide field/i)
  expect(log.saves).toHaveLength(1)
  expect(log.saves[0].filters).toEqual([savedFilter])
})

describe('withoutQuickFilters', () => {
  const saved = { id: 'f-1', field: 'amount', operator: 'gt', values: ['5'] } as unknown as FilterRow
  const fromFunnel = { id: quickFilterId('office'), field: 'office', operator: 'is_any_of', values: ['NORTH'] } as unknown as FilterRow

  it('keeps every rule but the funnel\'s', () => {
    expect(withoutQuickFilters([saved, fromFunnel])).toEqual([saved])
  })

  it('returns the same array when there is nothing to drop', () => {
    const list = [saved]
    expect(withoutQuickFilters(list)).toBe(list)
  })

  it('knows a funnel rule by its id only', () => {
    expect(isQuickFilterRow(fromFunnel)).toBe(true)
    expect(isQuickFilterRow(saved)).toBe(false)
    expect(isQuickFilterRow({ id: undefined as unknown as string })).toBe(false)
  })
})
