/**
 * Narrative Report on Survey PDF Generator
 *
 * Laid out as the surveyor's Report on Survey template (Report_ReportOnSurvey.docx, Dec 2026):
 *
 *                              Report on Survey
 *                                                          S.R. No: 236/2026
 *   Survey of          : Stands 1343-1345, 1694 SEBANGA PARK TOWNSHIP OF SEBANGA PARK
 *                        OF SEBANGA POORT: Selukwe District
 *   Land Surveyor      : Charles Paradzayi
 *   Assisted by        : R.T. Mapamula      (the field book cover's assistant; no line when none)
 *   Date of Survey     : September 2026
 *   Purpose            : ...
 *   Survey based on    : Lo 29°, through Trigonometrical beacons 332/S (Aberfoyle), ... and Official
 *                        Control Point 6091/V, using TRIMBLE GNSS RTK equipment.
 *   Found beacons      : Beacons 102B, ..., were found in good order. After comparison of coordinates
 *                        between S.R. 10367, 70/94 and this survey all the found beacons/stations were accepted. ...
 *   Placed beacons     : ...
 *   Unusual Circumstances : ...
 *
 *   ________________________
 *   Charles Paradzayi
 *   Land Surveyor
 *
 * Labels and colons bold, values regular and justified, the district closing the "Survey of" line (there is no
 * separate District line), the land named in capitals after the stand numbers.
 */

import { jsPDF } from 'jspdf';
import type { ReportOnSurveyData } from '../types/cadastral';
import { stampSequentialPageNumbers } from './pdfPageNumber';
import { formatSurveyMonthYear } from './surveyDate';
import { buildFoundBeaconsNarrative, srReference, type FieldPoint } from './beaconAcceptanceNarrative';
import { composeReportSurveyOf } from './planDesignation';
import { purposeSentence } from './reportPurpose';
import { describeAlignment, type AlignmentResult } from '../../../app-shared/beaconAlignment';
import { adoptedSurveyBasisText, adoptedBeaconsText, isAdoptedBasis, type AdoptedBasis } from './adoptedBasis';

/** The assistant as the report prints it: the name, or '' (no line) when none was recorded ("", "N/A", "None"). */
export function reportAssistant(assistant?: string | null): string {
  const a = (assistant ?? '').trim();
  return !a || /^(n\/?a|none|nil|-)$/i.test(a) ? '' : a;
}

export interface ReportGenerationOptions {
  surveyorName: string;
  licenseNumber: string;
  firm: string;
  address: string;
  surveyDate: string;
  surveyOf: string;
  district?: string;
  assistant?: string;
  /** Structured "Survey of" parts: compose the header instead of surveyOf. */
  township?: string;
  parentProperty?: string;
  wholePortion?: string;
  standNames?: string[];
  /** Equipment clause for "Survey based on". */
  instrumentDescription?: string;
  instrumentBaseSerial?: string;
  instrumentRoverSerial?: string;
  /** SI 727 para (5): new beacons on the parent boundary and their displacement from it. */
  alignment?: AlignmentResult[];
  /** The Lo system the survey is co-ordinated on (central meridian, e.g. 29): "Survey based on : Lo 29°, through ...". */
  loZone?: number | string | null;
  /** The survey's field data, so the found beacons' sentence names only the kinds found (beacons, stations, RMs). */
  fieldPoints?: FieldPoint[];
  /** What the survey adopted from earlier surveys (calibration, stations, beacons): see utils/adoptedBasis.ts. */
  adopted?: AdoptedBasis;
}

/** "Lo 29°" for a valid Zimbabwe zone (25-33, odd), else '' -- the system is stated only when it is known. */
export function loSystemPhrase(zone: number | string | null | undefined): string {
  const n = Number(String(zone ?? '').replace(/^\s*lo\s*/i, ''));
  return Number.isInteger(n) && n >= 25 && n <= 33 && n % 2 === 1 ? `Lo ${n}°` : '';
}

