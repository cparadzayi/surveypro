/**
 * app-shared/abutters.js — abutting parcels derived from a base layer
 * (docs/ABUTTING_BASE_LAYER_DESIGN.md §5).
 * Run: cd app-backend && node --experimental-vm-modules node_modules/jest/bin/jest.js abutters-shared
 */
import { describe, test, expect } from '@jest/globals'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import {
  deriveAbutters, toSideAnnotations, abutterLabel, groundBearing, normaliseRing, abuttersAtBeacons,
  parcelIdentifier, baseSidesOfSheet, baseOffshootsAtBeacons,
  basePiecesOfSheet, baseDivisionsOnSheet, parentOrPart } from '../../../../app-shared/abutters.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const { parcels: SCENIC } = JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'scenicAbutters.json'), 'utf8'))
const stand = (n) => SCENIC.find((p) => p.stand === n)

function derive(n, base = SCENIC, options = {}) {
  const s = stand(n)
  return deriveAbutters({ subject: { ring: s.ring }, base, options: { townshipOfSubject: 'Scenic', excludeIds: [s.id], ...options } })
}
const sideLabels = (d) => Object.fromEntries(d.sides.map((s) => [s.side, s.pieces.map((p) => `${p.label}:${p.end}`)]))

describe('Scenic 1 (SR 236 and SR 237 as each other\'s base)', () => {
  test('1345: 973 on AB along its whole length, 1344 on EA, roads uncovered, no 1694', () => {
    const d = derive('1345')
    expect(sideLabels(d)).toEqual({ AB: ['973:both'], BC: [], CD: [], DE: [], EA: ['1344:both'] })
    for (const s of ['BC', 'CD', 'DE']) {
      const side = d.sides.find((x) => x.side === s)
      expect(side.uncovered).toHaveLength(1)
      expect(side.uncovered[0].toM - side.uncovered[0].fromM).toBeCloseTo(side.lengthM, 6)
    }
    const named = d.sides.flatMap((s) => s.pieces.map((p) => p.label)).concat(d.corners.flatMap((c) => c.touching.map((t) => t.label)))
    expect(named).not.toContain('1694')
    expect(d.findings).toEqual([])
  })

  test('1345 as annotations: 973 on AB with its stub at B only, as the surveyor typed it', () => {
    // A is where 973 and 1344 meet: their common boundary leaves once, and EA (the
    // earlier side round the ring) carries that stub.
    expect(toSideAnnotations(derive('1345'))).toEqual({
      annotations: [
        { side: 'AB', role: 'contiguous', label: '973', end: 'to' },
        { side: 'EA', role: 'contiguous', label: '1344', end: 'both' },
      ],
      several: [],
    })
  })

  test('973 (SR 237) takes its neighbours from SR 236', () => {
    expect(sideLabels(derive('973'))).toEqual({
      AB: [], BC: [], CD: [], DE: ['1345:both'], EF: ['1344:both'], FG: ['1694:both'], GA: [],
    })
  })

  test('1344 reads 1694 along AB although 1694\'s edge runs on 180 m past it', () => {
    expect(sideLabels(derive('1344'))).toEqual({
      AB: ['1694:both'], BC: ['973:both'], CD: ['1345:both'], DE: [], EA: ['1343:both'],
    })
  })

  test('the relation is symmetric: 1694 holds 1344 only on the stretch they share', () => {
    const bc = derive('1694').sides.find((s) => s.side === 'BC')
    expect(bc.pieces).toHaveLength(1)
    expect(bc.pieces[0]).toMatchObject({ label: '1344', end: 'from' })
    expect(bc.pieces[0].toM).toBeCloseTo(33.48, 2)
    expect(bc.uncovered).toHaveLength(1)
  })

  test('1343\'s corner A lying 2 cm inside 1694 is reported from both sides, not passed as abutting', () => {
    const a = derive('1343')
    expect(a.findings).toEqual([expect.objectContaining({ code: 'subject-inside-base', label: '1694', vertices: ['A'] })])
    expect(a.findings[0].depthM).toBeCloseTo(0.0217, 3)
    const b = derive('1694')
    expect(b.findings).toEqual([expect.objectContaining({ code: 'base-inside-subject', label: '1343' })])
  })

  test('corners list every parcel touching them, by ground bearing', () => {
    const c = derive('1345').corners
    expect(c.map((x) => [x.corner, x.touching.map((t) => t.label).sort()])).toEqual([
      ['A', ['1344', '973']], ['B', ['973']], ['C', []], ['D', []], ['E', ['1344']],
    ])
    for (const t of c[0].touching) expect(t.bearing).toBeGreaterThanOrEqual(0)
  })

  test('the subject itself in the base, under another id, is not its own neighbour', () => {
    const s = stand('1345')
    const d = deriveAbutters({ subject: { ring: s.ring }, base: SCENIC.map((p) => ({ ...p, id: `sg-${p.id}` })), options: { townshipOfSubject: 'Scenic' } })
    expect(sideLabels(d).AB).toEqual(['973:both'])
    expect(d.sides.flatMap((x) => x.pieces).map((p) => p.label)).not.toContain('1345')
  })
})

