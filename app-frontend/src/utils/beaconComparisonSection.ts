/**
 * Beacon Comparison (SI 727 Section 67(5)) — shared renderer.
 *
 * Single source of truth for the s.67(5) comparison block: it is rendered both
 * inline by the structured Report on Survey and standalone by the Beacon
 * Comparison Report that is collated into Comprehensive_Latest.pdf.
 */

import type { jsPDF } from 'jspdf';
import { roundComparisonRow, formatComparisonCoordinate, listCoordinate } from './comparisonPrecision';
import type { ReportOnSurveyData } from '../types/cadastral';
import { srReference } from './srNumber';
import { layoutComparisonSchematic } from './beaconComparisonSchematic';
import { formatDMS } from './surveyMath.js';
import { edgeCompliance } from './si727.js';
import {
  compareCoordinates67, comparisonConclusion, PARA_7_5_K, mostProbablePositions, type ComparisonResult67,
  type MostProbableResult67,
} from '../../../app-shared/coordinateComparison67';

/** Layout state threaded through the renderer; `y` is mutated as content is emitted. */
export interface BeaconComparisonCursor {
  doc: jsPDF;
  margin: number;
  lineHeight: number;
  pageWidth: number;
  pageHeight: number;
  y: number;
}

const METHOD_LABELS: Record<string, string> = {
  tabulation: 'Tabulation of Co-ordinates',
  sketch: 'Comparison Sketch',
  both: 'Both Tabulation and Sketch',
};

/**
 * True when there is enough data to render a meaningful comparison:
 * a comparison config plus at least one beacon carrying original coordinates.
 */
export function hasBeaconComparisonData(
  reportData?: ReportOnSurveyData | null
): boolean {
  if (!reportData?.beaconComparison) return false;
  return (reportData.beacons || []).some((b) => !!b.originalData?.coordinates);
}

function checkPageBreak(cursor: BeaconComparisonCursor, requiredSpace: number): void {
  if (cursor.y + requiredSpace > cursor.pageHeight - cursor.margin) {
    cursor.doc.addPage();
    cursor.y = cursor.margin;
  }
}

function horizontalLine(cursor: BeaconComparisonCursor): void {
  cursor.doc.line(cursor.margin, cursor.y, cursor.pageWidth - cursor.margin, cursor.y);
}

/**
 * Is this saved comparison decided by Second Schedule para 7(5) on the lines between the beacons: a comparison
 * of co-ordinates, or the edge check (which decides the same way since its made-up direction limit and
 * severity cut were retired, so an edge comparison saved under them prints the para 7(5) verdict)? Not a
 * Helmert/W-test. Older saves carry only their summary ("SI 727 §67(5) co-ordinate comparison — class B, ...").
 */
export function isCoordinateComparison(comparison?: { checkMethod?: string; adjustmentSummary?: string } | null): boolean {
  if (!comparison) return false;
  if (comparison.checkMethod) return comparison.checkMethod === 'coords' || comparison.checkMethod === 'edges';
  return /67\(5\)\s*(co-ordinate comparison|comparison of co-ordinates)/i.test(comparison.adjustmentSummary ?? '');
}

/**
 * How the saved comparison's verdict is worked out again: by para 7(5) on the distances between the beacons,
 * for the comparison of co-ordinates and the edge check alike (SI 727 sets no limit on directions; the edge check
 * lists them for the surveyor's judgement). An edge check saved while it also held each line across its length
 * (Nov-Dec 2026) is judged again the SI 727 way. `edges` says the record prints the edge table.
 */
export function comparisonOptions(
  comparison?: { checkMethod?: string; reduction?: { gridToGround?: number } } | null,
): { sideways: false; edges: boolean; surveyScale?: number } {
  const k = Number(comparison?.reduction?.gridToGround);
  // A comparison made against ground distances is judged again with the same reduction it was saved with.
  return { sideways: false, edges: comparison?.checkMethod === 'edges', ...(Number.isFinite(k) && k > 0 ? { surveyScale: k } : {}) };
}

/** The survey class the comparison was judged in: saved, else read from the summary, else B. */
export function comparisonClass(comparison?: { surveyClass?: string; adjustmentSummary?: string } | null): 'A' | 'B' | 'C' {
  const c = (comparison?.surveyClass ?? /class\s+([ABC])\b/.exec(comparison?.adjustmentSummary ?? '')?.[1] ?? 'B').toUpperCase();
  return c === 'A' || c === 'C' ? c : 'B';
}

/**
 * The comparison of co-ordinates in steps a junior examiner can follow, every figure checkable against SI 727:
 * section 67(5) asks for the schedule (black and red) and sets no co-ordinate limit; Second Schedule para 7(5)
 * limits the difference in the distance between two beacons. Plain text apart from the square-root sign written
 * out: the built-in PDF font cannot print a Greek delta or a radical, and jsPDF then letter-spaces the line.
 */
