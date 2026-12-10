import { describe, test, expect } from '@jest/globals'
import { placeVertexLabel } from '../vertexLabel.js'

const centroid = { px: 100, py: 100 }

describe('placeVertexLabel', () => {
  test('places the label outward (away from centroid), clear of the beacon circle', () => {
    const vertex = { px: 100, py: 40 } // directly above the centroid
    const r = placeVertexLabel(vertex, centroid, { beaconR: 3, labelW: 6, labelH: 8, gap: 2 })
    // Outward is straight up → the label box sits above the vertex.
    expect(r.y + 8).toBeLessThanOrEqual(vertex.py) // whole box above the vertex
    // Horizontally centred on the vertex.
    expect(Math.abs((r.x + 3) - vertex.px)).toBeLessThan(1)
    // Nearest box edge clears the circle (beaconR + gap).
    const boxBottom = r.y + 8
    expect(vertex.py - boxBottom).toBeGreaterThanOrEqual(3 + 2 - 0.01)
  })

  test('a vertex left of centroid pushes the label further left', () => {
    const vertex = { px: 40, py: 100 }
    const r = placeVertexLabel(vertex, centroid, { beaconR: 3, labelW: 6, labelH: 8, gap: 2 })
    expect(r.x + 6).toBeLessThan(vertex.px) // whole box left of the vertex
  })

  // A letter has to read as belonging to ONE beacon, so the search tries every
  // bearing at a given distance before any bearing further out. Setting
  // fanCount to 1 leaves only the straight-out bearing, which is exactly the
  // old radial-only search -- so these compare the new behaviour against the
  // behaviour it replaced, rather than against numbers copied out of a run.
  const dist = (r, v, w = 6, h = 8) => Math.hypot(r.x + w / 2 - v.px, r.y + h / 2 - v.py)
  const boxOf = (r, w = 6, h = 8) => ({ x: r.x, y: r.y, w, h })
  const crosses = ([p, q], b) => {
    const inside = (pt) => pt.px >= b.x && pt.px <= b.x + b.w && pt.py >= b.y && pt.py <= b.y + b.h
    if (inside(p) || inside(q)) return true
    const ss = (p1, p2, p3, p4) => {
      const d = (p2.px - p1.px) * (p4.py - p3.py) - (p2.py - p1.py) * (p4.px - p3.px)
      if (d === 0) return false
      const t = ((p3.px - p1.px) * (p4.py - p3.py) - (p3.py - p1.py) * (p4.px - p3.px)) / d
      const u = ((p3.px - p1.px) * (p2.py - p1.py) - (p3.py - p1.py) * (p2.px - p1.px)) / d
      return t >= 0 && t <= 1 && u >= 0 && u <= 1
    }
    const c1 = { px: b.x, py: b.y }, c2 = { px: b.x + b.w, py: b.y }
    const c3 = { px: b.x + b.w, py: b.y + b.h }, c4 = { px: b.x, py: b.y + b.h }
    return ss(p, q, c1, c2) || ss(p, q, c2, c3) || ss(p, q, c3, c4) || ss(p, q, c4, c1)
  }
  const opts = { beaconR: 3, labelW: 6, labelH: 8, gap: 2, step: 4, maxSteps: 12 }

  test('steps aside rather than away, staying nearer its beacon', () => {
    const vertex = { px: 100, py: 40 }
    const blocker = [{ px: 60, py: 28 }, { px: 140, py: 28 }] // across the outward path
    const fanned = placeVertexLabel(vertex, centroid, { ...opts, segments: [blocker] })
    const radial = placeVertexLabel(vertex, centroid, { ...opts, segments: [blocker], fanCount: 1 })
    // Both get clear of the blocker; the fanned one does it without retreating.
    expect(crosses(blocker, boxOf(fanned))).toBe(false)
    expect(dist(fanned, vertex)).toBeLessThan(dist(radial, vertex))
  })

  test('does not leave the letter sitting on the obstacle', () => {
    // The old search marched through every candidate and then returned the
    // FIRST one, obstacle and all -- which is how letters came to sit on the
    // road shading. Anything clear anywhere in the fan must beat that.
    const vertex = { px: 100, py: 40 }
    const blocker = [{ px: 60, py: 28 }, { px: 140, py: 28 }]
    const r = placeVertexLabel(vertex, centroid, { ...opts, segments: [blocker] })
    expect(crosses(blocker, boxOf(r))).toBe(false)
  })

  test('keeps the letter outside the figure, never swinging inboard', () => {
    // Held to the outward half-plane: a letter inside the figure would read as
    // belonging to the parcel rather than to its corner.
    const vertex = { px: 100, py: 40 }
    const wall = [{ px: 60, py: 30 }, { px: 140, py: 30 }]
    const r = placeVertexLabel(vertex, centroid, { ...opts, segments: [wall] })
    const outX = (vertex.px - centroid.px), outY = (vertex.py - centroid.py)
    const dx = (r.x + 3) - vertex.px, dy = (r.y + 4) - vertex.py
    expect(dx * outX + dy * outY).toBeGreaterThan(0)
  })

  test('holds the same clearance whichever way the letter is thrown', () => {
    // The reach is measured along the bearing actually used, so a letter placed
    // sideways is not shoved out as far as a letter placed upright would need.
    const sideways = placeVertexLabel({ px: 160, py: 100 }, centroid, opts)
    const upright = placeVertexLabel({ px: 100, py: 40 }, centroid, opts)
    const gapOf = (r, v) => dist(r, v) - (3 + 2)
    expect(gapOf(sideways, { px: 160, py: 100 })).toBeCloseTo(3, 5)   // labelW / 2
    expect(gapOf(upright, { px: 100, py: 40 })).toBeCloseTo(4, 5)     // labelH / 2
  })

  test('boxed in on every side, it returns the least obstructed box', () => {
    // Nothing is clear, so something has to give; it gives up the least.
    const vertex = { px: 100, py: 40 }
    const cage = [
      [{ px: 60, py: 28 }, { px: 140, py: 28 }],
      [{ px: 60, py: 20 }, { px: 140, py: 20 }],
      [{ px: 88, py: 60 }, { px: 88, py: 0 }],
      [{ px: 112, py: 60 }, { px: 112, py: 0 }],
    ]
    const r = placeVertexLabel(vertex, centroid, { ...opts, segments: cage })
    expect(Number.isFinite(r.x)).toBe(true)
    expect(Number.isFinite(r.y)).toBe(true)
    const n = cage.filter((seg) => crosses(seg, boxOf(r))).length
    expect(n).toBeLessThan(cage.length)
  })
})

