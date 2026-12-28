/**
 * @jest-environment jsdom
 */
/**
 * Mobile review 28.12: on a 390 px phone "Oznacz wszystkie jako przeczytane" pushed the panel's close button 142 px off
 * the screen, and the panel covers the page — it could not be closed by touch. The close button never shrinks and has
 * a name, the title gives way first, and on a phone (`max-md:`) "mark all read" is its icon, its name kept for a reader.
 * jsdom has no layout: this pins the classes that hold the row; the row itself was measured in a browser (PR).
 */
import * as React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { NotificationPanel } from '../NotificationPanel'

const t = ((key: string, fallback?: string) => ({ 'notifications.title': 'Powiadomienia', 'notifications.markAllRead': 'Oznacz wszystkie jako przeczytane', 'common.close': 'Zamknij' } as Record<string, string>)[key] ?? fallback ?? key) as never

function panel(unreadCount = 120) {
  const onOpenChange = jest.fn()
  render(
    <NotificationPanel
      open
      onOpenChange={onOpenChange}
      notifications={[]}
      unreadCount={unreadCount}
      onMarkAsRead={async () => undefined}
      onExecuteAction={async () => ({})}
      onDismiss={async () => undefined}
      onMarkAllRead={async () => undefined}
      t={t}
    />,
  )
  return { onOpenChange }
}

describe('the notification panel on a phone', () => {
  it('the close button is named, never shrinks, and closes the panel', () => {
    const { onOpenChange } = panel()
    const close = screen.getByRole('button', { name: 'Zamknij' })
    expect(close.getAttribute('data-testid')).toBe('notification-panel-close')
    expect(close.className.split(/\s+/)).toContain('shrink-0')
    expect(close.parentElement!.className.split(/\s+/)).toContain('shrink-0')
    fireEvent.click(close)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('the title gives way first: it truncates in a group that may shrink', () => {
    panel()
    const title = screen.getByRole('heading', { name: 'Powiadomienia' })
    expect(title.className.split(/\s+/)).toContain('truncate')
    expect(title.parentElement!.className.split(/\s+/)).toContain('min-w-0')
  })

  it('"mark all read" keeps its name and shows only its icon on a phone', () => {
    panel()
    const markAll = screen.getByRole('button', { name: 'Oznacz wszystkie jako przeczytane' })
    expect(markAll.getAttribute('title')).toBe('Oznacz wszystkie jako przeczytane')
    const label = [...markAll.querySelectorAll('span')].find((s) => s.textContent === 'Oznacz wszystkie jako przeczytane')
    expect(label?.className.split(/\s+/)).toContain('max-md:sr-only')
  })
})