export function coordsComparisonExplanation(
  cls: 'A' | 'B' | 'C' = 'B',
  opts: { sideways?: boolean; edges?: boolean; surveyScale?: number } = {},
): { heading: string; steps: string[] } {
  const k = PARA_7_5_K[cls].toFixed(2).replace('.', ',');
  const steps = [
      "Schedule: each beacon's co-ordinates from the original data (black) are set beside those from this survey (red), as section 67(5) requires. dY and dX are the differences.",
      'Section 67(5) sets no limit on dY and dX. A survey may sit shifted or swung against the original data while its beacons agree with each other, so a beacon is not judged by its own dY and dX.',
      `What the regulations do limit is the distance between two beacons. For every pair of found beacons, the distance from the original co-ordinates and the distance from this survey's co-ordinates are worked out; by para 7(5) their difference must not exceed ${k} x square root of (0,075f + 0,000 15f squared) metres, f being the distance in metres. A shift or a swing leaves every distance unchanged.`,
      'A beacon has moved when lines to it fail para 7(5) while the lines among the other beacons pass. Such a beacon is set aside; every other found beacon is adopted. Where a single line fails on its own, it does not show which end moved, and that is stated for the surveyor to decide.',
      "For information only, the survey's common shift and swing against the original data are given, and each beacon's difference once they are removed. No limit is applied to these figures.",
  ];
  // The original data on ground distances: this survey's Lo grid distances were reduced to ground first.
  if (opts.surveyScale && opts.surveyScale !== 1) {
    const ppm = ((opts.surveyScale - 1) * 1e6).toFixed(1).replace('.', ',');
    steps.splice(3, 0, `The original data are on ground distances (a local system) and this survey's co-ordinates are on the Lo grid, so each distance from this survey was first reduced to ground at the site, multiplied by ${opts.surveyScale.toFixed(8).replace('.', ',')} (${ppm} ppm: the height of the site over the point scale factor at the survey's distance from the central meridian). The factor is computed, not fitted to the beacons.`);
  }
  // Edge compliance: the lines' directions are listed beside their distances, for judgement (no limit).
  if (opts.edges) {
    steps.splice(3, 0, "Edge compliance: each line's direction from the original data and from this survey, the swing between them and that swing less the common swing of the beacons kept (a rigid fit of them, no scale) are listed beside its distances. SI 727 sets no limit on directions; their consistency is for the surveyor's and the examiner's judgement, and no beacon is set aside by a direction.");
  }
  return {
    heading: opts.edges
      ? `How the found beacons were checked, by edge compliance (SI 727 section 67(5) and Second Schedule para 7(5), class ${cls} survey):`
      : `How the found beacons were checked (SI 727 section 67(5) and Second Schedule para 7(5), class ${cls} survey):`,
    steps,
  };
}

/** The check the surveyor chose, as the section names it under "Method". */
export function comparisonCheckLabel(comparison?: { checkMethod?: string; adjustmentSummary?: string } | null): string {
  if (!isCoordinateComparison(comparison)) return '';
  return comparisonOptions(comparison).edges
    ? 'Edge compliance: every line between the found beacons, distances (para 7(5)) and directions'
    : 'Comparison of co-ordinates: the distances between the found beacons (para 7(5))';
}

/**
 * The annexure that sets out the method of a comparison of co-ordinates, for the end of the Complete Survey
 * Record: a page of its own, headed with the annexure's name, then the same steps the section would print inline.
 * Null when the saved comparison is not a comparison of co-ordinates (another method keeps its own summary).
 */
export async function comparisonMethodAnnexurePDF(
  reportData: ReportOnSurveyData | null | undefined,
  annexure = 'Annexure A',
): Promise<Blob | null> {
  const comparison = reportData?.beaconComparison;
  if (!comparison || !hasBeaconComparisonData(reportData) || !isCoordinateComparison(comparison)) return null;
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const cursor: BeaconComparisonCursor = {
    doc, margin: 20, lineHeight: 6.5,
    pageWidth: doc.internal.pageSize.getWidth(), pageHeight: doc.internal.pageSize.getHeight(), y: 25,
  };
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(`${annexure.toUpperCase()}: METHOD OF THE BEACON COMPARISON`, cursor.margin, cursor.y);
  cursor.y += 10;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  renderExplanation(cursor, coordsComparisonExplanation(comparisonClass(comparison), comparisonOptions(comparison)));
  return new Blob([doc.output('arraybuffer')], { type: 'application/pdf' });
}

