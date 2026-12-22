/**
 * GEPARD-1176: a view remembers which groups are folded. Folding lived in the grid's memory only, so a table grouped by
 * kind opened with every group unfolded on each visit, in every saved view.
 */
import * as React from 'react'
import { render, act, fireEvent, waitFor } from '@testing-library/react'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import DynamicTable from '../DynamicTable'
import { TableEvents } from '../types/index'
import { apiCall } from '@freighttech/ui/backend/utils/apiCall'
import { __resetOwnBaseViewCache } from '../hooks/useOwnBaseView'
import type { ColumnDef } from '../types/index'
import type { PerspectiveConfig, PerspectiveSaveEvent } from '../types/perspective'
import { GROUP_FOLD_MAX_KEYS, isGroupFolded, parseGroupFold, toggleGroupFold } from '../types/grouping'
import { apiToDynamicTable, dynamicTableToApi } from '../utils/perspectiveTransforms'

jest.mock('@freighttech/ui/backend/utils/apiCall', () => ({ apiCall: jest.fn() }))
jest.mock('@freighttech/ui/backend/FlashMessages', () => ({ flash: jest.fn() }))

const columns: ColumnDef[] = [
  { data: 'kind', title: 'Kind' },
  { data: 'name', title: 'Name' },
]
const all = ['kind', 'name']
const rows = [
  { id: '1', kind: 'Invoice', name: 'a.pdf' },
  { id: '2', kind: 'Invoice', name: 'b.pdf' },
  { id: '3', kind: 'Photo', name: 'c.jpg' },
]
const byKind = [{ id: 'g', field: 'kind', direction: 'asc' as const }]
const view = (id: string, over: Partial<PerspectiveConfig> = {}): PerspectiveConfig => ({
  id, name: id, columns: { visible: all, hidden: [] }, filters: [], sorting: [], grouping: byKind, ...over,
})
/** Through the wire and back, as a reload does. */
const reloaded = (v: PerspectiveConfig): PerspectiveConfig =>
  apiToDynamicTable({ id: v.id, name: v.isBaseView ? '__base__' : v.name, tableId: 't', settings: JSON.parse(JSON.stringify(dynamicTableToApi(v))), isDefault: false, createdAt: '2026-01-01T00:00:00Z' } as never, all)

function mount(opts: { saved?: PerspectiveConfig[]; active?: string | null; data?: typeof rows; controlled?: boolean; ui?: Record<string, unknown> } = {}) {
  const saves: PerspectiveSaveEvent[] = []
  const api: { activate: (id: string | null) => void; setData: (d: typeof rows) => void } = { activate: () => {}, setData: () => {} }
  function Host() {
    const tableRef = React.useRef<HTMLDivElement | null>(null)
    const [saved, setSaved] = React.useState(opts.saved ?? [])
    const [active, setActive] = React.useState<string | null>(opts.active ?? null)
    const [data, setData] = React.useState(opts.data ?? rows)
    api.activate = setActive
    api.setData = setData
    React.useEffect(() => {
      const el = tableRef.current
      if (!el) return
      const onSave = (e: Event) => {
        const detail = (e as CustomEvent<PerspectiveSaveEvent>).detail
        saves.push(detail)
        const row = reloaded({ ...detail.perspective, id: detail.perspective.isBaseView ? 'srv-base' : detail.perspective.id })
        setSaved((list) => [...list.filter((v) => v.id !== row.id), row])
      }
      el.addEventListener(TableEvents.PERSPECTIVE_SAVE, onSave)
      return () => el.removeEventListener(TableEvents.PERSPECTIVE_SAVE, onSave)
    }, [])
    return React.createElement(DynamicTable as any, {
      data, columns, tableRef, height: 400, tableId: 'host.table', defaultGrouping: byKind,
      ...(opts.controlled === false ? {} : { savedPerspectives: saved, activePerspectiveId: active }),
      uiConfig: { rememberGroupFold: true, ...opts.ui },
    })
  }
  const utils = render(React.createElement(I18nProvider as any, { locale: 'en', dict: {} }, React.createElement(Host)))
  return { ...utils, saves, api }
}

// jsdom has no layout; the grid draws only the rows it has room for.
beforeAll(() => {
  const rect = { width: 1200, height: 600, top: 0, left: 0, right: 1200, bottom: 600, x: 0, y: 0, toJSON() {} }
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', { configurable: true, value: () => rect })
  for (const [prop, value] of [['clientHeight', 600], ['offsetHeight', 600], ['clientWidth', 1200], ['offsetWidth', 1200]] as const) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, get: () => value })
  }
})

const header = (c: HTMLElement, kind: string) => c.querySelector<HTMLElement>(`[data-group-key="kind:${kind}"]`)
const folded = (c: HTMLElement, kind: string) => header(c, kind)?.querySelector('.lucide-chevron-right') != null
const fold = async (c: HTMLElement, kind: string) => {
  const cell = await waitFor(() => {
    const el = header(c, kind)?.querySelector<HTMLElement>('.hot-group-header-label-cell')
    if (!el) throw new Error(`no group ${kind}`)
    return el
  })
  act(() => { fireEvent.click(cell) })
}

