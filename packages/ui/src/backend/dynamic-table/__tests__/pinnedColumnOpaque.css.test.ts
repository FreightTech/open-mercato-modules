import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * GEPARD-456 (owner 02.12, a widget table on TMS, dark): with a column pinned, the columns scrolled sideways showed
 * THROUGH it ("Hapag-l2oyd", "Maersk14"), and a header cell let the next header through ("DArmator").
 * Seen on :3347 (RFS, 'Klient' frozen, dark): the pinned read-only cells and the pinned header cell had a
 * transparent background, and a pinned cell whose column has its own renderer let its text run over the next column.
 */
const css = readFileSync(join(__dirname, '../styles/DynamicTable.v2.css'), 'utf8')
const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, sel, body]) => ({ sel: sel.trim(), body }))
const bodyOf = (selector: string) => rules.filter((r) => r.sel.split(/,(?![^(]*\))/).map((s) => s.trim()).includes(selector)).map((r) => r.body).join(';')

/** CSS specificity [ids, classes+attributes+pseudo-classes, types] — enough for the selectors below. */
function specificity(selector: string): [number, number, number] {
  let s = selector
  const total: [number, number, number] = [0, 0, 0]
  // :is / :not take their most specific argument; :where counts nothing.
  s = s.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '')
  s = s.replace(/:(is|not)\(((?:[^()]|\([^()]*\))*)\)/g, (_m, _fn, args: string) => {
    const best = args.split(',').map((a) => specificity(a.trim())).sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0]
    total[0] += best[0]; total[1] += best[1]; total[2] += best[2]
    return ''
  })
  total[0] += (s.match(/#[\w-]+/g) ?? []).length
  total[1] += (s.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) ?? []).length
  total[2] += (s.replace(/\[[^\]]+\]/g, '').match(/(^|[\s>+~])[a-z][\w-]*/gi) ?? []).length
  return total
}
const beats = (a: string, b: string) => {
  const [x, y] = [specificity(a), specificity(b)]
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

const PINNED_CELL = '[data-readonly-style="normal"] .hot-cell.read-only:is([data-sticky-left="true"], [data-sticky-right="true"])'
const PINNED_HOVER = '[data-readonly-style="normal"] tr:hover > .hot-cell.read-only:where([data-sticky-left="true"], [data-sticky-right="true"])'
const PINNED_HEADER = '.hot-appearance-v2.hot-container .hot-table th.hot-col-header:is([data-sticky-left="true"], [data-sticky-right="true"])'

describe('a pinned column is opaque (GEPARD-456)', () => {
  it('a pinned read-only cell paints the well, not transparent', () => {
    expect(bodyOf(PINNED_CELL)).toMatch(/background-color:\s*var\(--m3-surface-container-lowest\)/)
    // it beats DynamicTable.css's `[data-readonly-style="normal"] .hot-cell.read-only { background: transparent }`
    expect(beats(PINNED_CELL, '[data-readonly-style="normal"] .hot-cell.read-only')).toBeGreaterThan(0)
  })

  it('a hovered row repaints its pinned cell with the opaque row-hover token', () => {
    expect(bodyOf(PINNED_HOVER)).toMatch(/background-color:\s*var\(--m3-row-hover\)/)
    expect(beats(PINNED_HOVER, PINNED_CELL)).toBeGreaterThan(0)
  })

  it('the zebra stripe still colours a pinned cell like the rest of its row', () => {
    const stripe = '.hot-appearance-v2[data-striped="true"] tbody tr[data-row-even="true"] td.hot-cell'
    expect(bodyOf(stripe)).toMatch(/background-color/)
    expect(beats(stripe, PINNED_CELL)).toBeGreaterThan(0)
    expect(beats(stripe, PINNED_HOVER)).toBeGreaterThan(0)
  })

  it('a pinned header cell paints the header bar, beating the v2 "no fill" header rule', () => {
    expect(bodyOf(PINNED_HEADER)).toMatch(/background-color:\s*var\(--m3-surface-container-lowest\)/)
    expect(beats(PINNED_HEADER, '.hot-appearance-v2.hot-container .hot-table th.hot-col-header')).toBeGreaterThan(0)
  })

  it('the pinned edge cell clips its text sideways; only its divider overhangs vertically', () => {
    const edge = bodyOf('.hot-appearance-v2 td[data-frozen-edge="true"]')
    expect(edge).toMatch(/overflow-x:\s*clip/)
    expect(edge).toMatch(/overflow-y:\s*visible/)
    expect(edge).not.toMatch(/(^|[;\s])overflow:\s*visible/)
  })
})
