/**
 * The Beacon Comparison works in the Co-ordinate List's precision: every co-ordinate of a found beacon, the
 * previous survey's and this survey's alike, is taken to 2 decimal places by banker's rounding (the one
 * implementation in utils/dms.ts), and this survey's co-ordinates are the Co-ordinate List's own.
 *
 * The comparison used to carry whatever the CSV held, so this survey's figures were the field book's 3 dp values
 * (SR 237: 97Z -103490.745 where the Co-ordinate List prints -103490.74, DB 2177217.773 against 2177217.77) and
 * the record's schedule disagreed with its own Co-ordinate List.
 */
import { bankersRound } from './dms'

/** Decimal places of a compared co-ordinate: the Co-ordinate List's. */
export const COMPARISON_DECIMALS = 2

/** One co-ordinate at the Co-ordinate List's precision (banker's to 2 dp). Non-numbers pass through. */
export function listCoordinate(v: number): number {
  const n = Number(v)
  return Number.isFinite(n) ? bankersRound(n, COMPARISON_DECIMALS) : n
}

/** A co-ordinate as the schedule prints it ("-103490.74"), or '-' when there is none. */
export function formatComparisonCoordinate(v: number | null | undefined): string {
  const n = Number(v)
  return v == null || !Number.isFinite(n) ? '-' : listCoordinate(n).toFixed(COMPARISON_DECIMALS)
}

export interface ComparisonRow { name: string; yH: number; xH: number; yS: number; xS: number }

/** A compared beacon with all four co-ordinates at the Co-ordinate List's precision. */
export function roundComparisonRow<T extends ComparisonRow>(row: T): T {
  return {
    ...row,
    yH: listCoordinate(row.yH), xH: listCoordinate(row.xH),
    yS: listCoordinate(row.yS), xS: listCoordinate(row.xS),
  }
}

/** A point of the project's Co-ordinate List, in whichever order its two figures arrive. */
export interface ListPoint { name: string; y: number; x: number }

export interface SurveyAlignment<T> {
  /** The rows, this survey's co-ordinates taken from the Co-ordinate List where the beacon is on it, all at 2 dp. */
  rows: T[]
  /** Beacons whose survey co-ordinates differed from the Co-ordinate List's (at 2 dp) and were replaced. */
  changed: Array<{ name: string; from: { y: number; x: number }; to: { y: number; x: number } }>
  /** Beacons not on the Co-ordinate List: their survey co-ordinates stay as given (rounded to 2 dp). */
  notListed: string[]
}

/** Canonical Cape Lo [Y westing, X southing]: the southing is the figure in the millions. */
function westingSouthing(p: ListPoint): { y: number; x: number } {
  const a = Number(p.y), b = Number(p.x)
  return Math.abs(a) > 1e6 && Math.abs(b) < 1e6 ? { y: b, x: a } : { y: a, x: b }
}

const key = (s: string) => String(s ?? '').trim().toUpperCase()

/**
 * Make this survey's co-ordinates the Co-ordinate List's: each compared beacon found on the list by name takes
 * the list's co-ordinates, banker's-rounded to 2 dp, and every co-ordinate is rounded to 2 dp. A beacon whose
 * given survey co-ordinates differ from the list's after rounding is reported in `changed`; one already equal
 * once rounded (the field book's 3 dp figure) is not.
 */
export function alignSurveyToCoordinateList<T extends ComparisonRow>(
  rows: T[],
  list: ListPoint[] | null | undefined,
): SurveyAlignment<T> {
  const byName = new Map<string, { y: number; x: number }>()
  for (const p of list ?? []) {
    const q = westingSouthing(p)
    if (p?.name && Number.isFinite(q.y) && Number.isFinite(q.x)) byName.set(key(p.name), q)
  }
  const changed: SurveyAlignment<T>['changed'] = []
  const notListed: string[] = []
  const out = rows.map((r) => {
    const rounded = roundComparisonRow(r)
    const onList = byName.get(key(r.name))
    if (!onList) { notListed.push(r.name); return rounded }
    const to = { y: listCoordinate(onList.y), x: listCoordinate(onList.x) }
    if (to.y !== rounded.yS || to.x !== rounded.xS) {
      changed.push({ name: r.name, from: { y: rounded.yS, x: rounded.xS }, to })
    }
    return { ...rounded, yS: to.y, xS: to.x }
  })
  return { rows: out, changed, notListed }
}