/** Numbered steps with a hanging indent, wrapped to the page. */
function renderExplanation(cursor: BeaconComparisonCursor, e: { heading: string; steps: string[] }): void {
  const left = cursor.margin + 5;
  const width = cursor.pageWidth - cursor.margin * 2 - 10;
  const headingLines = cursor.doc.splitTextToSize(e.heading, width);
  headingLines.forEach((line: string) => {
    checkPageBreak(cursor, 10);
    cursor.doc.text(line, left, cursor.y);
    cursor.y += cursor.lineHeight;
  });
  e.steps.forEach((step, i) => {
    const lines = cursor.doc.splitTextToSize(step, width - 7);
    checkPageBreak(cursor, 10);
    cursor.doc.text(`${i + 1}.`, left + 1, cursor.y);
    lines.forEach((line: string) => {
      checkPageBreak(cursor, 10);
      cursor.doc.text(line, left + 7, cursor.y);
      cursor.y += cursor.lineHeight;
    });
  });
}

/** Render the comparison block, advancing `cursor.y`. */
export function renderBeaconComparison(
  cursor: BeaconComparisonCursor,
  reportData: ReportOnSurveyData,
  /**
   * In the Complete Survey Record the method of a comparison of co-ordinates is set out once, in an annexure at
   * the end (comparisonMethodAnnexurePDF); the section then says where, e.g. "Annexure A". A document printed on
   * its own (no annexure) keeps the steps inline.
   */
  opts: { methodInAnnexure?: string } = {},
): void {
  const comparison = reportData.beaconComparison;
  if (!comparison) return;

  checkPageBreak(cursor, 60);

  cursor.doc.setFontSize(11);
  cursor.doc.setFont('helvetica', 'bold');
  cursor.doc.text('BEACON COMPARISON (SI 727 Section 67(5))', cursor.margin, cursor.y);
  cursor.y += cursor.lineHeight + 2;

  cursor.doc.setFont('helvetica', 'normal');
  cursor.doc.setFontSize(10);

  cursor.doc.text(
    `Method: ${METHOD_LABELS[comparison.method] || comparison.method}`,
    cursor.margin + 5,
    cursor.y
  );
  cursor.y += cursor.lineHeight;

  // The check chosen (edge compliance or comparison of co-ordinates): "Method" above is only the layout.
  const check = comparisonCheckLabel(comparison);
  if (check) {
    cursor.doc.splitTextToSize(`Check: ${check}`, cursor.pageWidth - cursor.margin * 2 - 10).forEach((line: string) => {
      cursor.doc.text(line, cursor.margin + 5, cursor.y);
      cursor.y += cursor.lineHeight;
    });
  }

  if (comparison.currentSRNumber) {
    cursor.doc.text(`Current Survey: ${srReference(String(comparison.currentSRNumber))}`, cursor.margin + 5, cursor.y);
    cursor.y += cursor.lineHeight;
  }

  if (comparison.originalSRNumber) {
    cursor.doc.text(`Original Survey: ${srReference(String(comparison.originalSRNumber))}`, cursor.margin + 5, cursor.y);
    cursor.y += cursor.lineHeight;
  }

  // A comparison of co-ordinates is explained in plain steps and judged here, from the printed co-ordinates, by
  // para 7(5) on the lines between the beacons: the saved summary and conclusion of an older save carried a
  // co-ordinate limit (0.079 m) and a 1.25 x median rule that are not in SI 727. Any other method keeps its
  // summary (Helmert LSQ + W-test, edge compliance), or the legacy tolerance line.
  const coords = isCoordinateComparison(comparison) ? comparisonClass(comparison) : null;
  const judged = coords ? compareCoordinates67(comparisonPoints(reportData), coords, comparisonOptions(comparison)) : null;
  if (coords && opts.methodInAnnexure) {
    const ref = `How the found beacons were checked${comparisonOptions(comparison).edges ? ', by edge compliance' : ''} (SI 727 section 67(5) and Second Schedule para 7(5), class ${coords} survey): see ${opts.methodInAnnexure} at the end of this record.`;
    cursor.doc.splitTextToSize(ref, cursor.pageWidth - cursor.margin * 2 - 10).forEach((line: string) => {
      cursor.doc.text(line, cursor.margin + 5, cursor.y);
      cursor.y += cursor.lineHeight;
    });
  } else if (coords) {
    renderExplanation(cursor, coordsComparisonExplanation(coords, comparisonOptions(comparison)));
  } else {
    const adjustmentLine =
      comparison.adjustmentSummary ||
      `Tolerance Threshold: ±${(comparison.toleranceThreshold ?? 0).toFixed(3)}m`;
    const adjustmentLines = cursor.doc.splitTextToSize(
      adjustmentLine,
      cursor.pageWidth - cursor.margin * 2 - 10
    );
    adjustmentLines.forEach((line: string) => {
      cursor.doc.text(line, cursor.margin + 5, cursor.y);
      cursor.y += cursor.lineHeight;
    });
  }
  cursor.y += 3;

  if (comparison.method === 'tabulation' || comparison.method === 'both') {
    renderBeaconComparisonTable(cursor, reportData, judged);
  }

  // Edge compliance prints the lines as the Beacon Comparison screen's Edge compliance tab lists them: with each
  // line's directions and swing as well as its distances (the same figures, from the printed co-ordinates).
  if (judged) renderLineCheck(cursor, judged,
    comparisonOptions(comparison).edges ? edgeCompliance(comparisonPoints(reportData), coords!, comparisonOptions(comparison)).rows as EdgeRow[] : undefined);

  renderBeaconComparisonSketch(cursor, reportData);

  const conclusion = judged ? comparisonConclusion(judged) : comparison.conclusion;
  if (conclusion) {
    cursor.y += 5;
    cursor.doc.setFont('helvetica', 'bold');
    cursor.doc.text('Conclusion:', cursor.margin + 5, cursor.y);
    cursor.y += cursor.lineHeight;

    cursor.doc.setFont('helvetica', 'normal');
    const lines = cursor.doc.splitTextToSize(
      conclusion,
      cursor.pageWidth - cursor.margin * 2 - 10
    );
    lines.forEach((line: string) => {
      checkPageBreak(cursor, 10);
      cursor.doc.text(line, cursor.margin + 10, cursor.y);
      cursor.y += cursor.lineHeight;
    });
  }

  cursor.y += 5;
}

