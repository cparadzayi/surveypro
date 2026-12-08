/**
 * Abutting parcels, derived from geometry (docs/ABUTTING_BASE_LAYER_DESIGN.md §5).
 *
 * Source-agnostic: the caller merges whatever base it has (the surveyor's own
 * stands, other projects, the Surveyor-General's approved parcels) into one list
 * and this module says which of them abut each side and each corner of the
 * subject. Nothing here reads a database or decides precedence between sources.
 *
 * Coordinates are Cape Lo: y is the westing, x the southing, in metres. A ring
 * point may be `{ name, y, x }` or `[y, x]`; a closing duplicate is dropped.
 *
 * A base edge abuts a subject side when both its ends lie within the tolerance
 * of the side's line and the stretch they share along it is longer than the
 * tolerance. Touching at a single point is a corner, not a side.
 */

/** Coordinates are lodged to 2 dp: a point may sit half a centimetre off in each axis. */
export const ROUNDING_SLOP_M = Math.hypot(0.005, 0.005);
/** Positional precision assumed when neither the subject nor a base parcel states one. */
export const DEFAULT_PRECISION_M = 0.005;

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** A..Z then AA, AB... (as subjectSides() / the diagram renderer letter a ring). */
export function letterAt(i) {
  if (i < 26) return LETTERS[i];
  return LETTERS[Math.floor(i / 26) - 1] + LETTERS[i % 26];
}

function toPoint(p) {
  if (Array.isArray(p)) return { name: undefined, y: Number(p[0]), x: Number(p[1]) };
  return { name: p.name, y: Number(p.y), x: Number(p.x) };
}

/** Ring as points, without a closing duplicate. */
export function normaliseRing(ring) {
  if (!Array.isArray(ring)) return [];
  const pts = ring.map(toPoint).filter((p) => Number.isFinite(p.y) && Number.isFinite(p.x));
  if (pts.length > 1) {
    const a = pts[0], b = pts[pts.length - 1];
    if (a.y === b.y && a.x === b.x) pts.pop();
  }
  return pts;
}

/** Ground bearing (degrees clockwise from true north) from a to b. Ground east = -y, north = -x. */
export function groundBearing(a, b) {
  const e = -(b.y - a.y), n = -(b.x - a.x);
  const deg = (Math.atan2(e, n) * 180) / Math.PI;
  return (deg + 360) % 360;
}

function centroid(pts) {
  let a = 0, cy = 0, cx = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const cr = p.y * q.x - q.y * p.x;
    a += cr; cy += (p.y + q.y) * cr; cx += (p.x + q.x) * cr;
  }
  if (Math.abs(a) < 1e-12) {
    const n = pts.length || 1;
    return { y: pts.reduce((s, p) => s + p.y, 0) / n, x: pts.reduce((s, p) => s + p.x, 0) / n };
  }
  return { y: cy / (3 * a), x: cx / (3 * a) };
}

function distToSegment(p, a, b) {
  const dy = b.y - a.y, dx = b.x - a.x;
  const l2 = dy * dy + dx * dx;
  let t = l2 > 0 ? ((p.y - a.y) * dy + (p.x - a.x) * dx) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.y - (a.y + t * dy), p.x - (a.x + t * dx));
}

function pointInRing(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.x > p.x) !== (b.x > p.x) && p.y < ((b.y - a.y) * (p.x - a.x)) / (b.x - a.x) + a.y) inside = !inside;
  }
  return inside;
}

function distToRing(p, pts) {
  let d = Infinity;
  for (let i = 0; i < pts.length; i++) d = Math.min(d, distToSegment(p, pts[i], pts[(i + 1) % pts.length]));
  return d;
}

/** The name a plan letters for a base parcel (§5.4). */
export function abutterLabel(parcel, townshipOfSubject) {
  const kind = parcel.kind || 'stand';
  if (kind === 'road') return parcel.roadName || parcel.designation || 'Road';
  if (kind === 'state_land') return 'State Land';
  if (kind === 'stand' && parcel.stand != null && parcel.stand !== ''
      && townshipOfSubject && parcel.township
      && String(parcel.township).trim().toLowerCase() === String(townshipOfSubject).trim().toLowerCase()) {
    return String(parcel.stand);
  }
  return parcel.designation || (parcel.stand != null ? String(parcel.stand) : String(parcel.id));
}