describe('folded groups are part of the view', () => {
  it('a named view: folding saves it silently, with nothing else of the view changed, and a reload opens it folded', async () => {
    const mine = view('mine', { sorting: [{ id: 'name', field: 'name', direction: 'desc' }], frozenColumns: ['name'] })
    const { container, saves } = mount({ saved: [mine], active: 'mine' })
    await fold(container, 'Invoice')
    expect(saves).toHaveLength(1)
    expect(saves[0].silent).toBe(true)
    expect(saves[0].perspective).toEqual({ ...mine, groupFold: { all: false, keys: ['kind:Invoice'] } })
    expect(folded(container, 'Invoice')).toBe(true)
    expect(folded(container, 'Photo')).toBe(false)

    const again = mount({ saved: [reloaded(saves[0].perspective)], active: 'mine' })
    await waitFor(() => expect(header(again.container, 'Invoice')).not.toBeNull())
    expect(folded(again.container, 'Invoice')).toBe(true)
    expect(folded(again.container, 'Photo')).toBe(false)
  })

  it('the default view: the first fold writes the person’s base row, the next one goes into the same row', async () => {
    const { container, saves } = mount()
    await fold(container, 'Photo')
    expect(saves[0].perspective).toMatchObject({ isBaseView: true, grouping: byKind, groupFold: { all: false, keys: ['kind:Photo'] } })
    await fold(container, 'Invoice')
    expect(saves[1].perspective).toMatchObject({ id: 'srv-base', groupFold: { all: false, keys: ['kind:Photo', 'kind:Invoice'] } })
    expect(folded(container, 'Photo') && folded(container, 'Invoice')).toBe(true)
  })

  it('switching views applies each view’s own folding', async () => {
    const { container, api } = mount({ saved: [view('a', { groupFold: { all: true, keys: [] } }), view('b')], active: 'a' })
    await waitFor(() => expect(header(container, 'Photo')).not.toBeNull())
    expect(folded(container, 'Invoice') && folded(container, 'Photo')).toBe(true)
    act(() => api.activate('b'))
    expect(folded(container, 'Invoice') || folded(container, 'Photo')).toBe(false)
  })

  it('"all folded" holds for a group that appears later; the ones opened stay open', async () => {
    const { container, api, saves } = mount({ saved: [view('a', { groupFold: { all: true, keys: [] } })], active: 'a' })
    await fold(container, 'Photo')
    expect(saves[0].perspective.groupFold).toEqual({ all: true, keys: ['kind:Photo'] })
    act(() => api.setData([...rows, { id: '4', kind: 'Bill', name: 'd.pdf' }]))
    await waitFor(() => expect(header(container, 'Bill')).not.toBeNull())
    expect(folded(container, 'Bill')).toBe(true)
    expect(folded(container, 'Photo')).toBe(false)
  })

  it('a table whose groups start folded by design saves nothing when one is opened', async () => {
    const { container, saves } = mount({ ui: { groupsStartCollapsed: true } })
    await waitFor(() => expect(folded(container, 'Invoice')).toBe(true))
    await fold(container, 'Invoice')
    expect(folded(container, 'Invoice')).toBe(false)
    expect(saves).toHaveLength(0)
  })
})

describe('a table whose page keeps no views (an offer’s price lines, a drawer)', () => {
  const call = apiCall as unknown as jest.Mock
  const writes = () => call.mock.calls.filter(([url, init]) => String(url).startsWith('/api/perspectives/') && init?.method && init.method !== 'GET')
  const answer = (perspectives: unknown[]) => {
    __resetOwnBaseViewCache()
    call.mockReset()
    call.mockResolvedValue({ ok: true, status: 200, result: { perspectives, rolePerspectives: [], roles: [] } })
  }

  it('folds on screen, writes nothing, and the next one opens with every group open', async () => {
    answer([])
    const first = mount({ controlled: false, ui: { rememberGroupFold: undefined } })
    await waitFor(() => expect(call).toHaveBeenCalled())
    await fold(first.container, 'Invoice')
    expect(folded(first.container, 'Invoice')).toBe(true)
    await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    expect(folded(first.container, 'Invoice')).toBe(true)
    expect(writes()).toHaveLength(0)
    first.unmount()
    const next = mount({ controlled: false, ui: { rememberGroupFold: undefined } })
    await waitFor(() => expect(header(next.container, 'Invoice')).not.toBeNull())
    expect(folded(next.container, 'Invoice')).toBe(false)
  })

  it('a fold already stored in the person’s own layout is not applied', async () => {
    const stored = reloaded(view('own', { isBaseView: true, columns: { visible: ['name', 'kind'], hidden: [] }, groupFold: { all: true, keys: [] } }))
    answer([{ id: 'own', name: '__base__', tableId: 'host.table', settings: JSON.parse(JSON.stringify(dynamicTableToApi(stored))), isDefault: false, createdAt: '2026-01-01T00:00:00Z' }])
    const { container } = mount({ controlled: false, ui: { rememberGroupFold: undefined } })
    await waitFor(() => expect([...container.querySelectorAll('th.hot-col-header')].map((h) => h.textContent?.trim()).filter(Boolean)[0]).toBe('Name'))
    expect(folded(container, 'Invoice') || folded(container, 'Photo')).toBe(false)
  })
})

