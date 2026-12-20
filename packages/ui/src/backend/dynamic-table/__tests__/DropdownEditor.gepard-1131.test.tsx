/** @jest-environment jsdom */
import * as React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import { DropdownEditor } from '../components/editors'
import { CellStoreContext } from '../hooks/index'
import { createCellStore } from '../store/index'

/**
 * GEPARD-1131 (p37 / p38 iteration 1, p3T #112232). A click on a dropdown cell opens its list at once; the person then
 * pressed Enter "to open it", and Enter took the current choice and moved the editor to the row BELOW — the currency
 * they picked next landed in the wrong line ("PLN cofa się na USD"). And a choice made with the arrows (or 'P' typed)
 * was lost on Tab. Fixed: the first Enter on a list a click opened, before anything is chosen, keeps it open on its
 * cell; Tab takes the highlighted option as Enter does; the box opens with its label selected so typing replaces it.
 */
const col = { source: ['USD', 'EUR', 'PLN'] }

function setup(via: 'pointer' | null, value = 'USD') {
  const onSave = jest.fn()
  const onCancel = jest.fn()
  const store = { getEditingVia: () => via } as never
  const outer = jest.fn()
  render(
    <I18nProvider locale="en" dict={{}}>
      <div onKeyDown={outer}>
        <CellStoreContext.Provider value={store}>
          <DropdownEditor value={value} onChange={() => {}} onSave={onSave} onCancel={onCancel} col={col} />
        </CellStoreContext.Provider>
      </div>
    </I18nProvider>,
  )
  const input = screen.getByPlaceholderText('Type to filter...') as HTMLTextAreaElement
  return { input, onSave, onCancel, outer }
}

describe('DropdownEditor — GEPARD-1131', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = jest.fn()
  })

  it('opened by a click: the first Enter keeps the list open on this cell — nothing saved, the grid never sees it', () => {
    const { input, onSave, outer } = setup('pointer')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onSave).not.toHaveBeenCalled()
    expect(outer).not.toHaveBeenCalled()
    expect(screen.getAllByText('PLN').length).toBeGreaterThan(0)
    // ↓↓ + Enter: PLN, in this cell (the grid's Enter then moves on, as after any choice).
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onSave).toHaveBeenCalledWith('PLN', false)
    expect(outer).toHaveBeenCalledTimes(3)
  })

  it('opened by a click: a second Enter with nothing chosen keeps the current choice (and lets the grid move on)', () => {
    const { input, onSave, outer } = setup('pointer')
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onSave).toHaveBeenCalledWith('USD', false)
    expect(outer).toHaveBeenCalledTimes(1)
  })

  it('opened by a click: an option pointed at is a choice — the first Enter takes it', () => {
    const { input, onSave } = setup('pointer')
    fireEvent.mouseEnter(screen.getByText('EUR'))
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onSave).toHaveBeenCalledWith('EUR', false)
  })

  it('opened by the keyboard (Enter on the cell): Enter keeps the choice at once, as before', () => {
    const { input, onSave, outer } = setup(null)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onSave).toHaveBeenCalledWith('USD', false)
    expect(outer).toHaveBeenCalledTimes(1)
  })

  it('Tab takes the option reached with the arrows', () => {
    const { input, onSave } = setup('pointer')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Tab' })
    expect(onSave).toHaveBeenCalledWith('PLN', false)
  })

  it("Tab takes the option the typed letters leave ('p' → PLN)", () => {
    const { input, onSave } = setup('pointer')
    fireEvent.change(input, { target: { value: 'p' } })
    fireEvent.keyDown(input, { key: 'Tab' })
    expect(onSave).toHaveBeenCalledWith('PLN', false)
  })

  it('text typed and cleared, then Tab: the cell is cleared, as before', () => {
    const { input, onSave } = setup('pointer')
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.keyDown(input, { key: 'Tab' })
    expect(onSave).toHaveBeenCalledWith('', false)
  })

  // p3R #112289 (CHECK #6366): Tab with NOTHING chosen keeps the cell as it was — the highlight of an untouched list sits
  // on the first option of an empty cell (or of a value not in the list), and taking it wrote 'USD' into every Tab-ed
  // through dropdown cell of every table.
  it.each([
    ['an empty cell opened by a click', 'pointer', '', ['', false], false],
    ['an empty cell opened by Enter', null, '', ['', false], false],
    ['a value not in the list (old data), opened by a click', 'pointer', 'CHF', null, true],
    ['a value in the list, opened by a click', 'pointer', 'EUR', ['EUR', false], false],
  ] as const)('Tab with nothing chosen: %s → as before', (_name, via, value, saved, cancelled) => {
    const { input, onSave, onCancel } = setup(via as 'pointer' | null, value)
    fireEvent.keyDown(input, { key: 'Tab' })
    if (saved) expect(onSave).toHaveBeenCalledWith(...saved)
    else expect(onSave).not.toHaveBeenCalled()
    expect(onCancel).toHaveBeenCalledTimes(cancelled ? 1 : 0)
  })

  it('an empty cell opened by a click: Enter (kept on the cell) then Tab — still empty, nothing chosen', () => {
    const { input, onSave } = setup('pointer', '')
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.keyDown(input, { key: 'Tab' })
    expect(onSave).toHaveBeenCalledWith('', false)
  })

  it('an empty cell: ↓ then Tab takes the option reached', () => {
    const { input, onSave } = setup('pointer', '')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Tab' })
    expect(onSave).toHaveBeenCalledWith('EUR', false)
  })

  it('opens on its current choice asking for it selected (typing replaces it); an unknown value is not', () => {
    expect(setup('pointer').input.dataset.selectAllOnOpen).toBe('true')
  })

  it('an option pointed at, then Tab: that option', () => {
    const { input, onSave } = setup('pointer', '')
    fireEvent.mouseEnter(screen.getByText('PLN'))
    fireEvent.keyDown(input, { key: 'Tab' })
    expect(onSave).toHaveBeenCalledWith('PLN', false)
  })
})

describe('CellStore.getEditingVia — GEPARD-1131', () => {
  it("is 'pointer' only for an editor a picker click opened, and gone with it", () => {
    const store = createCellStore([{ a: 1 }, { a: 2 }], [{ data: 'a' }] as never) as any
    store.setEditingCell(0, 0, 'pointer')
    expect(store.getEditingVia()).toBe('pointer')
    store.setEditingCell(1, 0)
    expect(store.getEditingVia()).toBeNull()
    store.setEditingCell(1, 0, 'pointer')
    store.clearEditing()
    expect(store.getEditingVia()).toBeNull()
  })
})
