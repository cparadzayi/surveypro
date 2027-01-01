import { describe, expect, it } from 'vitest'
import { checkRecordAgainstForm, listRows, readDiagram, recordParts, tally, type ChecklistInput } from '../recordChecklist'

// One stand of S.R. 237/2026 as the server reads it back: SLA-SLC placed, SLE and 97Z adopted, a tie from SLE to DB.
const FIELD = ['ELECTRONIC FIELD BOOK', 'Land Surveyor  : A Surveyor', 'Survey of  : STAND 973 SHURUGWI TOWNSHIP', 'Surveyed in  : September 2026', 'Instruments  : 1. GNSS RTK', 'Address  : 1 Street'].join('\n')
const FIELD1 = ['ELECTRONIC FIELD BOOK  E1', 'Point  Y  X  Status  Date  Description',
  'SLA  -103527.820  2176499.960  P  30/09/2026  12mm iron peg in concrete', 'SLB  -103539.950  2176637.670  P  30/09/2026  12mm iron peg in concrete', 'SLC  -103573.210  2176735.180  P  30/09/2026  12mm iron peg in concrete'].join('\n')
const LIST = ['100', 'CO-ORDINATE LIST  S.R. No. 237/2026', 'SURVEY OF: STAND 973 SHURUGWI TOWNSHIP', 'DISTRICT:  SELUKWE', 'REFERENCES  Lo 29°  DESCRIPTION', 'Stations  Metres  F = Found  F/P  F/B', 'CONSTANTS  ± 0.00  ± 0.00',
  'TRIG BEACONS / O.C.Ps', '332/S  -95 602.28  +2 176 681.81  Aberfoyle',
  'ADOPTED BEACONS/STATIONS', 'S.R. 236/2026  97Z  -103 490.74  +2 176 499.20  12mm iron peg in concrete  F  Sep 2026', 'S.R. 236/2026  DB  -103 500.10  +2 177 217.77  12mm iron peg and cairn  F  Sep 2026', 'S.R. 236/2026  SLE  -103 494.17  +2 176 762.14  12mm iron peg in concrete  F  Sep 2026',
  'PLACED BEACONS', '101  SLA  -103 527.82  +2 176 499.96  12mm iron peg in concrete  P  E1', '101  SLB  -103 539.95  +2 176 637.67  12mm iron peg in concrete  P  E1', '101  SLC  -103 573.21  +2 176 735.18  12mm iron peg in concrete  P  E1'].join('\n')
const CALCS = ['101', 'CALCULATIONS  System Lo 29° (Metres)', 'SLA  -103527.820  +2176499.960  E1', 'SLB  -103539.950  +2176637.670  E1', 'SLC  -103573.210  +2176735.180  E1'].join('\n')
const AREA = ['AREA AND CONSISTENCY', 'Stand/Erf: 973', `SLB  -103539.95  +2176637.67  138.24  354°58'00" 0.00  0.01`, 'Area: 1.3083 Ha'].join('\n')
const REPORT = 'Report on Survey\nS.R. No: 237/2026'
const DIAGRAM = ['DEDUCTIONS FROM THIS DIAGRAM ARE MADE ON THE BACK HEREOF', 'SIDES  METRES  DIRECTIONS  CO-ORDINATES  DIAGRAM S.G. No.', 'Lo 29°  554/2026', '+ 0,00  + 0,00  Constants',
  'AB  138,24  AB  354  58  00  A  - 103 527,82  + 2 176 499,96  SLA', 'BC  103,03  BC  341  10  00  B  - 103 539,95  + 2 176 637,67  SLB', 'CD  83,51  CD  71  10  00  C  - 103 573,21  + 2 176 735,18  SLC',
  'DE  262,96  DE  179  15  10  D  - 103 494,17  + 2 176 762,14  SLE', 'EA  37,09  EA  271  10  30  E  - 103 490,74  + 2 176 499,20  97Z',
  'Description of Beacons', 'A, B, C, D, E : 12mm iron peg in concrete', 'F : 12mm iron peg and cairn', 'T  N', '455,67m', 'Scale 1 : 4000', 'The figure  A.B.C.D.E.A', 'represents  1,3083 hectares  of land called', 'Stand 973 Shurugwi Township', 'situate in the district of Selukwe.', 'Surveyed in September 2026 by me', 'No. 7036/56'].join('\n')