// Synthetic: a 100 m square subject, Lo y/x. Sides AB (y 0->100 at x 0), BC, CD, DA.
const SQ = [[0, 0], [100, 0], [100, 100], [0, 100]]
const sq = (id, ring, extra = {}) => ({ id, ring, kind: 'stand', township: 'T', stand: String(id), designation: `Stand ${id} T`, ...extra })

describe('synthetic cases (§10)', () => {
  test('a side shared by two parcels is split into pieces with their own ends, and left to the surveyor', () => {
    const base = [sq(1, [[0, 0], [40, 0], [40, -50], [0, -50]]), sq(2, [[40, 0], [100, 0], [100, -50], [40, -50]])]
    const d = deriveAbutters({ subject: { ring: SQ }, base, options: { townshipOfSubject: 'T' } })
    const ab = d.sides[0]
    expect(ab.pieces.map((p) => [p.label, p.end, Math.round(p.fromM), Math.round(p.toM)])).toEqual([['1', 'from', 0, 40], ['2', 'to', 40, 100]])
    expect(ab.uncovered).toEqual([])
    const { annotations, several } = toSideAnnotations(d)
    expect(annotations).toEqual([])
    expect(several.map((s) => s.side)).toEqual(['AB'])
  })

  test('a neighbour covering only the middle of a side is "mid", and the gaps are uncovered', () => {
    const d = deriveAbutters({ subject: { ring: SQ }, base: [sq(1, [[30, 0], [70, 0], [70, -20], [30, -20]])] })
    expect(d.sides[0].pieces[0].end).toBe('mid')
    expect(d.sides[0].uncovered.map((u) => [u.fromM, u.toM])).toEqual([[0, 30], [70, 100]])
  })

  test('touching only at a corner is a corner, not a side', () => {
    const d = deriveAbutters({ subject: { ring: SQ }, base: [sq(1, [[100, 100], [150, 100], [150, 150], [100, 150]])] })
    expect(d.sides.every((s) => s.pieces.length === 0)).toBe(true)
    expect(d.corners[2].touching.map((t) => t.label)).toEqual(['Stand 1 T'])
  })

  test('within the 2 dp rounding slop is shared; 2 cm off is not', () => {
    const near = deriveAbutters({ subject: { ring: SQ }, base: [sq(1, [[0, -0.005], [100, 0.005], [100, -50], [0, -50]])] })
    expect(near.sides[0].pieces).toHaveLength(1)
    const gap = deriveAbutters({ subject: { ring: SQ }, base: [sq(1, [[0, -0.02], [100, -0.02], [100, -50], [0, -50]])] })
    expect(gap.sides[0].pieces).toHaveLength(0)
  })

  test('a stated precision widens the tolerance for that parcel only', () => {
    const d = deriveAbutters({ subject: { ring: SQ }, base: [sq(1, [[0, -0.05], [100, -0.05], [100, -50], [0, -50]], { precisionM: 0.1 })] })
    expect(d.sides[0].pieces).toHaveLength(1)
  })

  test('superseded parcels are never named; lodged ones only when asked, and reported otherwise', () => {
    const base = [sq(1, [[0, 0], [100, 0], [100, -50], [0, -50]], { status: 'superseded' }), sq(2, [[100, 0], [150, 0], [150, 100], [100, 100]], { status: 'lodged' })]
    const off = deriveAbutters({ subject: { ring: SQ }, base })
    expect(off.sides.flatMap((s) => s.pieces)).toEqual([])
    expect(off.findings.map((f) => f.code).sort()).toEqual(['lodged-not-included', 'superseded-ignored'])
    expect(off.corners.every((c) => c.touching.length === 0)).toBe(true)
    const on = deriveAbutters({ subject: { ring: SQ }, base, options: { includeLodged: true } })
    expect(on.sides[1].pieces.map((p) => [p.label, p.status])).toEqual([['Stand 2 T', 'lodged']])
  })

  test('one stub per corner: two neighbours meeting give it to the earlier side; one wrapping a corner gives none', () => {
    const meet = toSideAnnotations(deriveAbutters({ subject: { ring: SQ }, base: [
      sq(1, [[0, 0], [100, 0], [100, -50], [0, -50]]),
      sq(2, [[100, 0], [150, 0], [150, 100], [100, 100]]),
    ] }))
    expect(meet.annotations.map((a) => [a.side, a.end])).toEqual([['AB', 'both'], ['BC', 'to']])
    const wrap = toSideAnnotations(deriveAbutters({ subject: { ring: SQ }, base: [
      sq(1, [[0, 0], [0, -50], [150, -50], [150, 100], [100, 100], [100, 0]]),
    ] }))
    expect(wrap.annotations.map((a) => [a.side, a.end])).toEqual([['AB', 'from'], ['BC', 'to']])
  })

  test('a parcel enclosing the subject (an outside figure) is its parent, not a neighbour', () => {
    const outside = { id: 'of', kind: 'stand', designation: 'OUTSIDE FIGURE', ring: [[0, 0], [300, 0], [300, 300], [0, 300]] }
    const d = deriveAbutters({ subject: { ring: SQ }, base: [outside] })
    expect(d.sides.flatMap((s) => s.pieces)).toEqual([])
    expect(d.corners.every((c) => c.touching.length === 0)).toBe(true)
    expect(d.findings).toEqual([{ code: 'encloses-subject', baseId: 'of', label: 'OUTSIDE FIGURE' }])
  })

  test('a parent fitted from an old search a few decimetres off is still the parent (S.R. 3411 Subdivision C)', () => {
    // The lots' corner sits 0.3 m outside the old figure: not within the corner tolerance, but nearly all the subject is inside it.
    const parent = { id: 'c', kind: 'stand', designation: 'Subdivision C', ring: [[0.3, 0.3], [300, 0], [300, 300], [0, 300]] }
    const d = deriveAbutters({ subject: { ring: SQ }, base: [parent] })
    expect(d.sides.flatMap((s) => s.pieces)).toEqual([])
    expect(d.findings).toEqual([{ code: 'encloses-subject', baseId: 'c', label: 'Subdivision C' }])
    expect(parentOrPart(SQ, parent.ring)).toBe('parent')
    expect(parentOrPart(parent.ring, SQ)).toBe('part')
    // a neighbour wrapping round a corner shares no area with the subject
    expect(parentOrPart(SQ, [[0, 0], [0, -50], [150, -50], [150, 100], [100, 100], [100, 0]])).toBeNull()
  })

  test('a stand lying within the subject (the subject is its outside figure) is its child', () => {
    const d = deriveAbutters({ subject: { ring: SQ }, base: [sq(1, [[0, 0], [50, 0], [50, 50], [0, 50]])] })
    expect(d.sides.flatMap((s) => s.pieces)).toEqual([])
    expect(d.findings).toEqual([{ code: 'within-subject', baseId: 1, label: 'Stand 1 T' }])
  })

  test('two base parcels claiming one stretch are reported', () => {
    const base = [sq(1, [[0, 0], [60, 0], [60, -50], [0, -50]]), sq(2, [[40, 0], [100, 0], [100, -50], [40, -50]])]
    const d = deriveAbutters({ subject: { ring: SQ }, base })
    expect(d.findings).toEqual([expect.objectContaining({ code: 'overlapping-base', side: 'AB', baseIds: [1, 2] })])
    expect(d.findings[0].overlapM).toBeCloseTo(20, 6)
  })

  test('roads and servitudes take their role; a road keeps its width', () => {
    const base = [
      { id: 'r', kind: 'road', roadName: 'Kopje Road', widthM: 15, ring: [[0, 0], [100, 0], [100, -15], [0, -15]] },
      { id: 's', kind: 'state_land', designation: 'Shurugwi Township', ring: [[100, 0], [200, 0], [200, 100], [100, 100]] },
    ]
    const { annotations } = toSideAnnotations(deriveAbutters({ subject: { ring: SQ }, base }))
    expect(annotations).toEqual([
      { side: 'AB', role: 'road', label: 'Kopje Road', widthM: 15 },
      { side: 'BC', role: 'contiguous', label: 'State Land', end: 'both' },
    ])
  })
})