/** Side role for a base parcel's kind. */
export function roleOf(kind) {
  if (kind === 'road') return 'road';
  if (kind === 'servitude') return 'servitude';
  return 'contiguous';
}

function sameVertexSet(a, b, tol) {
  if (a.length !== b.length) return false;
  return a.every((p) => b.some((q) => Math.hypot(p.y - q.y, p.x - q.x) <= tol));
}

/**
 * @param {object} args
 * @param {{ ring: Array, precisionM?: number }} args.subject
 * @param {Array<{ id, kind?, status?, designation?, stand?, township?, roadName?, widthM?, ring: Array, precisionM? }>} args.base
 * @param {{ includeLodged?: boolean, townshipOfSubject?: string, excludeIds?: Array }} [args.options]
 */
export function deriveAbutters({ subject, base = [], options = {} }) {
  const S = normaliseRing(subject?.ring);
  const findings = [];
  if (S.length < 3) return { sides: [], corners: [], findings: [{ code: 'subject-too-small' }] };
  const subjPrec = Math.max(Number(subject.precisionM) || 0, DEFAULT_PRECISION_M);
  const exclude = new Set((options.excludeIds || []).map(String));
  const nameOf = (i) => S[i].name ?? letterAt(i);

  const parcels = [];
  for (const raw of base) {
    if (exclude.has(String(raw.id))) continue;
    const ring = normaliseRing(raw.ring);
    if (ring.length < 3) continue;
    const status = raw.status || 'approved';
    const tol = Math.max(subjPrec, Number(raw.precisionM) || 0) + ROUNDING_SLOP_M;
    if (sameVertexSet(ring, S, tol)) continue; // the subject itself, from another source
    // A parcel holding the whole subject is its parent (an outside figure, the farm
    // it was cut from), not a neighbour.
    if (S.every((v) => pointInRing(v, ring) || distToRing(v, ring) <= tol)) {
      findings.push({ code: 'encloses-subject', baseId: raw.id, label: abutterLabel(raw, options.townshipOfSubject) });
      continue;
    }
    // ...and one lying wholly within the subject is its child (a stand of an outside figure).
    if (ring.every((v) => pointInRing(v, S) || distToRing(v, S) <= tol)) {
      findings.push({ code: 'within-subject', baseId: raw.id, label: abutterLabel(raw, options.townshipOfSubject) });
      continue;
    }
    parcels.push({ raw, ring, status, tol, label: abutterLabel(raw, options.townshipOfSubject), kind: raw.kind || 'stand' });
  }
  const eligible = (p) => p.status === 'approved' || (p.status === 'lodged' && options.includeLodged);

  // A base parcel reaching into the subject is a data error, not an abutter.
  for (const p of parcels) {
    if (!eligible(p)) continue;
    const inside = p.ring.filter((v) => pointInRing(v, S) && distToRing(v, S) > p.tol);
    if (inside.length) {
      findings.push({
        code: 'base-inside-subject', baseId: p.raw.id, label: p.label,
        vertices: inside.map((v) => v.name ?? [v.y, v.x]),
        depthM: Math.max(...inside.map((v) => distToRing(v, S))),
      });
    }
    // ...and the same overlap seen from the subject's side.
    const into = S.filter((v) => pointInRing(v, p.ring) && distToRing(v, p.ring) > p.tol);
    if (into.length) {
      findings.push({
        code: 'subject-inside-base', baseId: p.raw.id, label: p.label,
        vertices: into.map((v) => v.name ?? letterAt(S.indexOf(v))),
        depthM: Math.max(...into.map((v) => distToRing(v, p.ring))),
      });
    }
  }

  const sides = [];
  for (let i = 0; i < S.length; i++) {
    const A = S[i], B = S[(i + 1) % S.length];
    const L = Math.hypot(B.y - A.y, B.x - A.x);
    const side = { side: `${letterAt(i)}${letterAt((i + 1) % S.length)}`, from: nameOf(i), to: nameOf((i + 1) % S.length), lengthM: L, pieces: [], uncovered: [] };
    sides.push(side);
    if (L === 0) continue;
    const uy = (B.y - A.y) / L, ux = (B.x - A.x) / L;
    const along = (p) => (p.y - A.y) * uy + (p.x - A.x) * ux;
    const off = (p) => Math.abs((p.y - A.y) * ux - (p.x - A.x) * uy);

    const raw = [];
    for (const p of parcels) {
      const spans = [];
      for (let k = 0; k < p.ring.length; k++) {
        const P = p.ring[k], Q = p.ring[(k + 1) % p.ring.length];
        const aP = along(P), aQ = along(Q);
        const s = Math.max(0, Math.min(aP, aQ));
        const e = Math.min(L, Math.max(aP, aQ));
        if (e - s <= p.tol) continue;
        // Measure the offset only over the stretch the side and the edge share: a
        // long base edge may run on well past the side, and its far end drifts off
        // the side's line by angle alone.
        const at = (t) => { const f = (t - aP) / (aQ - aP); return { y: P.y + f * (Q.y - P.y), x: P.x + f * (Q.x - P.x) }; };
        if (off(at(s)) > p.tol || off(at(e)) > p.tol) continue;
        spans.push([s, e]);
      }
      if (!spans.length) continue;
      spans.sort((a, b) => a[0] - b[0]);
      const merged = [spans[0].slice()];
      for (const [s, e] of spans.slice(1)) {
        const last = merged[merged.length - 1];
        if (s <= last[1] + p.tol) last[1] = Math.max(last[1], e); else merged.push([s, e]);
      }
      for (const [s, e] of merged) {
        if (!eligible(p)) {
          findings.push({ code: p.status === 'lodged' ? 'lodged-not-included' : 'superseded-ignored', side: side.side, baseId: p.raw.id, label: p.label });
          continue;
        }
        raw.push({ s, e, p });
      }
    }
    raw.sort((a, b) => a.s - b.s || a.e - b.e);
    for (const { s, e, p } of raw) {
      const atFrom = s <= p.tol, atTo = e >= L - p.tol;
      side.pieces.push({
        fromM: s, toM: e,
        baseId: p.raw.id, label: p.label, kind: p.kind, status: p.status,
        ...(p.raw.widthM != null ? { widthM: p.raw.widthM } : {}),
        end: atFrom && atTo ? 'both' : atFrom ? 'from' : atTo ? 'to' : 'mid',
      });
    }
    // Two base parcels claiming the same stretch of the side.
    for (let a = 0; a < raw.length; a++) {
      for (let b = a + 1; b < raw.length; b++) {
        const ov = Math.min(raw[a].e, raw[b].e) - Math.max(raw[a].s, raw[b].s);
        if (ov > Math.max(raw[a].p.tol, raw[b].p.tol)) {
          findings.push({ code: 'overlapping-base', side: side.side, baseIds: [raw[a].p.raw.id, raw[b].p.raw.id], overlapM: ov });
        }
      }
    }
    // Stretches no base parcel covers.
    const gapTol = subjPrec + ROUNDING_SLOP_M;
    let at = 0;
    for (const { s, e } of raw) {
      if (s - at > gapTol) side.uncovered.push({ fromM: at, toM: s });
      at = Math.max(at, e);
    }
    if (L - at > gapTol) side.uncovered.push({ fromM: at, toM: L });
  }

  const corners = S.map((V, i) => {
    const touching = [];
    for (const p of parcels) {
      if (!eligible(p)) continue;
      if (distToRing(V, p.ring) > p.tol) continue;
      touching.push({ baseId: p.raw.id, label: p.label, kind: p.kind, bearing: groundBearing(V, centroid(p.ring)) });
    }
    touching.sort((a, b) => a.bearing - b.bearing);
    return { corner: letterAt(i), name: nameOf(i), touching };
  });

  return { sides, corners, findings };
}