const PLAN = ['WORKING PLAN OF  T  N', 'STAND 973 SHURUGWI TOWNSHIP', 'SLA  SLB  SLC  SLE  97Z  DB', 'X = +2176500', 'X = +2176575', 'Y = -103450', 'Y = -103625', 'Scale 1:2500', 'INSET 1 (1:125000)  333/S', 'Surveyed in September 2026 by me,'].join('\n')

const at = (name: string, status: string, y: number, x: number, description: string, adopted_from: string | null = null) => ({ name, status, y, x, description, adopted_from, survey_date: adopted_from ? null : '2026-09-30' })
const PEG = '12mm iron peg in concrete'
const points = () => [
  at('SLA', 'P', -103527.82, 2176499.96, PEG), at('SLB', 'P', -103539.95, 2176637.67, PEG), at('SLC', 'P', -103573.21, 2176735.18, PEG),
  at('SLE', 'P', -103494.17, 2176762.14, PEG, '236/2026'), at('97Z', 'F', -103490.74, 2176499.2, PEG, '236/2026'), at('DB', 'F', -103500.1, 2177217.77, '12mm iron peg and cairn', '236/2026'),
]
const road = { role: 'road', side: 'CD', label: 'Road', widthM: '12' }
function input(over: Partial<ChecklistInput> = {}, pages = [FIELD, FIELD1, LIST, CALCS, AREA, REPORT, DIAGRAM, PLAN]): ChecklistInput {
  return {
    project: { township: 'SHURUGWI TOWNSHIP', district: 'SELUKWE', sr_no: '237/2026', instrument_description: 'GNSS RTK', parent_diagram_no: '7036/56', original_title_deed_no: '4510' },
    steps: { 'project-setup': { lo_zone: '29' }, 'survey-plan': { sideAnnotations: { 1: [{ role: 'contiguous', side: 'AB', label: 'State Land' }, { role: 'contiguous', side: 'BC', label: 'State Land' }, road, { role: 'contiguous', side: 'DE', label: '1344' }] } } },
    parcels: [{ id: 1, stand: '973', metadata: { cape_lo_points: ['SLA', 'SLB', 'SLC', 'SLE', '97Z'].map((id) => ({ id })) } }],
    check: { record: { name: '237-2026_Complete_Survey_Record.pdf', mtimeMs: Date.parse('2026-12-28') }, pages, points: points(), findings: [], alignment: [], connections: [{ stand: '973', from: 'SLE', to: 'DB', distance: 455.67 }], diagrams: [], generalPlan: null },
    files: [{ name: '237-2026_Permit_Instruction.pdf', relDir: 'input' }],
    composition: { includesDiagrams: true, includesGeneralPlans: false, source: 'confirmed' },
    permit: null, ...over,
  }
}
const item = (i: ChecklistInput, key: string) => checkRecordAgainstForm(i)!.sections.flatMap((s) => s.items).find((x) => x.key === key)!

