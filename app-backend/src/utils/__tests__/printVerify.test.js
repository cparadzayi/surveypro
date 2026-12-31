/**
 * The pre-print check reads what a document prints and holds it to the project's data (banker's rounding, 2 dp).
 * Run: cd app-backend && node --experimental-vm-modules node_modules/jest/bin/jest.js printVerify
 */
import { describe, test, expect } from '@jest/globals'
import { verifyPrinted, printedCoordinates, allowedFigures, printedConnections, letteredDistances, alignmentFindings, srNumberFindings, mostProbableFigures, submittedPages } from '../printVerify.js'

const points = [
  { name: '86B', status: 'F', y: -85728.702, x: 2143972.144 },
  { name: '86C', status: 'F', y: -85633.03, x: 2144068.004 },
  { name: 'RM7', status: 'F', y: -85905.845, x: 2144178.569 },   // a half: banker's gives .84, half-up .85
  { name: 'SD1', status: 'P', y: -85765.137, x: 2144017.161 },
]
const codes = (f, level) => f.filter((x) => !level || x.level === level).map((x) => x.code)

const clean = [
  '86B -85728.702 2143972.144 F', '86C -85633.030 2144068.004 F', 'RM7 -85905.845 2144178.569 F', 'SD1 -85765.137 2144017.161 P',
  '86B -85 728.70 +2 143 972.14', '86C -85 633.03 +2 144 068.00', 'RM7 -85 905.84 +2 144 178.57', 'SD1 -85 765.14 +2 144 017.16',
].join('\n')

describe('printedCoordinates', () => {
  test('reads the formats the documents use and ignores small figures', () => {
    const v = printedCoordinates('- 85 633,03  +2 144 068.00  -85633.030  40.35  4 047').map((c) => c.value)
    expect(v).toEqual([85633.03, 2144068, 85633.03])
  })
})

describe('allowedFigures', () => {
  test('a half rounds to even: -85905.845 prints as .84, not .85', () => {
    const a = allowedFigures(points)
    expect(a.has('85905.84')).toBe(true)
    expect(a.has('85905.85')).toBe(false)
    expect(a.has('85905.845')).toBe(true)
  })
})