/**
 * The compared beacons as original (H) and survey (S) co-ordinates, as the schedule prints them: at the
 * Co-ordinate List's 2 dp (banker's), whatever precision a comparison was saved with (an older save carries this
 * survey's field-book 3 dp figures), so the verdict is judged from the printed figures.
 */
export function comparisonPoints(reportData: ReportOnSurveyData): { name: string; yH: number; xH: number; yS: number; xS: number }[] {
  return (reportData.beacons || []).flatMap((b) => {
    const o = b.originalData?.coordinates, c = b.currentCoordinates;
    if (!o || !c || ![o.y, o.x, c.y, c.x].every((v) => Number.isFinite(v))) return [];
    return [roundComparisonRow({ name: b.beaconId, yH: o.y, xH: o.x, yS: c.y, xS: c.x })];
  });
}

const signed3 = (v: number) => `${v >= 0 ? '+' : '-'}${Math.abs(v).toFixed(3)}`;

/**
 * Second Schedule para 7(5) on every line between the compared beacons: the distance from the original
 * co-ordinates, the distance from this survey's, their difference, the limit and the result. Preceded by the
 * survey's common shift and swing (information only).
 */
/** One line of the edge compliance table (si727.js edgeCompliance rows). */
interface EdgeRow {
  from: string; to: string; dH: number; dS: number; dDiff: number; dAllow: number; distOk: boolean;
  brgH: number; brgS: number; dirDiffSec: number; swingResidSec: number;
}