describe('labels and helpers', () => {
  test('a stand of the subject\'s own township is its number; of another, its number and township', () => {
    const p = { id: 9, kind: 'stand', stand: '12', township: 'Scenic', designation: 'Stand 12 Scenic' }
    expect(abutterLabel(p, 'scenic')).toBe('12')
    expect(abutterLabel(p, 'Gweru')).toBe('12 Scenic')
    expect(abutterLabel({ id: 5, kind: 'stand', stand: '973', township: 'Shurugwi Township', designation: 'Stand 973 Shurugwi Township' }, 'SEBANGA PARK TOWNSHIP')).toBe('973 Shurugwi Township')
    expect(abutterLabel({ id: 3, kind: 'farm', designation: 'Rem. of Farm X' }, 'Scenic')).toBe('Rem. of Farm X')
  })

  test('ground bearings: east is -y, north is -x', () => {
    const o = { y: 0, x: 0 }
    expect(groundBearing(o, { y: 0, x: -1 })).toBeCloseTo(0, 9)
    expect(groundBearing(o, { y: -1, x: 0 })).toBeCloseTo(90, 9)
    expect(groundBearing(o, { y: 0, x: 1 })).toBeCloseTo(180, 9)
    expect(groundBearing(o, { y: 1, x: 0 })).toBeCloseTo(270, 9)
  })

  test('a closing duplicate is dropped; {name,y,x} and [y,x] read alike', () => {
    expect(normaliseRing([[0, 0], [1, 0], [1, 1], [0, 0]])).toHaveLength(3)
    expect(normaliseRing([{ name: 'A', y: 1, x: 2 }])[0]).toEqual({ name: 'A', y: 1, x: 2 })
  })
})

