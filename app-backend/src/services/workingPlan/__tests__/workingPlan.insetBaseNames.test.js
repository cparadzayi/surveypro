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

/** The recorded text of a layer as rectangles (model units): upright, or turned -90 as a grid cross's Y figure. */
function opRects(model, layer) {
  return model.doc.ops.filter((o) => o.t === 'text' && o.layer === layer).map((o) => {
    const h = o.height, w = h * textWidthInHeights(o.str), [x, y] = o.at
    if (Math.round(o.rotation ?? 0) === -90) return { text: o.str, r: [x - 0.15 * h, y - w, x + h, y] }
    const x0 = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x
    return { text: o.str, r: [x0, y - 0.15 * h, x0 + w, y + h] }
  })
}

// The trig map's cross was kept clear of each station's estimated box, not of the lettering actually set, so its
// Y figure ran through "(Christmas Gift)" and "(Thornhill)", lettered beside their signs.
test('a cross in an inset keeps its figures clear of the stations\' lettering', () => {
  const { model } = generateWorkingPlan(masunungureBaseSpec)
  const names = opRects(model, 'INSET'), figures = opRects(model, 'GRID-TEXT')
  const clashes = []
  for (const g of figures) for (const t of names) if (meet(g.r, t.r)) clashes.push(`${g.text} / ${t.text}`)
  expect(clashes).toEqual([])
})

// Subdivision G meets Lot 4 at A3 only and Subdivision E at A4 only. A corner of a drawn stand letters no base
// names, so G was not named at all and E only at A5. They are named in the corner's angle, once each.
test('land the base says meets the figure at a corner only is named in that corner\'s angle, once', () => {
  const { model } = generateWorkingPlan(masunungureBaseSpec)
  const texts = model.doc.ops.filter((o) => o.t === 'text').map((o) => o.str)
  expect(texts.filter((t) => t === 'Subdivision G')).toHaveLength(1)
  expect(texts.filter((t) => t === 'Subdivision E')).toHaveLength(1)
  const at = (name) => model.doc.ops.find((o) => o.t === 'text' && o.str === name).at
  const beacon = (n) => { const b = masunungureBaseSpec.beacons.find((x) => x.name === n); return [-b.Y, -b.X] }
  const [ge, gn] = at('Subdivision G'), [ae, an] = beacon('A3')
  expect(gn).toBeGreaterThan(an)   // above A3, beyond the corner
  const [ee, en] = at('Subdivision E'), [be, bn] = beacon('A4')
  expect(ee).toBeGreaterThan(be - 1)   // east of A4, not at A5's place
  expect(en).toBeGreaterThan(bn)
  expect(Math.hypot(ee - be, en - bn)).toBeLessThan(40)
})
