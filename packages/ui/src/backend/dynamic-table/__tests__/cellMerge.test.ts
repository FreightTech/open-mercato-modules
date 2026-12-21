/** Merged cells, the arithmetic (GEPARD-1129 B9), and the width of a `fitContent` column (B8). */
import { mergeSpans, mergedValue } from '../utils/cellMerge'
import { fitContentRange, fitContentWidth } from '../utils/fitContent'

const cols = (...keys: string[]) => keys.map((data) => ({ data }))
const spans = (groups: string[][], columns: Array<{ data: string; sticky?: 'left' | 'right' }>) =>
  Object.fromEntries([...mergeSpans(groups, columns)].map(([c, s]) => [c, `${s.start}-${s.end}`]))

describe('mergeSpans', () => {
  it('spans the neighbouring columns of a merge, whatever order it names them in', () => {
    expect(spans([['c', 'b']], cols('a', 'b', 'c', 'd'))).toEqual({ 1: '1-2', 2: '1-2' })
  })
  it('is drawn only while its columns are neighbours: a moved or hidden one leaves the rest', () => {
    expect(spans([['a', 'b', 'c']], cols('a', 'b', 'x', 'c'))).toEqual({ 0: '0-1', 1: '0-1' })
    expect(spans([['a', 'c']], cols('a', 'b', 'c'))).toEqual({})
    expect(spans([['a', 'b']], cols('a', 'c'))).toEqual({})
  })
  it('keeps two merges side by side apart, and a column in the first merge that names it', () => {
    expect(spans([['a', 'b'], ['c', 'd']], cols('a', 'b', 'c', 'd'))).toEqual({ 0: '0-1', 1: '0-1', 2: '2-3', 3: '2-3' })
    expect(spans([['a', 'b'], ['b', 'c', 'd']], cols('a', 'b', 'c', 'd'))).toEqual({ 0: '0-1', 1: '0-1', 2: '2-3', 3: '2-3' })
  })
  it('never crosses the edge of the pinned columns', () => {
    expect(spans([['a', 'b', 'c']], [{ data: 'a', sticky: 'left' }, { data: 'b' }, { data: 'c' }])).toEqual({ 1: '1-2', 2: '1-2' })
  })
  it('has nothing for no merge, or a merge of one column', () => {
    expect(mergeSpans(null, cols('a')).size).toBe(0)
    expect(mergeSpans([['a']], cols('a', 'b')).size).toBe(0)
  })
})

describe('mergedValue', () => {
  it('keeps the first filled value and names the different ones it replaces', () => {
    expect(mergedValue(['', '900', '900', 950])).toEqual({ value: '900', replaced: [950] })
    expect(mergedValue([null, ''])).toEqual({ value: null, replaced: [] })
    expect(mergedValue([0, 0])).toEqual({ value: 0, replaced: [] })
  })
})

describe('fitContent', () => {
  const px = (line: string) => line.length * 10
  it('is the longest line plus the cell’s sides, between the floor and the cap', () => {
    expect(fitContentWidth(['ab', 'twelve chars'], { min: 80, max: 360 }, px)).toBe(138)
    expect(fitContentWidth(['ab'], { min: 80, max: 360 }, px)).toBe(80)
    expect(fitContentWidth(['x'.repeat(100)], { min: 80, max: 360 }, px)).toBe(360)
    expect(fitContentWidth([null, '', undefined], { min: 80, max: 360 }, px)).toBe(80)
  })
  it('measures line by line', () => {
    expect(fitContentWidth(['twelve chars\nab'], { min: 80, max: 360 }, px)).toBe(138)
  })
  it('reads the option', () => {
    expect(fitContentRange({})).toBeNull()
    expect(fitContentRange({ fitContent: true })).toEqual({ min: 80, max: 360 })
    expect(fitContentRange({ fitContent: { min: 200, max: 100 } })).toEqual({ min: 200, max: 200 })
  })
})
