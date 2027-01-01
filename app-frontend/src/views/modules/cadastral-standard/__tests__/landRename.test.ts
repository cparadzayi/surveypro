import { describe, it, expect } from 'vitest'
import { certificateBeforeRename, documentsChangeOf, landChangeOf, landRenamed, markTried, otherOutdatedPlans, outdatedRecords, outdatedWorkingPlans, recordIsDue, triedAlready } from '../landRename'

const at = Date.parse('2026-12-31T10:00:00Z')
const change = { at, land: 'Subdivision C of Lot 4 of the Umsungwe Block' }
const file = (relDir: string, name: string, mtimeMs = at - 1000) => ({ relDir, name, mtimeMs })
const old = file('output/calculations', 'Subdivision_C_of_Portion_of_Lot_4_Complete_Survey_Record.pdf')

describe('landRename', () => {
  it('takes another name as a rename, but not a first name, nor other capitals or spaces', () => {
    expect(landRenamed('Subdivision C of Portion of Lot 4', 'Subdivision C of Lot 4')).toBe(true)
    expect(landRenamed('', 'Lot 7 of Testvale')).toBe(false)
    expect(landRenamed('Lot 7 of  Testvale', 'LOT 7 OF TESTVALE')).toBe(false)
  })

  it('reads the change stamped at the setup', () => {
    expect(landChangeOf({ 'project-setup': { land_changed_at: '2026-12-31T10:00:00Z', survey_of: change.land } })).toEqual(change)
    expect(landChangeOf({ 'project-setup': { survey_of: 'x' } })).toBeNull()
  })

  it('takes a printed detail saved from any screen as a change, the latest one counting', () => {
    const steps = (setup: object, corrected_at?: string) => ({ 'project-setup': { survey_of: change.land, ...setup }, 'survey-plan': { corrected_at } })
    const noon = '2026-12-31T12:00:00Z'
    expect(documentsChangeOf(steps({ details_changed_at: noon }, '2026-12-31T11:00:00Z'))).toEqual({ at: Date.parse(noon), land: change.land, corrected: true })
    expect(documentsChangeOf(steps({ details_changed_at: noon, land_changed_at: '2026-12-31T12:00:01Z' }))?.corrected).toBeUndefined()
    expect(documentsChangeOf(steps({}))).toBeNull()
  })

  it('takes a certificate saved before the rename as out of date, whatever words changed', () => {
    const steps = (last_modified?: string) => ({ 'project-setup': { land_changed_at: '2026-12-31T10:00:00Z' }, 'dsg-certificate': { last_modified } })
    expect(certificateBeforeRename(steps('2026-12-27T05:46:00Z'))).toBe(true)
    expect(certificateBeforeRename(steps(undefined))).toBe(true)
    expect(certificateBeforeRename(steps('2026-12-31T10:05:00Z'))).toBe(false)
    expect(certificateBeforeRename({ 'dsg-certificate': {} })).toBe(false)
  })

  it('makes a record again only where one was made under the old name and none since', () => {
    expect(recordIsDue([old], change)).toBe(true)
    expect(recordIsDue([], change)).toBe(false)
    expect(recordIsDue([old], null)).toBe(false)
    const made = file('output/calculations', 'Subdivision_C_of_Lot_4_Complete_Survey_Record.pdf', at + 5000)
    expect(recordIsDue([old, made], change)).toBe(false)
    // the old one is then moved aside, the new one and the other calculations are not
    expect(outdatedRecords([old, made, file('output/calculations', 'Calculations.pdf')], at)).toEqual([old])
  })

  it('does not take a copy already moved aside for a record', () => {
    expect(recordIsDue([{ ...old, relDir: 'output/calculations/superseded' }], change)).toBe(false)
  })

  it('makes the working plan again in the formats and at the scale it had', () => {
    const wp = outdatedWorkingPlans([
      file('output/working-plans', 'working-plan-16_1-3000.pdf', at - 9000), file('output/working-plans', 'working-plan-Lot_4_1-2500.pdf'),
      file('output/working-plans', 'working-plan-Lot_4_1-2500.dxf'), file('output/working-plans', 'working-plan-New_1-2500.gpkg', at + 1),
    ], at)
    expect(wp.files).toHaveLength(3)
    expect(wp.formats).toEqual({ pdf: true, dxf: true, gpkg: false })
    expect(wp.scale).toBe('1:2500')
  })

  it('names a General Plan made under the old name', () => {
    expect(otherOutdatedPlans([file('output/general-plans', 'gp_1-1000.pdf'), file('output/diagrams', 'd.pdf'), file('output/working-plans', 'w.pdf')], at)).toEqual(['gp_1-1000.pdf'])
  })

  it('is tried once for each change', () => {
    expect(triedAlready(9, change)).toBe(false)
    markTried(9, change)
    expect(triedAlready(9, change)).toBe(true)
    expect(triedAlready(9, { ...change, at: at + 1 })).toBe(false)
  })
})
