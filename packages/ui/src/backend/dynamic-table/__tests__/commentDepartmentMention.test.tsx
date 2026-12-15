import * as React from 'react'
import { render, fireEvent, waitFor, screen } from '@testing-library/react'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import CellCommentDialog, { duePresets, hasOpenTaskLine, mentionedIdsOf } from '../components/CellCommentDialog'

/**
 * GEPARD-955 (FMS komunikacja, Karol 10–11.12): in a cell comment
 *   • @dział — a department the FMS mention list offers (`id: group:<role>`, `members`) — reaches each of its people;
 *     its own id is no person, and the comment API refused the whole comment for it (400, nothing said);
 *   • the comment's open „- [ ]” lines take a due date, sent as `taskDueDate`;
 *   • a comment the server refuses stays in the field and the person is told.
 */

const U1 = '11111111-1111-4111-8111-111111111111'
const U2 = '22222222-2222-4222-8222-222222222222'
const U3 = '33333333-3333-4333-8333-333333333333'

type Call = { url: string; init?: { method?: string; body?: string } }
const calls: Call[] = []
let commentAnswer: { ok: boolean; status: number; result: unknown } = { ok: true, status: 201, result: { id: 'c-new' } }

jest.mock('../../FlashMessages', () => ({ flash: jest.fn() }))
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { flash } = require('../../FlashMessages') as { flash: jest.Mock }
jest.mock('../../utils/apiCall', () => ({
  apiCall: jest.fn(async (url: string, init?: Call['init']) => {
    calls.push({ url, init })
    if (init?.method === 'POST' && url.includes('/comments')) return commentAnswer
    return { ok: true, status: 200, result: { items: [] } }
  }),
}))
jest.mock('../../utils/api', () => ({
  apiFetch: jest.fn(async () => ({
    ok: true,
    json: async () => ({
      items: [
        { id: 'group:role-ksiegowosc', name: 'Księgowość', email: '', members: [U1, U2] },
        { id: U3, name: 'Robert Spedycja', email: 'rfs1@acme.com' },
      ],
    }),
  })),
}))

beforeEach(() => {
  calls.length = 0
  flash.mockReset()
  commentAnswer = { ok: true, status: 201, result: { id: 'c-new' } }
})

function dialog() {
  return render(React.createElement(I18nProvider as any, { locale: 'en', dict: {} }, React.createElement(CellCommentDialog as any, {
    isOpen: true,
    onClose: () => {},
    entityType: 'folder',
    viewContext: 'folders',
    rowId: 'f1',
    columnKey: 'client',
    columnTitle: 'Klient',
    annotationId: 'ann-f1-client',
  })))
}

const field = () => document.querySelector('textarea') as HTMLTextAreaElement
const type = (value: string) => fireEvent.change(field(), { target: { value, selectionStart: value.length } })
const postBody = () => JSON.parse(calls.find((c) => c.init?.method === 'POST' && c.url.includes('/comments'))!.init!.body!)

describe('GEPARD-955 — @dział, task due date, a refused comment', () => {
  it('a department mention sends each of its people, never its own id', async () => {
    dialog()
    type('@Ks')
    const option = await screen.findByText('Księgowość')
    expect(document.querySelector('[data-mention-department]')?.textContent).toContain('2')
    fireEvent.mouseDown(option)
    await waitFor(() => expect(field().value).toBe('@Księgowość '))
    type('@Księgowość proszę o korektę')
    fireEvent.click(document.querySelector('.hot-comment-send-btn')!)
    await waitFor(() => expect(calls.some((c) => c.init?.method === 'POST' && c.url.includes('/comments'))).toBe(true))
    const body = postBody()
    expect(body.mentionedUserIds).toEqual([U1, U2])
    expect(body.content).toBe('@[Księgowość](group:role-ksiegowosc) proszę o korektę')
  })

  it('offers a due date once the comment has an open task line, and sends it', async () => {
    dialog()
    type('sprawdzić')
    expect(document.querySelector('[data-comment-task-due-toggle]')).toBeNull()
    type('sprawdzić\n- [ ] wystawić korektę FV')
    const toggle = document.querySelector('[data-comment-task-due-toggle]') as HTMLButtonElement
    expect(toggle).not.toBeNull()
    fireEvent.click(toggle)
    fireEvent.change(document.querySelector('[data-comment-task-due]')!, { target: { value: '2026-12-18' } })
    expect(toggle.textContent).toContain('2026')
    fireEvent.keyDown(field(), { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(calls.some((c) => c.init?.method === 'POST' && c.url.includes('/comments'))).toBe(true))
    expect(postBody().taskDueDate).toBe('2026-12-18')
  })

  it('sends no due date when the comment has no open task', async () => {
    dialog()
    type('- [ ] x')
    fireEvent.click(document.querySelector('[data-comment-task-due-toggle]')!)
    fireEvent.click(document.querySelector('[data-comment-task-due-preset="tomorrow"]')!)
    type('- [x] x')
    fireEvent.keyDown(field(), { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(calls.some((c) => c.init?.method === 'POST' && c.url.includes('/comments'))).toBe(true))
    expect(postBody().taskDueDate).toBeUndefined()
  })

  it('a comment the server refuses stays in the field and says so', async () => {
    commentAnswer = { ok: false, status: 400, result: { error: 'Validation failed' } }
    dialog()
    type('uwaga')
    fireEvent.keyDown(field(), { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(flash).toHaveBeenCalledWith('Validation failed', 'error'))
    expect(field().value).toBe('uwaga')
  })
})

describe('duePresets', () => {
  it('today, tomorrow, this Friday (today on a Friday) and a week on', () => {
    expect(duePresets(new Date(2026, 11, 15)).map((p) => p.day)).toEqual(['2026-12-15', '2026-12-16', '2026-12-18', '2026-12-22'])
    expect(duePresets(new Date(2026, 11, 18))[2].day).toBe('2026-12-18')
  })
})

describe('mentionedIdsOf / hasOpenTaskLine', () => {
  it('expands departments, keeps people, drops what is not a person id, each once, at most 200', () => {
    expect(mentionedIdsOf([{ id: U3, name: 'R' }, { id: 'group:x', name: 'K', members: [U1, U3] }, { id: 'group:empty', name: 'E', members: [] }])).toEqual([U3, U1])
    const many = Array.from({ length: 250 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)
    expect(mentionedIdsOf([{ id: 'group:big', name: 'B', members: many }])).toHaveLength(200)
  })

  it('reads an open task line the way the FMS server does', () => {
    expect(hasOpenTaskLine('- [ ] zrobić')).toBe(true)
    expect(hasOpenTaskLine('tekst\n  * [ ] zrobić')).toBe(true)
    expect(hasOpenTaskLine('- [x] zrobione')).toBe(false)
    expect(hasOpenTaskLine('- [ ] ')).toBe(false)
    expect(hasOpenTaskLine('zwykła uwaga [ ] w zdaniu')).toBe(false)
  })
})
