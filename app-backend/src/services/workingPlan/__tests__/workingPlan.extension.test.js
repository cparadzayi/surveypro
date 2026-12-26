import { describe, test, expect } from '@jest/globals'
import { generateWorkingPlan } from '../working-plan.js'

/**
 * The divided figure: a far mark must not shrink the survey it merely stands
 * near. On AUTO a sheet whose outlying reference marks would force the figure
 * one prescribed scale coarser than the survey alone needs instead draws the
 * survey at the finer scale and carries those marks in the MERGED MAP -- the
 * survey's own footprint with them, drawn to scale together, framed close
 * around them in the inset box -- instead of a separate EXTENSION frame.
 * Control the map cannot hold at that scale is carried on the conventional
 * locality sketch, whose schematic positions never pretend to a scale.
 *
 * The rule that governs it, deliberately narrow:
 *   - Ring vertices never move. A beacon a parcel ring (or the remainder ring)
 *     is built from is a corner of the figure, and removing the corner leaves a
 *     boundary that does not close. Only non-ring marks are eligible.
 *   - Only on AUTO. An explicit scale is the surveyor's instruction for the
 *     whole sheet, not a suggestion.
 *   - Only on a SCALE GAP: the outlier must cost the figure at least one
 *     prescribed scale rung, or the reorganisation buys nothing.
 */

/** Texts on a layer, in the order they appear in the file. */
const texts = (dxf, layer) => {
  const lines = dxf.split('\n')
  const out = []
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i] !== '0' || lines[i + 1] !== 'TEXT') continue
    let j = i + 2; const d = {}
    while (j < lines.length - 1 && lines[j] !== '0') { (d[lines[j]] ||= []).push(lines[j + 1]); j += 2 }
    if ((d['8'] || [])[0] === layer) out.push((d['1'] || [''])[0])
  }
  return out
}

/** Text positions for a given string, anywhere on the sheet. */
const at = (dxf, want) => {
  const lines = dxf.split('\n')
  const sets = []
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i] !== '0' || lines[i + 1] !== 'TEXT') continue
    let j = i + 2; const d = {}
    while (j < lines.length - 1 && lines[j] !== '0') { (d[lines[j]] ||= []).push(lines[j + 1]); j += 2 }
    if ((d['1'] || [''])[0] === want) sets.push([+d['10'][0], +d['20'][0]])
  }
  return sets
}

/** INSERT (beacon block) insertion points. */
const inserts = (dxf) => {
  const lines = dxf.split('\n')
  const out = []
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i] === '0' && lines[i + 1] === 'INSERT') {
      let j = i + 2; const d = {}
      while (j < lines.length - 1 && lines[j] !== '0') { (d[lines[j]] ||= []).push(lines[j + 1]); j += 2 }
      out.push([+d['10'][0], +d['20'][0]])
    }
  }
  return out
}

/** Counts of POLYLINE rings on a layer, by vertex count: { 24: n, 4: m, ... }. */
const rings = (dxf, layer) => {
  const lines = dxf.split('\n')
  const counts = {}
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i] !== '0' || lines[i + 1] !== 'POLYLINE') continue
    let j = i + 2; let on = false
    while (j < lines.length - 1 && lines[j] !== '0') {
      if (lines[j] === '8') { on = lines[j + 1] === layer; break }
      j += 2
    }
    if (!on) continue
    let n = 0
    for (let k = i + 2; k < lines.length - 1; k++) {
      if (lines[k] === '0') {
        if (lines[k + 1] !== 'VERTEX') break
        n++
      }
    }
    counts[n] = (counts[n] || 0) + 1
  }
  return counts
}

/** The sheet border, as a closed polygon of sheet points. */
const sheetBorder = (dxf) => {
  const lines = dxf.split('\n')
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i] !== '0' || lines[i + 1] !== 'POLYLINE') continue
    let layer = null
    for (let j = i + 2; j < i + 20; j++) {
      if (lines[j] === '0') break
      if (lines[j] === '8') { layer = lines[j + 1]; break }
    }
    if (layer !== 'SHEET-BORDER') continue
    const v = []
    let inVertex = false
    for (let j = i + 2; j < lines.length - 1; j++) {
      if (lines[j] === '0') {
        if (lines[j + 1] === 'SEQEND') break
        inVertex = lines[j + 1] === 'VERTEX'
      }
      if (inVertex && lines[j] === '10') v.push([+lines[j + 1], +lines[j + 3]])
    }
    return v
  }
  return null
}

