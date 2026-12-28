import { describe, it, expect } from 'vitest'
import { recordFreshness } from '../recordFreshness'

const points = [
  { name: '102B', status: 'F', y: -103469.557, x: 2176631.444 },
  { name: '97Z', status: 'F', y: -103490.745, x: 2176499.2 },
  { name: 'SLE', status: 'P', y: -103495.1, x: 2176765.3 },
]
const found = (beaconId: string, y: number, x: number) => ({ beaconId, status: 'found', currentCoordinates: { y, x } })

describe('recordFreshness', () => {
  it('passes a report that agrees with the Co-ordinate List at 2 dp', () => {
    const r = recordFreshness({ points, reportBeacons: [found('102B', -103469.56, 2176631.44), found('97Z', -103490.74, 2176499.2)] })
    expect(r.problems).toEqual([])
  })

  it('stops on a report beacon no longer in the survey', () => {
    const r = recordFreshness({ points, reportBeacons: [found('REMA', -103493.38, 2176701.33)] })
    expect(r.problems).toHaveLength(1)
    expect(r.problems[0]).toMatch(/lists REMA, no longer a point of this survey/)
  })

  it('stops on a beacon reported found that is now placed', () => {
    const r = recordFreshness({ points, reportBeacons: [found('SLE', -103495.1, 2176765.3)] })
    expect(r.problems[0]).toMatch(/SLE as found; the Co-ordinate List now records it as placed/)
  })

  it('does not hold a beacon the comparison set aside to the list', () => {
    const r = recordFreshness({ points, reportBeacons: [{ ...found('SLE', -103490, 2176760), adopted: false }] })
    expect(r.problems).toEqual([])
  })

  it('stops on a comparison holding co-ordinates the list no longer gives', () => {
    const r = recordFreshness({ points, reportBeacons: [found('102B', -103469.6, 2176631.44)] })
    expect(r.problems[0]).toMatch(/102B \(compared at Y -103469\.60, X 2176631\.44; the Co-ordinate List gives Y -103469\.56/)
  })

  it('does not count a found point left out of the report', () => {
    expect(recordFreshness({ points, reportBeacons: [found('102B', -103469.56, 2176631.44)] }).problems).toEqual([])
  })

  it('stops on a servitude naming a stand or beacon no longer in the survey', () => {
    const r = recordFreshness({
      points, parcelIds: ['1343', '1344'],
      servitudes: [
        { subjectId: '1343', adjoiningSubjectId: '1344', fromBeacon: '102B', toBeacon: '97Z' },
        { subjectId: '1345', adjoiningSubjectId: '1344', fromBeacon: '102B', toBeacon: 'X9' },
      ],
    })
    expect(r.problems).toHaveLength(1)
    expect(r.problems[0]).toMatch(/servitude 102B-X9 names a stand or beacon/)
  })

  it("holds the DSG Certificate's stand numbers, not its wording, to the survey", () => {
    const reworded = recordFreshness({ points, dsgSurveyOf: 'STAND 973 SHURUGWI TOWNSHIP, SELUKWE DISTRICT.', dsgSurveyOfNow: 'Stand 973  Shurugwi Township, Selukwe District' })
    expect(reworded.problems).toEqual([])
    const changed = recordFreshness({ points, dsgSurveyOf: 'STANDS 1343-1345 SEBANGA PARK TOWNSHIP', dsgSurveyOfNow: 'STANDS 1343-1345, 1694 SEBANGA PARK TOWNSHIP' })
    expect(changed.problems[0]).toMatch(/DSG Certificate is of "STANDS 1343-1345 SEBANGA PARK TOWNSHIP"; the survey's stands now make it "STANDS 1343-1345, 1694/)
  })

  it('holds the land the DSG Certificate names to the survey, the numbers being the same (Testvale)', () => {
    const renamed = recordFreshness({ points, dsgSurveyOf: 'LOTS 1-2 OF TESTVALE OF LOT 7 OF TESTVALE, GWELO DISTRICT', dsgSurveyOfNow: 'LOTS 1-2 OF LOT 7 OF TESTVALE, GWELO DISTRICT' })
    expect(renamed.problems).toHaveLength(1)
    expect(renamed.problems[0]).toMatch(/the survey's land is now named "LOTS 1-2 OF LOT 7 OF TESTVALE, GWELO DISTRICT"/)
  })

  it('lets the surveyor reword the land: generic words, the district, case and punctuation', () => {
    const ok = (was: string, now: string) => recordFreshness({ points, dsgSurveyOf: was, dsgSurveyOfNow: now }).problems
    expect(ok('Lots 1 and 2 of Lot 7 of Testvale.', 'LOTS 1-2 OF LOT 7 OF TESTVALE, GWELO DISTRICT')).toEqual([])
    expect(ok('STAND 973 SHURUGWI', 'STAND 973 SHURUGWI TOWNSHIP, SELUKWE DISTRICT')).toEqual([])
    expect(ok('STANDS 403-405 BRACKENHURST TOWNSHIP OF STAND 87', 'STANDS 403-405 BRACKENHURST TOWNSHIP OF STAND 87 BRACKENHURST TOWNSHIP'))
      .toHaveLength(1)
  })
})