/** Join a list in the practitioner-report manner: "A, B and C" (no serial comma). */
function naturalList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return String(items[0]);
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** "Stands 1343-1345, 1694 SEBANGA PARK TOWNSHIP OF SEBANGA PARK OF SEBANGA POORT: Selukwe District". */
export function reportSurveyOfLine(options: Pick<ReportGenerationOptions,
  'standNames' | 'township' | 'parentProperty' | 'wholePortion' | 'surveyOf' | 'district'>): string {
  const t = String(options.township || '').trim();
  const p = String(options.parentProperty || '').trim();
  // The land is named in capitals, as the template and the plans name it; the whole line is capitalised below.
  const land = t ? (p ? `${t} of ${p}` : t).replace(/\s+/g, ' ').toUpperCase() : '';
  let line = composeReportSurveyOf({
    standNames: options.standNames,
    township: land,
    parentProperty: '',
    // No "being a portion" clause: the line names the land and closes with its district (surveyor's instruction,
    // Dec 2026: "Stands 1343-1345, 1694 SEBANGA PARK TOWNSHIP OF SEBANGA PARK OF SEBANGA POORT, SELUKWE District").
    wholePortion: '',
    fallbackSurveyOf: options.surveyOf,
  }).replace(/,\s*being\s+.+$/i, '');
  const district = String(options.district || '').trim();
  if (line && district && !line.toLowerCase().includes(district.toLowerCase())) {
    line += `, ${/district$/i.test(district) ? district : `${district} District`}`;
  }
  // The whole designation in capitals, as the plans, the DSG certificate and the field book cover name it
  // (surveyor's instruction, Dec 2026): "STANDS 1343-1345, 1694 ... SEBANGA POORT, SELUKWE DISTRICT".
  return line.toUpperCase();
}

/**
 * How tightly the report is set, all in mm and pt. The report is drawn with the first layout (the template's own
 * measures); if it runs past one page it is drawn again with the next, and the first that fits on a single page
 * (signature included) is kept.
 */
export interface ReportLayout {
  name: string;
  /** Left, right and bottom margin. */
  margin: number;
  /** Baseline of the title. */
  top: number;
  /** Distance between the baselines of a wrapped value's lines. */
  lineHeight: number;
  /** Labels start this far in from the margin (the template's 0,25 cm). */
  labelIndent: number;
  /** The colon's position from the margin. */
  colonX: number;
  /** Where the values start, from the margin; wrapped lines hang here. */
  valueX: number;
  bodyFont: number;
  titleFont: number;
  titleGap: number;
  /** Space between two entries (the template's 6 pt after one and 6 pt before the next). */
  sectionGap: number;
  commentGap: number;
  signatureGap: number;
  signatureFont: number;
}

export const REPORT_LAYOUTS: ReportLayout[] = [
  // The template: A4, 2,25 cm side margins, Arial 11 pt at 1.5 line spacing, 6 pt before and after each entry,
  // colon at 5,25 cm and the value at 5,75 cm.
  { name: 'standard', margin: 22.5, top: 34, lineHeight: 6.8, labelIndent: 2.5, colonX: 52.5, valueX: 57.5, bodyFont: 11, titleFont: 14, titleGap: 9, sectionGap: 4.2, commentGap: 12, signatureGap: 10, signatureFont: 10 },
  { name: 'compact', margin: 20, top: 24, lineHeight: 5.6, labelIndent: 2, colonX: 45, valueX: 50, bodyFont: 10, titleFont: 13, titleGap: 8, sectionGap: 3, commentGap: 8, signatureGap: 8, signatureFont: 10 },
  { name: 'tight', margin: 15, top: 17, lineHeight: 4.7, labelIndent: 1.5, colonX: 39, valueX: 43, bodyFont: 9.5, titleFont: 12, titleGap: 6, sectionGap: 2, commentGap: 6, signatureGap: 6, signatureFont: 9.5 },
];

export class NarrativeReportOnSurveyGenerator {
  private doc: jsPDF;
  private pageWidth: number;
  private pageHeight: number;
  private L: ReportLayout;
  private margin: number;
  private currentY: number;
  private lineHeight: number;

