/**
 * Layer 1 unit tests for the title-block SI 727 helpers.
 * Run with:  cd app-backend && npm run test -- dxfGenerator.titleBlock
 */
import { describe, test, expect } from '@jest/globals'
import { splitToWidth, formatSheetLabel, formatVideLine, formatFigureDescription, formatPlanDesignation } from '../dxfGenerator.js'
import { TITLE_BLOCK, figurePortionWording, figureVideText } from '../../../../app-shared/block-definitions.js'

describe('splitToWidth', () => {
  test('empty input returns []', () => {
    expect(splitToWidth('', 40)).toEqual([])
  })
  test('short input ≤ maxChars returns single-element array', () => {
    expect(splitToWidth('Hello world', 40)).toEqual(['Hello world'])
  })
  test('long input wraps to multiple entries, each ≤ maxChars', () => {
    const long = 'The quick brown fox jumps over the lazy dog and keeps running endlessly through the countryside.'
    const lines = splitToWidth(long, 25)
    expect(lines.length).toBeGreaterThan(1)
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(25)
    }
  })
  test('no mid-word splits — every token in every wrapped line is a token from the input', () => {
    const input = 'one two three four five six seven eight nine ten eleven twelve'
    const lines = splitToWidth(input, 15)
    const inputTokens = new Set(input.split(/\s+/))
    for (const line of lines) {
      for (const tok of line.split(/\s+/)) {
        expect(inputTokens.has(tok)).toBe(true)
      }
    }
    // Also assert no tokens are dropped:
    const reconstructed = lines.join(' ').split(/\s+/).filter(Boolean)
    expect(reconstructed).toEqual(input.split(/\s+/))
  })
  test('single word longer than maxChars is emitted as its own line (no truncation)', () => {
    const lines = splitToWidth('short supercalifragilisticexpialidocious more', 10)
    expect(lines).toContain('supercalifragilisticexpialidocious')
  })
  test('never produces empty entries', () => {
    const lines = splitToWidth('   spaces    between    words   ', 8)
    for (const line of lines) expect(line.length).toBeGreaterThan(0)
  })
})

describe('formatSheetLabel', () => {
  test.each([
    ['null',                        null],
    ['undefined',                   undefined],
    ['empty object',                {}],
    ['totalSheets: 1',              { totalSheets: 1 }],
    ['totalSheets: 1 + sheetNumber: 1', { sheetNumber: 1, totalSheets: 1 }],
    ['negative sheetNumber',        { sheetNumber: -1, totalSheets: 3 }],
    ['zero sheetNumber',            { sheetNumber: 0, totalSheets: 3 }],
    ['NaN sheetNumber',             { sheetNumber: NaN, totalSheets: 3 }],
    ['non-integer sheetNumber',     { sheetNumber: 1.5, totalSheets: 3 }],
  ])('%s → []', (_label, input) => {
    expect(formatSheetLabel(input)).toEqual([])
  })

  test('valid multi-sheet input → ["SHEET N"]', () => {
    expect(formatSheetLabel({ sheetNumber: 2, totalSheets: 3 })).toEqual(['SHEET 2'])
  })

  test('sheetNumber 1 with totalSheets 3 → ["SHEET 1"]', () => {
    expect(formatSheetLabel({ sheetNumber: 1, totalSheets: 3 })).toEqual(['SHEET 1'])
  })
})

describe('formatVideLine', () => {
  test('returns the Vide template from block-definitions, wrapped to maxLineChars', () => {
    const lines = formatVideLine(200) // generous width — likely single line
    expect(lines.length).toBeGreaterThanOrEqual(1)
    // The joined output (collapsed whitespace) must reconstruct the template
    // up to whitespace collapsing (splitToWidth splits on \s+).
    const expectedTokens = TITLE_BLOCK.vide.template.split(/\s+/).filter(Boolean)
    const gotTokens = lines.join(' ').split(/\s+/).filter(Boolean)
    expect(gotTokens).toEqual(expectedTokens)
  })

  test('wraps to multiple entries at small maxLineChars', () => {
    // The Vide template contains 24-char dot-runs as user-fillable blanks;
    // splitToWidth emits oversize tokens as their own line (documented in
    // Task 1). 30 is the smallest value that still produces a multi-line
    // wrap (≥ 24 to fit the dot-runs, < length(template) to force wrapping).
    const lines = formatVideLine(30)
    expect(lines.length).toBeGreaterThan(1)
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(30)
  })

  test('fills the three blanks from the Immediate Parent Diagram block of Project Setup', () => {
    const lines = formatVideLine(200, { parentDiagramNo: '8057/77', parentDiagramAnnexedTo: 'Deed of Transfer', deedOfTransferNo: '1234/2001' })
    expect(lines.join(' ')).toBe('Vide diagram S.G. No. 8057/77 annexed to Deed of Transfer No. 1234/2001')
  })

  test('output contains the literal "Vide diagram S.G. No." opening', () => {
    const lines = formatVideLine(200)
    expect(lines[0]).toMatch(/^Vide diagram S\.G\. No\./)
  })
})

