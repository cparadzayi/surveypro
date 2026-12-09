export interface LinePoint { y?: number; x?: number; Y?: number; X?: number }
export const STRAIGHT_LINE_TOL_M: number
export function bearingSouth(p: { y: number; x: number }, q: { y: number; x: number }): number
export function straightLineOf(
  a: LinePoint, b: LinePoint, points: Iterable<LinePoint> | LinePoint[] | null | undefined, tol?: number,
  round?: ((v: number) => number) | null,
): { bearingDeg: number; from: { y: number; x: number }; to: { y: number; x: number }; count: number } | null
export function sideBearing(
  a: LinePoint, b: LinePoint, points: Iterable<LinePoint> | LinePoint[] | null | undefined, fallback: number, tol?: number,
  round?: ((v: number) => number) | null,
): number
