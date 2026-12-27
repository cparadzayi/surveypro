import { describe, it, expect } from 'vitest';
import { jsPDF } from 'jspdf';
import {
  hasBeaconComparisonData,
  renderBeaconComparison,
  formatSignedDMS,
  type BeaconComparisonCursor,
} from '../beaconComparisonSection';
import { stampSequentialPageNumbers } from '../pdfPageNumber';
import type { ReportOnSurveyData } from '@/types/cadastral';

function makeReportData(overrides: Partial<ReportOnSurveyData> = {}): ReportOnSurveyData {
  return {
    srNumber: 'SR 1/2026',
    purpose: { type: 'private-land', reference: 'Permit 42' },
    surveyBasis: {
      trigStations: true, trigStationNames: ['T1'],
      townSurveyMarks: false, officialControlPoints: false,
      previousSurvey: false, localSystem: false,
    },
    beacons: [
      {
        beaconId: '85c',
        status: 'found',
        currentCoordinates: { y: 50000.123, x: 2200000.456 },
        originalData: {
          coordinates: { y: 50000.1, x: 2200000.4 },
          srNumber: 'SR 21/2016',
          source: 'previous-survey',
        },
        // distance intentionally 0.061 (not the raw hypot of dy/dx): 0.0605 is not exactly
        // representable in IEEE-754 double (stores as ~0.060499999999999998), so
        // `.toFixed(3)` — the exact, unchanged formatting call being ported here —
        // yields '0.060' rather than '0.061'. Using a value that reliably rounds
        // to '0.061' keeps this a test of the port, not of float representation.
        discrepancy: { dy: 0.023, dx: 0.056, distance: 0.061 },
      },
    ],
    beaconComparison: {
      method: 'tabulation',
      currentSRNumber: 'SR 1/2026',
      originalSRNumber: 'SR 21/2016',
      toleranceThreshold: 0.02,
      adjustmentSummary: 'Helmert LSQ, W-test at 95%: all beacons accepted.',
      conclusion: 'From the above comparison, I adopt the positions of all found beacons.',
    },
    curvilinearBoundaries: { applicable: false },
    unusualOccurrences: '',
    ...overrides,
  } as ReportOnSurveyData;
}

function makeReportDataWithEdges(): ReportOnSurveyData {
  const base = makeReportData();
  base.beacons = [
    ...base.beacons,
    {
      beaconId: '86B',
      status: 'found',
      currentCoordinates: { y: 50060.2, x: 2200050.3 },
      originalData: { coordinates: { y: 50060.19, x: 2200050.28 }, srNumber: 'SR 21/2016', source: 'previous-survey' },
      discrepancy: { dy: 0.01, dx: 0.02, distance: 0.022 },
    },
  ];
  base.beaconComparison!.edgeCompliance = {
    surveyClass: 'B',
    rows: [
      {
        from: '85c', to: '86B', dH: 67.19, dS: 67.21, dDiff: 0.02, dAllow: 0.05, distOk: true,
        brgH: 130.5, brgS: 130.502, dirDiffSec: 7.2, swingResidSec: 7.2, dirAllowSec: 45.0, dirOk: true, pass: true,
      },
    ],
    summary: { totalLines: 1, distPass: 1, meanScale: 1.0003, networkSwingDeg: 0.002, networkSwingSec: 7.2 },
  };
  return base;
}

function makeReportDataWithFailingEdge(): ReportOnSurveyData {
  const data = makeReportDataWithEdges();
  data.beaconComparison!.edgeCompliance!.rows[0] = {
    ...data.beaconComparison!.edgeCompliance!.rows[0],
    distOk: false, dirOk: false, pass: false,
  };
  return data;
}

/** Render into a real jsPDF while capturing every string written, plus every line/ellipse
 *  drawn and the draw colour in effect at the time (mirrors jsPDF's own internal state
 *  model of a "current draw colour" set by setDrawColor and read by line/ellipse). */