/** A small survey: a 100 x 100 m ring, optionally with outlying marks. */
const survey = (rm) => ({
  scale: 'auto',
  beacons: [
    { name: 'A', X: 2144000, Y: -85700, symbol: 'peg', label: 'auto' },
    { name: 'B', X: 2144000, Y: -85600, symbol: 'peg', label: 'auto' },
    { name: 'C', X: 2144100, Y: -85600, symbol: 'peg', label: 'auto' },
    { name: 'D', X: 2144100, Y: -85700, symbol: 'peg', label: 'auto' },
    ...rm,
  ],
  parcels: [{ label: '404', ring: ['A', 'B', 'C', 'D'] }],
  title: ['WORKING PLAN OF', 'Stand 404'],
})

/** Two reference marks 300 m east of the ring: the merged-map case. */
const farMarks = () => [
  { name: 'R1', X: 2144100, Y: -86000, symbol: 'rm', label: 'N' },
  { name: 'R2', X: 2144200, Y: -86000, symbol: 'rm', label: 'S' },
]

describe('generateWorkingPlan — the divided figure', () => {
  test('carries a far non-ring mark in the merged map and draws the survey finer', () => {
    // The 100 m ring alone would fit at 1:1000; holding two marks 300 m east it
    // would be 1:4000. The split gives the survey its own 1:2500 -- the
    // preferred scale, and finer than the 1:4000 the far marks force -- and maps
    // the survey's footprint with both marks, to scale, in the one inset.
    const out = generateWorkingPlan(survey(farMarks()))
    expect(out.scale).toBe(2500)

    // Not main-figure beacons any more ...
    expect(inserts(out.dxf)).toHaveLength(4)
    expect(texts(out.dxf, 'BEACON-TEXT')).toEqual(expect.not.arrayContaining(['R1', 'R2']))
    // ... they map beside the survey's footprint, and the map says its scale.
    expect(out.dxf).toContain('INSET 1 (1:4000)')
    expect(texts(out.dxf, 'INSET')).toContain('R1')
    expect(texts(out.dxf, 'INSET')).toContain('R2')
    // There is no second frame to number: the map IS the locality diagram.
    expect(out.dxf).not.toContain('EXTENSION')

    // 100 m of ground between them at 1:4000 is 25 mm of paper. Measured in
    // PAPER millimetres, not in the file's own units: the DXF carries a position
    // as paper mm times the figure's scale over 1000, so the same 25 mm reads
    // 25 at 1:1000 and 62.5 at 1:2500. Dividing the scale back out is what
    // makes this the map's scale being checked, and not the figure's.
    const p1 = at(out.dxf, 'R1')[0], p2 = at(out.dxf, 'R2')[0]
    const sepMm = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) * 1000 / out.scale
    expect(sepMm).toBeCloseTo(25.0, 0)

    // The map is not just the footprint's blank box: the survey's own corners
    // are drawn inside it at the same true positions, one ring sign each, with
    // the two far marks -- six inset signs in all.
    const r = rings(out.dxf, 'INSET')
    expect(r[24]).toBe(6)

    // Both sit inside the inset box, which sits inside the sheet.
    const box = sheetBorder(out.dxf)
    for (const p of [p1, p2]) {
      expect(p[0]).toBeGreaterThan(Math.min(...box.map((q) => q[0])))
      expect(p[0]).toBeLessThan(Math.max(...box.map((q) => q[0])))
      expect(p[1]).toBeGreaterThan(Math.min(...box.map((q) => q[1])))
      expect(p[1]).toBeLessThan(Math.max(...box.map((q) => q[1])))
    }
  })

  test('a lone far mark still gets a measured map, with the survey for a scale', () => {
    // One mark alone cannot define a scale by itself -- but a far mark in the
    // merged map is never alone: the survey's footprint measures with it, so
    // the map can always promise a scale, and does.
    const out = generateWorkingPlan(survey([farMarks()[0]]))
    expect(out.scale).toBe(2500)
    expect(out.dxf).toContain('INSET 1 (1:4000)')
    expect(out.dxf).not.toContain('EXTENSION')
    expect(texts(out.dxf, 'INSET')).toContain('R1')
  })

  test('keeps a mark near the survey on the figure, not in the map', () => {
    // A reference mark within the padded band around the ring (a tenth of the
    // survey's own size, bracketed to 30-150 m) is part of the survey's fabric
    // and stays a figure beacon -- even though it widens the extent.
    const out = generateWorkingPlan(survey([
      { name: 'R1', X: 2144100, Y: -85730, symbol: 'rm', label: 'E' },
    ]))
    expect(out.dxf).not.toContain('EXTENSION')
    expect(out.dxf).not.toContain('INSET 1')
    expect(texts(out.dxf, 'BEACON-TEXT')).toContain('R1')
    expect(inserts(out.dxf)).toHaveLength(5)
  })

  test('does not split when the outlier buys no finer rung', () => {
    // A survey large enough that its own rung is coarser than the 1:2500 floor,
    // so the ladder is genuinely engaged and the rung can be won or lost. This
    // ring is 320 m wide: on its own that needs 1:3000, and the mark 50 m east
    // of it -- past the 34 m padded band, so a real outlier -- stretches the
    // easting to 370 m, which still needs 1:3000. (320 and 370 are sized to the drawing panel inside
    // the printable margin; the panel was taller before the neat line moved in.) The outlier buys no finer
    // rung, so there is nothing to buy and the figure is not reorganised.
    const tall = {
      scale: 'auto', sheetSize: 'A4',
      beacons: [
        { name: 'A', X: 2144000, Y: -85400, symbol: 'peg', label: 'auto' },
        { name: 'B', X: 2144000, Y: -85720, symbol: 'peg', label: 'auto' },
        { name: 'C', X: 2144030, Y: -85720, symbol: 'peg', label: 'auto' },
        { name: 'D', X: 2144030, Y: -85400, symbol: 'peg', label: 'auto' },
        { name: 'R1', X: 2144030, Y: -85770, symbol: 'rm', label: 'E' },
      ],
      parcels: [{ label: '404', ring: ['A', 'B', 'C', 'D'] }],
      title: ['WORKING PLAN OF', 'Stand 404'],
    }
    const out = generateWorkingPlan(tall)
    expect(out.scale).toBe(3000)
    expect(out.dxf).not.toContain('EXTENSION')
    expect(out.dxf).not.toContain('INSET 1')
    expect(inserts(out.dxf)).toHaveLength(5)
  })

  test('does not split when the floor has already claimed the survey rung', () => {
    // A survey small enough to sit at the 1:2500 floor cannot be drawn finer,
    // so a mark beside it that would once have cost a rung now costs nothing:
    // both the survey alone and the survey with the mark resolve to 1:2500, and
    // the split rule declines. Every mark still lands on the one figure.
    const tall = {
      scale: 'auto',
      beacons: [
        { name: 'A', X: 2144000, Y: -85600, symbol: 'peg', label: 'auto' },
        { name: 'B', X: 2144000, Y: -85400, symbol: 'peg', label: 'auto' },
        { name: 'C', X: 2144050, Y: -85400, symbol: 'peg', label: 'auto' },
        { name: 'D', X: 2144050, Y: -85600, symbol: 'peg', label: 'auto' },
        { name: 'R1', X: 2144050, Y: -85640, symbol: 'rm', label: 'E' },
      ],
      parcels: [{ label: '404', ring: ['A', 'B', 'C', 'D'] }],
      title: ['WORKING PLAN OF', 'Stand 404'],
    }
    const out = generateWorkingPlan(tall)
    expect(out.scale).toBe(2500)
    expect(out.dxf).not.toContain('EXTENSION')
    expect(out.dxf).not.toContain('INSET 1')
    expect(inserts(out.dxf)).toHaveLength(5)
  })

  test('never moves a ring vertex, however far', () => {
    // This ring has a corner 300 m out on its own. It still anchors a boundary
    // -- removing it leaves a ring that does not close -- so the whole figure
    // stays together at the scale that genuine extent demands.
    const long = {
      scale: 'auto', sheetSize: 'A4',
      beacons: [
        { name: 'A', X: 2144000, Y: -85700, symbol: 'peg', label: 'auto' },
        { name: 'B', X: 2144000, Y: -85600, symbol: 'peg', label: 'auto' },
        { name: 'C', X: 2144100, Y: -85600, symbol: 'peg', label: 'auto' },
        { name: 'E', X: 2144100, Y: -86000, symbol: 'peg', label: 'auto' },
        { name: 'D', X: 2144100, Y: -85700, symbol: 'peg', label: 'auto' },
      ],
      parcels: [{ label: '404', ring: ['A', 'B', 'C', 'E', 'D'] }],
      title: ['WORKING PLAN OF', 'Stand 404'],
    }
    const out = generateWorkingPlan(long)
    expect(out.dxf).not.toContain('EXTENSION')
    expect(inserts(out.dxf)).toHaveLength(5)
    expect(out.scale).toBe(4000)
  })

  test('honours an explicit scale: no reorganisation under the surveyor', () => {
    const out = generateWorkingPlan({
      ...survey(farMarks()),
      scale: 4000,
    })
    expect(out.scale).toBe(4000)
    expect(out.dxf).not.toContain('EXTENSION')
    expect(out.dxf).not.toContain('INSET 1')
    // everything stays on the one figure, far marks included
    expect(inserts(out.dxf)).toHaveLength(6)
    expect(texts(out.dxf, 'BEACON-TEXT')).toContain('R1')
    expect(texts(out.dxf, 'BEACON-TEXT')).toContain('R2')
  })

  test('an explicit scale the far mark cannot share: the mark gives way, the figure stays on the sheet', () => {
    // Scenic 1 at the surveyor's 1:2500: DB, 455 m beyond the stands, cannot be drawn on the same A4 sheet at
    // that scale. The paper was chosen by the AUTO render (which sets such a mark aside), then the sheet was
    // drawn at 1:2500 centred on the stands AND the mark, so the stands ran off the top and the mark off the
    // bottom. Now the mark goes to the outlying-marks map and the figure is centred on the survey.
    const out = generateWorkingPlan({
      ...survey([{ name: 'DB', X: 2144700, Y: -85650, symbol: 'found', label: 'auto' }]),
      scale: 2500,
    })
    expect(out.scale).toBe(2500)
    expect(out.sheetSize).toBe('A4')
    expect(texts(out.dxf, 'BEACON-TEXT')).not.toContain('DB')
    expect(texts(out.dxf, 'INSET')).toContain('DB')
    // the ring's four corners stand inside the neat line
    const border = sheetBorder(out.dxf)
    const xs = border.map((p) => p[0]), ys = border.map((p) => p[1])
    const corners = inserts(out.dxf)
    expect(corners).toHaveLength(4)
    for (const [x, y] of corners) {
      expect(x).toBeGreaterThan(Math.min(...xs)); expect(x).toBeLessThan(Math.max(...xs))
      expect(y).toBeGreaterThan(Math.min(...ys)); expect(y).toBeLessThan(Math.max(...ys))
    }
  })

  test('carries the control, and the far marks that would flatten the survey map, on the trig map to a stated scale', () => {
    // A trig ten kilometres out is carried on the locality map, plotted at a true scale; so is a far mark
    // whose distance would push the outlying-marks map a prescribed scale coarser. The marks that can share
    // the survey's own map keep it. Never a footnote of coordinates the reader must convert.
    const spec = {
      ...survey(farMarks()),
      inset: { scale: 250000, beacons: [
        { name: 'T1', X: 2160000, Y: -88000, symbol: 'trig' },
        { name: 'F1', X: 2144050, Y: -85650, symbol: 'found' },
      ] },
    }
    const out = generateWorkingPlan(spec)
    // T1 (kilometres out) is DRAWN on the locality sketch, with F1 beside it.
    expect(texts(out.dxf, 'INSET')).toContain('T1')
    expect(texts(out.dxf, 'INSET')).toContain('F1')
    expect(texts(out.dxf, 'INSET').join(' ')).toMatch(/INSET 1 \(1:\d+\)/)   // on two lines where the cell is narrow
    expect(out.dxf).not.toContain('NATIONAL CONTROL OBSERVED')
    expect(out.dxf).not.toMatch(/T1\s+N/)
    // Both far marks are drawn, each on a map to a stated scale. The one whose distance would flatten the
    // outlying-marks map stands on the trig map beside the control; the nearer keeps the measured map.
    expect(texts(out.dxf, 'INSET')).toEqual(expect.arrayContaining(['R1', 'R2']))
    expect(out.dxf).toMatch(/INSET 2 \(1:\d+\)/)
    expect(out.dxf).not.toContain('NOT TO SCALE')
    expect(out.dxf).not.toContain('EXTENSION')
  })

  test('promotes a far mark to the trig map when it would flatten the survey map, and keeps the near one', () => {
    // N1 stands 70 m from a 100 m figure; DB stands 1.1 km away. Holding DB the survey's own map would be
    // 1:10000, a stamp; without it the map is 1:2000. DB is far from the cluster, so it goes on the trig
    // map beside the control it is measured against; N1, within the figure's own width, stays with it.
    const marks = [
      { name: 'N1', X: 2144100, Y: -85770, symbol: 'rm', label: 'N' },
      { name: 'DB', X: 2144100, Y: -86800, symbol: 'found', label: 'N' },
    ]
    const spec = {
      ...survey(marks),
      inset: { scale: 250000, beacons: [
        { name: 'T1', X: 2160000, Y: -88000, symbol: 'trig' },
        { name: 'F1', X: 2144050, Y: -85650, symbol: 'found' },
      ] },
    }
    const out = generateWorkingPlan(spec)
    const t = texts(out.dxf, 'INSET')
    const cap1 = t.findIndex((s) => /^INSET 1 \(1:\d+\)$/.test(s))
    expect(cap1).toBeGreaterThan(-1)
    // DB is lettered before the trig map's caption: it is one of its marks...
    expect(t.indexOf('DB')).toBeLessThan(cap1)
    // ...and N1, which fits the figure at the survey's own scale, stays ON the figure: no map of its own.
    expect(texts(out.dxf, 'BEACON-TEXT')).toContain('N1')
    expect(t).not.toContain('N1')
    expect(out.dxf).not.toMatch(/INSET 2/)
  })

  test('keeps on the figure every outlying mark that fits at the scale the survey needs, setting aside only the one that does not', () => {
    // A 100 m survey with a mark 150 m out and another 3 km out: the near one fits at 1:2500 with room to
    // spare, the far one does not. Only the far one is set aside, so the sheet is not split for the sake of
    // a mark that never needed to leave it.
    const marks = [
      { name: 'NEAR', X: 2144100, Y: -85850, symbol: 'rm', label: 'N' },
      { name: 'FAR', X: 2147100, Y: -85650, symbol: 'rm', label: 'N' },
    ]
    const out = generateWorkingPlan(survey(marks))
    expect(out.scale).toBe(2500)
    expect(texts(out.dxf, 'BEACON-TEXT')).toContain('NEAR')
    expect(texts(out.dxf, 'BEACON-TEXT')).not.toContain('FAR')
    expect(texts(out.dxf, 'INSET')).toContain('FAR')
    expect(texts(out.dxf, 'INSET')).not.toContain('NEAR')
  })

  test('promotes nothing when there is no trig map to take it: the far marks keep the one measured map', () => {
    const none = generateWorkingPlan(survey(farMarks()))
    expect(none.dxf).toContain('INSET 1 (1:4000)')
    expect(texts(none.dxf, 'INSET')).toEqual(expect.arrayContaining(['R1', 'R2']))
  })

  test('keeps every mark inside the sheet when it splits', () => {
    const out = generateWorkingPlan(survey(farMarks()))
    const box = sheetBorder(out.dxf)
    expect(box).not.toBeNull()
    const bx = box.map((q) => q[0]), by = box.map((q) => q[1])
    for (const name of ['A', 'B', 'C', 'D', 'R1', 'R2']) {
      const p = at(out.dxf, name)[0]
      if (!p) throw new Error(`mark ${name} not lettered on the sheet`)
      expect(p[0]).toBeGreaterThan(Math.min(...bx))
      expect(p[0]).toBeLessThan(Math.max(...bx))
      expect(p[1]).toBeGreaterThan(Math.min(...by))
      expect(p[1]).toBeLessThan(Math.max(...by))
    }
  })
})