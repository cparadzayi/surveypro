/**
 * capeToLo.ts - legacy Cape-measure -> metric -> Lo (trig) coordinate workflow for SurveyPro.
 * Pure functions, no dependencies. Frame notes:
 *  - "plan" frame : E = Y, N = X as drawn on Cape plans (north-up).
 *  - "lo" frame   : Y positive WEST, X positive SOUTH (Gauss/Lo convention).
 *  - Local metric frame used internally is Lo-signed: (Y, X) = (-E, -N).
 */
import { METRES_PER } from '../../../app-shared/metricFactors'

export const CAPE = {
  FOOT_M: METRES_PER.foot,
  ROOD_M: METRES_PER.rood,            // 12 Cape feet
  SQFOOT_M2: 0.0991340332,
  SQROOD_M2: 14.2753008,
  MORGEN_M2: 8565.18047,
} as const;

/** English (imperial) measures, from the same table of conversion factors (Conversion factors IMP, 2015-01-03). */
export const ENGLISH = {
  FOOT_M: METRES_PER.englishFoot,
  SQFOOT_M2: 0.092902718,
  ACRE_M2: 4046.8424,
} as const;

/** 'foot' and 'rood' are Cape measure; 'englishFoot' is the English foot. */
export type CapeUnit = 'foot' | 'rood' | 'englishFoot' | 'metre';
export type Frame = 'plan' | 'lo';
export interface Pt { name: string; a: number; b: number }          // a,b as recorded
export interface Local { name: string; Y: number; X: number }      // Lo-signed local metres
export interface Control { name: string; local: [number, number]; lo: [number, number] } // [Y,X]

const factor = (u: CapeUnit) => (u === 'foot' ? CAPE.FOOT_M : u === 'rood' ? CAPE.ROOD_M : u === 'englishFoot' ? ENGLISH.FOOT_M : 1);

/** Step 1-2: Cape roods/feet -> metric, expressed in the Lo-signed local frame. */
export function capeToLocal(pts: Pt[], unit: CapeUnit, frame: Frame): Local[] {
  const f = factor(unit);
  return pts.map(p => frame === 'plan'
    ? { name: p.name, Y: -p.a * f, X: -p.b * f }   // a=E, b=N
    : { name: p.name, Y: p.a * f, X: p.b * f });   // a=Y, b=X already Lo-signed
}

export interface Similarity { swingRad: number; scale: number; cLocal: [number, number]; cLo: [number, number]; residuals: { name: string; dY: number; dX: number }[] }

/** Step 3: swing + scale + translation (4-parameter Helmert). 2 controls = exact fit; >2 = least squares. */
export function fitSimilarity(ctrl: Control[]): Similarity {
  if (ctrl.length < 2) throw new Error('At least two common points are required');
  for (const c of ctrl) {
    if (![...c.local, ...c.lo].every(Number.isFinite)) throw new Error(`Control ${c.name} has a co-ordinate that is not a number`);
  }
  const n = ctrl.length;
  const cl: [number, number] = [ctrl.reduce((s, c) => s + c.local[0], 0) / n, ctrl.reduce((s, c) => s + c.local[1], 0) / n];
  const cg: [number, number] = [ctrl.reduce((s, c) => s + c.lo[0], 0) / n, ctrl.reduce((s, c) => s + c.lo[1], 0) / n];
  let sa = 0, sb = 0, sd = 0;   // complex least squares: z' = (a+ib) z, using bearing atan2(dY,dX)
  for (const c of ctrl) {
    const x = c.local[1] - cl[1], y = c.local[0] - cl[0];   // x = X, y = Y
    const u = c.lo[1] - cg[1], v = c.lo[0] - cg[0];
    sa += x * u + y * v; sb += x * v - y * u; sd += x * x + y * y;
  }
  // Controls at one local position give no direction to swing on (and divide by zero below).
  if (!(sd > 1e-6)) throw new Error('The common points coincide in the local system: at least two distinct points are required');
  const a = sa / sd, b = sb / sd;
  const scale = Math.hypot(a, b), swingRad = Math.atan2(b, a);
  const sim: Similarity = { swingRad, scale, cLocal: cl, cLo: cg, residuals: [] };
  sim.residuals = ctrl.map(c => { const p = applySimilarity(sim, c.local); return { name: c.name, dY: c.lo[0] - p[0], dX: c.lo[1] - p[1] }; });
  return sim;
}

/** Step 4: local metric (Y,X) -> Lo coordinates (full values, i.e. including the list constants). */
export function applySimilarity(s: Similarity, loc: [number, number], scale = s.scale): [number, number] {
  const x = loc[1] - s.cLocal[1], y = loc[0] - s.cLocal[0];
  const c = Math.cos(s.swingRad), sn = Math.sin(s.swingRad);
  return [s.cLo[0] + scale * (y * c + x * sn), s.cLo[1] + scale * (x * c - y * sn)];
}