describe('verifyPrinted', () => {
  test('a document that prints the stored figures, banker-rounded, has no errors', () => {
    expect(codes(verifyPrinted({ text: clean, points }), 'error')).toEqual([])
  })

  test('template beacons are an error (BM 001 - BM 008 reached the Surveyor-General once)', () => {
    const f = verifyPrinted({ text: `${clean}\nBM 001 50000.000 2200000.000`, points })
    expect(codes(f, 'error')).toContain('TEMPLATE_DATA')
  })

  test('a real beacon printed 0.01 m off is an error (the diagram/list disagreement)', () => {
    const f = verifyPrinted({ text: `${clean}\n- 85 633,04 + 2 144 068,00`, points })
    expect(f.find((x) => x.code === 'NEAR_MISS').message).toMatch(/86C/)
  })

  test('half-up rounding of a half is caught', () => {
    const f = verifyPrinted({ text: `${clean}\nRM7 -85 905.85`, points })
    expect(codes(f, 'error')).toContain('NEAR_MISS')
  })

  test('a figure that is no beacon of the survey is a warning to review, not an error', () => {
    const f = verifyPrinted({ text: `${clean}\n50000.013`, points })
    expect(codes(f, 'warning')).toContain('UNKNOWN_FIGURE')
    expect(codes(f, 'error')).toEqual([])
  })

  test('control figures passed in are legitimate', () => {
    const f = verifyPrinted({ text: `${clean}\n-81572.343`, points, extraFigures: [-81572.343] })
    expect(codes(f)).not.toContain('UNKNOWN_FIGURE')
  })

  test('a Beacon Comparison with none saved is an error', () => {
    const f = verifyPrinted({ text: `${clean}\nBEACON COMPARISON REPORT`, points, comparisonNames: [] })
    expect(codes(f, 'error')).toContain('COMPARISON_NOT_SAVED')
  })

  test("the Beacon Comparison's survey column is held to the field data and its figures are not flagged", () => {
    const comparison = [
      { name: '86B', yH: -85728.77, xH: 2143972.22, yS: -85728.7, xS: 2143972.14 },   // the list's own figures: fine
      { name: 'RM7', yH: -85905.9, xH: 2144178.63, yS: -85905.85, xS: 2144178.57 },  // .845 rounded half-up
      { name: '86C', yH: -85633.12, xH: 2144068.03, yS: -85633.09, xS: 2144068 },    // 6 cm off the field value
    ]
    const text = `${clean}\nBEACON COMPARISON REPORT\n86B -85728.770 2143972.220 -85728.700 2143972.140`
    const f = verifyPrinted({ text, points, comparison })
    expect(f.filter((x) => x.code === 'COMPARISON_SURVEY_ROUNDING').map((x) => x.message)).toEqual([expect.stringMatching(/RM7/)])
    expect(f.filter((x) => x.code === 'COMPARISON_SURVEY_MISMATCH').map((x) => x.message)).toEqual([expect.stringMatching(/86C/)])
    expect(codes(f)).not.toContain('NEAR_MISS')
    expect(codes(f)).not.toContain('UNKNOWN_FIGURE')
  })

  describe('connections (Brackenhurst 403: SD2 -> 87C)', () => {
    const conPoints = [
      ...points,
      { name: 'SD2', status: 'P', y: -85774.379, x: 2144120.221 },
      { name: '87C', status: 'F', y: -85816.243, x: 2144078.189 },
    ]
    const calcs = [
      'Connecting data', 'Stand 403: SD2 to 87C',
      'SD2  Y -85774.38  X +2144120.22', '87C  Y -85816.24  X +2144078.19',
      'dY -41.86  dX -42.03', 'Direction 224 53 00  Distance 59.32 m',
    ].join('\n')
    const diagram = (d) => `DEDUCTIONS FROM THIS DIAGRAM ARE MADE ON THE BACK HEREOF\nE\n${d}\nKlein Road 25,19m`

    test('reads the Connecting data and the lettered distances', () => {
      expect(printedConnections(calcs)).toEqual([{ stand: '403', from: 'SD2', to: '87C', directionSec: 224 * 3600 + 53 * 60, distance: 59.32 }])
      expect(letteredDistances(diagram('59,32m'))).toEqual([59.32, 25.19])
      expect(letteredDistances('E  2 303,81m')).toEqual([2303.81])
    })

    test('a diagram lettering the distance the co-ordinates give passes', () => {
      const f = verifyPrinted({ text: `${clean}\n${calcs}\n${diagram('59,32m')}`, points: conPoints })
      expect(codes(f).filter((c) => c.startsWith('CONNECTION'))).toEqual([])
    })

    test('a diagram drawn before 87C moved (59,37m) is an error', () => {
      const f = verifyPrinted({ text: `${clean}\n${calcs}\n${diagram('59,37m')}`, points: conPoints })
      expect(f.find((x) => x.code === 'CONNECTION_LETTERED_MISMATCH').message).toMatch(/59,37m.*SD2 to 87C.*59\.32/)
      expect(codes(f, 'warning')).toContain('CONNECTION_NOT_LETTERED')
    })

    test('Connecting data with a stale distance or direction is an error', () => {
      const stale = calcs.replace('Distance 59.32', 'Distance 59.37').replace('224 53 00', '224 40 00')
      const f = verifyPrinted({ text: `${clean}\n${stale}`, points: conPoints })
      expect(codes(f, 'error')).toEqual(expect.arrayContaining(['CONNECTION_DISTANCE_MISMATCH', 'CONNECTION_DIRECTION_MISMATCH']))
    })

    test('a direction worked out from the stored 3 dp co-ordinates (224 53 07) is an error: the record works from the 2 dp list', () => {
      const f = verifyPrinted({ text: `${clean}
${calcs.replace('224 53 00', '224 53 07')}`, points: conPoints })
      expect(codes(f, 'error')).toContain('CONNECTION_DIRECTION_MISMATCH')
    })

    test("a diagram saved on its own is held to the record's connections, and need not list every point", () => {
      const f = verifyPrinted({
        text: diagram('59,37m'), points: conPoints, listsAllPoints: false,
        extraConnections: [{ stand: '403', from: 'SD2', to: '87C' }],
      })
      expect(codes(f, 'error')).toEqual(['CONNECTION_LETTERED_MISMATCH'])
      expect(codes(f)).not.toContain('POINT_NOT_PRINTED')
    })
  })

  describe('SI 727 Section 16(5) findings', () => {
    const r = (band) => ({ beacon: 'SD3', from: '86C', to: '87D', offset: 0.3, d: 67.08, nearest: '87D', limit: 0.077, moveLimit: 0.094, band })
    test('must be corrected is an error, need not be moved a warning, on line nothing', () => {
      const text = 'Beacons on line (SI 727, Section 16(5))'
      expect(alignmentFindings([r('correct')], text).map((f) => [f.level, f.code])).toEqual([['error', 'ALIGNMENT_CORRECT']])
      expect(alignmentFindings([r('may-stay')], text).map((f) => [f.level, f.code])).toEqual([['warning', 'ALIGNMENT_MAY_STAY']])
      expect(alignmentFindings([r('on-line')], text)).toEqual([])
    })
    test('a record that does not state the check is told to be regenerated', () => {
      expect(alignmentFindings([r('on-line')], 'CALCULATIONS').map((f) => f.code)).toEqual(['ALIGNMENT_NOT_STATED'])
      expect(alignmentFindings([], 'CALCULATIONS')).toEqual([])
    })
  })

  describe('the issued S.R. number', () => {
    test('a document still printing the space for it is an error once it is issued', () => {
      const f = srNumberFindings('188/2026', 'S.R. No: .... / 2026\nS.R. No. 188/2026')
      expect(f.map((x) => [x.level, x.code])).toEqual([['error', 'SR_NOT_INSERTED']])
    })
    test('a document that prints it passes; nothing is asked before it is issued', () => {
      expect(srNumberFindings('188/2026', 'S.R. No: 188/2026')).toEqual([])
      expect(srNumberFindings('', 'S.R. No: .... / 2026')).toEqual([])
      expect(srNumberFindings('188/2026', 'no number here').map((x) => x.code)).toEqual(['SR_NOT_PRINTED'])
    })
  })

  test('a point missing from the document is reported', () => {
    const f = verifyPrinted({ text: '86B -85 728.70 +2 143 972.14', points })
    expect(codes(f, 'warning')).toContain('POINT_NOT_PRINTED')
  })
})