describe('reading the printed record', () => {
  it('reads a wrapped description and the sections of the list', () => {
    const rows = listRows(['FOUND BEACONS\n103  RM16  -85 623.73  +2 144 100.56  12mm iron peg in concrete  F  E2\n(Reference Mark)\nPLACED BEACONS\n103  SD1  -85 765.14  +2 144 017.16  peg  P  E2'])
    expect(rows.map((r) => [r.name, r.section, r.description])).toEqual([['RM16', 0, '12mm iron peg in concrete (Reference Mark)'], ['SD1', 1, 'peg']])
    // as Masunungure's 1D is read back; the next page's heading is no part of it
    const wrapped = listRows(['PLACED BEACONS\n104  1D  -91 437.75  +2 148 908.14  12mm iron peg in concreted  P  E2\ncairn\n104  2A  -91 484.90  +2 148 832.94  peg  P  E2', '105\nCO-ORDINATE LIST  S.R. No. .... / 2026\nStations  Metres'])
    expect(wrapped.map((r) => r.description)).toEqual(['12mm iron peg in concreted cairn', 'peg'])
  })
  it('reads a diagram, its scale apart from the figures beside it', () => {
    const d = readDiagram(DIAGRAM.replace('Scale 1 : 4000', 'Scale 1 : 500  1297  134'))
    expect(d).toMatchObject({ land: 'Stand 973 Shurugwi Township', areaM2: 13083, areaUnit: 1, scale: 500 })
    expect(d.sides).toHaveLength(5)
    expect(d.letters[3]).toEqual({ letter: 'D', y: -103494.17, x: 2176762.14, name: 'SLE' })
  })
  it('keeps a page without a heading with the part before it', () => {
    expect(recordParts([AREA, 'more rows', REPORT]).areas).toHaveLength(2)
  })
})

