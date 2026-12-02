/**
 * GEPARD-442 (owner 02.12): a grid editor's popup (the date-and-time calendar) opened from a cell in the last
 * visible column ran past the viewport's right edge — its position was clamped by the CELL's width, the popup
 * not existing yet. `keepInViewport` clamps the open popup by its real width.
 */
import { keepInViewport } from '../components/editors'

const popup = (left: number, width: number) => {
  const el = document.createElement('div')
  el.style.left = `${left}px`
  el.getBoundingClientRect = () => ({ left, width, right: left + width, top: 0, bottom: 300, height: 300, x: left, y: 0, toJSON: () => ({}) }) as DOMRect
  return el
}

describe('keepInViewport — an editor popup stays inside the viewport (GEPARD-442)', () => {
  beforeEach(() => { Object.defineProperty(window, 'innerWidth', { configurable: true, value: 740 }) })

  it('a calendar wider than its cell, opened at the right edge, moves left to fit (measured 02.12: 67 px past the edge)', () => {
    const el = popup(501, 306)
    keepInViewport(el)
    expect(el.style.left).toBe('426px')
  })
  it('a popup that fits stays where its cell put it', () => {
    const el = popup(300, 306)
    keepInViewport(el)
    expect(el.style.left).toBe('300px')
  })
  it('a popup wider than the viewport keeps its left edge on screen', () => {
    const el = popup(200, 900)
    keepInViewport(el)
    expect(el.style.left).toBe('8px')
  })
  it('no popup: nothing happens', () => {
    expect(() => keepInViewport(null)).not.toThrow()
  })
})
