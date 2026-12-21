import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Owner 21.12 (GEPARD-1129): the round focus of a cell "zabiera miejsce". One selected cell = a straight 2px frame along
 * its edge, no rounding, no fill; editing = typing IN the cell, the text where the value stood. Measured in a real browser
 * (gt-fms offer sheet + a plain table): 0px moved, at 1x and 2x. These pin the rules that make it so.
 */
const read = (f: string) => readFileSync(join(__dirname, '../styles', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const rules = (css: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel, body]) => ({ sel: sel.replace(/\s+/g, ' ').trim(), body }))
const v2 = rules(read('DynamicTable.v2.css'))
const base = rules(read('DynamicTable.css'))
const density = rules(read('density.css'))
const ONE = '[data-range-top="true"][data-range-bottom="true"][data-range-left="true"][data-range-right="true"]'

describe('one selected cell (v2)', () => {
  it('a straight 2px frame inside the cell — by keyboard and by a click (a 1×1 range)', () => {
    const frame = v2.find((r) => r.sel.includes(`td[data-in-range="true"]${ONE}`) && r.body.includes('box-shadow'))
    expect(frame?.body).toMatch(/box-shadow: inset 0 0 0 2px var\(--m3-accent\) !important/)
    expect(frame?.sel).toContain('td[data-cell-selected="true"]:not([data-in-range="true"])')
  })

  it('no rounding on any selected cell', () => {
    const selected = v2.filter((r) => /data-cell-selected="true"|data-in-range="true"|data-range-(top|bottom|left|right)="true"/.test(r.sel) && !/:not\(\[data-(in-range|cell-selected)/.test(r.sel) && /border-[a-z-]*radius/.test(r.body))
    expect(selected.length).toBeGreaterThan(0)
    for (const { body } of selected) expect(body).toMatch(/border-radius: 0 !important/)
  })

  it('no fill: every selection fill leaves a range of one cell out', () => {
    const fills = [...v2, ...base].filter((r) => /td(\.hot-cell)?\[data-(in-range|cell-selected)="true"\]/.test(r.sel) && /background(-color)?:/.test(r.body))
    expect(fills.length).toBeGreaterThanOrEqual(3)
    for (const { sel } of fills) {
      expect(sel).toContain(`:where(:not(${ONE}))`)
      expect(sel).not.toMatch(/(^|, ?)[^,]*data-cell-selected/)
    }
  })
})

describe('editing in the cell (v2)', () => {
  it('the editor is square, with the selected cell\'s frame and nothing drawn inside', () => {
    const editor = v2.find((r) => r.sel === '.hot-appearance-v2 .hot-cell-editor, .hot-appearance-v2 .hot-boolean-editor-wrapper')
    expect(editor?.body).toMatch(/border-radius: 0;/)
    expect(editor?.body).toMatch(/box-shadow: inset 0 0 0 2px var\(--m3-accent\);/)
  })

  it('it is the whole cell at every density, with the value\'s side padding', () => {
    for (const level of ['dense', 'compact', 'comfortable']) {
      const body = density.find((r) => r.sel === `.hot-container[data-density-level="${level}"]`)!.body
      const px = (name: string) => Number(body.match(new RegExp(`${name}: (\\d+)px`))?.[1])
      expect(px('--dt-editor-inset-x')).toBe(0)
      expect(px('--dt-editor-inset-y')).toBe(0)
      expect(body).toMatch(/--dt-editor-pad-x: var\(--dt-cell-pad-x\);/)
      // Row − its 1px rule − the 1px over the text.
      expect(px('--dt-editor-line-height')).toBe(px('--dt-row-height') - 2)
    }
    const sheet = v2.find((r) => r.sel === '.hot-appearance-v2.hot-container[data-cell-grid="true"]')
    expect(sheet?.body).toMatch(/--dt-editor-pad-x: 7px;/)
    expect(sheet?.body).toMatch(/--dt-editor-line-height: 28px;/)
  })

  it('the text is aligned as the value: left unless the column says right or centre', () => {
    expect(v2.find((r) => r.sel === '.hot-appearance-v2 .hot-cell.cell-align-right .hot-cell-editor')?.body).toMatch(/text-align: right/)
    expect(v2.find((r) => r.sel === '.hot-appearance-v2 .hot-cell.cell-align-center .hot-cell-editor')?.body).toMatch(/text-align: center/)
    expect(v2.find((r) => r.sel === '.hot-appearance-v2 .hot-cell-editor, .hot-appearance-v2 .hot-boolean-editor-wrapper')?.body).toMatch(/text-align: left/)
  })
})
