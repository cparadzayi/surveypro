/**
 * The original co-ordinates of the found beacons, from Cape (or English) measure to the metres the Beacon Comparison
 * uses, kept so that the Calculations can show the working and the checklist can check it.
 *
 * Each old survey is one list, as transcribed. The first sets the system the beacons are compared on. A later list on
 * an origin of its own is turned and moved onto it through beacons both hold (a rigid fit, no change of scale); a
 * list with no common beacons named is taken to be on the first list's system. A beacon in several lists is taken
 * from the first that has it. Pure; figures are rounded once, at the end, to the Co-ordinate List's 2 dp.
 */
import { applySimilarity, fitSimilarity, swingSeconds, type CapeUnit, type Pt } from './capeToLo'
import { listCoordinate } from './comparisonPrecision'
import { METRES_PER } from '../../../app-shared/metricFactors'
import { para75Limit } from '../../../app-shared/coordinateComparison67'

export interface OldPoint { name: string; y: number; x: number }
/** A beacon of this list, and the name the first list has it under. */
export interface CommonName { here: string; there: string }
export interface ConversionList { source: string; unit: CapeUnit; points: OldPoint[]; common?: CommonName[] }
export interface MetricConversion { lists: ConversionList[] }

export interface ConvertedRow extends OldPoint { /** converted, on the list's own system */ yM: number; xM: number; /** as compared */ yC: number; xC: number }
export interface Carry { swingSec: number; common: { here: string; there: string; yM: number; xM: number; yT: number; xT: number; dY: number; dX: number }[] }
export interface ConvertedList { source: string; unit: CapeUnit; factor: number; rows: ConvertedRow[]; carry?: Carry }

export const UNIT_NAME: Record<CapeUnit, { one: string; many: string; short: string }> = {
  foot: { one: 'Cape foot', many: 'Cape feet', short: 'C. ft' }, rood: { one: 'Cape rood', many: 'Cape roods', short: 'C. rds' },
  englishFoot: { one: 'English foot', many: 'English feet', short: 'E. ft' }, metre: { one: 'metre', many: 'metres', short: 'm' },
}

const key = (name: string) => name.trim().toUpperCase()
const find = (list: ConversionList, name: string) => list.points.find((p) => key(p.name) === key(name))
const metres = (list: ConversionList, p: OldPoint): [number, number] => [p.y * METRES_PER[list.unit], p.x * METRES_PER[list.unit]]

/** The working for these beacons. Throws, in the surveyor's words, when a list cannot be carried onto the first. */
export function convertOriginals(conversion: MetricConversion | null | undefined, beacons: string[]): ConvertedList[] {
  const lists = conversion?.lists ?? []
  const taken = new Set<string>()
  return lists.map((list, i) => {
    const factor = METRES_PER[list.unit]
    const common = i > 0 ? list.common ?? [] : []
    let onto = (m: [number, number]) => m
    let carry: Carry | undefined
    if (common.length) {
      const first = lists[0]
      const pairs = common.map(({ here, there }) => {
        const a = find(list, here), b = find(first, there)
        if (!a) throw new Error(`${here} is not in the list of ${list.source}.`)
        if (!b) throw new Error(`${there} is not in the list of ${first.source}.`)
        return { here: a.name, there: b.name, m: metres(list, a), t: metres(first, b) }
      })
      if (pairs.length < 2) throw new Error(`${list.source} needs at least two beacons that ${first.source} also has.`)
      // The two surveys' distances between the common beacons: a slip in typing shows here.
      pairs.forEach((p, a) => pairs.slice(a + 1).forEach((q) => {
        const [d, e] = [Math.hypot(p.m[0] - q.m[0], p.m[1] - q.m[1]), Math.hypot(p.t[0] - q.t[0], p.t[1] - q.t[1])]
        if (Math.abs(d - e) > para75Limit(Math.min(d, e), 'C')) {
          throw new Error(`${p.here} to ${q.here} is ${d.toFixed(2)} m in ${list.source}, but ${p.there} to ${q.there} is ${e.toFixed(2)} m in ${first.source}. Check the figures typed for these beacons.`)
        }
      }))
      const fit = fitSimilarity(pairs.map((p) => ({ name: p.here, local: p.m, lo: p.t })))
      onto = (m) => applySimilarity(fit, m, 1)
      carry = { swingSec: swingSeconds(fit), common: pairs.map(({ here, there, m, t }) => {
        const c = onto(m)
        return { here, there, yM: m[0], xM: m[1], yT: t[0], xT: t[1], dY: t[0] - c[0], dX: t[1] - c[1] }
      }) }
    }
    const rows = beacons.flatMap((name) => {
      const p = taken.has(key(name)) ? undefined : find(list, name)
      if (!p) return []
      taken.add(key(name))
      const m = metres(list, p)
      const c = onto(m)
      return [{ name, y: p.y, x: p.x, yM: listCoordinate(m[0]), xM: listCoordinate(m[1]), yC: listCoordinate(c[0]), xC: listCoordinate(c[1]) }]
    })
    return { source: list.source, unit: list.unit, factor, rows, ...(carry && { carry }) }
  })
}

/** The original co-ordinates to compare, by beacon. */
export const convertedByName = (lists: ConvertedList[]) => new Map(lists.flatMap((l) => l.rows).map((r) => [key(r.name), { y: r.yC, x: r.xC }]))

/**
 * What the saved lists say of the saved comparison: the working, the beacons in no list, and those whose compared
 * original is not what the lists give. Null when no list is saved.
 */
export function checkConversion(conversion: MetricConversion | null | undefined, compared: { name: string; yH: number; xH: number }[]) {
  if (!conversion?.lists?.length) return null
  const lists = convertOriginals(conversion, compared.map((p) => p.name))
  const by = convertedByName(lists)
  return {
    lists,
    missing: compared.filter((p) => !by.has(key(p.name))).map((p) => p.name),
    differs: compared.filter((p) => { const c = by.get(key(p.name)); return !!c && (c.y !== listCoordinate(p.yH) || c.x !== listCoordinate(p.xH)) }).map((p) => p.name),
  }
}

/** "SW = FY, SE = AX"; a name alone is the same beacon in both. */
export const parseCommon = (text: string): CommonName[] => text.split(/[,;\n]+/).map((t) => t.trim()).filter(Boolean)
  .map((t) => { const [here, there] = t.split('=').map((s) => s.trim()); return { here, there: there || here } })
export const commonText = (common?: CommonName[]) => (common ?? []).map((c) => (c.here === c.there ? c.here : `${c.here} = ${c.there}`)).join(', ')
export const toOldPoints = (points: Pt[]): OldPoint[] => points.map((p) => ({ name: p.name, y: p.a, x: p.b }))