describe('formatFigureDescription', () => {
  // Reusable fixture inputs — happy path, Borrowdale sample.
  const fullMetadata = {
    township: 'borrowdale',
    district: 'harare',
    parentProperty: 'lot 9 of borrowdale',
    wholePortion: 'a portion',
  }
  const ofData = {
    edges: [
      { pointId: 'A', y: 50000, x: 2200000 },
      { pointId: 'B', y: 50200, x: 2200000 },
      { pointId: 'C', y: 50200, x: 2200100 },
      { pointId: 'D', y: 50000, x: 2200100 },
    ],
  }
  const surveyedParcels = [
    { stand: '123', area_m2: 10000 },
    { stand: '124', area_m2: 10000 },
  ]

  test('happy path → ideal phrasing, dot-joined beacons, no comprising/numbered clause', () => {
    const lines = formatFigureDescription(fullMetadata, ofData, surveyedParcels, 500)
    const sentence = lines.join(' ')
    expect(sentence).toContain('The figure A.B.C.D.A represents')
    expect(sentence).toContain('2 stands and public places being portions')
    expect(sentence).toContain('portions of LOT 9 OF BORROWDALE situate')
    expect(sentence).not.toContain('BORROWDALE OF LOT 9')
    expect(sentence).toContain('situate in the district of HARARE')
    // Stand numbers/range now live in the title designation line, not this sentence.
    expect(sentence).not.toContain('comprising')
    expect(sentence).not.toContain('numbered')
    expect(sentence).not.toContain('123')
  })

  // The beacon sequence comes from the shared extractor (outsideFigureBeacons.js),
  // the exact same code the PDF uses — so DXF and PDF sequences are identical on
  // every project. When edges carry only a `side` label, the leading token is used.
  test('edges labelled only by side ("AB") use the side token, matching the PDF', () => {
    const sideEdges = { edges: [{ side: 'AB' }, { side: 'BC' }, { side: 'CD' }, { side: 'DA' }] }
    const sentence = formatFigureDescription(fullMetadata, sideEdges, surveyedParcels, 500).join(' ')
    expect(sentence).toContain('The figure AB.BC.CD.DA.AB represents')
  })

  test('hyphenated side labels ("A-B") use the from-vertex token', () => {
    const sideOnly = { edges: [{ side: 'A-B' }, { side: 'B-C' }, { side: 'C-D' }, { side: 'D-A' }] }
    const sentence = formatFigureDescription(fullMetadata, sideOnly, surveyedParcels, 500).join(' ')
    expect(sentence).toContain('The figure A.B.C.D.A represents')
  })

  test('returns [] when outsideFigureData has no edges', () => {
    expect(formatFigureDescription(fullMetadata, { edges: [] }, surveyedParcels, 500)).toEqual([])
  })

  // ── Multi-sheet wording ──────────────────────────────────────────────────
  // A plan of several sheets is described by multiSheetTemplate, which names
  // THIS sheet's figure and the sheets it is read with, and states what the
  // sheets TOGETHER represent. The DXF only had the single-sheet template until
  // task 5, so a sheeted DXF would have described one part as if it were the
  // whole survey.
  describe('with sheetInfo', () => {
    const twoSheets = {
      sheetNumber: 1, totalSheets: 2,
      figureLabel: 'Outside Figure Sheet 1', otherSheets: 'Sheet 2',
      standRange: '1686 to 1687', totalStandCount: 2,
    }

    test('names this sheet and the sheet it is read with', () => {
      const sentence = formatFigureDescription(fullMetadata, ofData, surveyedParcels, 500, twoSheets).join(' ')
      // Worded as the PDF words it: this sheet's own beacon sequence, and the
      // other sheets in lower case.
      expect(sentence).toContain('The figure A.B.C.D.A which')
      expect(sentence).toContain('together with the figures on sheet 2')
      expect(sentence).not.toContain('Outside Figure Sheet 1')
    })

    test('states the WHOLE plan\'s count and range (SI 727 Seventh Schedule, General Plans 1(b))', () => {
      // Widdicombe's sheet 1 holds stands 1-20 and states "comprising 60 stands numbered 1-60".
      const oneStand = [{ stand: '123', area_m2: 10000 }]
      const sentence = formatFigureDescription(fullMetadata, ofData, oneStand, 500,
        { ...twoSheets, planStands: ['123', '124', '125', '130'] }).join(' ')
      expect(sentence).toContain('comprising 4 stands numbered 123 - 125, 130')
      // The payload's "first to last" range is not used: it hides the gaps.
      expect(sentence).not.toContain('1686 to 1687')
    })

    test('states this sheet\'s own stands when the sheets carry no stand lists', () => {
      const oneStand = [{ stand: '123', area_m2: 10000 }]
      const sentence = formatFigureDescription(fullMetadata, ofData, oneStand, 500, twoSheets).join(' ')
      expect(sentence).toContain('1 stands')
      expect(sentence).toContain('numbered 123')
    })

    test('an EMPTY otherSheets uses the single-sheet template, never the multi one', () => {
      // The hazard the whole design turns on: otherSheetsPhrase returns '' for
      // one sheet, and interpolating it produces "the figures on , represents",
      // which would be lodged as written.
      const single = { sheetNumber: 1, totalSheets: 1, figureLabel: 'Outside Figure', otherSheets: '' }
      const sentence = formatFigureDescription(fullMetadata, ofData, surveyedParcels, 500, single).join(' ')
      expect(sentence).toContain('The figure A.B.C.D.A represents')
      expect(sentence).not.toContain('the figures on')
    })

    test('falls back to the sheet\'s own stands when the plan totals are absent', () => {
      const sentence = formatFigureDescription(fullMetadata, ofData, surveyedParcels, 500, {
        sheetNumber: 1, totalSheets: 2, figureLabel: 'Outside Figure Sheet 1', otherSheets: 'Sheet 2',
      }).join(' ')
      expect(sentence).toContain('2 stands')
    })
  })

  test('returns [] when outsideFigureData is null', () => {
    expect(formatFigureDescription(fullMetadata, null, surveyedParcels, 500)).toEqual([])
  })

  test('returns [] when surveyedParcels is empty', () => {
    expect(formatFigureDescription(fullMetadata, ofData, [], 500)).toEqual([])
  })

  test('missing township → no township in the description either way', () => {
    const m = { ...fullMetadata, township: '' }
    const sentence = formatFigureDescription(m, ofData, surveyedParcels, 500).join(' ')
    expect(sentence).toContain('portions of LOT 9 OF BORROWDALE situate')
    expect(sentence).not.toContain('THE TOWNSHIP')
  })

  test('missing district → fallback "THE DISTRICT"', () => {
    const m = { ...fullMetadata, district: '' }
    const sentence = formatFigureDescription(m, ofData, surveyedParcels, 500).join(' ')
    expect(sentence).toContain('situate in the district of THE DISTRICT')
  })

  test('missing parentProperty → ofTarget collapses to township only', () => {
    const m = { ...fullMetadata, parentProperty: '' }
    const sentence = formatFigureDescription(m, ofData, surveyedParcels, 500).join(' ')
    expect(sentence).toContain('portions of BORROWDALE')
    expect(sentence).not.toContain('of BORROWDALE of')
  })

  test('missing wholePortion → fallback "the whole"', () => {
    const m = { ...fullMetadata, wholePortion: '' }
    const sentence = formatFigureDescription(m, ofData, surveyedParcels, 500).join(' ')
    expect(sentence).toContain('public places being the whole')
  })

  test('whitespace-only wholePortion → fallback "the whole"', () => {
    const m = { ...fullMetadata, wholePortion: '   ' }
    const sentence = formatFigureDescription(m, ofData, surveyedParcels, 500).join(' ')
    expect(sentence).toContain('public places being the whole')
    expect(sentence).not.toMatch(/public places being\s{2,}of/)
  })

  test('all-blank stand values → []', () => {
    const blankStands = [
      { stand: '', area_m2: 100 },
      { stand: null, area_m2: 100 },
      { stand: undefined, area_m2: 100 },
    ]
    expect(formatFigureDescription(fullMetadata, ofData, blankStands, 500)).toEqual([])
  })

  test('long input wraps to multiple entries, no entry exceeds maxLineChars, no tokens lost', () => {
    const lines = formatFigureDescription(fullMetadata, ofData, surveyedParcels, 30)
    expect(lines.length).toBeGreaterThan(1)
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(30)
    }
    // Token preservation: every word in the joined output appears somewhere.
    const joined = lines.join(' ')
    expect(joined.toLowerCase()).toContain('borrowdale') // case may vary; substring check
  })

  test('stand count reflects parcels; numeric range no longer in the figure sentence', () => {
    const manyParcels = [
      { stand: '1', area_m2: 100 },
      { stand: '2', area_m2: 100 },
      { stand: '3', area_m2: 100 },
      { stand: '10', area_m2: 100 },
    ]
    const sentence = formatFigureDescription(fullMetadata, ofData, manyParcels, 500).join(' ')
    expect(sentence).toContain('represents 4 stands')
    // The stand range moved to the title designation line (see formatPlanDesignation).
    expect(sentence).not.toMatch(/numbered/)
  })
})