describe('connecting data of a parcel that is not a stand', () => {
  test('a lot is headed by its own name and is still read (and the older "Stand LOT B" heading)', () => {
    const row = '\n  R1\n  FSB\n  Direction 224 56 00  Distance 2303.81 m'
    expect(printedConnections(`LOT B: R1 to FSB${row}`)).toMatchObject([{ stand: 'LOT B', from: 'R1', to: 'FSB', distance: 2303.81 }])
    expect(printedConnections(`Stand LOT B: R1 to FSB${row}`)).toMatchObject([{ stand: 'LOT B' }])
    expect(printedConnections(`Stand 403: SD2 to 87C${row}`)).toMatchObject([{ stand: '403' }])
  })
})

// Masunungure (Dec 2026): a Beacon Comparison against S.R. 3411 (1947), whose co-ordinates are in a local system, with
// A9 set aside. The record printed three figures 1-2 cm off a beacon's (the carried co-ordinates of the fit) and the
// schedule's dY/dX, and the check failed it.
describe('figures the record works out from the comparison', () => {
  const comparison = [
    ['A10', 16347.77, 14833.59, -91494.97, 2148438.69], ['A11', 16337.89, 14817.49, -91505.00, 2148422.71],
    ['A1', 16459.81, 15016.17, -91381.19, 2148620.22], ['A5', 16137.54, 15213.38, -91701.45, 2148820.48],
    ['A4', 16218.11, 15164.08, -91621.34, 2148770.48], ['A9', 16267.20, 14882.90, -91574.84, 2148488.63],
    ['PG7', 16410.72, 15297.35, -91427.58, 2148901.77], ['PG6', 16330.15, 15346.66, -91507.47, 2148952.07],
  ].map(([name, yH, xH, yS, xS]) => ({ name, yH, xH, yS, xS }))
  const pts = comparison.map((c) => ({ name: c.name, status: 'F', y: c.yS, x: c.xS }))
  const page = [
    'Most probable position of beacons set aside',
    'Swing -0°33\'41" Shift dY -107987.31 dX +2133766.03',
    'Beacons adopted Beacon Survey Y Survey X Carried Y Carried X dY dX Diff. m',
    'A11 -91505.00 +2148422.71 -91505.00 +2148422.72 +0.00 -0.01 0.01',
    'A5 -91701.45 +2148820.48 -91701.47 +2148820.55 +0.02 -0.07 0.07',
    'A4 -91621.34 +2148770.48 -91621.38 +2148770.46 +0.04 +0.02 0.05',
    ...['A10', 'A1', 'PG7', 'PG6'].map((n) => `${n} -1.00 +1.00 -1.00 +1.00 +0.00 +0.00 0.00`),
    'A9 Original Y +16267.20 X +14882.90 Most probable position Y -91575.05 X +2148488.82',
  ].join('\n')
  const r2 = (v) => (Math.sign(v) * Math.round(Math.abs(v) * 100) / 100).toFixed(2)

  test('the carried co-ordinates, the shift and the most probable position are worked out again', () => {
    const figs = mostProbableFigures(page, comparison).map(r2)
    expect(figs).toEqual(expect.arrayContaining(['-107987.31', '2133766.03', '-91621.38', '2148770.46', '-91575.05', '2148488.82']))
  })

  test('with them the page is clean; without them its figures read as near misses', () => {
    const without = verifyPrinted({ text: page, points: pts, comparison })
    expect(codes(without, 'error')).toContain('NEAR_MISS')
    const withFigs = verifyPrinted({ text: page, points: pts, comparison, extraFigures: mostProbableFigures(page, comparison) })
    expect(codes(withFigs)).not.toContain('NEAR_MISS')
    expect(codes(withFigs)).not.toContain('UNKNOWN_FIGURE')
  })

  test('no page, or a page whose adopted beacons are not the comparison, gives nothing', () => {
    expect(mostProbableFigures('Co-ordinate List', comparison)).toEqual([])
    expect(mostProbableFigures('Most probable position of beacons set aside\nX1 -1.00 +1.00 -1.00 +1.00', comparison)).toEqual([])
  })

  test("the schedule's dY and dX against a local system are not flagged", () => {
    const text = 'BEACON COMPARISON REPORT\nA10 16347.77 14833.59 -91494.97 2148438.69 -107842.74 2133605.10 0.059'
    const f = verifyPrinted({ text, points: pts, comparison, comparisonNames: comparison.map((c) => c.name) })
    expect(codes(f)).not.toContain('UNKNOWN_FIGURE')
    expect(codes(f)).not.toContain('NEAR_MISS')
  })
})

describe('submitted papers', () => {
  test('the pages the record notes as submitted are known', () => {
    expect(submittedPages('submitted-papers:41-58')).toEqual({ from: 41, to: 58 })
    expect(submittedPages('')).toBeNull()
    expect(submittedPages(undefined)).toBeNull()
  })
})
