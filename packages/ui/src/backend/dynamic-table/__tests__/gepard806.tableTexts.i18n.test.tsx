/**
 * @jest-environment jsdom
 */
/**
 * GEPARD-806 (found recording the GT "Możliwości tabel" video, Polish screen): the column menu of a date column read
 * "Sortuj Old → New", a yes/no column "False → True"; saving a view said "Perspective saved"; the comment marker's
 * preview said "just now"; and a first comment on a cell showed twice right after sending — once with its author's
 * name, once as "You" — until the dialog was reopened.
 */
import * as React from 'react'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import { apiCall } from '../../utils/apiCall'
import { flash } from '../../FlashMessages'
import { useDynamicTablePage } from '../hooks/useDynamicTablePage'
import { TableEvents } from '../types/index'
import type { ColumnDef } from '../types/index'
import { getSortDirectionLabels } from '../types/perspective'
import { formatTimeAgo } from '../components/CellCommentHoverPopup'
import CellCommentDialog from '../components/CellCommentDialog'
import ColumnHeaderMenu from '../components/ColumnHeaderMenu'

jest.mock('../../utils/apiCall', () => ({ apiCall: jest.fn() }))
jest.mock('../../FlashMessages', () => ({ flash: jest.fn() }))

const Provider = I18nProvider as unknown as React.FC<{ locale: string; dict: Record<string, string>; children: React.ReactNode }>
const PL: Record<string, string> = {
  'dynamicTable.sort.oldToNew': 'Najstarsze → najnowsze',
  'dynamicTable.sort.newToOld': 'Najnowsze → najstarsze',
  'dynamicTable.sort.falseToTrue': 'Nie → Tak',
  'dynamicTable.sort.trueToFalse': 'Tak → Nie',
  'dynamicTable.columnMenu.sort': 'Sortuj {direction}',
  'dynamicTable.perspectives.flash.saved': 'Widok zapisany',
  'dynamicTable.perspectives.flash.defaultSaved': 'Widok domyślny zapisany',
  'annotations.dialog.justNow': 'przed chwilą',
  'annotations.dialog.minutesAgo': '{count} min',
  'annotations.dialog.hoursAgo': '{count} godz.',
  'annotations.dialog.you': 'Ty',
}
const plT = (key: string, fallback: string, params?: Record<string, string | number>) =>
  (PL[key] ?? fallback).replace(/\{(\w+)\}/g, (_m, k: string) => String(params?.[k] ?? ''))

beforeEach(() => {
  ;(apiCall as jest.Mock).mockReset()
  ;(flash as jest.Mock).mockReset()
})

