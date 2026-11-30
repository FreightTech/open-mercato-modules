/**
 * GEPARD-437 pkt 4 (RFS 30.11) — a person's mark keeps its colour when the theme changes, its text stays readable on it, and
 * "no colour" can be found. Read from the stylesheets themselves: jsdom resolves no custom properties.
 */
import fs from 'node:fs'
import path from 'node:path'

const read = (p: string) => fs.readFileSync(path.resolve(__dirname, p), 'utf8')
const m3 = read('../../../theme/m3.css')
const v2 = read('../styles/DynamicTable.v2.css')
const base = read('../styles/DynamicTable.css')
const COLOURS = ['gray', 'pink', 'orange', 'yellow', 'green', 'blue', 'purple']
const ACCENTS = ['on-surface', 'on-surface-variant', 'primary', 'secondary', 'tertiary', 'success', 'error', 'warning']
const darkAt = m3.search(/^\.dark \{/m)
const token = (css: string, name: string) => new RegExp(`--m3-annotation-${name}:\\s*([^;]+);`).exec(css)?.[1].trim().toLowerCase()
const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const luminance = (hex: string) => [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0)
const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

describe('a mark keeps its colour in both themes', () => {
  it.each([...COLOURS, 'teal', 'red'])('%s: the dark token is the light one', (name) => {
    expect(token(m3.slice(darkAt), name)).toBe(token(m3.slice(0, darkAt), name))
    expect(token(m3.slice(darkAt), name)).toMatch(/^#[0-9a-f]{6}$/)
  })
  it.each(COLOURS)('%s: the cell paints the colour of the swatch that was picked', (name) => {
    const cell = new RegExp(`\\.hot-appearance-v2 \\.cell-color-${name}\\s*\\{ --cell-anno-bg: (#[0-9a-f]{6})`, 'i').exec(v2)?.[1].toLowerCase()
    expect(cell).toBe(token(m3, name))
  })
  it('no rule darkens a mark in the dark theme', () => {
    expect(v2).not.toMatch(/\.dark [^{]*\.cell-color-\w+[^{]*\{[^}]*--cell-anno-bg/)
  })
})

describe('text on a mark in the dark theme', () => {
  const rule = /\.dark td\.hot-cell\[class\*="cell-color-"\] \{([^}]*)\}/.exec(v2)?.[1] ?? ''
  const ink = (role: string) => new RegExp(`--${role}:\\s*(#[0-9A-Fa-f]{6})`).exec(rule)?.[1] ?? ''
  it.each(COLOURS)('%s: every ink a cell is drawn with is at least 4.5:1', (name) => {
    for (const role of ['m3-on-surface', 'm3-on-surface-variant', 'foreground', 'muted-foreground', 'color-foreground', 'color-muted-foreground', 'link-v2', 'm3-primary', ...ACCENTS.flatMap((x) => [`m3ft-v2-${x}`, `color-m3ft-${x}`])]) {
      expect([role, contrast(ink(role), token(m3, name)!) >= 4.5]).toEqual([role, true])
    }
  })
})

it('"no colour" is a crossed, outlined button, not a dashed outline', () => {
  const dialog = read('../components/CellCommentDialog.tsx')
  expect(dialog).not.toContain("'1px dashed var(--m3-outline-faint)'")
  expect(dialog).toContain('{item.value === null ? <X size={11}')
  expect(base).toMatch(/\.hot-comment-color-btn\[data-color="none"\] \{[^}]*border-color: var\(--m3-on-surface-variant\)/)
})
