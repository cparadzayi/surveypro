import { test, expect } from '@jest/globals'
import { generateWorkingPlan } from '../working-plan.js'
import { textWidthInHeights } from '../textWidth.js'
import { masunungureBaseSpec } from './fixtures/masunungureBaseSpec.js'

/** INSET-layer texts as rectangles (DXF units), from the insertion or alignment point and the printed width. */
function insetTextRects(dxf) {
  const L = dxf.split('\n').map((l) => l.trim())
  const out = []
  for (let i = 0; i < L.length - 1; i++) {
    if (L[i] !== '0' || L[i + 1] !== 'TEXT') continue
    const d = {}
    for (let j = i + 2; j < L.length - 1 && L[j] !== '0'; j += 2) d[L[j]] ??= L[j + 1]
    if (d['8'] !== 'INSET' || /^INSET \d/.test(d['1'])) continue
    const h = +d['40'], w = h * textWidthInHeights(d['1'])
    const align = +(d['72'] ?? 0)
    const x = align ? +d['11'] : +d['10'], y = align ? +d['21'] : +d['20']
    const x0 = align === 1 ? x - w / 2 : align === 2 ? x - w : x
    out.push({ text: d['1'], r: [x0, y - h * 0.15, x0 + w, y + h] })
  }
  return out
}
const meet = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]

// The cadastral base names Subdivision H at A1, A9 and A10 (it stands on all three) and the Harben Park road at A9,
// A10 and A11, all in the outlying-marks map. The map lettered H three times, "Road" over A9, and A10's and A11's
// names, 1.8 mm apart at 1:10000, on each other.
test('the outlying-marks map names each base parcel once, clear of the marks, and none the main sheet names', () => {
  const rects = insetTextRects(generateWorkingPlan(masunungureBaseSpec).dxf)
  const texts = rects.map((t) => t.text)
  expect(texts.filter((t) => t === 'Subdivision H')).toHaveLength(1)
  expect(texts.filter((t) => t === 'Subdivision J')).toHaveLength(1)
  expect(texts).not.toContain('Road')   // the main sheet names a road "Road" already
  for (const name of ['A1', 'A9', 'A10', 'A11']) expect(texts).toContain(name)
  const clashes = []
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) if (meet(rects[i].r, rects[j].r)) clashes.push(`${rects[i].text} / ${rects[j].text}`)
  }
  expect(clashes).toEqual([])
})