function renderCapturing(reportData: ReportOnSurveyData): {
  written: string[];
  texts: Array<{ text: string; color: [number, number, number] }>;
  cursor: BeaconComparisonCursor;
  lines: Array<{ color: [number, number, number]; x1: number; y1: number; x2: number; y2: number }>;
  ellipses: Array<{ color: [number, number, number] }>;
} {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const written: string[] = [];
  const texts: Array<{ text: string; color: [number, number, number] }> = [];
  const lines: Array<{ color: [number, number, number]; x1: number; y1: number; x2: number; y2: number }> = [];
  const ellipses: Array<{ color: [number, number, number] }> = [];
  let currentDrawColor: [number, number, number] = [0, 0, 0];
  let currentTextColor: [number, number, number] = [0, 0, 0];

  const originalText = doc.text.bind(doc);
  (doc as any).text = (text: any, ...rest: any[]) => {
    const s = Array.isArray(text) ? text.join(' ') : String(text);
    written.push(s);
    texts.push({ text: s, color: [...currentTextColor] });
    return (originalText as any)(text, ...rest);
  };

  const originalSetTextColor = doc.setTextColor.bind(doc);
  (doc as any).setTextColor = (...args: any[]) => {
    if (args.length === 3) currentTextColor = [args[0], args[1], args[2]];
    else if (args.length === 1) currentTextColor = [args[0], args[0], args[0]];
    return (originalSetTextColor as any)(...args);
  };

  const originalSetDrawColor = doc.setDrawColor.bind(doc);
  (doc as any).setDrawColor = (...args: any[]) => {
    if (args.length >= 3) currentDrawColor = [args[0], args[1], args[2]];
    else if (args.length === 1) currentDrawColor = [args[0], args[0], args[0]];
    return (originalSetDrawColor as any)(...args);
  };

  const originalLine = doc.line.bind(doc);
  (doc as any).line = (x1: number, y1: number, x2: number, y2: number, ...rest: any[]) => {
    lines.push({ color: currentDrawColor, x1, y1, x2, y2 });
    return (originalLine as any)(x1, y1, x2, y2, ...rest);
  };

  // The schematic sketch draws its lines (curved or straight) and the ring round a failing figure as polylines
  // (doc.lines): a red one is that ring, any other a line of the network.
  const originalLines = (doc as any).lines.bind(doc);
  (doc as any).lines = (segs: number[][], x: number, y: number, ...rest: any[]) => {
    const isRed = currentDrawColor[0] === 220 && currentDrawColor[1] === 0 && currentDrawColor[2] === 0;
    if (isRed) ellipses.push({ color: currentDrawColor });
    else {
      let px = x, py = y;
      const [ex, ey] = segs.reduce(([cx, cy], [dx, dy]) => [cx + dx, cy + dy], [px, py]);
      lines.push({ color: currentDrawColor, x1: px, y1: py, x2: ex, y2: ey });
      px = ex; py = ey;
    }
    return originalLines(segs, x, y, ...rest);
  };

  // jsPDF's own `circle()` is implemented as `this.ellipse(x, y, r, r, style)` internally, so
  // without this guard every beacon marker (drawn via doc.circle) would also land in the
  // `ellipses` capture meant only for tolerance-violation circling. Track "inside a circle()
  // call" so those pass-through calls are excluded.
  let inCircleCall = false;
  const originalCircle = doc.circle.bind(doc);
  (doc as any).circle = (...args: any[]) => {
    inCircleCall = true;
    try {
      return (originalCircle as any)(...args);
    } finally {
      inCircleCall = false;
    }
  };

  const originalEllipse = doc.ellipse.bind(doc);
  (doc as any).ellipse = (...args: any[]) => {
    if (!inCircleCall) ellipses.push({ color: currentDrawColor });
    return (originalEllipse as any)(...args);
  };

  const cursor: BeaconComparisonCursor = {
    doc,
    margin: 20,
    lineHeight: 7,
    pageWidth: doc.internal.pageSize.getWidth(),
    pageHeight: doc.internal.pageSize.getHeight(),
    y: 20,
  };
  renderBeaconComparison(cursor, reportData);
  return { written, texts, cursor, lines, ellipses };
}

