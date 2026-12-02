/** @jest-environment jsdom */
import * as React from 'react'
import { render } from '@testing-library/react'

jest.mock('../../backend/FlashMessages', () => ({ FlashMessages: () => null }))

import { FrontendLayout } from '../Layout'

/**
 * GEPARD-411: a footer that draws nothing (AuthFooter on every backend page) leaves no strip under the page. Its border
 * made the document 1px taller than the window, so the window had a scrollbar that came and went with the panels.
 */
describe('FrontendLayout footer', () => {
  const strip = (footer?: React.ReactNode) => render(<FrontendLayout footer={footer}><p>page</p></FrontendLayout>).container.firstElementChild!.lastElementChild as HTMLElement
  const Nothing = () => null

  it('a footer that draws nothing: the strip is empty, and an empty strip is not shown', () => {
    const el = strip(<Nothing />)
    expect(el.className).toContain('empty:hidden')
    expect(el.childNodes).toHaveLength(0)
  })

  it('a footer with something in it is drawn with its border', () => {
    const el = strip(<footer>terms</footer>)
    expect(el.className).toContain('border-t')
    expect(el.textContent).toBe('terms')
  })

  it('no footer: no strip', () => {
    expect(strip(undefined).textContent).toBe('page')
  })
})
