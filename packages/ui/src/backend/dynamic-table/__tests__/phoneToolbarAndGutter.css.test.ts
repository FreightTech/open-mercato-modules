import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Two layout rules of the table, read from the CSS (jsdom has no layout; both were measured in a browser, see the PR).
 *
 * GEPARD-2005: the scroller keeps its vertical scrollbar's room (`scrollbar-gutter: stable`), so on Windows a table whose
 * width sat within one scrollbar of its columns' sum no longer switches both scrollbars on and off.
 *
 * Mobile review 28.12: on a phone a list's actions take a row of their own under the search instead of running out to
 * the left under it. A MEDIA query below 768 px: a narrow pane on a desktop keeps its one-row toolbar.
 */
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')
const base = strip(readFileSync(join(__dirname, '../styles/DynamicTable.css'), 'utf8'))
const v2 = strip(readFileSync(join(__dirname, '../styles/DynamicTable.v2.css'), 'utf8'))

/** The body of the top-level rule (outside any @-block) whose selector list is exactly `selector`. */
function topLevelBody(css: string, selector: string): string {
  let depth = 0
  let start = 0
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') {
      if (depth === 0) {
        const sel = css.slice(start, i).trim()
        const end = css.indexOf('}', i)
        if (sel === selector) return css.slice(i + 1, end)
      }
      depth++
    } else if (css[i] === '}') {
      depth--
      if (depth === 0) start = i + 1
    } else if (depth === 0 && css[i] === ';') start = i + 1
  }
  return ''
}

/** The inside of every `@media (max-width: 767px)` block. */
function phoneBlocks(css: string): string[] {
  const out: string[] = []
  const re = /@media\s*\(max-width:\s*767px\)\s*\{/g
  let m: RegExpExecArray | null
  while ((m = re.exec(css))) {
    let depth = 1
    let i = re.lastIndex
    for (; i < css.length && depth > 0; i++) depth += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0
    out.push(css.slice(re.lastIndex, i - 1))
  }
  return out
}
const declarations = (body: string) => Object.fromEntries(body.split(';').map((d) => d.split(':').map((x) => x.trim())).filter((d) => d.length === 2 && d[0]))

describe('the table scroller keeps the scrollbar room (GEPARD-2005)', () => {
  it('every table scroller: scrollbar-gutter stable, outside any media or container query', () => {
    expect(declarations(topLevelBody(base, '.hot-virtual-container'))['scrollbar-gutter']).toBe('stable')
  })
})

describe('the table toolbar on a phone (mobile review 28.12)', () => {
  const phone = phoneBlocks(v2).join('\n')
  const rule = (selector: string) => declarations(topLevelBody(phone, selector))

  it('below 768 px the toolbar wraps', () => {
    expect(rule('.hot-appearance-v2 .hot-toolbar')['flex-wrap']).toBe('wrap')
  })

  it('the actions take a row of their own, wrapping, kept to the right', () => {
    const actions = rule('.hot-appearance-v2 .hot-toolbar .hot-toolbar-actions')
    expect(actions.flex).toBe('1 1 100%')
    expect(actions['flex-wrap']).toBe('wrap')
    expect(actions['justify-content']).toBe('flex-end')
  })

  it('a narrow pane on a desktop keeps its one-row toolbar: the container rule still says nowrap', () => {
    const narrowPane = v2.slice(v2.indexOf('@container dt-grid (max-width: 720px)'))
    expect(narrowPane).toMatch(/\.hot-appearance-v2 \.hot-toolbar\s*\{\s*flex-wrap:\s*nowrap;/)
  })
})