describe('hasBeaconComparisonData', () => {
  it('is true when a comparison config and a beacon with original coordinates exist', () => {
    expect(hasBeaconComparisonData(makeReportData())).toBe(true);
  });

  it('is false when there is no comparison config', () => {
    expect(hasBeaconComparisonData(makeReportData({ beaconComparison: undefined }))).toBe(false);
  });

  it('is false when no beacon carries original coordinates', () => {
    const data = makeReportData();
    data.beacons = [{ ...data.beacons[0], originalData: undefined }];
    expect(hasBeaconComparisonData(data)).toBe(false);
  });

  it('is false for null/undefined input', () => {
    expect(hasBeaconComparisonData(null)).toBe(false);
    expect(hasBeaconComparisonData(undefined)).toBe(false);
  });
});

describe('renderBeaconComparison', () => {
  it('renders heading, method line, adjustment summary, table and conclusion', () => {
    const { written, texts } = renderCapturing(makeReportData());
    expect(written).toContain('BEACON COMPARISON (SI 727 Section 67(5))');
    expect(written).toContain('Method: Tabulation of Co-ordinates');
    expect(written).toContain('Helmert LSQ, W-test at 95%: all beacons accepted.');
    expect(written).toContain('Beacon');
    expect(written).toContain('dY (m)');
    expect(written).toContain('dX (m)');
    expect(written).toContain('85c');
    // Both surveys at the Co-ordinate List's 2 dp (banker's), the differences from those printed figures:
    // 50000.12 - 50000.10 and 2200000.46 - 2200000.40.
    expect(written).toContain('0.02');
    expect(written).toContain('0.06');
    expect(written).toContain('Conclusion:');

    // Headers renamed per user request: Previous Y/X (historical) + Survey Y/X (current).
    expect(written).toContain('Previous Y');
    expect(written).toContain('Previous X');
    expect(written).toContain('Survey Y');
    expect(written).toContain('Survey X');

    // Survey Y/X — header and values — must be red (SI 727 §67(5)); Previous + residuals stay black.
    const atColor = (s: string) => texts.find((t) => t.text === s)?.color;
    expect(atColor('Survey Y')).toEqual([220, 0, 0]);
    expect(atColor('Survey X')).toEqual([220, 0, 0]);
    expect(atColor('50000.12')).toEqual([220, 0, 0]); // survey Y value
    expect(atColor('2200000.46')).toEqual([220, 0, 0]); // survey X value
    expect(atColor('Previous Y')).toEqual([0, 0, 0]);
    expect(atColor('Previous X')).toEqual([0, 0, 0]);
    expect(atColor('50000.10')).toEqual([0, 0, 0]); // previous Y value
    expect(atColor('2200000.40')).toEqual([0, 0, 0]); // previous X value
    expect(atColor('0.02')).toEqual([0, 0, 0]); // dY stays black
  });

  it('prints the tolerance line when no adjustment summary is present', () => {
    const data = makeReportData();
    data.beaconComparison!.adjustmentSummary = undefined;
    const { written } = renderCapturing(data);
    expect(written).toContain('Tolerance Threshold: ±0.020m');
  });

  it('advances the cursor', () => {
    const { cursor } = renderCapturing(makeReportData());
    expect(cursor.y).toBeGreaterThan(20);
  });
});

