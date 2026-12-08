import { describe, it, expect } from 'vitest'
import { reviewSides, acceptedAnnotation, sameTag, describeTag, type Derivation } from '../baseAbutterReview'
import type { SideAnnotation } from '../sideAnnotations'

const src = { baseId: 'base:5', derivedAt: '2026-12-08T08:00:00Z' }
// 1345 as the base derives it (SR 237's 973 from the base, 1344 live from SR 236).
const d1345: Derivation = {
  derivedAt: src.derivedAt,
  annotations: [
    { side: 'AB', role: 'contiguous', label: 'Stand 973 Shurugwi Township', end: 'to', source: src },
    { side: 'EA', role: 'contiguous', label: '1344', end: 'both', source: { baseId: 'parcel:1087', derivedAt: src.derivedAt } },
  ],
  several: [],
  findings: [],
  base: [],
}
const SIDES = ['AB', 'BC', 'CD', 'DE', 'EA']

describe('reviewSides', () => {
  it('reads 1345 as tagged: AB differs only by name, EA is new, roads have nothing to add', () => {
    const current: SideAnnotation[] = [
      { side: 'AB', role: 'contiguous', label: '973', end: 'to' },
      { side: 'BC', role: 'road', label: 'Road' },
      { side: 'DE', role: 'road', label: 'Garden Drive' },
    ]
    expect(reviewSides(SIDES, current, d1345).map((r) => [r.side, r.state])).toEqual([['AB', 'differs'], ['EA', 'new']])
  })

  it('a tag accepted from the base agrees; one the base later changes is stale; one it drops is gone', () => {
    const accepted = acceptedAnnotation({ side: 'AB', state: 'new', derived: d1345.annotations[0] })!
    expect(reviewSides(SIDES, [accepted], d1345)[0].state).toBe('agrees')
    const moved: Derivation = { ...d1345, annotations: [{ ...d1345.annotations[0], end: 'both' }] }
    expect(reviewSides(SIDES, [accepted], moved)[0].state).toBe('stale')
    expect(reviewSides(SIDES, [accepted], { ...d1345, annotations: [] })).toEqual([{ side: 'AB', state: 'gone', current: accepted }])
  })

  it('a side of several parcels is left to the surveyor; a servitude record keeps its side', () => {
    const d: Derivation = { ...d1345, several: [{ side: 'BC', pieces: [{ baseId: 'base:1', label: '1', end: 'from' }, { baseId: 'base:2', label: '2', end: 'to' }] }] }
    const rows = reviewSides(SIDES, [{ side: 'AB', role: 'servitude', label: 'Party wall' }], d)
    expect(rows.map((r) => r.state)).toEqual(['servitude', 'several', 'new'])
    expect(acceptedAnnotation(rows[0])).toBeNull()
    expect(acceptedAnnotation(rows[1])).toBeNull()
  })
})

describe('acceptedAnnotation', () => {
  it('writes role, name, stubs and where it came from', () => {
    expect(acceptedAnnotation({ side: 'EA', state: 'new', derived: d1345.annotations[1] })).toEqual({
      side: 'EA', role: 'contiguous', label: '1344', end: 'both', source: { baseId: 'parcel:1087', derivedAt: src.derivedAt },
    })
  })
  it('a road keeps its width and has no stubs', () => {
    const road: SideAnnotation = { side: 'BC', role: 'road', label: 'Kopje Road', widthM: 15, source: src }
    expect(acceptedAnnotation({ side: 'BC', state: 'new', derived: road })).toEqual({ side: 'BC', role: 'road', label: 'Kopje Road', widthM: 15, source: src })
  })
})

describe('sameTag and describeTag', () => {
  it('compares names without case or edge spaces, and stubs only for a neighbour', () => {
    expect(sameTag({ side: 'AB', role: 'contiguous', label: ' 973 ' }, { side: 'AB', role: 'contiguous', label: '973', end: 'both' })).toBe(true)
    expect(sameTag({ side: 'AB', role: 'contiguous', label: '973', end: 'to' }, { side: 'AB', role: 'contiguous', label: '973', end: 'both' })).toBe(false)
  })
  it('describes a tag in words', () => {
    expect(describeTag(undefined)).toBe('nothing tagged')
    expect(describeTag({ side: 'AB', role: 'contiguous', label: '973', end: 'to' })).toBe('973 (stub at the second end)')
    expect(describeTag({ side: 'BC', role: 'road', label: 'Road' })).toBe('Road: Road')
  })
})

describe('findingTexts', () => {
  it('words the overlaps and drops what it does not know', async () => {
    const { findingTexts } = await import('../baseAbutterReview')
    expect(findingTexts([
      { code: 'subject-inside-base', label: 'Stand 1694 Sebanga Park Township', depthM: 0.0312 },
      { code: 'overlapping-base', side: 'BC' },
      { code: 'something-else' },
    ])).toEqual([
      'This stand reaches into Stand 1694 Sebanga Park Township by 0.03 m.',
      'Side BC: two base parcels overlap along it.',
    ])
  })
})
