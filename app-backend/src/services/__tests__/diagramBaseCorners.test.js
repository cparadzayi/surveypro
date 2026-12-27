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
