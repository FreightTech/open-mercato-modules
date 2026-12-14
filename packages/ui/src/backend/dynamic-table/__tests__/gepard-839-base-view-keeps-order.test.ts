/**
 * GEPARD-839 (GT 14.12): "the columns mix after every update". A user's base view (`__base__`) is rebuilt when the table
 * gained a column the view never saw. It was rebuilt in the table's DECLARATION order, so the user's own arrangement was
 * lost on every deploy that added a column — even one the table hides by default, which then is not shown at all.
 * The saved order stays; a newcomer the table hides by default stays hidden, one it shows goes at the end.
 */
import { resolvePerspectiveState, withNewcomers } from '../handlers/perspectiveHandlers'
import type { ColumnDef } from '../types/index'
import type { PerspectiveConfig } from '../types/perspective'

const cols = (...keys: string[]): ColumnDef[] => keys.map((k) => ({ data: k }) as ColumnDef)
const base = (visible: string[], hidden: string[], unseen: string[]): PerspectiveConfig => ({
  id: 'p1', name: '__base__', isBaseView: true, columns: { visible, hidden }, filters: [], sorting: [], unseenColumns: unseen,
}) as PerspectiveConfig

describe('GEPARD-839: a base view keeps the order its user saved when the table gains a column', () => {
  // As the folder list: the user put the reference first and the client before the kind.
  const DECLARED = ['referenceNumber', 'folderKindLabel', 'contractorName', 'commercialDocuments', 'route', 'eta', 'notes']
  const SAVED = ['referenceNumber', 'contractorName', 'folderKindLabel', 'eta', 'route', 'notes']

  it('a new column hidden by default changes nothing', () => {
    const state = resolvePerspectiveState({
      baseColumns: cols(...DECLARED),
      perspective: base(SAVED, ['commercialDocuments'], ['commercialDocuments']),
      defaultHiddenColumns: ['commercialDocuments'],
    })
    expect(state.visibleColumns).toEqual(SAVED)
    expect(state.hiddenColumns).toEqual(['commercialDocuments'])
  })

  it('a new column shown by default goes at the end; the rest stays as saved', () => {
    const state = resolvePerspectiveState({
      baseColumns: cols(...DECLARED),
      perspective: base(SAVED, ['commercialDocuments'], ['commercialDocuments']),
    })
    expect(state.visibleColumns).toEqual([...SAVED, 'commercialDocuments'])
    expect(state.hiddenColumns).not.toContain('commercialDocuments')
  })

  it('a saved column the table no longer declares does not disturb the others\' order', () => {
    const state = resolvePerspectiveState({
      baseColumns: cols(...DECLARED.filter((k) => k !== 'route')),
      perspective: base(SAVED, ['commercialDocuments'], ['commercialDocuments']),
      defaultHiddenColumns: ['commercialDocuments'],
    })
    expect(state.visibleColumns.filter((k) => k !== 'route')).toEqual(SAVED.filter((k) => k !== 'route'))
  })

  it('a column the user hid stays hidden; a named view is never touched', () => {
    const hid = resolvePerspectiveState({ baseColumns: cols(...DECLARED), perspective: base(['eta', 'referenceNumber'], ['route'], ['commercialDocuments']) })
    expect(hid.visibleColumns).toEqual(['eta', 'referenceNumber', 'commercialDocuments'])
    expect(hid.hiddenColumns).toContain('route')
    const named = resolvePerspectiveState({ baseColumns: cols(...DECLARED), perspective: { ...base(['eta', 'referenceNumber'], [], ['commercialDocuments']), name: 'Moje', isBaseView: false } })
    expect(named.visibleColumns).toEqual(['eta', 'referenceNumber'])
  })

  it('withNewcomers: several newcomers at the end in declared order, none twice', () => {
    expect(withNewcomers(['c', 'b'], ['a', 'b', 'c'], ['a'])).toEqual(['c', 'b', 'a'])
    expect(withNewcomers(['d', 'a'], ['a', 'b', 'c', 'd'], ['c', 'b'])).toEqual(['d', 'a', 'b', 'c'])
    expect(withNewcomers(['a', 'b'], ['a', 'b'], ['b'])).toEqual(['a', 'b'])
  })
})