/**
 * One side annotation per side (sideAnnotations.ts shape) from a derivation.
 * A side abutted by one parcel gets its label and `end`; a side shared by several
 * is returned under `several` for the surveyor to resolve, not guessed.
 *
 * `end` says where an offshoot stub is drawn: where the neighbour's boundary leaves
 * the subject. At a corner where one neighbour carries on round to the next side,
 * the boundary does not leave, so there is no stub. Where two different neighbours
 * meet, their common boundary leaves once, so the corner gets one stub, on the
 * earlier side's `to` end (as surveyors letter it: 973 DE, EF, FG all `to`).
 */
export function toSideAnnotations(derived) {
  const n = derived.sides.length;
  const solo = derived.sides.map((s) => {
    const ids = [...new Set(s.pieces.map((p) => String(p.baseId)))];
    if (ids.length !== 1) return null;
    return {
      id: ids[0],
      contiguous: roleOf(s.pieces[0].kind) === 'contiguous',
      atFrom: s.pieces.some((p) => p.end === 'from' || p.end === 'both'),
      atTo: s.pieces.some((p) => p.end === 'to' || p.end === 'both'),
    };
  });
  for (let i = 0; i < n; i++) {
    const prev = solo[i], next = solo[(i + 1) % n]; // corner between side i and side i+1
    if (!prev?.atTo || !next?.atFrom || prev === next) continue;
    if (prev.id === next.id) { prev.atTo = false; next.atFrom = false; } // wraps the corner
    else if (prev.contiguous && next.contiguous) next.atFrom = false; // one stub, on the earlier side
    // (a road or servitude side carries no stub, so the stand's side keeps its own)
  }
  const annotations = [], several = [];
  derived.sides.forEach((s, i) => {
    if (!s.pieces.length) return;
    if (!solo[i]) { several.push({ side: s.side, pieces: s.pieces }); return; }
    const first = s.pieces[0];
    const role = roleOf(first.kind);
    const ann = { side: s.side, role, label: first.label };
    if (role === 'road' && first.widthM != null) ann.widthM = first.widthM;
    if (role === 'contiguous') {
      const { atFrom, atTo } = solo[i];
      ann.end = atFrom && atTo ? 'both' : atFrom ? 'from' : atTo ? 'to' : 'mid';
    }
    annotations.push(ann);
  });
  return { annotations, several };
}