  constructor(layout: ReportLayout = REPORT_LAYOUTS[0]) {
    this.L = layout;
    this.margin = layout.margin;
    this.currentY = layout.top;
    this.lineHeight = layout.lineHeight;
    this.doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4'
    });
    this.pageWidth = this.doc.internal.pageSize.getWidth();
    this.pageHeight = this.doc.internal.pageSize.getHeight();
  }

  /**
   * Generate complete narrative Report on Survey PDF
   */
  async generate(
    reportData: ReportOnSurveyData,
    options: ReportGenerationOptions,
    startingPage?: number
  ): Promise<{ pdf: Blob; pageCount: number }> {
    this.addTitle(reportData);

    this.field('Survey of', reportSurveyOfLine(options) || 'N/A');
    this.field('Land Surveyor', options.surveyorName || 'N/A');
    // The assistant named on the field book's cover ("Assisted by"), so the two documents name the same people.
    const assistant = reportAssistant(options.assistant);
    if (assistant) this.field('Assisted by', assistant);
    // The month and year the work was done, as the field book cover states it ("July 2026").
    this.field('Date of Survey', formatSurveyMonthYear(options.surveyDate) || 'N/A');
    // The statutory subcategory, with the reference cited under its statutory term.
    this.field('Purpose', purposeSentence(
      reportData.purpose.type,
      reportData.purpose.reference,
      reportData.purpose.otherDescription
    ));
    this.field('Survey based on', this.surveyBasisText(reportData, options));
    this.addFoundBeacons(reportData, options.fieldPoints, options.adopted);
    this.field('Placed beacons', this.placedBeaconsText(reportData));
    // New beacons on the parent boundary (SI 727 para (5)); verify:print looks for this entry.
    this.addAlignment(options.alignment);
    this.field('Unusual Circumstances', reportData.unusualOccurrences || 'Survey was straightforward.', this.L.commentGap);

    this.addSignatureSection(options);

    // Collated into Comprehensive_Latest.pdf: continue the document's page
    // sequence. Standalone (no startingPage): leave the report unnumbered.
    if (startingPage !== undefined) {
      stampSequentialPageNumbers(this.doc, startingPage);
    }

    const pageCount = this.doc.getNumberOfPages();
    const pdfBlob = this.doc.output('blob');
    return { pdf: pdfBlob, pageCount };
  }

  /** "Report on Survey" centred, then "S.R. No: ..." in bold at the right margin. */
  private addTitle(reportData: ReportOnSurveyData): void {
    this.doc.setFontSize(this.L.titleFont);
    this.doc.setFont('helvetica', 'bold');
    this.doc.text('Report on Survey', this.pageWidth / 2, this.currentY, { align: 'center' });
    this.currentY += this.L.titleGap;

    this.doc.setFontSize(this.L.bodyFont);
    this.doc.text(srNumberText(reportData.srNumber), this.pageWidth - this.margin, this.currentY, { align: 'right' });
    this.currentY += this.lineHeight + this.L.sectionGap;
  }

  /**
   * One entry: the label and its colon in bold, the value in regular type, justified, its wrapped lines hanging
   * at the value column. Split across a page only where it must, the label kept with at least two lines.
   */
  private field(label: string, value: string, gapAfter: number = this.L.sectionGap): void {
    const doc = this.doc;
    const x = this.margin;
    const vx = x + this.L.valueX;
    const width = this.pageWidth - this.margin - vx;
    const bottom = this.pageHeight - this.margin;
    doc.setFontSize(this.L.bodyFont);
    doc.setFont('helvetica', 'normal');
    const lines: string[] = doc.splitTextToSize(value, width);
    this.checkPageBreak(Math.min(lines.length, 2) * this.lineHeight);

    doc.setFont('helvetica', 'bold');
    doc.text(label, x + this.L.labelIndent, this.currentY);
    doc.text(':', x + this.L.colonX, this.currentY);
    doc.setFont('helvetica', 'normal');

    // jsPDF justifies every line of one call but its last, so each page's share is drawn in one call.
    const lineHeightFactor = this.lineHeight / (this.L.bodyFont * 25.4 / 72);
    let i = 0;
    while (i < lines.length) {
      const room = Math.floor((bottom - this.currentY) / this.lineHeight) + 1;
      if (room < 1) {
        doc.addPage();
        this.currentY = this.L.top;
        continue;
      }
      const chunk = lines.slice(i, i + room);
      doc.text(chunk, vx, this.currentY, { align: chunk.length > 1 ? 'justify' : 'left', maxWidth: width, lineHeightFactor });
      i += chunk.length;
      this.currentY += chunk.length * this.lineHeight;
      if (i < lines.length) {
        doc.addPage();
        this.currentY = this.L.top;
      }
    }
    this.currentY += gapAfter;
  }

  /**
   * "Lo 29°, through Trigonometrical beacons 332/S (Aberfoyle), 333/S (Sebanga), 334/S (Mont Dor) and Official
   * Control Point 6091/V, using TRIMBLE GNSS RTK equipment." The control is one list; the system leads only for a
   * survey tied to official control (a local-system survey is not claimed to be on Lo).
   */
  private surveyBasisText(reportData: ReportOnSurveyData, options: ReportGenerationOptions): string {
    // Based on an earlier survey's calibration or adopted station: worded as the surveyor's sample reports
    // ("Trig Lo 29° by adopting Calibration Parameters and station SCENIC from my previous survey S.R. 236/2026.
    // SCENIC was occupied as a base station in a RTK GPS survey ...").
    const adoptedBasis = adoptedSurveyBasisText(options.adopted, loSystemPhrase(options.loZone), this.buildEquipmentClause(options),
      /gnss|gps|rtk/i.test(String(options.instrumentDescription ?? '')));
    if (adoptedBasis) return adoptedBasis;
    const basis = reportData.surveyBasis;
    const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
    const control: string[] = [];
    if (basis.trigStations && basis.trigStationNames?.length) {
      control.push(`Trigonometrical ${plural(basis.trigStationNames.length, 'beacon', 'beacons')} ${naturalList(basis.trigStationNames)}`);
    }
    if (basis.townSurveyMarks && basis.townSurveyMarkNames?.length) {
      control.push(`Town Survey ${plural(basis.townSurveyMarkNames.length, 'Mark', 'Marks')} ${naturalList(basis.townSurveyMarkNames)}`);
    }
    if (basis.officialControlPoints && basis.controlPointNames?.length) {
      control.push(`Official Control ${plural(basis.controlPointNames.length, 'Point', 'Points')} ${naturalList(basis.controlPointNames)}`);
    }
    if (basis.previousSurvey && basis.previousSurveySRNumber) {
      control.push(`previous survey ${srReference(basis.previousSurveySRNumber)}`);
    }

    const sentences: string[] = [];
    if (control.length) sentences.push(naturalList(control));
    if (basis.localSystem && basis.localSystemDetails) {
      if (basis.localSystemDetails.baseMeasurementComparison) sentences.push(basis.localSystemDetails.baseMeasurementComparison);
      if (basis.localSystemDetails.trueNorthMethod) sentences.push(basis.localSystemDetails.trueNorthMethod);
    }
    const clean = (t: string) => t.trim().replace(/\.+$/, '');
    const parts = sentences.map(clean).filter(Boolean);

    // Equipment closes the last sentence: "..., using Trimble R8 GNSS equipment."
    const equipment = this.buildEquipmentClause(options);
    if (equipment) {
      if (parts.length) parts[parts.length - 1] += `, ${equipment}`;
      else parts.push(equipment);
    }
    if (!parts.length) return 'Not specified.';

    const lo = loSystemPhrase(options.loZone);
    if (lo && control.length) parts[0] = `${lo}, through ${parts[0]}`;
    parts[0] = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
    return parts.map((p) => `${p}.`).join(' ');
  }

  /**
   * "using Trimble R8 GNSS equipment" — the equipment clause appended to the
   * survey-basis narrative, with serials bracketed when supplied. Empty string
   * when no instrument was captured.
   */
  private buildEquipmentClause(options: ReportGenerationOptions): string {
    const desc = String(options.instrumentDescription || '').trim();
    if (!desc) return '';
    const bits: string[] = [];
    if (options.instrumentBaseSerial) bits.push(`base ${options.instrumentBaseSerial}`);
    if (options.instrumentRoverSerial) bits.push(`rover ${options.instrumentRoverSerial}`);
    const serials = bits.length > 0 ? ` (${bits.join(', ')})` : '';
    return `using ${desc}${serials} equipment`;
  }

  /**
   * Found beacons: the composed acceptance narrative, then a note for each beacon whose condition or
   * circumstances the narrative does not already state, and for each one not adopted.
   */
  private addFoundBeacons(reportData: ReportOnSurveyData, fieldPoints?: FieldPoint[], adopted?: AdoptedBasis): void {
    const found = reportData.beacons?.filter(b => b.status === 'found') || [];
    // The beacons adopted from earlier surveys, as the surveyor's sample reports state them: after the found
    // beacons ("... Beacons C1 and D1 were adopted from my previous survey S.R. 50/2024."), or, with none found
    // on a survey based on an earlier one, as its own entry ("Adopted beacons : None.").
    const adoptedText = adoptedBeaconsText(adopted);
    if (found.length === 0) {
      if (isAdoptedBasis(adopted)) this.field('Adopted beacons', adoptedText || 'None.');
      else this.field('Found beacons', 'NIL.');
      return;
    }
    const narrative = buildFoundBeaconsNarrative(reportData, fieldPoints);
    // "in good order" already says it when every one was good.
    const allGood = found.every((b) => b.condition === 'good' || b.condition === 'excellent');
    const notes: string[] = [];
    narrative.acceptedFound.forEach(beacon => {
      const bits: string[] = [];
      if (beacon.condition && !allGood) bits.push(`${beacon.condition} condition`);
      if (beacon.circumstances) bits.push(beacon.circumstances);
      if (bits.length > 0) notes.push(`${beacon.beaconId}: ${bits.join(', ')}.`);
    });
    narrative.rejectedFound.forEach(beacon => {
      const reason = beacon.rejectionReason || 'outside the accepted comparison tolerance';
      notes.push(`${beacon.beaconId}: not adopted (${reason}).`);
    });
    this.field('Found beacons', [narrative.fullText, ...notes, ...(adoptedText ? [adoptedText] : [])].join(' '));
  }

  private placedBeaconsText(reportData: ReportOnSurveyData): string {
    // The composed sentence says the layout plan is approved, which a survey made ahead of approval cannot.
    const own = reportData.placedBeaconsStatement?.trim();
    if (own) return own;
    const replacedBeacons = reportData.beacons?.filter(b => b.status === 'replaced') || [];
    const newBeacons = reportData.beacons?.filter(b => b.status === 'not-found') || [];
    const placed = [...replacedBeacons, ...newBeacons];
    if (placed.length === 0) {
      return 'All new beacons were positioned in accordance with the approved subdivision layout plan.';
    }
    const beacon = placed[0];
    let desc = beacon.replacement?.method || 'Beacons';
    if (beacon.circumstances) desc += ` ${beacon.circumstances}`;
    desc += ' were measured and adopted';
    if (beacon.replacement?.reason) desc += ` (${beacon.replacement.reason})`;
    return `${desc}.`;
  }

  /**
   * Beacons on line: the new beacons placed on the parent property's boundary and SI 727 para (5)'s verdict on
   * each. All on line: one sentence naming them and the largest displacement. A beacon off the true boundary
   * but within proviso (i) is stated on its own.
   */
  /**
   * Beacons on line: only a new beacon that is NOT on line (Section 16(5)'s proviso (i), need not be moved, or
   * proviso (ii), must be corrected). Beacons on line are not stated here (surveyor's instruction, Dec 2026):
   * the Calculations' "Beacons on line" table already lists each with its displacement and limits.
   */
  private addAlignment(rows: AlignmentResult[] | undefined): void {
    const off = (rows ?? []).filter((r) => r.band !== 'on-line');
    if (off.length === 0) return;
    this.field('Beacons on line', off.map(describeAlignment).join(' '));
  }

  /** The signature: a rule 80 mm long, the surveyor's name under it and "Land Surveyor" a size smaller. */
  private addSignatureSection(options: ReportGenerationOptions): void {
    const x = this.margin + this.L.labelIndent;
    this.checkPageBreak(this.L.signatureGap + 5 + this.lineHeight * 2);
    this.currentY += this.L.signatureGap;

    this.doc.setFont('helvetica', 'normal');
    this.doc.setLineWidth(0.25);
    this.doc.line(x, this.currentY, x + 80, this.currentY);
    this.currentY += 5;

    this.doc.setFontSize(this.L.signatureFont);
    this.doc.text(options.surveyorName, x, this.currentY);
    this.currentY += this.L.signatureFont * 0.5;

    // Name and "Land Surveyor" only: the licence number and the date are not part of the report's signature.
    this.doc.setFontSize(this.L.signatureFont - 1);
    this.doc.text(`Land Surveyor`, x, this.currentY);
    this.currentY += this.lineHeight;
  }

  private checkPageBreak(requiredSpace: number): void {
    if (this.currentY + requiredSpace > this.pageHeight - this.margin) {
      this.doc.addPage();
      this.currentY = this.L.top;
    }
  }
}