describe('a letter keeps daylight around it', () => {
  test('is not set closer than 2 pt to another label\u2019s edge', () => {
    // A label's edge runs vertically 1.5 pt beyond where the letter would stand straight out.
    const vertex = { px: 150, py: 100 }
    const wall = [{ px: 160.5, py: 80 }, { px: 160.5, py: 120 }]
    const pos = placeVertexLabel(vertex, centroid, { beaconR: 2.5, labelW: 6, labelH: 8, gap: 1.4, segments: [wall] })
    const right = pos.x + 6, left = pos.x
    // the box (grown by the clearance) must not touch the wall at x = 160.5
    expect(right + 2 <= 160.5 || left - 2 >= 160.5).toBe(true)
  })
})

describe('placeVertexLabel with the figure and the other beacons (SR 237 stand 973, E and F)', () => {
  // Two beacons 6 pt apart on the left side of a square figure, and lines everywhere, so no box is clear. The
  // least-crossed box used to win wherever it was: inside the stand, or beside the other beacon.
  const figure = [{ px: 0, py: 0 }, { px: 100, py: 0 }, { px: 100, py: 100 }, { px: 0, py: 100 }]
  const own = { px: 0, py: 50 }, other = { px: 0, py: 56 }
  const grid = []
  for (let k = -60; k <= 160; k += 5) {
    grid.push([{ px: k, py: -60 }, { px: k, py: 160 }], [{ px: -60, py: k }, { px: 160, py: k }])
  }
  const inside = (p) => p.px > 0 && p.px < 100 && p.py > 0 && p.py < 100

  test('the letter stays outside the figure and nearer its own beacon than the other', () => {
    const r = placeVertexLabel(own, { px: 50, py: 50 }, {
      beaconR: 2, labelW: 6, labelH: 8, gap: 1.4, segments: grid, figure, others: [other],
    })
    const c = { px: r.x + 3, py: r.y + 4 }
    for (const q of [{ px: r.x, py: r.y }, { px: r.x + 6, py: r.y + 8 }, c]) expect(inside(q)).toBe(false)
    expect(Math.hypot(c.px - own.px, c.py - own.py)).toBeLessThan(Math.hypot(c.px - other.px, c.py - other.py))
  })

  test('without the figure the old search is unchanged', () => {
    const a = placeVertexLabel(own, { px: 50, py: 50 }, { beaconR: 2, labelW: 6, labelH: 8, segments: [] })
    const b = placeVertexLabel(own, { px: 50, py: 50 }, { beaconR: 2, labelW: 6, labelH: 8, segments: [], figure, others: [other] })
    expect(b).toEqual(a)
  })
})

describe('a neighbour\'s name stays in the neighbour (Scenic 1 stand 1344, 1694)', () => {
  // The figure is a square to the left of x = 100. The neighbour is a thin wedge between the square's right side
  // and a line from (100, 0) to (130, 100); beyond that line lies another parcel.
  const figure = [{ px: 0, py: 0 }, { px: 100, py: 0 }, { px: 100, py: 100 }, { px: 0, py: 100 }]
  const wedge = [{ px: 100, py: 0 }, { px: 130, py: 100 }, { px: 100, py: 100 }]
  const segments = [[{ px: 100, py: 0 }, { px: 100, py: 100 }], [{ px: 100, py: 0 }, { px: 130, py: 100 }]]
  const anchor = { px: 100, py: 50 }, centroid = { px: 50, py: 50 }
  const opts = { beaconR: 0, gap: 1, labelW: 12, labelH: 6, segments, figure }
  const inside = (pos, ring) => [[pos.x, pos.y], [pos.x + 12, pos.y], [pos.x, pos.y + 6], [pos.x + 12, pos.y + 6]]
    .every(([x, y]) => {
      let c = false
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i], b = ring[j]
        if ((a.py > y) !== (b.py > y) && x < ((b.px - a.px) * (y - a.py)) / (b.py - a.py) + a.px) c = !c
      }
      return c
    })
  test('without its ring, the first clear box can lie across the neighbour\'s far line', () => {
    expect(inside(placeVertexLabel(anchor, centroid, opts), wedge)).toBe(false)
  })
  test('given its ring, the name is set inside it, where the wedge is wide enough', () => {
    const pos = placeVertexLabel(anchor, centroid, { ...opts, within: wedge })
    expect(inside(pos, wedge)).toBe(true)
  })
})