function renderLineCheck(cursor: BeaconComparisonCursor, r: ComparisonResult67, edges?: EdgeRow[]): void {
  if (!r.lines.length) return;
  const left = cursor.margin + 5;
  const width = cursor.pageWidth - cursor.margin * 2 - 10;
  checkPageBreak(cursor, 40);
  cursor.doc.setFont('helvetica', 'normal');
  cursor.doc.setFontSize(9);
  // When the original co-ordinates are in another system (a local one, say), the "shift" and "swing" describe
  // that system, not the survey: they are not reported as the survey's.
  const info = r.otherSystem
    ? `For information: the original co-ordinates are in a different co-ordinate system from this survey's (they lie about ${(Math.hypot(r.shift.dY, r.shift.dX) / 1000).toFixed(1)} km away, turned ${(Math.abs(r.swingSec) / 3600).toFixed(1)} degrees). `
      + 'Distances do not depend on the system, which is why the beacons are compared by their distances below. The Residual column above is each beacon\'s difference after the two are fitted together, for information only.'
    : `For information: this survey sits ${signed3(r.shift.dY)} m in Y and ${signed3(r.shift.dX)} m in X `
      + `from the original data, with a swing of ${Math.abs(r.swingSec).toFixed(1)} seconds. `
      + 'The Residual column above is each beacon\'s difference once that shift and swing are removed. No limit applies to either.';
  cursor.doc.splitTextToSize(info, width).forEach((line: string) => {
    cursor.doc.text(line, left, cursor.y);
    cursor.y += 5;
  });
  cursor.y += 3;

  cursor.doc.setFont('helvetica', 'bold');
  cursor.doc.setFontSize(10);
  cursor.doc.text(edges?.length
    ? `Edge compliance, Second Schedule para 7(5), class ${r.surveyClass}: every line, its distances and directions`
    : r.sideways
    ? `Second Schedule para 7(5), class ${r.surveyClass}: the lines between the found beacons, along and across`
    : `Second Schedule para 7(5), class ${r.surveyClass}: distances between the found beacons`, left, cursor.y);
  cursor.y += 6;

  if (edges?.length) {
    renderEdgeTable(cursor, r, edges, left);
  } else {
  // With the sideways test a Sideways column (the movement across the line after the common swing of the
  // beacons kept) goes in before the limit, which both are held to.
  const cols = (r.sideways ? [0, 26, 50, 74, 98, 120, 142] : [0, 30, 58, 86, 112, 136, 156]).map((d) => left + d);
  const heads = r.sideways
    ? ['Line', 'Original (m)', 'This survey (m)', 'Difference (m)', 'Sideways (m)', 'Limit (m)', 'Result']
    : ['Line', 'Original (m)', 'This survey (m)', 'Difference (m)', 'Limit (m)', 'Result'];
  const head = () => {
    cursor.doc.setFont('helvetica', 'bold');
    cursor.doc.setFontSize(8.5);
    heads.forEach((h, i) => cursor.doc.text(h, cols[i], cursor.y));
    cursor.y += 2;
    horizontalLine(cursor);
    cursor.y += 4.5;
    cursor.doc.setFont('helvetica', 'normal');
    cursor.doc.setFontSize(8);
  };
  head();
  for (const l of r.lines) {
    if (cursor.y + 6 > cursor.pageHeight - cursor.margin) {
      cursor.doc.addPage();
      cursor.y = cursor.margin;
      head();
    }
    const result = !l.judged ? 'Not judged' : l.pass ? 'Within' : 'Outside';
    (r.sideways
      ? [`${l.from} - ${l.to}`, l.fH.toFixed(3), l.fS.toFixed(3), signed3(l.diff), signed3(l.side ?? 0), l.limit.toFixed(3), result]
      : [`${l.from} - ${l.to}`, l.fH.toFixed(3), l.fS.toFixed(3), signed3(l.diff), l.limit.toFixed(3), result])
      .forEach((c, i) => cursor.doc.text(c, cols[i], cursor.y));
    cursor.y += 4.5;
  }
  }
  cursor.y += 2;
  cursor.doc.setFontSize(9);
  const tally = `${r.lines.length - r.linesFailing} of ${r.lines.length} lines within the limit; `
    + (r.networkWide
      ? 'the failing lines run through the network, so no single beacon can be set aside.'
      : r.setAside.length ? `set aside: ${r.setAside.join(', ')}.` : 'no beacon set aside.')
    + ' The limit is worked out with f the shorter of the two distances.'
    + (edges?.length
      ? ' Directions are south-oriented, from the printed co-ordinates; Swing (seconds) is the survey direction less the original, and Less common is that swing once the common swing of the beacons kept is taken out. SI 727 sets no limit on directions: they are for the surveyor\'s and the examiner\'s judgement, and no beacon is set aside by a direction.'
      : r.sideways
      ? (edges?.length ? ' Directions are south-oriented, from the printed co-ordinates; Swing (seconds) is the survey direction less the original, and Less common is that swing once the common swing of the beacons kept is taken out (for information: no limit is applied to a direction).' : '') + ` Sideways is how far one end moved across the line relative to the other once the common swing of the beacons kept (${Math.abs(r.keptSwingSec ?? 0).toFixed(1)} seconds) is taken out; it is held to the same limit. SI 727 states para 7(5) along the line only: applying it across the line is this record's extension, because a beacon's error has no preferred direction.`
      : '');
  cursor.doc.splitTextToSize(tally, width).forEach((line: string) => {
    cursor.doc.text(line, left, cursor.y);
    cursor.y += 5;
  });
  cursor.y += 2;
}

/**
 * The edge compliance table: every line's distances and its directions, as on the Beacon Comparison screen's Edge
 * compliance tab. Swing = survey direction - original direction; "Swing - common" is that after the common swing of
 * the beacons kept, for judgement (SI 727 sets no limit on directions). Along: the line within the para 7(5) limit.
 */
function renderEdgeTable(cursor: BeaconComparisonCursor, r: ComparisonResult67, edges: EdgeRow[], left: number): void {
  const widths = [21, 16, 16, 15, 13, 13, 21, 21, 13, 14];
  const cols: number[] = [];
  widths.reduce((x, w) => { cols.push(left + x); return x + w; }, 0);
  const heads = [['Line', ''], ['Original', '(m)'], ['Survey', '(m)'], ['Diff.', '(m)'], ['Limit', '(m)'], ['Along', ''],
    ['Original', 'direction'], ['Survey', 'direction'], ['Swing', '(sec)'], ['Less', 'common']];
  const head = () => {
    cursor.doc.setFont('helvetica', 'bold');
    cursor.doc.setFontSize(7);
    heads.forEach(([a, b], i) => { cursor.doc.text(a, cols[i], cursor.y); if (b) cursor.doc.text(b, cols[i], cursor.y + 3); });
    cursor.y += 5;
    horizontalLine(cursor);
    cursor.y += 4;
    cursor.doc.setFont('helvetica', 'normal');
    cursor.doc.setFontSize(7);
  };
  head();
  const ok = (v: boolean) => (v ? 'Within' : 'Outside');
  const signed = (v: number, dp: number) => `${v >= 0 ? '+' : ''}${v.toFixed(dp)}`;
  for (const e of edges) {
    if (cursor.y + 6 > cursor.pageHeight - cursor.margin) {
      cursor.doc.addPage();
      cursor.y = cursor.margin;
      head();
    }
    [`${e.from} - ${e.to}`, e.dH.toFixed(3), e.dS.toFixed(3), signed(e.dDiff, 3), e.dAllow.toFixed(3), ok(e.distOk),
      formatDMS(e.brgH), formatDMS(e.brgS), signed(e.dirDiffSec, 1), signed(e.swingResidSec, 1)]
      .forEach((c, i) => cursor.doc.text(c, cols[i], cursor.y));
    cursor.y += 4.2;
  }
  void r;
}