describe('GEPARD-806 — the table speaks the screen language', () => {
  it('a date column sorts "Najstarsze → najnowsze", a yes/no column "Nie → Tak"; A → Z and 1 → 9 stay; no translator, no change', () => {
    expect(getSortDirectionLabels('date', plT)).toEqual({ asc: 'Najstarsze → najnowsze', desc: 'Najnowsze → najstarsze' })
    expect(getSortDirectionLabels('boolean', plT)).toEqual({ asc: 'Nie → Tak', desc: 'Tak → Nie' })
    expect(getSortDirectionLabels('numeric', plT)).toEqual({ asc: '1 → 9', desc: '9 → 1' })
    expect(getSortDirectionLabels('text', plT)).toEqual({ asc: 'A → Z', desc: 'Z → A' })
    expect(getSortDirectionLabels('date')).toEqual({ asc: 'Old → New', desc: 'New → Old' })
  })

  it('the column menu of a date column offers „Sortuj Najstarsze → najnowsze” / „Sortuj Najnowsze → najstarsze”', () => {
    render(
      <Provider locale="pl" dict={PL}>
        <ColumnHeaderMenu
          column={{ data: 'eta', title: 'ETA', type: 'date' } as ColumnDef}
          colIndex={0}
          anchorRect={{ top: 0, left: 0, bottom: 10, right: 10, width: 10, height: 10, x: 0, y: 0, toJSON: () => ({}) } as DOMRect}
          isFrozen={false}
          onSortAsc={jest.fn()}
          onSortDesc={jest.fn()}
          onClose={jest.fn()}
        />
      </Provider>,
    )
    expect(screen.getByText('Sortuj Najstarsze → najnowsze')).toBeTruthy()
    expect(screen.getByText('Sortuj Najnowsze → najstarsze')).toBeTruthy()
    expect(screen.queryByText(/Old → New/)).toBeNull()
  })

  it("the comment marker's preview: „przed chwilą”, „5 min”, „3 godz.” — the dialog's words", () => {
    const ago = (ms: number) => new Date(Date.now() - ms).toISOString()
    expect(formatTimeAgo(ago(10_000), plT)).toBe('przed chwilą')
    expect(formatTimeAgo(ago(5 * 60_000), plT)).toBe('5 min')
    expect(formatTimeAgo(ago(3 * 3_600_000), plT)).toBe('3 godz.')
    expect(formatTimeAgo(undefined, plT)).toBe('')
  })

  it('saving a view says „Widok zapisany” (the default view: „Widok domyślny zapisany”)', async () => {
    ;(apiCall as jest.Mock).mockImplementation(async (url: string) =>
      url.startsWith('/api/perspectives')
        ? { ok: true, result: { tableId: 'things', perspectives: [], defaultPerspectiveId: null, rolePerspectives: [], roles: [], perspective: { id: 'saved-id' } } }
        : { ok: true, result: { items: [], total: 0, totalPages: 1 } },
    )
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <Provider locale="pl" dict={PL}>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </Provider>
    )
    const columns: ColumnDef[] = [{ data: 'ref', title: 'Ref' }]
    const rendered = renderHook(() => useDynamicTablePage({ source: '/api/things', columns, tableName: 'Things', perspectives: 'things' }), { wrapper })
    await waitFor(() => expect(rendered.result.current.props.savedPerspectives).toBeDefined())
    const ref = rendered.result.current.props.tableRef as React.MutableRefObject<HTMLElement | null>
    const el = document.createElement('div')
    document.body.appendChild(el)
    ref.current = el
    await act(async () => {
      rendered.rerender()
      await Promise.resolve()
    })
    const save = async (perspective: Record<string, unknown>) =>
      act(async () => {
        ref.current!.dispatchEvent(new CustomEvent(TableEvents.PERSPECTIVE_SAVE, { detail: { perspective }, bubbles: true }))
        await new Promise((r) => setTimeout(r, 0))
      })
    await save({ id: 'perspective-1-new', name: 'Moje', columns: { visible: ['ref'], hidden: [] }, filters: [], sorting: [] })
    await save({ id: 'perspective-2-new', name: '__base__', isBaseView: true, columns: { visible: ['ref'], hidden: [] }, filters: [], sorting: [] })
    const texts = (flash as jest.Mock).mock.calls.filter((c) => c[1] === 'success').map((c) => c[0])
    expect(texts).toEqual(['Widok zapisany', 'Widok domyślny zapisany'])
  })

  it('a first comment on a cell shows once right after sending — its author „Ty” — even if the thread is read meanwhile', async () => {
    const mine = { id: 'c-1', userId: 'u-1', userName: 'Karolina Próbna', content: 'Sprawdzić ETA', createdAt: new Date().toISOString(), audience: 'internal' }
    const reads: string[] = []
    ;(apiCall as jest.Mock).mockImplementation(async (url: string, init?: { method?: string }) => {
      if (url === '/api/annotations/annotations' && init?.method === 'POST') return { ok: true, result: { id: 'a-1' } }
      if (url.startsWith('/api/annotations/annotations/a-1/comments') && init?.method === 'POST') {
        // The comment is written a little later than the thread could be read back.
        await new Promise((r) => setTimeout(r, 30))
        return { ok: true, result: { id: 'c-1', audience: 'internal', visibility: 'everywhere' } }
      }
      if (url.startsWith('/api/annotations/annotations?')) {
        reads.push(url)
        return { ok: true, result: { items: [{ id: 'a-1', columnKey: 'eta', comments: [mine] }] } }
      }
      return { ok: true, result: { items: [] } }
    })
    render(
      <Provider locale="pl" dict={PL}>
        <CellCommentDialog {...({ isOpen: true, onClose: () => {}, entityType: 'folders:folder', rowId: 'r-1', columnKey: 'eta', columnTitle: 'ETA' } as never)} />
      </Provider>,
    )
    const box = document.body.querySelector('textarea') as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: 'Sprawdzić ETA' } })
    fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(document.body.querySelectorAll('.hot-comment-author').length).toBeGreaterThan(0))
    await act(async () => {
      await new Promise((r) => setTimeout(r, 80))
    })
    const authors = [...document.body.querySelectorAll('.hot-comment-author')].map((e) => e.textContent)
    expect(authors).toEqual(['Ty'])
    expect(reads).toEqual([])
    expect(screen.queryByText('You')).toBeNull()
  })
})
