import { describe, expect, it } from 'vitest'
import { findRecordGaps, parseWidth, withRoadDetails } from '../recordCorrections'

const parcels = [{ id: 1, stand: '403' }, { id: 2, stand: '405' }, { id: 3, stand: 'LOT 3' }]
const road = (side: string, label?: string, widthM?: any) => ({ side, role: 'road', label, widthM })
const steps = (sideAnnotations: any) => ({ 'survey-plan': { sideAnnotations } })
const land = { township: 'Maglas Township', parent_property: 'Shabani Mine Surface Rights A' }
const numbers = (project: any, projects: any[] = [], permit = {}) => findRecordGaps({ project, steps: {}, parcels: [], projects, permit }).numbers

describe('what the record checklist can put right', () => {
  it('asks once for a named road, and side by side for one called only "Road"', () => {
    const { roads } = findRecordGaps({ project: {}, parcels, steps: steps({
      1: [road('CD', 'Klein Road', 25.19), road('DA', 'Main Road', '')], 2: [road('AB', 'Main Road'), road('BC', 'Main Road'), road('CD', 'Road'), road('DA', 'Road'), { side: 'EA', role: 'contiguous', label: '404' }],
    }) })
    expect(roads.map((r) => [r.name, r.where, r.needsName, r.needsWidth, r.knownWidth])).toEqual([
      ['Main Road', '403 side DA; 405 sides AB, BC', false, true, undefined],
      ['Road', '405 side CD', false, true, undefined], ['Road', '405 side DA', false, true, undefined],
    ])
  })

  it('takes a width or a name from the same road\'s other sides, unless they differ', () => {
    const gap = (a: any) => findRecordGaps({ project: {}, parcels, steps: steps(a) }).roads[0]
    expect(gap({ 1: [road('AB', 'Klein Road', 25.19)], 2: [road('AB', 'KLEIN ROAD')] }).knownWidth?.value).toBe('25.19')
    expect(gap({ 1: [road('AB', 'Klein Road', 25.19), road('BC', 'Klein Road', 20)], 2: [road('AB', 'Klein Road')] }).knownWidth).toBeUndefined()
    expect(gap({ 1: [road('AB', 'Road', 31.49)], 2: [road('AB', 'Road')] }).knownWidth).toBeUndefined()
    expect(gap({ 1: [road('AB', 'Road', 12)], 3: [road('CD', undefined, 12)] }).knownName?.value).toBe('Road')
  })

  it('takes the deed from the permit, and only offers what another survey of the land has', () => {
    const me = { id: 5, ...land, parent_diagram_no: '1039/72', deed_of_transfer_no: '810/74' }
    const other = { id: 4, name: 'maglas1686', ...land, parent_diagram_no: '1039/72', original_title_deed_no: '810/74' }
    const at = (n: any[], f: string) => n.find((g) => g.field === f)
    expect(at(numbers(me, [me, other]), 'originalTitleDeedNo')).toMatchObject({ offered: { value: '810/74', from: 'maglas1686' } })
    expect(at(numbers(me, [other]), 'originalTitleDeedNo').known).toBeUndefined()
    expect(at(numbers(me, [other]), 'parentDiagramNo')).toBeUndefined()
    // another parent diagram: another property. Two answers: none.
    expect(at(numbers({ ...me, parent_diagram_no: '810/74' }, [other]), 'originalTitleDeedNo').offered).toBeUndefined()
    expect(at(numbers(me, [other, { ...other, id: 6, original_title_deed_no: '9/74' }]), 'originalTitleDeedNo').offered).toBeUndefined()
    // a township alone does not say which piece of land
    expect(at(numbers({ id: 15, township: 'Shurugwi Township' }, [{ id: 16, name: 'x', township: 'Shurugwi Township', original_title_deed_no: '1' }]), 'originalTitleDeedNo').offered).toBeUndefined()
    expect(at(numbers({ id: 9 }, [], { deedOfTransferNo: '0382/2026' }), 'deedOfTransferNo').known).toEqual({ value: '0382/2026', from: 'the permit' })
  })

  it('reads widths as they are written', () => {
    expect([parseWidth('31,49'), parseWidth('12 m'), parseWidth(25.19), parseWidth(''), parseWidth('0'), parseWidth('wide')]).toEqual([31.49, 12, 25.19, null, null, null])
  })

  it('adds road details only where there were none, and leaves everything else', () => {
    const saved = { 1: [{ ...road('AB', 'Main Road'), offshoots: 'both' }, road('BC', 'Main Road', 20), { side: 'CD', role: 'contiguous', label: '404' }], '256#sheet1': [road('AB', 'Road')] }
    const { sideAnnotations, changed } = withRoadDetails(saved, [{ sides: [{ subject: '1', side: 'AB' }, { subject: '1', side: 'BC' }, { subject: '1', side: 'CD' }, { subject: '7', side: 'AB' }], name: 'Other', widthM: 25 }])
    expect(changed).toBe(1)
    expect(sideAnnotations[1]).toEqual([{ side: 'AB', role: 'road', label: 'Main Road', widthM: 25, offshoots: 'both' }, saved[1][1], saved[1][2]])
    expect(sideAnnotations['256#sheet1']).toBe(saved['256#sheet1'])
    expect(withRoadDetails(saved, [{ sides: [{ subject: '1', side: 'AB' }], name: '', widthM: null }]).changed).toBe(0)
  })
})
