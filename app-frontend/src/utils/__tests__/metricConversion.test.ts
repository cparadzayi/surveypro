// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { checkConversion, commonText, convertOriginals, convertedByName, parseCommon } from '../metricConversion'
import { CalculationsPart1Generator } from '../calculations-part1'
import { BEACONS, umsungwe } from './fixtures/umsungweLists'

vi.mock('@/services/api', () => ({ default: {} }))
const compared = () => { const by = convertedByName(convertOriginals(umsungwe(), BEACONS)); return BEACONS.map((name) => ({ name, yH: by.get(name)!.y, xH: by.get(name)!.x })) }

describe('the original co-ordinates in metres', () => {
  it('multiplies by the factor, as Masunungure\'s comparison has them', () => {
    const by = convertedByName(convertOriginals(umsungwe(), BEACONS))
    expect(['A10', 'A11', 'A1', 'A5', 'A4', 'A9'].map((n) => [by.get(n)!.y, by.get(n)!.x])).toEqual(
      [[16347.77, 14833.59], [16337.89, 14817.49], [16459.81, 15016.17], [16137.54, 15213.38], [16218.11, 15164.08], [16267.2, 14882.9]])
  })
  it('brings S.R. 3411, on its own origin, onto the first survey through the corners both hold, without a scale', () => {
    const [, sr] = convertOriginals(umsungwe(), BEACONS)
    const at = (n: string) => sr.rows.find((r) => r.name === n)!
    expect(at('PG6')).toMatchObject({ y: 763.7, x: -476.54, yM: 240.46, xM: -150.04, yC: 16330.12, xC: 15346.67 })
    expect(at('PG7')).toMatchObject({ yM: 160.32, xM: -100.04, yC: 16410.69, xC: 15297.37 })
    const d = (a: any, b: any, y: string, x: string) => Math.hypot(a[y] - b[y], a[x] - b[x])
    expect(d(at('PG6'), at('PG7'), 'yC', 'xC')).toBeCloseTo(300 * 0.314855575, 1)
    expect(Math.max(...sr.carry!.common.map((c) => Math.hypot(c.dY, c.dX)))).toBeCloseTo(0.028, 2)
  })
  it('stops at a figure typed wrongly: AX read as 48858.48', () => {
    const wrong = umsungwe()
    wrong.lists[0].points.find((p) => p.name === 'AX')!.x = 48858.48
    expect(() => convertOriginals(wrong, BEACONS)).toThrow(/SW to SE is 377\.88 m in 3411, but FY to AX is .* Check the figures/)
  })
  it('names what is missing, and takes a beacon from the first list that has it', () => {
    const c = umsungwe()
    c.lists[1].points.push({ name: 'A1', y: 1, x: 1 })
    expect(convertedByName(convertOriginals(c, ['A1'])).get('A1')!.y).toBe(16459.81)
    c.lists[1].common = [{ here: 'SW', there: 'FY' }]
    expect(() => convertOriginals(c, [])).toThrow('at least two')
    c.lists[1].common = [{ here: 'SX', there: 'FY' }, { here: 'SE', there: 'AX' }]
    expect(() => convertOriginals(c, [])).toThrow('SX is not in the list of 3411')
  })
  it('compares the saved comparison with the lists', () => {
    expect(checkConversion(null, compared())).toBeNull()
    expect(checkConversion(umsungwe(), compared())).toMatchObject({ missing: [], differs: [] })
    const off = compared(); off[7].yH += 0.03; off.push({ name: 'B1', yH: 1, xH: 1 })
    expect(checkConversion(umsungwe(), off)).toMatchObject({ missing: ['B1'], differs: ['PG6'] })
  })
  it('reads and writes the common beacons', () => {
    expect(parseCommon('SW = FY, SE=AX; A1')).toEqual([{ here: 'SW', there: 'FY' }, { here: 'SE', there: 'AX' }, { here: 'A1', there: 'A1' }])
    expect(commonText(parseCommon('SW=FY,A1'))).toBe('SW = FY, A1')
  })
})

it('the Calculations print the factor, every figure and how S.R. 3411 was brought in', async () => {
  setActivePinia(createPinia())
  const info = { name: 'x', licenseNumber: '1', firm: '', address: '', surveyDate: '2026-01-01', projectTitle: 't' }
  const run = async (extras: any) => (await new CalculationsPart1Generator().generateCalculationsPart1PDF(
    [{ pointId: 'SD1', y: -85765.137, x: 2144017.161, status: 'P', description: '', surveyDate: '2026-01-01' }], info, 116, false, [], {}, undefined, [], [], extras)) as any
  const r = await run({ conversion: convertOriginals(umsungwe(), BEACONS) })
  expect(r.pageCount).toBe((await run({})).pageCount + 1)
  // First in the Calculations, and the pages after it, which the Co-ordinate List cites, number on from it.
  const order = Buffer.from(new Uint8Array(await r.pdf.arrayBuffer())).toString('latin1')
  expect(order.indexOf('Conversion to metric')).toBeLessThan(order.indexOf('(SD1)'))
  expect(r.calculationsPageLookup.SD1).toBe(117)
  expect((await run({})).calculationsPageLookup.SD1).toBe(116)
  const text = Buffer.from(new Uint8Array(await r.pdf.arrayBuffer())).toString('latin1')
  for (const t of ['Conversion to metric of the original co-ordinates', '1 Cape foot = 0.314855575 m', '+763.70', '-476.54', '+240.46', '+16330.12', '+15346.67', 'S.R. 3411', 'not on the system of this survey', 'SW \\(there FY\\)']) expect(text).toContain(t)
})

it('the entry gives the converted figures, and hands on the lists or what is wrong with them', async () => {
  const { default: Entry } = await import('../../views/modules/cadastral-standard/MetricConversionEntry.vue')
  const points = compared().map((p) => (p.name === 'PG6' ? { ...p, yH: 16330.15, xH: 15346.66 } : p))
  const [apply, change] = [vi.fn(), vi.fn()]
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp({ render: () => h(Entry, { saved: umsungwe(), points, onApply: apply, onChange: change }) })
  app.mount(host)
  expect(change.mock.lastCall![0]).toEqual({ conversion: umsungwe(), error: '' })
  expect(host.textContent).toContain('16330.15, 15346.66')
  host.querySelector<HTMLButtonElement>('button.apply')!.click()
  expect(apply.mock.calls[0][0].find((r: any) => r.name === 'PG6')).toMatchObject({ y: 16330.12, x: 15346.67 })
  const area = host.querySelector('textarea')!
  area.value = area.value.replace('48898.48', '48858.48'); area.dispatchEvent(new Event('input'))
  await nextTick()
  expect(host.querySelector('[role=alert]')!.textContent).toContain('Check the figures')
  expect(change.mock.lastCall![0]).toMatchObject({ conversion: null, error: expect.stringContaining('AX') })
  app.unmount()
})