function renderBeaconComparisonTable(
  cursor: BeaconComparisonCursor,
  reportData: ReportOnSurveyData,
  judged: ComparisonResult67 | null = null,
): void {
  const beaconsWithOriginal = (reportData.beacons || []).filter(
    (b) => b.originalData && b.originalData.coordinates
  );
  if (beaconsWithOriginal.length === 0) return;

  checkPageBreak(cursor, 80);

  cursor.doc.setFont('helvetica', 'bold');
  cursor.doc.setFontSize(9);

  // Uniform column grid: a beacon column plus six numeric columns. Layout is
  // derived from the page so the table survives width changes without manual
  // per-column tuning.
  const startX = cursor.margin + 5;
  const endX = cursor.pageWidth - cursor.margin - 5;
  const beaconCol = 20;
  // A comparison of co-ordinates adds the Residual column (difference after the common shift and swing).
  const residualOf = new Map((judged?.beacons ?? []).map((b) => [b.name, b.residual]));
  const numericCols = judged ? 7 : 6;
  const numericW = (endX - startX - beaconCol) / numericCols;
  const colX = [
    startX,
    ...Array.from({ length: numericCols }, (_, i) => startX + beaconCol + i * numericW),
  ];
  const rowHeight = 6;

  // Survey (Y/X) columns are rendered red per SI 727 §67(5) — headers included.
  cursor.doc.setTextColor(...BLACK);
  cursor.doc.text('Beacon', colX[0], cursor.y);
  cursor.doc.text('Previous Y', colX[1], cursor.y);
  cursor.doc.text('Previous X', colX[2], cursor.y);
  cursor.doc.setTextColor(...RED);
  cursor.doc.text('Survey Y', colX[3], cursor.y);
  cursor.doc.text('Survey X', colX[4], cursor.y);
  cursor.doc.setTextColor(...BLACK);
  cursor.doc.text('dY (m)', colX[5], cursor.y);
  cursor.doc.text('dX (m)', colX[6], cursor.y);
  if (judged) cursor.doc.text('Residual (m)', colX[7], cursor.y);

  cursor.y += rowHeight - 2;
  horizontalLine(cursor);
  // Room under the rule for the first row's lettering: a baseline 2 mm below it put the tops of the figures
  // through the line.
  cursor.y += 5;

  cursor.doc.setFont('helvetica', 'normal');
  cursor.doc.setFontSize(7.5);

  beaconsWithOriginal.forEach((beacon) => {
    checkPageBreak(cursor, 15);

    // Both surveys' co-ordinates at the Co-ordinate List's 2 dp (banker's), and the differences between those
    // printed figures, so the schedule can be checked by hand from itself.
    const o = beacon.originalData?.coordinates, c = beacon.currentCoordinates;
    const prevY = formatComparisonCoordinate(o?.y);
    const prevX = formatComparisonCoordinate(o?.x);
    const survY = formatComparisonCoordinate(c?.y);
    const survX = formatComparisonCoordinate(c?.x);
    const diff = (a?: number, b?: number) =>
      Number.isFinite(a) && Number.isFinite(b) ? listCoordinate(listCoordinate(a as number) - listCoordinate(b as number)).toFixed(2) : '-';
    const dY = diff(c?.y, o?.y);
    const dX = diff(c?.x, o?.x);

    cursor.doc.setTextColor(...BLACK);
    cursor.doc.text(beacon.beaconId, colX[0], cursor.y);
    cursor.doc.text(prevY, colX[1], cursor.y);
    cursor.doc.text(prevX, colX[2], cursor.y);
    cursor.doc.setTextColor(...RED);
    cursor.doc.text(survY, colX[3], cursor.y);
    cursor.doc.text(survX, colX[4], cursor.y);
    cursor.doc.setTextColor(...BLACK);
    cursor.doc.text(dY, colX[5], cursor.y);
    cursor.doc.text(dX, colX[6], cursor.y);
    const residual = residualOf.get(beacon.beaconId);
    if (judged) cursor.doc.text(residual != null ? residual.toFixed(3) : '-', colX[7], cursor.y);

    cursor.y += rowHeight;
  });

  cursor.y += 3;
}

