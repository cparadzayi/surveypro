// app-frontend/src/utils/si727.js
// Pure SI 727 (1979) comparison-sketch tolerances + helpers. No jsPDF/Vue imports.
// The tolerance kernel (SI727_CLASS, distanceToleranceM, directionToleranceArcsec,
// medianPairwiseDistance, suggestedSigma0) lives in app-shared/si727Tolerances.js so
// the backend write doors resolve the same schedule (bnr-part8.md); this file re-exports
// it unchanged and keeps the line check (edgeCompliance) and the comparison wrapper local.
import { bearingSouth } from '@/utils/surveyMath'
import { compareCoordinates67, para75Limit } from '../../../app-shared/coordinateComparison67.js'
import {
  SI727_CLASS,
  distanceToleranceM,
  directionToleranceArcsec,
  medianPairwiseDistance,
  suggestedSigma0,
  classifyDuplicateGroup,
  groupSpread,
  resolveDuplicateGroups,
} from '../../../app-shared/si727Tolerances.js'

export { SI727_CLASS, distanceToleranceM, directionToleranceArcsec, medianPairwiseDistance, suggestedSigma0, classifyDuplicateGroup, groupSpread, resolveDuplicateGroups }

// ── Second Schedule verdict ──────────────────────────────────────────────────
// The Schedule sets per-LINE limits; a comparison has to reach a per-BEACON verdict. Both the comparison of
// co-ordinates and the edge check reach it the same way (app-shared/coordinateComparison67.js): a beacon is
// set aside when lines to it fail para 7(5) while the lines among the others pass. SI 727 sets no limit on
// directions: the edge check lists each line's directions and swing for the surveyor's and the examiner's
// judgement (an across-the-line test, para 7(5)'s tolerance applied sideways, was tried in Nov 2026 and
// withdrawn in Dec 2026 so the check is the Surveyor-General's own examination). A "severity" score (1.25 x
// the network median) and a direction limit (2.45 x sigma0 as an angle) used to decide the edge check; neither
// is in SI 727, and both were retired.

/** Wrap degrees to (−180, 180]. */
function wrapDeg(d) {
  let x = ((d % 360) + 360) % 360
  if (x > 180) x -= 360
  return x
}

/**
 * Per-line check for all unordered pairs of the given beacons, the edge check:
 *   - the difference between the two surveys' distances against Second Schedule para 7(5),
 *     K x sqrt(0,075f + 0,000 15f^2) m (K 0,01 / 0,04 / 0,06 for class A / B / C, f the shorter distance):
 *     the only test, and the one that decides;
 *   - for information, each line's original and survey directions, its swing and its swing less the common
 *     swing of the beacons kept: SI 727 sets no limit on them, and the surveyor judges their consistency.
 *
 * (A direction limit of 2.45 x sigma0 x 206265 / S and a 1.25 x median "severity" cut used to decide this check;
 * neither was in SI 727, and the first did not scale with para 7(5). Both are retired.)
 * @param {Array<{name,yH,xH,yS,xS}>} points
 * @param {'A'|'B'|'C'} cls
 * @returns {{ rows, summary }}
 *   rows[i].dirDiffSec    = raw swing (Survey - Hist) in seconds
 *   rows[i].swingResidSec = swing after removing the common swing of the beacons kept
 *   summary.networkSwingDeg/Sec = that common swing (signed, as a change of direction)
 */
