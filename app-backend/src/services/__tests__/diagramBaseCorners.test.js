import { test, expect } from '@jest/globals'
import { baseCornerNeighbours } from '../diagramPdf.js'

// Masunungure Lot 4 (A3, A4, 4C, 4D) and the cadastral base round it: Subdivision G meets it at A3 only, and
// Subdivisions E and D at A4 only, divided by their common boundary A4-A5. F and B share sides and are not
// corner neighbours. Lo co-ordinates [y, x]; the page transform is y -> px, x -> py (south down).
const A3 = [-91541.3, 2148720.4], A4 = [-91621.34, 2148770.48], C4 = [-91521.87, 2148785.27], D4 = [-91506.61, 2148775.72]
const vertices = [A3, A4, C4, D4].map(([y, x], i) => ({ y, x, letter: 'ABCD'[i] }))
const tf = ([y, x]) => ({ px: -y, py: x })
const subjPt = vertices.map((v) => tf([v.y, v.x]))
const ring = (pts) => ({ ringYX: pts, raw: [...pts, pts[0]] })
const parcels = [
  { label: 'Subdivision G', ...ring([A3, [-91490, 2148640], [-91420, 2148680], [-91470, 2148760]]) },
  { label: 'Subdivision E', ...ring([A4, [-91700, 2148650], [-91780, 2148700], [-91700, 2148790]]) },
  { label: 'Subdivision D', ...ring([A4, [-91700, 2148790], [-91610, 2148900], [-91540, 2148880]]) },
  { label: 'Subdivision F', ...ring([A3, A4, [-91700, 2148650], [-91620, 2148600]]) },
]

test('a base parcel meeting the figure at one corner only is a corner neighbour, named in its own angle', () => {
  const out = baseCornerNeighbours(vertices, subjPt, parcels, [], tf)
  expect(out.map((o) => [o.label, vertices[o.vertex].letter])).toEqual([
    ['Subdivision G', 'A'], ['Subdivision E', 'B'], ['Subdivision D', 'B'],
  ])
  // Each bisector points into its own parcel, so E and D at the same corner are named apart.
  const e = out.find((o) => o.label === 'Subdivision E'), d = out.find((o) => o.label === 'Subdivision D')
  expect(Math.abs(e.bisector - d.bisector)).toBeGreaterThan(0.3)
})

test('a name typed at the corner wins over the base', () => {
  const typed = [{ y: A3[0], x: A3[1], label: 'State Land', toward: 'N' }]
  expect(baseCornerNeighbours(vertices, subjPt, parcels, typed, tf).map((o) => o.label)).not.toContain('Subdivision G')
})

test("a ring closed at the corner gives the parcel's own boundaries there, not a direction to the corner itself", () => {
  // The base's rings repeat their first point at the end. Subdivision D's starts at A4, so its closing copy is A4
  // too; taken as the corner, its next point was A4 itself and the offshoot ran due east from B, along no boundary.
  const dPts = [A4, [-91700, 2148790], [-91610, 2148900], [-91540, 2148880]]
  const closedD = { label: 'Subdivision D', ringYX: [...dPts, A4], raw: [...dPts, A4] }
  const [d] = baseCornerNeighbours(vertices, subjPt, [closedD], [], tf)
  const p = tf(A4)
  const dir = (q) => Math.atan2(tf(q).py - p.py, tf(q).px - p.px)
  const want = [dir([-91700, 2148790]), dir([-91540, 2148880])].sort()
  expect([...d.rays].sort()).toEqual(want.map((w) => expect.closeTo(w, 9)))
  expect(d.rays.some((r) => Math.abs(r) < 1e-9)).toBe(false)
})
