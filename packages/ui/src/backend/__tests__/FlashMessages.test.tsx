import * as React from 'react'
import { act, screen } from '@testing-library/react'
import { renderWithProviders } from '@open-mercato/shared/lib/testing/renderWithProviders'
import { FlashMessages, flash } from '../FlashMessages'

describe('FlashMessages', () => {
  beforeEach(() => {
    jest.useFakeTimers()
    window.history.replaceState({}, '', 'http://localhost/backend')
  })

  afterEach(() => {
    jest.runOnlyPendingTimers()
    jest.useRealTimers()
    window.history.replaceState({}, '', 'http://localhost/backend')
  })

  it('auto-dismisses URL-based flashes after stripping query params', () => {
    window.history.replaceState({}, '', 'http://localhost/backend/checkout/pay-links?flash=Saved&type=success')

    renderWithProviders(<FlashMessages />)

    expect(screen.getByText('Saved')).toBeInTheDocument()
    expect(window.location.search).toBe('')

    act(() => {
      jest.advanceTimersByTime(3000)
    })

    expect(screen.queryByText('Saved')).not.toBeInTheDocument()
  })

  it('auto-dismisses programmatic flashes', () => {
    renderWithProviders(<FlashMessages />)

    act(() => {
      flash('Pay link published', 'success')
    })

    expect(screen.getByText('Pay link published')).toBeInTheDocument()

    act(() => {
      jest.advanceTimersByTime(3000)
    })

    expect(screen.queryByText('Pay link published')).not.toBeInTheDocument()
  })

  // HEDGE-173: a failed save is the one case where the flash is the only thing telling the
  // user their work was NOT persisted. CrudForm's persistent formError renders directly above
  // FormFooter — i.e. at the bottom of the form — while Save sits in the header, so on a long
  // form (Edit Role's ACL grid) it is below the fold. If the toast also expires, the screen
  // ends up indistinguishable from a successful save. Measured in
  // .ai/qa/hedge-173/02-measurement-where-the-message-renders.md
  it('keeps error flashes on screen until dismissed', () => {
    renderWithProviders(<FlashMessages />)

    act(() => {
      flash('Cannot grant feature rfq_board.view.', 'error')
    })

    expect(screen.getByText('Cannot grant feature rfq_board.view.')).toBeInTheDocument()

    act(() => {
      jest.advanceTimersByTime(60_000)
    })

    expect(screen.getByText('Cannot grant feature rfq_board.view.')).toBeInTheDocument()
  })

  it('lets the user dismiss a persistent error flash', () => {
    renderWithProviders(<FlashMessages />)

    act(() => {
      flash('Cannot grant feature rfq_board.view.', 'error')
    })

    act(() => {
      screen.getByRole('button', { name: 'Dismiss' }).click()
    })

    expect(screen.queryByText('Cannot grant feature rfq_board.view.')).not.toBeInTheDocument()
  })

  it('announces errors assertively and non-errors politely', () => {
    const { rerender } = renderWithProviders(<FlashMessages />)

    act(() => {
      flash('Cannot grant feature rfq_board.view.', 'error')
    })

    const errorAlert = screen.getByRole('alert')
    expect(errorAlert).toHaveTextContent('Cannot grant feature rfq_board.view.')
    expect(errorAlert).toHaveAttribute('aria-live', 'assertive')

    rerender(<FlashMessages />)

    act(() => {
      flash('Saved', 'success')
    })

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite')
  })

  // GEPARD-1129 F6: the app mounts the box around every page and again in the backend shell — each message was drawn
  // twice, one over the other, and a red one had to be closed twice.
  describe('mounted more than once', () => {
    const boxes = (keys: string[]) => <>{keys.map((key) => <FlashMessages key={key} />)}</>
    const shown = (text: string) => screen.queryAllByText(text).length

    it('draws a message once, and closing it closes it', () => {
      renderWithProviders(boxes(['page', 'shell']))
      act(() => flash('Not saved', 'error'))
      expect(shown('Not saved')).toBe(1)
      act(() => screen.getByRole('button', { name: 'Dismiss' }).click())
      expect(shown('Not saved')).toBe(0)
    })

    it('keeps an open error when the box that draws it goes, and never brings a closed one back', () => {
      const { rerender } = renderWithProviders(boxes(['page', 'shell']))
      act(() => flash('Not saved', 'error'))
      rerender(boxes(['shell']))
      expect(shown('Not saved')).toBe(1)
      act(() => screen.getByRole('button', { name: 'Dismiss' }).click())
      rerender(boxes(['shell', 'page']))
      rerender(boxes(['page']))
      expect(shown('Not saved')).toBe(0)
    })

    it('draws a message brought by the address once', () => {
      window.history.replaceState({}, '', 'http://localhost/backend?flash=Saved&type=success')
      renderWithProviders(boxes(['page', 'shell']))
      expect(shown('Saved')).toBe(1)
      expect(window.location.search).toBe('')
      act(() => { jest.advanceTimersByTime(3000) })
      expect(shown('Saved')).toBe(0)
    })

    // p36's check of #100: each box in its own root — two layouts, so the one that stays is not drawn again with the other.
    describe('in roots of their own', () => {
      it('the box that draws goes: the other draws the open message', () => {
        const page = renderWithProviders(<FlashMessages />)
        renderWithProviders(<FlashMessages />)
        act(() => flash('Not saved', 'error'))
        act(() => page.unmount())
        expect(shown('Not saved')).toBe(1)
      })

      it('a message closed, then the box that drew it goes: nothing comes back', () => {
        const page = renderWithProviders(<FlashMessages />)
        renderWithProviders(<FlashMessages />)
        act(() => flash('Not saved', 'error'))
        act(() => screen.getByRole('button', { name: 'Dismiss' }).click())
        act(() => page.unmount())
        expect(shown('Not saved')).toBe(0)
      })

      it('a message from the address reaches every box: the other draws it when the first goes', () => {
        window.history.replaceState({}, '', 'http://localhost/backend?flash=Saved&type=success')
        const page = renderWithProviders(<FlashMessages />)
        renderWithProviders(<FlashMessages />)
        expect(shown('Saved')).toBe(1)
        act(() => page.unmount())
        expect(shown('Saved')).toBe(1)
      })
    })
  })
})