/** Theoretical Lo point scale factor at distance Y (m) from the central meridian (cross-check only). */
export const gridScaleFactor = (Ymetres: number, R = 6371000) => 1 + (Ymetres * Ymetres) / (2 * R * R);

/** Lo list constants, e.g. Lo29 coordinate list: Y -80000, X +2140000. */
export const toListed = (full: [number, number], k: { y: number; x: number }): [number, number] => [full[0] - k.y, full[1] - k.x];

/** Full pipeline. Returns derived Lo coordinates plus the transformation and the grid-scale sensitivity. */
export function deriveLo(points: Pt[], unit: CapeUnit, frame: Frame, controls: { name: string; lo: [number, number] }[]) {
  const local = capeToLocal(points, unit, frame);
  const byName = new Map(local.map(l => [l.name, l]));
  const ctrl: Control[] = controls.map(c => {
    const l = byName.get(c.name); if (!l) throw new Error(`Control ${c.name} not found in input points`);
    return { name: c.name, local: [l.Y, l.X], lo: c.lo };
  });
  const sim = fitSimilarity(ctrl);
  const kGrid = gridScaleFactor(Math.abs(sim.cLo[0]));
  const out = local.map(l => {
    const lo = applySimilarity(sim, [l.Y, l.X]);
    const alt = applySimilarity(sim, [l.Y, l.X], kGrid);
    return {
      name: l.name, Y: lo[0], X: lo[1],
      // The same point if the theoretical grid scale were used instead of the fitted one.
      YGrid: alt[0], XGrid: alt[1],
      shiftIfGridScale: Math.hypot(alt[0] - lo[0], alt[1] - lo[1]),
      isControl: ctrl.some(c => c.name === l.name),
    };
  });
  return { sim, kGrid, points: out };
}

// ── SurveyPro additions ───────────────────────────────────────────────────────

/**
 * Read legacy points from text: one point per line, "name, a, b" (commas, semicolons, tabs or spaces). A first
 * line whose a and b are not numbers is taken as a header; blank lines are skipped. Throws, naming the line, on a
 * point with no name, a value that is not a number, or a name given twice.
 */
export function parseLegacyPoints(text: string): Pt[] {
  const lines = text.split(/\r?\n/).map((l, i) => ({ l: l.trim(), row: i + 1 })).filter(({ l }) => l && !/^[,;\t ]+$/.test(l));
  const split = (l: string) => (/[,;\t]/.test(l) ? l.split(/[,;\t]/) : l.split(/\s+/)).map(c => c.trim());
  const num = (c: string) => (c === '' ? NaN : Number(c));
  const out: Pt[] = [];
  const seen = new Set<string>();
  lines.forEach(({ l, row }, i) => {
    const [name, a, b] = split(l);
    if (i === 0 && !(Number.isFinite(num(a)) && Number.isFinite(num(b)))) return;   // header
    if (!name) throw new Error(`Line ${row}: the point has no name`);
    const va = num(a), vb = num(b);
    if (!Number.isFinite(va) || !Number.isFinite(vb)) throw new Error(`Line ${row} (${name}): needs two numbers after the name`);
    if (seen.has(name.toLowerCase())) throw new Error(`Line ${row}: ${name} is given twice`);
    seen.add(name.toLowerCase());
    out.push({ name, a: va, b: vb });
  });
  return out;
}

/** A position in Lo (trig) co-ordinates found for a legacy point name, and where it was found. */
export interface LoCandidate { name: string; lo: [number, number]; from: string }

/**
 * The legacy points that also have trig (Lo) co-ordinates in the given sources: the common points that link the
 * local system to trig. Names match without case or surrounding spaces. Every match is returned (a name may be in
 * more than one survey), in source order, so the surveyor chooses which to use.
 */
export function findLinkPoints(points: Pt[], sources: Array<{ from: string; points: Array<{ name: string; y: number; x: number }> }>): LoCandidate[] {
  const wanted = new Map(points.map(p => [p.name.trim().toLowerCase(), p.name]));
  const out: LoCandidate[] = [];
  for (const s of sources) {
    for (const q of s.points) {
      const key = String(q.name ?? '').trim().toLowerCase();
      const name = wanted.get(key);
      if (!name || !Number.isFinite(q.y) || !Number.isFinite(q.x)) continue;
      out.push({ name, lo: [q.y, q.x], from: s.from });
    }
  }
  return out;
}

/** Swing in seconds of arc, as the angle added to a local direction (south-oriented, clockwise) to give its Lo direction. */
export const swingSeconds = (s: Similarity) => s.swingRad * 206264.80624709636;