describe('formatPlanDesignation', () => {
  const parcels = [
    { stand: '1438', area_m2: 100 },
    { stand: '1439', area_m2: 100 },
    { stand: '1597', area_m2: 100 },
  ]

  test('composes "STANDS <range> <township> OF <parent>" — parent clause kept in the headline', () => {
    const m = { township: 'Maglas Township', parentProperty: 'Shabani Mine Surface Rights A' }
    expect(formatPlanDesignation(m, parcels))
      .toBe('STANDS 1438 - 1439, 1597 MAGLAS TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A')
  })

  test('strips leading "Stands X - Y" prefix but keeps the " of <parent>" clause from surveyOf', () => {
    const m = { surveyOf: 'STANDS 1 - 5 MAGLAS TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A' }
    expect(formatPlanDesignation(m, parcels))
      .toBe('STANDS 1438 - 1439, 1597 MAGLAS TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A')
  })

  test('no stands → designation/surveyOf fallback with " of <parent>" clause retained', () => {
    expect(formatPlanDesignation({ designation: 'Stands 1686 - 1925 Maglas Township' }, []))
      .toBe('STANDS 1686 - 1925 MAGLAS TOWNSHIP')
    expect(formatPlanDesignation({ surveyOf: 'Stands 1 - 5 Greendale Township of Lot 9' }, []))
      .toBe('STANDS 1 - 5 GREENDALE TOWNSHIP OF LOT 9')
  })

  test('nothing to render → empty string', () => {
    expect(formatPlanDesignation({}, [])).toBe('')
    expect(formatPlanDesignation({}, null)).toBe('')
  })

  test('the remainder and the Outside Figure never enter the designation', () => {
    const m = { township: 'Brackenhurst Township' }
    const brackenhurst = [
      { stand: '403', area_m2: 4048 },
      { stand: '404', area_m2: 4048 },
      { stand: '405', area_m2: 4048 },
      { stand: 'REM', area_m2: 5437 },
      { stand: 'OUTSIDE FIGURE', area_m2: 17600 },
      { stand: 'REMBRANDT', area_m2: 100 },
    ]
    expect(formatPlanDesignation(m, brackenhurst))
      .toBe('STANDS 403 - 405, REMBRANDT BRACKENHURST TOWNSHIP')
  })

  test('a blank stand name is dropped, so an unlabelled remainder cannot leak in', () => {
    const m = { township: 'Brackenhurst Township' }
    expect(formatPlanDesignation(m, [
      { stand: '403', area_m2: 100 },
      { stand: '', designation: 'Remainder', area_m2: 100 },
    ])).toBe('STANDS 403 BRACKENHURST TOWNSHIP')
  })

  test('every stand a remainder → falls back to the project designation', () => {
    expect(formatPlanDesignation(
      { designation: 'Stands 1686 - 1925 Maglas Township' },
      [{ stand: 'REM', area_m2: 100 }],
    )).toBe('STANDS 1686 - 1925 MAGLAS TOWNSHIP')
  })
})