describe('a table with views that did not ask to remember the folding (a folder’s Finanse)', () => {
  const off = { rememberGroupFold: undefined }

  it('folds on screen and saves nothing', async () => {
    const { container, saves } = mount({ saved: [view('a')], active: 'a', ui: off })
    await fold(container, 'Invoice')
    expect(folded(container, 'Invoice')).toBe(true)
    expect(saves).toHaveLength(0)
  })

  it('a folding stored in a view is not applied, on opening or on switching to it', async () => {
    const all = { groupFold: { all: true, keys: [] } }
    const { container, api } = mount({ saved: [view('a', all), view('b', all)], active: 'a', ui: off })
    await waitFor(() => expect(header(container, 'Invoice')).not.toBeNull())
    expect(folded(container, 'Invoice') || folded(container, 'Photo')).toBe(false)
    act(() => api.activate('b'))
    expect(folded(container, 'Invoice') || folded(container, 'Photo')).toBe(false)
  })

  it('"Save view" does not take the folding on screen', async () => {
    const { container, saves } = mount({ saved: [view('a')], active: 'a', ui: off })
    await fold(container, 'Invoice')
    await configureAndSave('a')
    expect(saves).toHaveLength(1)
    expect(saves[0].perspective.groupFold).toBeUndefined()
  })
})

/** ⋯ of the named tab › "Configure view…" › "Save view". */
const configureAndSave = async (viewId: string) => {
  act(() => { fireEvent.click(document.querySelector<HTMLElement>(`[data-testid="perspective-tab-menu-${viewId}"]`)!) })
  act(() => { fireEvent.click([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((m) => /configure view/i.test(m.textContent ?? ''))!) })
  const save = await waitFor(() => {
    const b = [...document.querySelectorAll<HTMLButtonElement>('button')].find((x) => /^\s*save view\s*$/i.test(x.textContent ?? ''))
    if (!b) throw new Error('no "Save view"')
    return b
  })
  act(() => { fireEvent.click(save) })
}

describe('"Configure view…" › "Save view" keeps what the panel does not show', () => {
  const pinned = view('a', { frozenColumns: ['name'], groupFold: { all: false, keys: ['kind:Photo'] } })

  it('the folded groups and the pinned columns of the view on screen', async () => {
    const { saves } = mount({ saved: [pinned, view('b')], active: 'a' })
    await configureAndSave('a')
    await waitFor(() => expect(saves).toHaveLength(1))
    expect(saves[0].perspective).toMatchObject({ id: 'a', frozenColumns: ['name'], groupFold: { all: false, keys: ['kind:Photo'] } })
  })

  it('on a table whose groups start folded, an opened group is not saved here either', async () => {
    const { container, saves } = mount({ saved: [view('a')], active: 'a', ui: { groupsStartCollapsed: true } })
    await fold(container, 'Photo')
    await configureAndSave('a')
    await waitFor(() => expect(saves).toHaveLength(1))
    expect(saves[0].perspective).not.toHaveProperty('groupFold')
  })

  it('another view gets its own, not those on screen', async () => {
    const { saves } = mount({ saved: [pinned, view('b')], active: 'a' })
    await configureAndSave('b')
    await waitFor(() => expect(saves).toHaveLength(1))
    expect(saves[0].perspective.id).toBe('b')
    expect(saves[0].perspective.frozenColumns).toEqual([])
    expect(saves[0].perspective.groupFold).toBeUndefined()
  })
})

describe('the stored fold', () => {
  it('goes inside filters (a top-level key is stripped by the settings schema)', () => {
    const settings = dynamicTableToApi(view('a', { groupFold: { all: true, keys: ['kind:Photo'] } })) as Record<string, any>
    expect(settings.groupFold).toBeUndefined()
    expect(settings.filters._groupFold).toEqual({ all: true, keys: ['kind:Photo'] })
    expect((dynamicTableToApi(view('a')) as Record<string, any>).filters).not.toHaveProperty('_groupFold')
  })

  it('anything malformed is dropped, never thrown on', () => {
    for (const raw of [undefined, null, 'all', [], ['kind:x'], {}, { all: 'yes', keys: [] }]) expect(parseGroupFold(raw)).toBeUndefined()
    expect(parseGroupFold({ all: false, keys: ['a', 1, '', null] })).toEqual({ all: false, keys: ['a'] })
  })

  it('keeps the latest groups only', () => {
    let f = { all: false, keys: [] as string[] }
    for (let i = 0; i <= GROUP_FOLD_MAX_KEYS; i += 1) f = toggleGroupFold(f, `k${i}`)
    expect(f.keys).toHaveLength(GROUP_FOLD_MAX_KEYS)
    expect(isGroupFolded(f, 'k0')).toBe(false)
    expect(isGroupFolded(f, `k${GROUP_FOLD_MAX_KEYS}`)).toBe(true)
  })
})
