export type SurveyClass67 = 'A' | 'B' | 'C'
export interface ComparisonLine67 { from: string; to: string; fH: number; fS: number; diff: number; limit: number; judged: boolean
  /** Para 7(5) on the difference in distance. */
  distOk: boolean
  /** With opts.sideways: the sideways movement (m) after the kept beacons' common swing, and whether it is within `limit`. */
  side?: number; sideOk?: boolean
  pass: boolean }
export interface ComparisonBeacon67 {
  name: string; dY: number; dX: number; resY: number; resX: number; residual: number
  failedLines: number; linesChecked: number; exempt: boolean; setAside: boolean
}
export interface ComparisonResult67 {
  surveyClass: SurveyClass67
  /** The sideways test was applied (the edge check). */
  sideways: boolean
  /** The factor applied to the survey's distances before comparing (1: none). */
  surveyScale: number
  /** The common swing of the beacons kept, as the sideways test used it (seconds); null without it. */
  keptSwingSec: number | null
  lines: ComparisonLine67[]
  beacons: ComparisonBeacon67[]
  shift: { dY: number; dX: number }
  swingSec: number
  setAside: string[]
  unresolved: { from: string; to: string }[]
  /** Lines still fail among the beacons left: no beacon can be singled out. */
  networkWide: boolean
  /** The original co-ordinates are in another system (more than 1 km away or turned more than 1 degree). */
  otherSystem: boolean
  linesFailing: number
}
export const PARA_7_5_K: Record<SurveyClass67, number>
export function para75Limit(f: number, cls?: SurveyClass67 | string): number
export function compareCoordinates67(
  points: { name: string; yH: number; xH: number; yS: number; xS: number }[],
  cls?: SurveyClass67 | string,
  opts?: { exempt?: Iterable<string>; sideways?: boolean; surveyScale?: number },
): ComparisonResult67
export function gridToGroundFactor(site: { y: number; x: number; heightM: number }):
  { pointScale: number; heightFactor: number; gridToGround: number; radius: number } | null
export function comparisonConclusion(result: ComparisonResult67): string
export interface MostProbableKept67 { name: string; yS: number; xS: number; yF: number; xF: number; resY: number; resX: number; residual: number }
export interface MostProbablePosition67 { name: string; yH: number; xH: number; yP: number; xP: number; yS: number; xS: number; dY: number; dX: number; distance: number }
export interface MostProbableResult67 {
  /** The rigid fit's swing (seconds), positive as the comparison's. */
  swingSec: number
  /** Survey co-ordinates = shift + the original co-ordinates turned through the swing. */
  shift: { dY: number; dX: number }
  kept: MostProbableKept67[]
  positions: MostProbablePosition67[]
}
export function mostProbablePositions(
  points: { name: string; yH: number; xH: number; yS: number; xS: number }[],
  setAside: Iterable<string>,
): MostProbableResult67 | null
