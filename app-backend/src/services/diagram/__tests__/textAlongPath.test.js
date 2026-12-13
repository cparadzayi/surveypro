import { describe, test, expect } from '@jest/globals'
import { offsetPolyline, layoutAlongPath, polylineLength, pointAt } from '../textAlongPath.js'

describe('offsetPolyline', () => {
  test('a straight line is moved square to itself', () => {
    // travelling +x with y down, the left of travel is -y
    expect(offsetPolyline([[0, 0], [10, 0]], 2, 1)).toEqual([[0, -2], [10, -2]])
    expect(offsetPolyline([[0, 0], [10, 0]], 2, -1)).toEqual([[0, 2], [10, 2]])
  })
  test('a right-angled bend is mitred, every offset side at the same distance', () => {
    const out = offsetPolyline([[0, 0], [10, 0], [10, 10]], 2, -1)
    expect(out[1][0]).toBeCloseTo(8); expect(out[1][1]).toBeCloseTo(2)
    expect(out[2][0]).toBeCloseTo(8); expect(out[2][1]).toBeCloseTo(10)
  })
})

describe('layoutAlongPath', () => {
  test('glyphs are centred on the middle of the path, each taking the direction where it stands', () => {
    const lay = layoutAlongPath([[0, 0], [50, 0], [50, 50]], [10, 10, 10, 10])
    expect(lay.fits).toBe(true)
    expect(lay.glyphs.map((g) => g.w)).toEqual([10, 10, 10, 10])
    // 100 long, 40 of lettering: from 30 to 70; the bend is at 50
    expect(lay.glyphs[0]).toMatchObject({ x: 35, y: 0, angleDeg: 0 })
    expect(lay.glyphs[1]).toMatchObject({ x: 45, y: 0, angleDeg: 0 })
    expect(lay.glyphs[2]).toMatchObject({ x: 50, y: 5, angleDeg: 90 })
    expect(lay.glyphs[3]).toMatchObject({ x: 50, y: 15, angleDeg: 90 })
  })
  test('a path drawn right to left is read left to right, never upside down', () => {
    const lay = layoutAlongPath([[100, 0], [0, 0]], [10, 10])
    expect(lay.glyphs[0].x).toBeLessThan(lay.glyphs[1].x)
    expect(lay.glyphs.every((g) => g.angleDeg > -90 && g.angleDeg <= 90)).toBe(true)
  })
  test('lettering longer than the path still centres on it and says it does not fit', () => {
    const lay = layoutAlongPath([[0, 0], [10, 0]], [8, 8])
    expect(lay.fits).toBe(false)
    expect(lay.glyphs).toHaveLength(2)
  })
  test('helpers', () => {
    expect(polylineLength([[0, 0], [3, 4], [3, 10]])).toBe(11)
    expect(pointAt([[0, 0], [3, 4], [3, 10]], 8)).toMatchObject({ x: 3, y: 7, angleDeg: 90 })
  })
})