export function edgeCompliance(points, cls, opts = {}) {
  // Judged as SI 727 judges it: Second Schedule para 7(5) on the difference in each line's distance, nothing else.
  // SI 727 sets no limit on directions (surveyors judge their consistency), so each line's directions, its swing
  // and its swing less the common swing are listed for the surveyor and the examiner, and never reject a line.
  const { sideways: _ignored, ...judgeOpts } = opts
  const r = compareCoordinates67(points, cls, judgeOpts)
  // The common swing: the rigid fit (shift and rotation, no scale) of the beacons kept, so one set aside cannot
  // pull it. The fit turns (y, x) through swingSec; a south-oriented direction changes by minus that.
  const setAsideNames = new Set(r.setAside)
  const kept = points.filter((p) => !setAsideNames.has(p.name))
  const fit = kept.length >= 2 ? compareCoordinates67(kept, cls, judgeOpts) : null
  const networkSwingSec = r.lines.length && fit ? -fit.swingSec : null
  const networkSwingDeg = networkSwingSec == null ? null : networkSwingSec / 3600
  const by = new Map(points.map((p) => [p.name, p]))
  const rows = []
  let distPass = 0
  const scales = []
  for (const l of r.lines) {
    const pa = by.get(l.from), pb = by.get(l.to)
    if (!(l.fH > 0) || !(l.fS > 0)) continue   // skip degenerate/zero-length lines
    const brgH = bearingSouth(pb.yH - pa.yH, pb.xH - pa.xH)
    const brgS = bearingSouth(pb.yS - pa.yS, pb.xS - pa.xS)
    const swingDeg = wrapDeg(brgS - brgH)
    if (l.distOk) { distPass++; scales.push(l.fS / l.fH) }
    rows.push({ from: l.from, to: l.to, dH: l.fH, dS: l.fS, dDiff: l.diff, dAllow: l.limit,
                distOk: l.distOk, brgH, brgS,
                dirDiffSec: swingDeg * 3600, swingResidSec: wrapDeg(swingDeg - (networkSwingDeg ?? 0)) * 3600,
                pass: l.distOk })
  }
  const mean = arr => (arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : null)
  return {
    rows,
    summary: {
      totalLines: rows.length, distPass,
      meanScale: mean(scales),
      // The factor the survey's distances were put on the original's basis by (1: compared as they are).
      surveyScale: r.surveyScale,
      networkSwingDeg, networkSwingSec,
    },
  }
}

/**
 * SI 727 s.67(5) comparison of co-ordinates, judged only by what the regulations state: every line between
 * two compared beacons against Second Schedule para 7(5), a beacon set aside when lines to it fail while lines
 * among the others pass, and the common shift and swing reported for information (no co-ordinate limit: the
 * regulations set none). The rule itself is app-shared/coordinateComparison67.js; this keeps the per-beacon
 * shape the schedule, sketch and reports read (dY, dX, rawDist, rawBrg, finalStatus, rejSource).
 *
 * It replaced a co-ordinate limit of 2.45 x (para 7(5) at the median beacon spacing / 5) with a 1.25 x median
 * reject rule (0.079 m on Brackenhurst): neither figure is in SI 727, and a shifted network failed it while its
 * beacons agreed with each other.
 * @param {Array<{name,yH,xH,yS,xS}>} points
 * @param {'B'|'C'} cls
 * @param {{sideways?: boolean}} [opts]  the edge check also holds each line to para 7(5)'s tolerance across it
 */
export function coordinateComparison(points, cls, opts = {}) {
  const r = compareCoordinates67(points, cls, opts)
  const by = new Map(r.beacons.map((b) => [b.name, b]))
  // UNRESOLVED: the comparison could not decide this beacon -- every beacon when the para 7(5) failures run
  // through the network, or the two ends of a lone failing line. It is neither accepted nor rejected.
  const undecided = new Set(r.networkWide ? r.beacons.map((b) => b.name) : r.unresolved.flatMap((l) => [l.from, l.to]))
  const pts = points.map((p) => {
    const b = by.get(p.name)
    const dY = p.yS - p.yH
    const dX = p.xS - p.xH
    return {
      ...p, dY, dX, rawDist: Math.sqrt(dY * dY + dX * dX), rawBrg: bearingSouth(dY, dX),
      resY: b?.resY ?? 0, resX: b?.resX ?? 0, residual: b?.residual ?? 0,
      failedLines: b?.failedLines ?? 0, linesChecked: b?.linesChecked ?? 0,
      finalStatus: b?.setAside ? 'REJECT' : undecided.has(p.name) ? 'UNRESOLVED' : 'ACCEPT',
      rejSource: b?.setAside ? 'coords' : null, rejIter: null,
    }
  })
  return { pts, surveyClass: cls, comparison67: r, verdict: { rejected: r.setAside, unresolved: r.unresolved } }
}