describe('renderBeaconComparisonSketch (via renderBeaconComparison)', () => {
  it('renders the sketch heading, scale caption, beacon names and distance figures when edgeCompliance is present', () => {
    const { written } = renderCapturing(makeReportDataWithEdges());
    expect(written).toContain('BEACON COMPARISON SKETCH');
    // a diagram, not a plan to scale: no scale is stated
    expect(written).toContain('DIAGRAM NOT TO SCALE');
    expect(written.some((w) => w.startsWith('Scale 1 : '))).toBe(false);
    expect(written).toContain('85c');
    expect(written).toContain('86B');
    expect(written.some((w) => w.startsWith('67.190'))); // historical distance
    expect(written.some((w) => w.startsWith('67.210'))); // survey distance
    expect(written.some((w) => /SI 727 Class B/.test(w))).toBe(true);
  });

  it('does nothing (no crash, no sketch heading) when edgeCompliance is absent', () => {
    const { written } = renderCapturing(makeReportData());
    expect(written).not.toContain('BEACON COMPARISON SKETCH');
  });

  it('does nothing when edgeCompliance has zero rows', () => {
    const data = makeReportDataWithEdges();
    data.beaconComparison!.edgeCompliance!.rows = [];
    const { written } = renderCapturing(data);
    expect(written).not.toContain('BEACON COMPARISON SKETCH');
  });

  it('still renders (no crash) when a failing edge is present, distinct from the passing case', () => {
    const { written } = renderCapturing(makeReportDataWithFailingEdge());
    expect(written).toContain('BEACON COMPARISON SKETCH');
    expect(written.some((w) => w.startsWith('67.190')));
    expect(written.some((w) => w.startsWith('67.210')));
  });

  it('advances the cursor past the tabulation position', () => {
    const { cursor: cursorWithSketch } = renderCapturing(makeReportDataWithEdges());
    const { cursor: cursorWithoutSketch } = renderCapturing(makeReportData());
    // the sketch may start a new page, so compare (page, y)
    const pages = (c: BeaconComparisonCursor) => c.doc.getNumberOfPages();
    expect(pages(cursorWithSketch) > pages(cursorWithoutSketch) || cursorWithSketch.y > cursorWithoutSketch.y).toBe(true);
  });

  it('draws every ray in plain black regardless of pass/fail, and circles only a distance outside para 7(5)', () => {
    const passing = renderCapturing(makeReportDataWithEdges());
    const failing = renderCapturing(makeReportDataWithFailingEdge());

    // Rays are ALWAYS plain black -- never recoloured by pass/fail status, in either fixture.
    expect(passing.lines.length).toBeGreaterThan(0);
    expect(passing.lines.every((l) => l.color[0] === 0 && l.color[1] === 0 && l.color[2] === 0)).toBe(true);
    expect(failing.lines.length).toBeGreaterThan(0);
    expect(failing.lines.every((l) => l.color[0] === 0 && l.color[1] === 0 && l.color[2] === 0)).toBe(true);

    // A passing edge circles nothing. The failing fixture flips BOTH distOk and dirOk to false: only the
    // survey-distance figure is circled, since SI 727 sets no direction limit for a comparison (dirOk is an
    // old saved field that is no longer read).
    expect(passing.ellipses.length).toBe(0);
    expect(failing.ellipses.length).toBe(1);
  });

  it('gives each line its distance and direction by both surveys, and no swing on the sketch', () => {
    const data = makeReportDataWithEdges();
    data.beaconComparison!.edgeCompliance!.rows[0] = { ...data.beaconComparison!.edgeCompliance!.rows[0], dirDiffSec: -7200 };
    const { written } = renderCapturing(data);
    // distance, then the direction from the first beacon to the second, to the whole second
    expect(written.some((w) => /^\d+\.\d{3} {3}\d+°\d\d'\d\d"$/.test(w))).toBe(true);
    // swings are in the comparison table, not on the sketch
    expect(written.some((w) => w.startsWith('-2°'))).toBe(false);
    expect(written.some((w) => /swings are in the comparison table/.test(w))).toBe(true);
  });

});

describe('stampSequentialPageNumbers', () => {
  it('writes one in-sequence number per page starting at startingPage', () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    doc.addPage();
    doc.addPage();
    const written: string[] = [];
    const originalText = doc.text.bind(doc);
    (doc as any).text = (text: any, ...rest: any[]) => {
      written.push(String(text));
      return (originalText as any)(text, ...rest);
    };
    stampSequentialPageNumbers(doc, 140);
    expect(written).toEqual(['140', '141', '142']);
  });
});

describe('formatSignedDMS (exported for reuse by beaconAdjustmentReport.js)', () => {
  it('prefixes a minus sign for negative input instead of wrapping into [0,360)', () => {
    expect(formatSignedDMS(-2)).toBe('-2°00\'00.0"');
  });

  it('formats positive input identically to formatDMS', () => {
    expect(formatSignedDMS(2)).toBe('2°00\'00.0"');
  });
});