const SKETCH_HEIGHT_MM = 170;
const RED: [number, number, number] = [220, 0, 0];
const BLACK: [number, number, number] = [0, 0, 0];

/** Signed DMS: formatDMS() wraps into [0,360), which loses the sign of a swing value
 *  (already wrapped to (-180,180] by si727.js's edgeCompliance) -- prefix the sign
 *  ourselves and format the magnitude. */
export function formatSignedDMS(deg: number): string {
  const sign = deg < 0 ? '-' : '';
  return `${sign}${formatDMS(Math.abs(deg))}`;
}

function renderBeaconComparisonSketch(
  cursor: BeaconComparisonCursor,
  reportData: ReportOnSurveyData,
): void {
  const comparison = reportData.beaconComparison;
  const ec = comparison?.edgeCompliance;
  if (!ec || ec.rows.length === 0) return;

  // The diagram is arranged from the beacons' HISTORICAL positions; the figures carry the comparison.
  const byName = new Map<string, { y: number; x: number }>();
  for (const b of reportData.beacons || []) {
    if (b.originalData?.coordinates) byName.set(b.beaconId, b.originalData.coordinates);
  }
  const names = new Set<string>();
  for (const row of ec.rows) { names.add(row.from); names.add(row.to); }
  const points = Array.from(names)
    .map((name) => ({ name, pt: byName.get(name) }))
    .filter((p): p is { name: string; pt: { y: number; x: number } } => !!p.pt)
    .map((p) => ({ name: p.name, y: p.pt.y, x: p.pt.x }));
  if (points.length < 2) return;
  const drawn = new Set(points.map((p) => p.name));
  const rows = ec.rows.filter((r) => drawn.has(r.from) && drawn.has(r.to));

  checkPageBreak(cursor, SKETCH_HEIGHT_MM + 20);

  cursor.doc.setFont('helvetica', 'bold');
  cursor.doc.setFontSize(10);
  cursor.doc.setTextColor(...BLACK);
  cursor.doc.text('BEACON COMPARISON SKETCH', cursor.margin, cursor.y);
  cursor.y += cursor.lineHeight;
  cursor.doc.setFontSize(8);
  cursor.doc.text('DIAGRAM NOT TO SCALE', cursor.margin, cursor.y);
  cursor.doc.setFont('helvetica', 'normal');

  // North point, top-right of the sketch band: the diagram keeps north up, though not its scale.
  const naX = cursor.pageWidth - cursor.margin - 8;
  const naYTop = cursor.y - 3;
  const naYBottom = naYTop + 10;
  cursor.doc.setDrawColor(...BLACK);
  cursor.doc.setLineWidth(0.2);
  cursor.doc.line(naX, naYBottom, naX, naYTop);
  cursor.doc.line(naX - 1.5, naYTop + 3, naX, naYTop);
  cursor.doc.line(naX + 1.5, naYTop + 3, naX, naYTop);
  cursor.doc.setFontSize(6);
  cursor.doc.text('N', naX + 2, naYTop + 1);

  cursor.y += cursor.lineHeight;
  const box = { x: cursor.margin, y: cursor.y, width: cursor.pageWidth - cursor.margin * 2, height: SKETCH_HEIGHT_MM - 20 };
  const FIG_PT = 6.5, NAME_PT = 7;
  const measureAt = (pt: number) => (t: string) => {
    cursor.doc.setFontSize(pt);
    return cursor.doc.getTextWidth(t);
  };
  const layout = layoutComparisonSchematic(
    points,
    rows.map((r) => ({ from: r.from, to: r.to, above: r.dS.toFixed(3), below: r.dH.toFixed(3) })),
    box,
    { measure: measureAt(FIG_PT), measureName: measureAt(NAME_PT), capMm: FIG_PT * 0.3528 * 0.72, nameCapMm: NAME_PT * 0.3528 * 0.72 },
  );
  const okOf = new Map(rows.map((r) => [`${r.from}|${r.to}`, r.distOk !== false]));
  const drawPolyline = (pl: { mmX: number; mmY: number }[]) => {
    if (pl.length < 2) return;
    cursor.doc.lines(pl.slice(1).map((p, k) => [p.mmX - pl[k].mmX, p.mmY - pl[k].mmY]), pl[0].mmX, pl[0].mmY);
  };

  // Lines: black; a line outside para 7(5) dashed and heavier (red stays "this survey").
  cursor.doc.setDrawColor(...BLACK);
  for (const e of layout.edges) {
    const ok = okOf.get(`${e.from}|${e.to}`) ?? true;
    cursor.doc.setLineWidth(ok ? 0.2 : 0.35);
    if (!ok) (cursor.doc as any).setLineDashPattern?.([1.2, 0.8], 0);
    drawPolyline(e.polyline);
    if (!ok) (cursor.doc as any).setLineDashPattern?.([], 0);
  }

  // Beacons over the line ends, then their names.
  cursor.doc.setLineWidth(0.2);
  cursor.doc.setFillColor(255, 255, 255);
  for (const [, p] of layout.beacons) cursor.doc.circle(p.mmX, p.mmY, 1.3, 'FD');
  cursor.doc.setFontSize(NAME_PT);
  cursor.doc.setTextColor(...BLACK);
  const nameCap = NAME_PT * 0.3528 * 0.72;
  for (const nm of layout.names) {
    cursor.doc.text(nm.name, nm.at.mmX - measureAt(NAME_PT)(nm.name) / 2, nm.at.mmY + nameCap / 2);
  }

  // Figures along each line, upright: this survey's distance (red) above it, the original survey's (black) below.
  const cap = FIG_PT * 0.3528 * 0.72, gap = 0.8;
  cursor.doc.setFontSize(FIG_PT);
  for (const e of layout.edges) {
    const L = e.label;
    const ok = okOf.get(`${e.from}|${e.to}`) ?? true;
    const row = rows.find((r) => r.from === e.from && r.to === e.to)!;
    const above = row.dS.toFixed(3), below = row.dH.toFixed(3);
    const start = (w: number, off: number) => ({ x: L.at.mmX - L.u.mmX * (w / 2) + L.n.mmX * off, y: L.at.mmY - L.u.mmY * (w / 2) + L.n.mmY * off });
    const pa = start(L.aboveWidth, gap);
    cursor.doc.setTextColor(...RED);
    cursor.doc.text(above, pa.x, pa.y, { angle: L.angleDeg });
    const pb = start(L.belowWidth, -(gap + cap));
    cursor.doc.setTextColor(...BLACK);
    cursor.doc.text(below, pb.x, pb.y, { angle: L.angleDeg });
    if (!ok) {
      // a red ellipse round this survey's figure, turned with the line
      const c = { x: L.at.mmX + L.n.mmX * (gap + cap / 2), y: L.at.mmY + L.n.mmY * (gap + cap / 2) };
      const ra = L.aboveWidth / 2 + 1, rb = cap / 2 + 0.9;
      const pts = Array.from({ length: 25 }, (_, k) => {
        const t = (k / 24) * 2 * Math.PI;
        return { mmX: c.x + L.u.mmX * ra * Math.cos(t) + L.n.mmX * rb * Math.sin(t), mmY: c.y + L.u.mmY * ra * Math.cos(t) + L.n.mmY * rb * Math.sin(t) };
      });
      cursor.doc.setDrawColor(...RED);
      cursor.doc.setLineWidth(0.15);
      drawPolyline(pts);
      cursor.doc.setDrawColor(...BLACK);
    }
  }

  cursor.y = box.y + box.height + 6;
  cursor.doc.setTextColor(...BLACK);
  cursor.doc.setFontSize(8);
  const legend = [
    'Red, above the line: distance by this survey (m). Black, below the line: distance by the original survey (m).',
    `Circled, and the line dashed: difference outside Second Schedule para 7(5), Class ${ec.surveyClass}.`,
    'Lines are curved only to keep the figures clear; every distance is the straight horizontal distance.',
    'Swings are listed in the comparison table, for judgement (SI 727 sets no limit on directions).',
  ];
  for (const line of legend) { cursor.doc.text(line, cursor.margin, cursor.y); cursor.y += cursor.lineHeight - 1; }
  cursor.y += 1;

  // Counted from the rows, so a comparison saved when directions were also judged prints the para 7(5) count.
  const within = ec.rows.filter((r) => r.distOk).length;
  cursor.doc.text(
    `SI 727 Class ${ec.surveyClass} · ${within} of ${ec.rows.length} lines within Second Schedule para 7(5)`,
    cursor.margin, cursor.y,
  );
  cursor.y += cursor.lineHeight + 3;
}

/**
 * The most probable position of each beacon the record's Beacon Comparison sets aside (for the Calculations),
 * judged as the section judges it: null when the comparison is not a comparison of co-ordinates, sets nothing
 * aside, or cannot single a beacon out.
 */
export function setAsideMostProbable(reportData: ReportOnSurveyData | null | undefined): MostProbableResult67 | null {
  const comparison = reportData?.beaconComparison;
  if (!reportData || !comparison || !isCoordinateComparison(comparison)) return null;
  const points = comparisonPoints(reportData);
  const judged = compareCoordinates67(points, comparisonClass(comparison), comparisonOptions(comparison));
  if (!judged.setAside.length) return null;
  return mostProbablePositions(points, judged.setAside);
}