// The working plan's corners (design §9 step 4): what each beacon of a sheet stands on, leaving out what the
// sheet draws.
describe('abuttersAtBeacons', () => {
  const beaconsOf = (ring, prefix) => normaliseRing(ring).map((p, i) => ({ name: `${prefix}${i}`, y: p.y, x: p.x }))
  const sr236 = SCENIC.filter((p) => p.project === 3)
  const s973 = stand('973')

  test('973\'s sheet: its corners shared with SR 236 name those stands, toward them', () => {
    const at = abuttersAtBeacons({ beacons: beaconsOf(s973.ring, 'T'), drawn: [s973.ring], base: sr236, options: { townshipOfSubject: 'Scenic' } })
    const named = new Set(Object.values(at).flat().map((a) => a.label))
    expect(named).toEqual(new Set(['1344', '1345', '1694']))
    for (const [name, list] of Object.entries(at)) {
      const b = beaconsOf(s973.ring, 'T').find((x) => x.name === name)
      for (const a of list) expect(a.bearing).toBeCloseTo(groundBearing(b, (() => {
        const r = normaliseRing(stand(a.label).ring); let A = 0, cy = 0, cx = 0
        for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length], c = p.y * q.x - q.y * p.x; A += c; cy += (p.y + q.y) * c; cx += (p.x + q.x) * c }
        return { y: cy / (3 * A), x: cx / (3 * A) }
      })()), 6)
    }
  })

  test('a stand the sheet draws is not named at its own corners, from the base or anywhere', () => {
    const s1345 = stand('1345')
    const at = abuttersAtBeacons({ beacons: beaconsOf(s1345.ring, 'B'), drawn: [s1345.ring], base: SCENIC, options: { townshipOfSubject: 'Scenic' } })
    expect(Object.values(at).flat().some((a) => a.label === '1345')).toBe(false)
  })

  test('a General Plan\'s sheet (the outside figure drawn) names none of the stands inside it', () => {
    const pts = sr236.flatMap((p) => normaliseRing(p.ring))
    const ys = pts.map((p) => p.y), xs = pts.map((p) => p.x)
    const [y0, y1, x0, x1] = [Math.min(...ys) - 1, Math.max(...ys) + 1, Math.min(...xs) - 1, Math.max(...xs) + 1]
    const figure = [[y0, x0], [y1, x0], [y1, x1], [y0, x1]]
    const beacons = sr236.flatMap((p, k) => beaconsOf(p.ring, `S${k}_`))
    expect(abuttersAtBeacons({ beacons, drawn: [figure], base: sr236, options: { townshipOfSubject: 'Scenic' } })).toEqual({})
  })

  test('a lodged parcel is offered only when asked; a beacon off every parcel is left out', () => {
    const lodged = sr236.map((p) => ({ ...p, status: 'lodged' }))
    const beacons = [...beaconsOf(s973.ring, 'T'), { name: 'FAR', y: s973.ring[0][0] + 500, x: s973.ring[0][1] }]
    expect(abuttersAtBeacons({ beacons, drawn: [s973.ring], base: lodged })).toEqual({})
    const at = abuttersAtBeacons({ beacons, drawn: [s973.ring], base: lodged, options: { includeLodged: true } })
    expect(Object.keys(at).length).toBeGreaterThan(0)
    expect(at.FAR).toBeUndefined()
  })
})

