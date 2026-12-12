import { describe, test, expect } from '@jest/globals'
import { generateWorkingPlan } from '../working-plan.js'
import { textWidthInHeights } from '../textWidth.js'
import { brackenhurstSpec } from './fixtures/brackenhurstSpec.js'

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

// SR 237's trig map: the survey's site (SLB) 880 m from the official control point 6091/V, whose monument name
// "O.C.P" is set below its sign, and three trigs 3-8 km off. No round scale separates them cleanly, so the layout
// takes its least-crowded placement, and SLB's name, always set above its sign, was printed on "O.C.P".
describe('the trig map letters each station clear of the others', () => {
  test('a site near an official control point is named beside its sign, not over the monument name', () => {
    const site = brackenhurstSpec.beacons.find((b) => b.name === 'SD5')
    const at = (dX, dY) => ({ X: site.X + dX, Y: site.Y + dY })
    const spec = {
      ...brackenhurstSpec,
      inset: {
        beacons: [
          { name: '333/S', ...at(-3318, -303), symbol: 'trig', cpName: 'Sebanga' },
          { name: '332/S', ...at(44, 7938), symbol: 'trig', cpName: 'Aberfoyle' },
          { name: '334/S', ...at(3847, 3346), symbol: 'trig', cpName: 'Mont Dor' },
          { name: '6091/V', ...at(-782, -408), symbol: 'ocp', cpName: 'O.C.P' },
          { name: 'SLB', ...at(0, 0), symbol: 'placed' },
        ],
      },
    }
    const rects = insetTextRects(generateWorkingPlan(spec).dxf)
    for (const name of ['SLB', 'O.C.P', '6091/V', '333/S', '(Sebanga)']) expect(rects.map((t) => t.text)).toContain(name)
    const clashes = []
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) if (meet(rects[i].r, rects[j].r)) clashes.push(`${rects[i].text} / ${rects[j].text}`)
    }
    expect(clashes).toEqual([])
  })
})

// SR 236's trig map: 332/S stands 430 m east and 780 m south of 6091/V, so at 1:125000 its designation, set
// above its sign, fell on 6091/V's "O.C.P", and "(Aberfoyle)" below it on the SLE -> DB tie.
test('two controls close together are lettered clear of each other and of the tie', () => {
  const site = brackenhurstSpec.beacons.find((b) => b.name === 'SD5')
  const at = (dX, dY) => ({ X: site.X + dX, Y: site.Y + dY })
  const spec = {
    ...brackenhurstSpec,
    inset: {
      beacons: [
        { name: '333/S', ...at(-3318, -303), symbol: 'trig', cpName: 'Sebanga' },
        { name: '332/S', ...at(-2, -838), symbol: 'trig', cpName: 'Aberfoyle' },
        { name: '334/S', ...at(3847, 3346), symbol: 'trig', cpName: 'Mont Dor' },
        { name: '6091/V', ...at(-782, -408), symbol: 'ocp', cpName: 'O.C.P' },
        { name: 'SLB', ...at(0, 0), symbol: 'placed' },
      ],
    },
  }
  const rects = insetTextRects(generateWorkingPlan(spec).dxf)
  const clashes = []
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) if (meet(rects[i].r, rects[j].r)) clashes.push(`${rects[i].text} / ${rects[j].text}`)
  }
  expect(clashes).toEqual([])
})
