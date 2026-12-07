/**
 * GEPARD-492 / #4999 (build 32 check, 07.12): a column added to a table after a person's saved view was written showed
 * on a view SWITCH but not on a fresh page load — Płatności' "Rachunek z faktury", RFS' "Miejsce odprawy", "Status RFS",
 * "Zaawizowano"…
 *
 * The host fits its views: `useDynamicTablePage` turns the stored rows into configs against the columns it has, and the
 * module (split-view `fitViews` → `withDefinitionColumns`) puts a column a seeded view has never seen in after its
 * nearest neighbour. That fitted config can arrive AFTER the grid applied the view: the columns grow, the hook rebuilds
 * the configs, the host fits them — for the SAME view id. The grid applied each view once per id and then kept its own
 * copy, so the column the host added never reached the screen; a switch re-read the config and showed it; a reload hid
 * it again.
 *
 * The rule the grid follows now: when the host's config of the active view gains visible columns, those columns are
 * shown, where the host puts them. Nothing else changes — no column is removed or re-hidden, a column the person hid
 * stays hidden, and nothing is written back to the stored view. The grid does not decide on its own to add a column to
 * a named view (resolvePerspectiveState's rule stands): it only takes what the host's config says.
 */
import * as React from 'react'
import { render, act } from '@testing-library/react'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import DynamicTable from '../DynamicTable'
import { TableEvents } from '../types/index'
import type { ColumnDef } from '../types/index'
import type { PerspectiveConfig, PerspectiveSaveEvent } from '../types/perspective'

jest.mock('@freighttech/ui/backend/utils/apiCall', () => ({
  apiCall: jest.fn().mockResolvedValue({ ok: false }),
}))

const col = (data: string, title: string): ColumnDef => ({ data, title, width: 120 })
const REF = col('ref', 'Ref')
const CLIENT = col('client', 'Client')
const NEWCOL = col('account', 'Account')
const EXTRA = col('extra', 'Extra')
const rows = [{ id: '1', ref: 'R1', client: 'Acme', account: 'PL61', extra: 'x' }]

/** A named view as the host builds it: `visible` / `hidden` over the columns it knows. */
function view(visible: string[], hidden: string[], over: Partial<PerspectiveConfig> = {}): PerspectiveConfig {
  return { id: 'v-pln', name: 'PLN', columns: { visible, hidden }, filters: [], sorting: [], grouping: [], ...over }
}

beforeAll(() => {
  const rect = { width: 1200, height: 600, top: 0, left: 0, right: 1200, bottom: 600, x: 0, y: 0, toJSON() {} }
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', { configurable: true, value: () => rect })
  for (const [prop, value] of [['clientHeight', 600], ['offsetHeight', 600], ['clientWidth', 1200], ['offsetWidth', 1200]] as const) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, get: () => value })
  }
})

type Props = { columns: ColumnDef[]; views: PerspectiveConfig[]; active?: string }

function setup(initial: Props) {
  const saves: PerspectiveSaveEvent[] = []
  function Harness(props: Props) {
    const tableRef = React.useRef<HTMLDivElement | null>(null)
    React.useEffect(() => {
      const el = tableRef.current
      if (!el) return
      const onSave = (e: Event) => saves.push((e as CustomEvent<PerspectiveSaveEvent>).detail)
      el.addEventListener(TableEvents.PERSPECTIVE_SAVE, onSave)
      return () => el.removeEventListener(TableEvents.PERSPECTIVE_SAVE, onSave)
    }, [])
    return React.createElement(
      I18nProvider as any,
      { locale: 'en', dict: {} },
      React.createElement(DynamicTable as any, {
        data: rows,
        columns: props.columns,
        tableRef,
        height: 400,
        colHeaders: true,
        tableId: 'acc.payables',
        savedPerspectives: props.views,
        activePerspectiveId: props.active ?? 'v-pln',
      }),
    )
  }
  const utils = render(React.createElement(Harness, initial))
  const headers = () => [...utils.container.querySelectorAll<HTMLElement>('.hot-headers-sticky th.hot-col-header')]
    .map((th) => th.textContent?.trim() ?? '')
    .filter(Boolean)
  const update = (next: Props) => {
    act(() => { utils.rerender(React.createElement(Harness, next)) })
  }
  /** "Hide field" from the column's own menu — the person's in-session edit. */
  const hide = (title: string) => {
    const th = [...utils.container.querySelectorAll<HTMLElement>('.hot-headers-sticky th.hot-col-header')].find((h) => h.textContent?.trim() === title)
    if (!th) throw new Error(`no header ${title}`)
    act(() => { th.querySelector<HTMLElement>('.hot-col-kebab')!.click() })
    const item = [...document.querySelectorAll<HTMLElement>('.hot-col-menu-item')].find((b) => /hide field/i.test(b.textContent ?? ''))
    if (!item) throw new Error('no hide action')
    act(() => { item.click() })
  }
  return { ...utils, headers, update, saves, hide }
}