// The working plan names a parcel by its identifier alone and draws the base's sides it has beacons for.
describe('identifier labels and the base\'s sides on a sheet', () => {
  const sr236 = SCENIC.filter((p) => p.project === 3)
  const s973 = stand('973')
  const beacons = []
  const seen = new Set()
  for (const p of SCENIC) for (const v of normaliseRing(p.ring)) {
    const k = `${v.y.toFixed(2)},${v.x.toFixed(2)}`
    if (!seen.has(k)) { seen.add(k); beacons.push({ name: `V${beacons.length}`, y: v.y, x: v.x }) }
  }

  test('parcelIdentifier: the stand number, Rem., State Land, a road\'s name', () => {
    expect(parcelIdentifier({ kind: 'stand', stand: '1694', designation: 'Stand 1694 Sebanga Park Township' })).toBe('1694')
    expect(parcelIdentifier({ kind: 'stand', stand: '1694', township: 'Sebanga Park Township' }, 'SEBANGA PARK TOWNSHIP')).toBe('1694')
    expect(parcelIdentifier({ kind: 'stand', stand: '973', township: 'Shurugwi Township' }, 'SEBANGA PARK TOWNSHIP')).toBe('973 Shurugwi Township')
    expect(parcelIdentifier({ kind: 'remainder', designation: 'Remainder of Sebanga Park' })).toBe('Rem.')
    expect(parcelIdentifier({ kind: 'state_land' })).toBe('State Land')
    expect(parcelIdentifier({ kind: 'road', roadName: 'Main Road' })).toBe('Main Road')
    expect(parcelIdentifier({ kind: 'stand', designation: 'Farm Glenara' })).toBe('Farm Glenara')
  })

  test('identifier labels, each name once a beacon, with the distance to the parcel', () => {
    const base = sr236.map((p) => ({ ...p, designation: `Stand ${p.stand} Sebanga Park Township` }))
    const at = abuttersAtBeacons({ beacons, drawn: [s973.ring], base, options: { townshipOfSubject: 'Scenic', labels: 'identifier' } })
    const all = Object.values(at).flat()
    expect(new Set(all.map((a) => a.label))).toEqual(new Set(['1343', '1344', '1345', '1694']))
    for (const list of Object.values(at)) expect(new Set(list.map((a) => a.label)).size).toBe(list.length)
    for (const a of all) expect(a.distanceM).toBeGreaterThan(0)
  })

  const ring973 = normaliseRing(s973.ring).map((v) => beacons.find((b) => Math.hypot(b.y - v.y, b.x - v.x) < 0.01))

  test('973\'s sheet: the base proposes 1345, 1344 and 1694 on the sides they share, the diagram\'s way', () => {
    const sides = baseSidesOfSheet({ subjects: [{ key: '973', ring: ring973 }], drawn: [s973.ring], base: sr236, options: { labels: 'identifier' } })
    expect(sides['973'].map((a) => [a.label, a.role, a.end])).toEqual([
      ['1345', 'contiguous', 'both'], ['1344', 'contiguous', 'to'], ['1694', 'contiguous', 'to'],
    ])
    // A stand the sheet draws beside 973 is not proposed as its neighbour.
    const both = baseSidesOfSheet({ subjects: [{ key: '973', ring: ring973 }], drawn: [s973.ring, stand('1345').ring], base: sr236, options: { labels: 'identifier' } })
    expect(both['973'].map((a) => a.label)).not.toContain('1345')
  })

  test('with REMA and 1345A taken off 973 (they stand on its straight side SLE-97Z), their offshoots stay', () => {
    const off = [{ y: -103493.38, x: 2176701.33 }, { y: -103493.47, x: 2176708.74 }]   // REMA, 1345A
    const straight = normaliseRing(s973.ring).filter((p) => !off.some((o) => Math.hypot(o.y - p.y, o.x - p.x) < 0.01))
    expect(normaliseRing(straight)).toHaveLength(5)
    const at = baseOffshootsAtBeacons({ beacons, drawn: [straight], base: sr236 })
    for (const o of off) {
      const b = beacons.find((v) => Math.hypot(v.y - o.y, v.x - o.x) < 0.01)
      expect(at[b.name]?.length).toBeGreaterThan(0)
    }
  })

  test('the offshoots leave 973\'s corners along SR 236\'s boundaries, never along 973', () => {
    const at = baseOffshootsAtBeacons({ beacons, drawn: [s973.ring], base: sr236 })
    const corners = new Set(ring973.map((b) => b.name))
    expect(Object.keys(at).every((n) => corners.has(n))).toBe(true)
    expect(Object.keys(at)).toHaveLength(4)
    const pts = normaliseRing(s973.ring)
    const onRing = (p) => pts.some((a, i) => {
      const b = pts[(i + 1) % pts.length]; const dy = b.y - a.y, dx = b.x - a.x, l2 = dy * dy + dx * dx
      const t = Math.max(0, Math.min(1, ((p.y - a.y) * dy + (p.x - a.x) * dx) / l2))
      return Math.hypot(p.y - (a.y + t * dy), p.x - (a.x + t * dx)) < 0.02
    })
    for (const [name, dirs] of Object.entries(at)) {
      const b = beacons.find((x) => x.name === name)
      for (const d of dirs) {
        expect(Math.hypot(d.y - b.y, d.x - b.x)).toBeLessThanOrEqual(5 + 1e-9)
        expect(onRing(d)).toBe(false)
      }
    }
  })

  test('a General Plan\'s sheet (the outside figure drawn) proposes nothing and has no offshoots', () => {
    const pts = sr236.flatMap((p) => normaliseRing(p.ring))
    const ys = pts.map((p) => p.y), xs = pts.map((p) => p.x)
    const [y0, y1, x0, x1] = [Math.min(...ys) - 1, Math.max(...ys) + 1, Math.min(...xs) - 1, Math.max(...xs) + 1]
    const figure = [[y0, x0], [y1, x0], [y1, x1], [y0, x1]]
    const ring = figure.map(([y, x], i) => ({ name: `F${i}`, y, x }))
    expect(baseSidesOfSheet({ subjects: [{ key: 'of', ring }], drawn: [figure], base: sr236 })).toEqual({})
    expect(baseOffshootsAtBeacons({ beacons: [...beacons, ...ring], drawn: [figure], base: sr236 })).toEqual({})
  })
})