describe('the checklist', () => {
  it('has no form without a record', () => {
    expect(checkRecordAgainstForm(input({ check: { record: null } }))).toBeNull()
  })
  it('follows the form: 22, 21 and 34 items and the four numbers; the General Plan list only with one', () => {
    const { sections } = checkRecordAgainstForm(input())!
    expect(sections.map((s) => [s.id, s.items.length])).toEqual([['A', 22], ['B', 21], ['C', 38]])
    const gp = checkRecordAgainstForm(input({ composition: { includesDiagrams: false, includesGeneralPlans: true, source: 'confirmed' }, check: { ...input().check, generalPlan: { file: 'g.pdf', mtimeMs: 0, pages: ['OUTSIDE FIGURE DATA  System : Lo 29°'] } } }, []))!
    expect(gp.sections.find((s) => s.id === 'D')!.items).toHaveLength(38)
  })
  it('passes what it compared on a good record, and only the open matters need attention', () => {
    const { sections } = checkRecordAgainstForm(input())!
    expect(sections.flatMap((s) => s.items).filter((i) => i.status === 'attention').map((i) => i.key)).toEqual(['C-deed2', 'C-deed3', 'C-deed4'])
    for (const k of ['A5', 'A7', 'A8', 'A9', 'A20', 'B6', 'B9', 'C3', 'C5', 'C6', 'C7', 'C8', 'C13', 'C28']) expect([k, item(input(), k).status]).toEqual([k, 'passed'])
  })
  it('never ticks a signature, an erasure, a fence or the copies', () => {
    for (const k of ['A4', 'A22', 'B20', 'B21', 'C30', 'C31', 'C32', 'C33']) expect([k, item(input(), k).status]).toEqual([k, 'confirm'])
  })
  it('says when a number entered is not on the diagram', () => {
    expect(item(input(), 'C-deed4').text).toContain('4510 is entered but is not on 1 diagram')
    expect(item(input(), 'C-deed2')).toMatchObject({ status: 'attention', step: 'project-setup' })
  })

  const pagesWith = (from: string, to: string) => [FIELD, FIELD1, LIST, CALCS, AREA, REPORT, DIAGRAM, PLAN].map((p) => p.replace(from, to))
  it.each([
    ['a co-ordinate a centimetre off on the list', '101  SLB  -103 539.95', '101  SLB  -103 539.96', 'A5'],
    ['a calculations page that does not hold the beacon', '101  SLB  -103', '107  SLB  -103', 'A5'],
    ['a beacon missing from the list', '101  SLB  -103 539.95  +2 176 637.67  12mm iron peg in concrete  P  E1', '', 'A5'],
    ['a found beacon listed as placed', '97Z  -103 490.74  +2 176 499.20  12mm iron peg in concrete  F', '97Z  -103 490.74  +2 176 499.20  12mm iron peg in concrete  P', 'A9'],
    ['the list out of order', '101  SLA  -103 527.82', '101  SLD  -103 527.82', 'A8'],
    ['an undated observation', '-103539.950  2176637.670  P  30/09/2026', '-103539.950  2176637.670  P  ', 'A2'],
    ['a road without a width', '', '', 'B9'],
    ['a beacon not named on the working plan', 'SLA  SLB  SLC', 'SLA  SLC', 'B6'],
    ['a scale SI 727 does not prescribe', 'Scale 1 : 4000', 'Scale 1 : 4500', 'C16'],
    ['a diagram co-ordinate off', '- 103 494,17', '- 103 494,18', 'C3'],
    ['a figure lettered otherwise than its sides', 'A.B.C.D.E.A', 'A.B.C.E.D.A', 'C5'],
    ['a side that does not fit its co-ordinates', 'BC  103,03', 'BC  103,13', 'C6'],
    ['an area that is not the figure\'s', '1,3083 hectares', '1,3183 hectares', 'C8'],
    ['another description of a beacon', 'A, B, C, D, E : 12mm iron peg in concrete', 'A, B, C, D, E : 20mm pipe', 'C13'],
    ['another district', 'district of Selukwe', 'district of Gwelo', 'C29'],
  ])('finds %s', (what, from, to, key) => {
    const i = input({}, pagesWith(from, to))
    if (what.startsWith('a road')) i.steps['survey-plan'].sideAnnotations[1][2] = { ...road, widthM: '' }
    if (what.startsWith('the list')) i.check.points![0].name = 'SLD'
    expect(item(i, key).status).toBe('attention')
  })

  it('does not ask for a date or a calculations page of official control in the field file', () => {
    const i = input({}, pagesWith('SLA  -103527.820  2176499.960  P  30', '332/S  ABERFOYLE  TRIG  -95602.280  2176681.810\nSLA  -103527.820  2176499.960  P  30'))
    i.check.points!.push(at('332/S', '', -95602.28, 2176681.81, 'Aberfoyle'))
    expect(item(i, 'A2').status).toBe('passed')
    expect(item(i, 'A5').status).toBe('passed')
  })

  it('asks about found beacons the record does not compare, and about a side with no neighbour', () => {
    const i = input()
    i.check.points![0].status = 'F'
    expect(item(i, 'A18')).toMatchObject({ status: 'attention', step: 'found-beacons' })
    expect(item(input(), 'B8').text).toContain('973: 97Z-SLA')
  })
  it('says once what the print check found, under its item or as a notice', () => {
    const i = input()
    i.check.findings = [{ level: 'error', code: 'CONNECTION_DISTANCE_MISMATCH', message: 'the tie is wrong' }, { level: 'error', code: 'stale-copy', message: 'the report is stale' }]
    const { sections, notices } = checkRecordAgainstForm(i)!
    expect(sections.flatMap((s) => s.items).find((x) => x.key === 'C7')).toMatchObject({ status: 'attention', text: 'the tie is wrong.' })
    expect(notices.map((n) => n.text)).toContain('The report is stale.')
    expect(notices.some((n) => /tie is wrong/.test(n.text))).toBe(false)
  })
  it('names what was saved after the record was made, and the papers not held', () => {
    const i = input({ files: [{ name: 'x.pdf', relDir: 'output/diagrams' }] })
    i.steps['report-on-survey'] = { last_modified: '2026-12-30T00:00:00Z' }
    const text = checkRecordAgainstForm(i)!.notices.map((n) => n.text).join(' ')
    expect(text).toContain('Saved since this record was made: Report on Survey.')
    expect(text).toContain('Permit/Instruction and layout, Beacon receipt, Searches')
    expect(item(i, 'A21')).toMatchObject({ status: 'attention', step: 'project-setup' })
    expect(item(input({ files: [] }), 'A21').status).toBe('confirm')
  })
  it('counts the results', () => {
    const { sections } = checkRecordAgainstForm(input())!
    expect(Object.values(tally(sections)).reduce((a, b) => a + b)).toBe(81)
  })
})