/**
 * The base parcels each beacon of a sheet stands on (§8 step 4: the working plan's corners). A beacon is on a
 * parcel when the parcel's boundary passes within the matching tolerance of it (a corner, or a point along a
 * side). What the sheet itself draws is not an abutter and is set aside: a base parcel that is one of the
 * drawn rings (the same stand from another source), one whose middle lies inside a drawn ring (a part of it,
 * such as a General Plan's stands under its outside figure), and one that holds a drawn ring's middle (its
 * parent).
 *
 * @param {object} args
 * @param {Array<{ name: string, y: number, x: number }>} args.beacons
 * @param {Array<Array>} [args.drawn]   rings the sheet draws, as points
 * @param {Array} args.base             as for deriveAbutters
 * @param {{ includeLodged?: boolean, townshipOfSubject?: string, precisionM?: number }} [args.options]
 * @returns {Record<string, Array<{ baseId, label: string, kind: string, bearing: number }>>} by beacon name,
 *   only beacons that stand on something; bearing in degrees from true north toward the parcel's middle.
 */
export function abuttersAtBeacons({ beacons = [], drawn = [], base = [], options = {} }) {
  const prec = Math.max(Number(options.precisionM) || 0, DEFAULT_PRECISION_M);
  const rings = drawn.map(normaliseRing).filter((r) => r.length >= 3).map((r) => ({ r, mid: centroid(r) }));
  const parcels = [];
  for (const raw of base) {
    const status = raw.status || 'approved';
    if (!(status === 'approved' || (status === 'lodged' && options.includeLodged))) continue;
    const ring = normaliseRing(raw.ring);
    if (ring.length < 3) continue;
    const tol = Math.max(prec, Number(raw.precisionM) || 0) + ROUNDING_SLOP_M;
    const mid = centroid(ring);
    if (rings.some(({ r, mid: dm }) => sameVertexSet(ring, r, tol) || pointInRing(mid, r) || pointInRing(dm, ring))) continue;
    parcels.push({ raw, ring, tol, mid, label: abutterLabel(raw, options.townshipOfSubject), kind: raw.kind || 'stand' });
  }
  const out = {};
  for (const b of beacons) {
    const V = toPoint(b);
    if (!b?.name || !Number.isFinite(V.y) || !Number.isFinite(V.x)) continue;
    const touching = parcels
      .filter((p) => distToRing(V, p.ring) <= p.tol)
      .map((p) => ({ baseId: p.raw.id, label: p.label, kind: p.kind, bearing: groundBearing(V, p.mid) }))
      .sort((a, c) => a.bearing - c.bearing);
    if (touching.length) out[b.name] = touching;
  }
  return out;
}