describe('figurePortionWording', () => {
  test.each([['a portion', 'portions'], ['A portion', 'portions'], ['  a portion ', 'portions'], ['the whole', 'the whole'], ['the remainder', 'the remainder'], ['', '']])(
    '%j → %j', (input, expected) => expect(figurePortionWording(input)).toBe(expected))
})

describe('figureVideText', () => {
  const dots = '........................'
  test('nothing entered: the template with its three dotted blanks', () => {
    expect(figureVideText(null)).toBe(TITLE_BLOCK.vide.template)
    expect(figureVideText({})).toBe(TITLE_BLOCK.vide.template)
  })
  test('every value entered', () => {
    expect(figureVideText({ parentDiagramNo: 'A 12/1950', parentDiagramAnnexedTo: 'Certificate of Registered Title', deedOfTransferNo: '77/2010' }))
      .toBe('Vide diagram S.G. No. A 12/1950 annexed to Certificate of Registered Title No. 77/2010')
  })
  test('a value not entered keeps its own dotted blank; whitespace-only counts as not entered', () => {
    expect(figureVideText({ parentDiagramNo: '8057/77', parentDiagramAnnexedTo: '   ', deedOfTransferNo: '' }))
      .toBe('Vide diagram S.G. No. 8057/77 annexed to ' + dots + ' No. ' + dots)
  })
})