/**
 * The report's S.R. number line. Before the office issues a number it is left for the examiner to fill in,
 * with the year it will fall in: "S.R. No: .... / 2026".
 */
export function srNumberText(srNumber: string | null | undefined, now: Date = new Date()): string {
  const sr = (srNumber ?? '').trim();
  return `S.R. No: ${sr && !/^n\/?a$/i.test(sr) ? sr : `.... / ${now.getFullYear()}`}`;
}

/**
 * Generate Narrative Report on Survey PDF
 *
 * @param startingPage - When provided, stamps in-sequence page numbers so the
 *   report can be collated at the end of Comprehensive_Latest.pdf.
 */
export async function generateNarrativeReportOnSurveyPDF(
  reportData: ReportOnSurveyData,
  options: ReportGenerationOptions,
  startingPage?: number
): Promise<{ pdf: Blob; pageCount: number; layout: string }> {
  // One page where possible, signature included: each layout in turn until one fits; when none does, the one
  // that takes the fewest pages (the earliest, so the least compacted, on a tie).
  let best: { pdf: Blob; pageCount: number; layout: string } | null = null;
  for (const layout of REPORT_LAYOUTS) {
    const result = await new NarrativeReportOnSurveyGenerator(layout).generate(reportData, options, startingPage);
    if (result.pageCount === 1) return { ...result, layout: layout.name };
    if (!best || result.pageCount < best.pageCount) best = { ...result, layout: layout.name };
  }
  return best!;
}
