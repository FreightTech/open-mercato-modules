/**
 * 0.14.71 — every word the grid shows goes through `t(key, fallback)`, so a host's dictionary can translate it.
 * A Polish report showed "Fullscreen", "Exit fullscreen (Esc)", "Clear search", "Add new row" and "Cancel" in English:
 * they were written straight into the markup, where no dictionary reaches. This test reads the grid's sources and
 * refuses a title / aria-label / placeholder / alt written as a plain string, and English words between JSX tags.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = join(__dirname, '..')

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === '__tests__' || name === '__e2e__' ? [] : sources(path)
    return /\.tsx?$/.test(name) ? [path] : []
  })
}

const ATTRIBUTE = /\b(?:title|aria-label|placeholder|alt)="([A-Za-z][^"]{2,})"/g
const JSX_TEXT = />\s*([A-Z][a-z][A-Za-z ,.'’…:()-]{2,})\s*<\//g

describe('DynamicTable — no hard-coded labels', () => {
  it('writes every visible label through t()', () => {
    const found: string[] = []
    for (const file of sources(root)) {
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        const code = line.trim()
        if (code.startsWith('//') || code.startsWith('*') || code.startsWith('/*')) return
        for (const re of [ATTRIBUTE, JSX_TEXT]) {
          re.lastIndex = 0
          for (const m of line.matchAll(re)) found.push(`${relative(root, file)}:${i + 1} ${m[1]}`)
        }
      })
    }
    expect(found).toEqual([])
  })
})
