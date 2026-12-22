/**
 * #6434 (test on 22.12): on a list with a header funnel filter, the first sort of "Default view" sent the same list
 * request twice and showed the old rows meanwhile; the second copy differed only in the order of the filter's keys.
 *
 * The first sort mints the person's `__base__` row. Postgres hands it back as jsonb, keys reordered, and the grid used
 * to apply that row over itself once the host moved the active id onto it. That re-sent the filter and made a new
 * request key. Now the grid keeps its live state for the row it has just written (see `baseViewNoQuickFilter`), so one
 * sort is one request.
 */
import * as React from 'react'
import { render, act, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import { apiCall } from '../../utils/apiCall'
import DynamicTable from '../DynamicTable'
import { useDynamicTablePage } from '../hooks/useDynamicTablePage'
import type { ColumnDef } from '../types/index'

jest.mock('../../utils/apiCall', () => ({ apiCall: jest.fn() }))
jest.mock('../../FlashMessages', () => ({ flash: jest.fn() }))

const columns: ColumnDef[] = [
  { data: 'office', title: 'Office' },
  { data: 'client', title: 'Client' },
]

/** Postgres jsonb: object keys come back ordered by length, then by bytes. */
const jsonb = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(jsonb)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v as object)
            .sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0))
            .map((k) => [k, jsonb((v as Record<string, unknown>)[k])]),
        )
      : v

const existingBase = {
  id: 'srv-base',
  name: '__base__',
  createdAt: '2026-01-01T00:00:00.000Z',
  settings: jsonb({
    columnOrder: ['office', 'client'],
    columnVisibility: { office: true, client: true },
    sorting: [],
    filters: { v: 2, rows: [], _baseView: true },
  }),
}

let stored: unknown[] = []
function setupApi() {
  ;(apiCall as jest.Mock).mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
    if (url.startsWith('/api/perspectives')) {
      if (init?.method === 'POST') {
        const body = JSON.parse(init.body ?? '{}')
        stored = [{ id: 'srv-base', name: body.name, createdAt: '2026-01-01T00:00:00.000Z', settings: jsonb(body.settings) }]
        return { ok: true, result: { perspective: { id: 'srv-base' } } }
      }
      return { ok: true, result: { perspectives: stored, defaultPerspectiveId: null } }
    }
    return {
      ok: true,
      result: { items: [{ id: '1', office: 'NORTH', client: 'Acme' }, { id: '2', office: 'SOUTH', client: 'Globex' }], total: 2, totalPages: 1 },
    }
  })
}

const listCalls = () =>
  (apiCall as jest.Mock).mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith('/api/things?'))

function Page() {
  const table = useDynamicTablePage<Record<string, unknown>>({
    source: '/api/things',
    columns,
    tableName: 'Things',
    perspectives: 'things',
    idColumn: 'id',
    cellEdit: false,
  })
  return React.createElement(DynamicTable as any, { ...table.props, height: 400 })
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(I18nProvider as any, { locale: 'en', dict: {} }, React.createElement(Page)),
    ),
  )
}

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 300)) })

async function funnel(container: HTMLElement, field: string, value: string) {
  const button = container.querySelector<HTMLElement>(`th[data-col="${columns.findIndex((c) => c.data === field)}"] .hot-col-funnel`)
  if (!button) throw new Error(`no funnel on ${field}`)
  act(() => { button.click() })
  const box = await waitFor(() => {
    const el = document.querySelector<HTMLInputElement>(`[data-quick-filter-value="${value}"]`)
    if (!el) throw new Error(`no value ${value}`)
    return el
  })
  act(() => { box.click() })
  const apply = document.querySelector<HTMLButtonElement>('[data-quick-filter-apply]')
  if (!apply) throw new Error('no apply button')
  act(() => { apply.click() })
}

function sortDescending(container: HTMLElement, field: string) {
  const kebab = container.querySelector<HTMLElement>(`th.hot-col-header[data-col="${columns.findIndex((c) => c.data === field)}"] .hot-col-kebab`)
  if (!kebab) throw new Error(`no column menu on ${field}`)
  act(() => { kebab.click() })
  const item = [...document.querySelectorAll<HTMLElement>('.hot-col-menu-item')].filter((b) => /^sort/i.test(b.textContent ?? ''))[1]
  if (!item) throw new Error('no "Sort descending" in the column menu')
  act(() => { item.click() })
}

beforeEach(() => {
  ;(apiCall as jest.Mock).mockReset()
  window.sessionStorage.clear()
  window.localStorage.clear()
})

it.each([
  ['the first sort (no default-view row yet)', []],
  ['a later sort (the row exists)', [existingBase]],
])('%s with a funnel filter on sends one list request', async (_name, start) => {
  stored = start as unknown[]
  setupApi()
  const { container } = mount()
  await waitFor(() => expect(listCalls().length).toBeGreaterThan(0))
  await settle()
  await funnel(container, 'office', 'NORTH')
  await settle()
  const before = listCalls().length

  sortDescending(container, 'client')
  await settle()

  const after = listCalls().slice(before)
  expect(after).toHaveLength(1)
  expect(after[0]).toContain('sortField=client&sortDir=desc')
  expect(decodeURIComponent(after[0])).toContain('"field":"office"')
})