// SR 236: stand 1694's long side is shared by four stands of BCG 407, at corners SR 236 never occupied.
describe('a side several base parcels share', () => {
  const ring = [{ name: 'S', y: 0, x: 0 }, { name: 'T', y: 0, x: 100 }, { name: 'U', y: -40, x: 0 }]
  const stand = (id, x0, x1) => ({ id, kind: 'stand', status: 'approved', stand: String(id), township: 'Sebanga Park Township',
    ring: [[0, x0], [0, x1], [20, x1], [20, x0]] })
  const base = [stand(1312, 0, 30), stand(1313, 30, 60), stand(1314, 60, 100)]
  const args = { subjects: [{ key: '1694', ring }], drawn: [ring.map((p) => [p.y, p.x])], base,
    options: { townshipOfSubject: 'Sebanga Park Township', labels: 'identifier' } }

  test('basePiecesOfSheet names each stretch with its ends', () => {
    const [side] = basePiecesOfSheet(args)
    expect(side.side).toBe('AB')
    expect(side.pieces.map((p) => p.label)).toEqual(['1312', '1313', '1314'])
    expect(side.pieces[1].a.x).toBeCloseTo(30, 6)
    expect(side.pieces[1].b.x).toBeCloseTo(60, 6)
  })

  test('baseDivisionsOnSheet gives the dividing points that are no beacon, with their lines outward', () => {
    const div = baseDivisionsOnSheet({ ...args, beacons: ring })
    expect(div.map((d) => d.x).sort((a, b) => a - b)).toEqual([30, 60])
    for (const d of div) expect(d.dirs.every((t) => t.y > 0)).toBe(true)
  })

  test('a dividing point at a beacon of the sheet is left to baseOffshootsAtBeacons', () => {
    const div = baseDivisionsOnSheet({ ...args, beacons: [...ring, { name: 'M', y: 0, x: 30 }] })
    expect(div.map((d) => d.x)).toEqual([60])
  })
})