describe('the host fits the active view after the grid applied it (#4999)', () => {
  it('a column the host adds to the active view shows, where the host puts it', () => {
    const cols = [REF, CLIENT, NEWCOL]
    const g = setup({ columns: cols, views: [view(['ref', 'client'], ['account'])] })
    expect(g.headers()).toEqual(['Ref', 'Client'])
    // The host's fitted config for the SAME view id: "Account" after "Ref", as the module's definition has it.
    g.update({ columns: cols, views: [view(['ref', 'account', 'client'], [])] })
    expect(g.headers()).toEqual(['Ref', 'Account', 'Client'])
  })

  it('the 492 race: the column arrives first (placed by the stale view), the fitted view a render later', () => {
    const g = setup({ columns: [REF, CLIENT], views: [view(['ref', 'client'], [])] })
    expect(g.headers()).toEqual(['Ref', 'Client'])
    // The column appears while the view is still the unfitted one: a named view keeps its columns, so it is not shown…
    g.update({ columns: [REF, CLIENT, NEWCOL], views: [view(['ref', 'client'], ['account'])] })
    expect(g.headers()).toEqual(['Ref', 'Client'])
    // …and the host's fitted config arrives: now it is.
    g.update({ columns: [REF, CLIENT, NEWCOL], views: [view(['ref', 'account', 'client'], [])] })
    expect(g.headers()).toEqual(['Ref', 'Account', 'Client'])
  })

  it('a column the view hides stays hidden; nothing the host did not add appears', () => {
    const cols = [REF, CLIENT, NEWCOL, EXTRA]
    const g = setup({ columns: cols, views: [view(['ref', 'client'], ['account', 'extra'])] })
    g.update({ columns: cols, views: [view(['ref', 'account', 'client'], ['extra'])] })
    expect(g.headers()).toEqual(['Ref', 'Account', 'Client'])
  })

  it('a named view the host leaves as it is keeps its columns (no column added uninvited)', () => {
    const cols = [REF, CLIENT, NEWCOL]
    const g = setup({ columns: cols, views: [view(['ref', 'client'], ['account'])] })
    // A refetch: a new array, the same config.
    g.update({ columns: cols, views: [view(['ref', 'client'], ['account'])] })
    expect(g.headers()).toEqual(['Ref', 'Client'])
  })

  it('the person\'s own order on screen stays; only the added column is placed', () => {
    const cols = [REF, CLIENT, NEWCOL, EXTRA]
    const g = setup({ columns: cols, views: [view(['ref', 'client', 'extra'], ['account'])] })
    g.update({ columns: cols, views: [view(['ref', 'account', 'client', 'extra'], [])] })
    expect(g.headers()).toEqual(['Ref', 'Account', 'Client', 'Extra'])
  })

  it('nothing is written back to the stored view', () => {
    const cols = [REF, CLIENT, NEWCOL]
    const g = setup({ columns: cols, views: [view(['ref', 'client'], ['account'])] })
    g.update({ columns: cols, views: [view(['ref', 'account', 'client'], [])] })
    expect(g.saves).toEqual([])
  })

  // w5:pA's edge cases (CHECK of #4999): "added" is measured against the host's PREVIOUS config for the id, never
  // against what is on screen — so the person's in-session edits survive the host's refetches.
  it('a column the person removed in-session is not put back by a refetch of the same fitted view', () => {
    const cols = [REF, CLIENT, NEWCOL]
    const g = setup({ columns: cols, views: [view(['ref', 'client'], ['account'])] })
    g.update({ columns: cols, views: [view(['ref', 'account', 'client'], [])] })
    expect(g.headers()).toEqual(['Ref', 'Account', 'Client'])
    g.hide('Account')
    expect(g.headers()).toEqual(['Ref', 'Client'])
    // The host refetches: a new array and a new object, the same fitted columns.
    g.update({ columns: cols, views: [view(['ref', 'account', 'client'], [])] })
    expect(g.headers()).toEqual(['Ref', 'Client'])
  })

  it('the fitted config of a view the person has left does not touch the view they are on', () => {
    const cols = [REF, CLIENT, NEWCOL]
    const all = (visible: string[], hidden: string[]) => view(visible, hidden, { id: 'v-all', name: 'Wszystkie' })
    const g = setup({ columns: cols, views: [view(['ref', 'client'], ['account']), all(['client'], ['ref', 'account'])], active: 'v-pln' })
    // The person moves to "Wszystkie"…
    g.update({ columns: cols, views: [view(['ref', 'client'], ['account']), all(['client'], ['ref', 'account'])], active: 'v-all' })
    expect(g.headers()).toEqual(['Client'])
    // …and the fitted config of "PLN" arrives only now.
    g.update({ columns: cols, views: [view(['ref', 'account', 'client'], []), all(['client'], ['ref', 'account'])], active: 'v-all' })
    expect(g.headers()).toEqual(['Client'])
  })

  it('the host\'s definitions never arrive: the view stays as stored, nothing waits', () => {
    const cols = [REF, CLIENT, NEWCOL]
    const g = setup({ columns: cols, views: [view(['ref', 'client'], ['account'])] })
    expect(g.headers()).toEqual(['Ref', 'Client'])
    expect(g.saves).toEqual([])
  })
})
