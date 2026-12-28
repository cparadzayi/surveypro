import { srReference } from './srNumber';
import jsPDF from 'jspdf'
import { parseBeaconStatus, officialControlKindByName, isLinePoint } from './beaconStatus';
import { useSurveyLookupStore } from '../stores/surveyLookup'
import type { AdjustedCoordinate } from '../types/adjusted-coordinates'
import { toCoordinateListPrecision } from '../types/adjusted-coordinates'
import { fullDesignationPhrase } from './planDesignation'
import { displayTrigName } from '../../../app-shared/trigName'
import { formatAdoptedSurveyDateLines } from './adoptedBeaconsCsv'
import { adoptedStatus } from '../../../app-shared/adoptedStatus'

// Survey point interface (legacy - for backward compatibility)
export interface SurveyPoint {
  pointId: string
  y: number
  x: number
  status: string
  description: string
  surveyDate: string
  observationIndex?: number
}

/**
 * The S.R. number as the list prints it after "S.R. No.": the issued number, or, before the office issues one,
 * a space for the examiner to fill in with the year it will fall in (".... / 2026").
 */
export function srNumberValue(srNumber?: string | null, now: Date = new Date()): string {
  const sr = (srNumber ?? '').trim();
  return sr && !/^n\/?a$/i.test(sr) ? sr : `.... / ${now.getFullYear()}`;
}

/**
 * The survey record an adopted beacon was taken from, as the Co-ordinate List cites it: "S.R. 236/2026", the one
 * abbreviation every record document uses (`srReference`). A number already written with its prefix (SR, S.R.,
 * S.R. No.) is printed the same way.
 */
export function adoptedSrCitation(srNumber?: string | null): string {
  const sr = (srNumber ?? '').trim();
  return sr ? srReference(sr) : '';
}

/**
 * The order of the beacons within a section of the Co-ordinate List: ascending by name, numbers read as numbers
 * ("96C" before "102B", "SD2" before "SD10"), letters ignoring case. Every section is printed in this order
 * (surveyor's instruction, Dec 2026), and the Co-ordinate List screen lists them the same way.
 */
export function compareBeaconNames(a?: string | null, b?: string | null): number {
  return String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' })
    || String(a ?? '').localeCompare(String(b ?? ''));
}

// Surveyor information interface
export interface SurveyorInfo {
  name: string
  licenseNumber: string
  firm: string
  address: string
  surveyDate: string
  /** Completion date, when the field work ran into a later month. */
  surveyDateEnd?: string
  projectTitle: string
  district: string
  centralMeridian?: number // Lo value from project settings
  /** The S.R. number once the office has issued it; until then the list prints ".... / <year>". */
  srNumber?: string
  /** The workflow "SURVEY OF ..." designation. When present (with `standNames`),
   *  the running title and cover render the same designation the general plan
   *  states, instead of `projectTitle`. `projectTitle` stays as the fallback. */
  surveyOf?: string
  /** The actual stand names drawn on this sheet, for the shared range builder.
   *  See fullDesignationPhrase in planDesignation. */
  standNames?: string[]
  /** Legacy free-text instruments column; the field book cover falls back to
   *  this when the structured instrument fields below are all empty. */
  instruments?: string
  /** Field assistant, shown on the field book cover. */
  assistedBy?: string
  instrumentDescription?: string
  instrumentBaseSerial?: string
  instrumentRoverSerial?: string
}

/**
 * The survey designation taken from a SurveyorInfo for any document that
 * states "SURVEY OF ...". The single mapping: the shared full-clause phrase
 * when the workflow surveyOf (and the sheet's stands) are known, else the
 * caller's projectTitle. Every consumer — Coordinate List cover, Field Book
 * cover, narrative report — reads this so they all state the same designation.
 */
export function surveyOfForSurveyor(surveyorInfo: SurveyorInfo): string {
  const full = fullDesignationPhrase(surveyorInfo.surveyOf ?? '', surveyorInfo.standNames ?? [])
  return full || (surveyorInfo.projectTitle || '').toUpperCase()
}

// Grouped points interface
interface GroupedPoints {
  trig: AdjustedCoordinate[]
  adopted: AdjustedCoordinate[]
  working: AdjustedCoordinate[]
  found: AdjustedCoordinate[]
  foundNotAdopted: AdjustedCoordinate[]
  calculated: AdjustedCoordinate[]
  placed: AdjustedCoordinate[]
}

/**
 * The Co-ordinate List heading for each GroupedPoints key, in print order.
 *
 * This is the ONE place that names a section, and `Record<keyof
 * GroupedPoints, string>` makes that a compiler-checked fact: a key added to
 * GroupedPoints without a heading here fails to build, rather than rendering
 * silently short. That is the exact class of bug that already happened once
 * -- CALCULATED POINTS existed in the grouping but not in the hand-written
 * section list, so the page count (built from the grouping itself, below)
 * ran ahead of what actually printed. `sectionsFor` is now the only thing
 * that turns a grouping into rendered sections, so there is nothing left to
 * fall behind.
 *
 * `adopted` is the section that waited for its own input routine. FOUND BEACONS
 * used to be printed under the heading ADOPTED BEACONS, because provenance F
 * was read as "found & adopted" -- so the two words meant the same thing and the
 * heading said something the status column did not. They are now different
 * states: F is simply found, and "adopted" is reserved for a beacon whose
 * coordinates were carried from a previous approved survey, cited by that
 * survey's record number. That routine exists now: the adopted-beacons CSV
 * (SR_num,Point,Y,X,Status,Description,Date) is imported to its own table
 * (project_adopted_beacons), and a point carries `srNumber` when it comes from
 * there. No status code can produce this section -- an ADOPTED BEACONS row
 * citing nothing stays impossible, which is why the grouping keys on
 * `srNumber` rather than on the Status column.
 */
const SECTION_HEADINGS: Record<keyof GroupedPoints, string> = {
  trig: 'TRIG BEACONS / TSMs',
  adopted: 'ADOPTED BEACONS',
  working: 'WORKING STATIONS',
  found: 'FOUND BEACONS',
  foundNotAdopted: 'FOUND, NOT ADOPTED',
  calculated: 'CALCULATED POINTS',
  placed: 'PLACED BEACONS',
};

/**
 * The kind of official control a point of the trig section is, for that section's heading: an official control
 * point (status OCP, or a /V designation such as 6091/V), a Town Survey Mark (TSM5168, or so described), a
 * reference mark (status RM, or described as one), else a trig beacon (170/P, 332/S, status TRIG).
 */
export function controlKindOf(point: { pointId?: string; status?: string; description?: string }): 'TRIG' | 'TSM' | 'OCP' | 'RM' {
  const { kind } = parseBeaconStatus(point.status);
  const byName = officialControlKindByName(point.pointId);
  const name = String(point.pointId ?? '').trim().toUpperCase();
  const desc = String(point.description ?? '').toLowerCase();
  if (kind === 'OCP' || byName === 'OCP') return 'OCP';
  if (kind === 'RM' || /reference mark|\brm\b/.test(desc)) return 'RM';
  if (/^TSM\d+$/.test(name) || desc.includes('town survey mark') || /\btsm\b/.test(desc)) return 'TSM';
  return 'TRIG';
}

/**
 * The trig section's heading, naming only the kinds of control it lists, in a fixed order (surveyor's
 * instruction, Dec 2026): "TRIG BEACONS / O.C.Ps" for SR 236 (332/S, 333/S, 334/S and 6091/V), and in full
 * "TRIG BEACONS / TSMs / O.C.Ps / RMs".
 */
export function controlSectionHeading(points: Array<{ pointId?: string; status?: string; description?: string }>): string {
  const kinds = new Set(points.map(controlKindOf));
  const parts = ([['TRIG', 'TRIG BEACONS'], ['TSM', 'TSMs'], ['OCP', 'O.C.Ps'], ['RM', 'RMs']] as const)
    .filter(([k]) => kinds.has(k)).map(([, label]) => label);
  return parts.length ? parts.join(' / ') : SECTION_HEADINGS.trig;
}

/** The adopted section's heading when it also carries a working station adopted from the earlier survey. */
export const ADOPTED_WITH_STATIONS_HEADING = 'ADOPTED BEACONS/STATIONS';

/**
 * Break `text` at spaces into lines that each fit `maxWidthMm` in the document's current font, so a long description
 * ("12mm iron peg in concrete (Ref F E1)", the Ref telling a reference mark) is shown whole instead of cut off. A
 * single word wider than the column is trimmed to it, and at most `maxLines` lines are returned (the last one
 * trimmed to fit, never silently dropped words mid-line).
 */
export const wrapToWidth = (pdf: jsPDF, text: string, maxWidthMm: number, maxLines = 3): string[] => {
  const value = (text ?? '').trim();
  if (!value) return [''];
  const lines: string[] = [];
  let line = '';
  for (const word of value.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (pdf.getTextWidth(next) <= maxWidthMm) { line = next; continue }
    if (line) lines.push(line)
    line = word
  }
  if (line) lines.push(line)
  const out = lines.slice(0, maxLines)
  if (lines.length > maxLines) out[maxLines - 1] = lines.slice(maxLines - 1).join(' ')
  return out.map((l) => fitToWidth(pdf, l, maxWidthMm))
}

/** Extra drop for each further line of a wrapped description (mm), tighter than a whole row. */
const WRAPPED_LINE_HEIGHT = 4;

/**
 * Trim `text` so it fits within `maxWidthMm` in the document's current font.
 *
 * Column overruns in this document are a function of glyph width, not character
 * count, so the trim is measured rather than guessed: a cap tuned by counting
 * characters at one font size overruns silently at the next, which is exactly
 * how a 30-character description came to run into the F/P column when the table
 * moved from 8pt to 10pt.
 *
 * Returns the whole string untouched when it already fits, so the common case
 * costs one measurement and nothing else.
 */
const fitToWidth = (pdf: jsPDF, text: string, maxWidthMm: number): string => {
  const value = text ?? '';
  if (!value || pdf.getTextWidth(value) <= maxWidthMm) return value;

  let trimmed = value;
  while (trimmed.length > 1 && pdf.getTextWidth(trimmed) > maxWidthMm) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed;
};

/**
 * Column geometry of the CO-ORDINATE LIST table, in mm from the left margin.
 *
 * Defined once because it was not: the same offsets were repeated at nineteen
 * call sites, so the header row and the value row for F/P had drifted 10mm
 * apart and the F. B values had drifted past the right margin entirely.
 *
 * The beacons column is sized for beacon names -- "87DNew" and the like, about
 * 11mm -- not for the word CONSTANTS that shares it. CONSTANTS right-justifies
 * to BEACONS_RIGHT instead and reaches left across the Calcs cell, which is
 * empty on that row. The 19mm this frees goes to the description, which had
 * been truncating "12mm iron peg in concrete" mid-word.
 *
 * USABLE is the page less both margins; nothing may be drawn beyond it.
 */
const COL = {
  fieldBook: 0,
  calcs: 15,
  beacons: 35,
  /** Right edge of the beacons column. 3mm short of `y` so its contents never
   *  butt against the coordinates beside them. */
  beaconsRight: 48,
  /** Centre of the beacons column: names and their header sit here, which reads
   *  as a column rather than as text pushed up against the Y values. */
  beaconsCentre: 41.5,
  y: 51,
  metres: 56,
  x: 81,
  description: 111,
  /** F/P and F. B are right-justified: these are their right edges. */
  fpRight: 166,
  fbRefRight: 180,
} as const;

/** Page width less both margins, in mm. Nothing is drawn past this. */
const USABLE = 180;

/**
 * Whether a row describes a position that was computed rather than observed.
 *
 * Module scope so the grouping and the F/P cell read the SAME predicate: the
 * two used to decide not-applicable separately, and only one of them knew
 * about a point defined rather than surveyed.
 */
function isCalculatedRow(
  point: Pick<AdjustedCoordinate, 'status' | 'description'>,
): boolean {
  const status = (point.status || '').toLowerCase();
  const desc = (point.description || '').toLowerCase();
  return status === 'c' || 
         status === 'calc' || 
         status.includes('calculated') ||
         desc.includes('calculated') ||
         desc.includes('not beaconed');
}

/**
 * A calculated point is headed CALCULATED POINTS in the list and its description reads "Not Beaconed", the
 * same words as the plan's beacon descriptions, whatever longer wording the stored description carries.
 */
export function displayDescription(point: Pick<AdjustedCoordinate, 'status' | 'description'>): string {
  return isCalculatedRow(point) ? 'Not Beaconed' : (point.description || '')
}

/**
 * The F/P and F. B cells for one row.
 *
 * Both answer whether the position was observed in the field, and the F/P
 * legend defines only F and P. A position never visited has neither, so its
 * F/P cell carries the "-" not-applicable marker — but the F. B cell is a
 * cross-reference, and a calculated point DOES have a page to cite: the page
 * of the field book's CALCULATED POINTS block it prints on. Only when the row
 * carries no such page (nothing has paginated the field book for it) does the
 * cell fall back to "-", alongside the Calcs reference staying the one real
 * number a split or figure point can claim.
 *
 * A figure-split point (provenance "-") is such a position: defined by a
 * click, with no mark in the ground. It printed "-" before this function
 * existed, but by accident -- `isCalculatedRow` matches the TEXT of the status
 * and description, which a bare "-" does not, so the other arm ran and
 * `'-'.toUpperCase().substring(0, 1)` echoed the character back, while the
 * F. B cell read "-" only because nothing had filled fieldBookPage in. Deciding
 * it here from the parsed provenance makes the value the spec mandates
 * deliberate, and testable without rendering a PDF.
 */
export function fpAndFieldBookCells(
  point: Pick<AdjustedCoordinate, 'status' | 'description' | 'fieldBookPage'>,
): { fp: string; fb: string } {
  const { provenance, kind } = parseBeaconStatus(point.status);

  if (provenance === '-') return { fp: '-', fb: '-' };

  // Not visited, so no F or P to claim — but the F. B cell cites the page of
  // the field book's CALCULATED POINTS block the point prints on.
  if (isCalculatedRow(point)) return { fp: '-', fb: point.fieldBookPage || '-' };

  // A stated found/placed half is the cell, whichever side of the slash it was written on: "WS/P" had printed
  // "W". A working station with no provenance ("WS") was set out by the survey, as the SG's sample lists ST1AD
  // under Working Stations with P; any other kind alone says nothing of F or P, so the cell is a dash, not its
  // first letter.
  const fb = point.fieldBookPage || '-';
  if (provenance === 'F' || provenance === 'FN') return { fp: 'F', fb };
  if (provenance === 'P') return { fp: 'P', fb };
  if (kind === 'WS' || kind === 'WSU') return { fp: 'P', fb };
  if (kind) return { fp: '-', fb };

  // Unchanged for every observed point: the first character of the status,
  // upper-cased, and the field book page it cross-references.
  return {
    fp: (point.status || '').toUpperCase().substring(0, 1),
    fb: point.fieldBookPage || '-',
  };
}

/**
 * Data rows are drawn at this pitch (10 pt text is 3.5 mm tall). The bottom margin is 12 mm: with the form's
 * masthead and table header unchanged, a page carries about 40 rows where 6 mm rows and a 20 mm margin carried 32.
 * Page numbers come from rendering, so this moves every later page reference consistently.
 */
const COORDINATE_ROW_HEIGHT = 5;

export class CoordinateListGenerator {
  private currentPage = 100; // Starting page for Coordinate List
  private surveyorInfo!: SurveyorInfo; // Store surveyor info for use in page headers
  
  private options = {
    format: 'a4' as const,
    orientation: 'portrait' as const,
    unit: 'mm' as const,
    marginLeft: 15,
    marginRight: 15,
    marginTop: 20,
    marginBottom: 12
  }
  
  /**
   * Generate Coordinate List PDF (pages 100+)
   * 
   * @param adjustedCoordinates - Coordinates from Calculations Part 1
   * @param surveyorInfo - Surveyor and project information
   * @param projectControlPoints - Optional control points from national trig system
   * @param calcPageLookup - Optional lookup for calculation page references (Point ID → Calc Page)
   * @param fieldBookLookup - Optional lookup for field book page references (Point ID → Field Book Page)
   * @param adoptedBeacons - Optional beacons carried from a previous approved
   *   survey (project_adopted_beacons rows: sr_number, point_name, y, x,
   *   status, description, survey_date). They print under ADOPTED BEACONS,
   *   where the Calcs cell cites the S.R. number and the F. B cell the source
   *   survey's date -- they have no pages of this document to cite, never
   *   having been in the field book or the calculations.
   */
  async generateCoordinateListPDF(
    adjustedCoordinates: AdjustedCoordinate[],
    surveyorInfo: SurveyorInfo,
    projectControlPoints?: any[],
    calcPageLookup?: Record<string, number>,
    fieldBookLookup?: Record<string, string>,
    adoptedBeacons?: any[]
  ): Promise<{ pdf: jsPDF, pageCount: number }> {
    const pdf = new jsPDF(this.options);
    const lookupStore = useSurveyLookupStore();
    
    // Store surveyor info for use in page headers
    this.surveyorInfo = surveyorInfo;
    
    // Reset page counter
    this.currentPage = 100;
    
    // Final beacons only: a point with no red line in the Calculations (LP, a point on line) is not listed.
    adjustedCoordinates = adjustedCoordinates.filter(c => !isLinePoint(c.status));

    // Apply calculation page lookup if provided (for cross-references)
    if (calcPageLookup) {
      console.log('[CoordinateList] Applying calculation page lookup:', Object.keys(calcPageLookup).length, 'points');
      console.log('[CoordinateList] Sample calc lookup:', Object.entries(calcPageLookup).slice(0, 10));
      
      adjustedCoordinates = adjustedCoordinates.map(coord => {
        const calcPage = calcPageLookup[coord.pointId];
        if (calcPage) {
          console.log(`[CoordinateList] Point ${coord.pointId}: calcPage from lookup = ${calcPage}`);
        } else {
          console.log(`[CoordinateList] Point ${coord.pointId}: NOT in lookup, using default = ${coord.calculationsPage || 0}`);
        }
        return {
          ...coord,
          calculationsPage: calcPage || coord.calculationsPage || 0
        };
      });
    }
    
    // Apply field book page lookup if provided (for cross-references)
    if (fieldBookLookup) {
      console.log('[CoordinateList] Applying field book lookup:', Object.keys(fieldBookLookup).length, 'points');
      adjustedCoordinates = adjustedCoordinates.map(coord => ({
        ...coord,
        fieldBookPage: fieldBookLookup[coord.pointId] || coord.fieldBookPage || '-'
      }));
    }
    
    // Group points by type
    const groupedPoints = this.groupPointsByType(adjustedCoordinates);
    let listedTwice = 0;
    
    // Prepend project control points to TRIG BEACONS section
    // These are the control points selected during project creation
    if (projectControlPoints && projectControlPoints.length > 0) {
      console.log('[CoordinateList] Processing control points:', projectControlPoints.length);
      console.log('[CoordinateList] First control point structure:', projectControlPoints[0]);
      
      const trigPoints: AdjustedCoordinate[] = projectControlPoints.map((cp, index) => {
        // Log all properties to see what's available
        console.log(`[CoordinateList] Control point ${index}:`, cp);
        console.log(`[CoordinateList] Available keys:`, Object.keys(cp));
        
        // Handle different possible property names for coordinates
        // Parse string values to numbers
        const yRaw = cp.y_gauss || cp.yGauss || cp.y_coordinate || cp.y || cp.Y || cp.northing;
        const xRaw = cp.x_gauss || cp.xGauss || cp.x_coordinate || cp.x || cp.X || cp.easting;
        
        const y = typeof yRaw === 'number' ? yRaw : parseFloat(yRaw) || 0;
        const x = typeof xRaw === 'number' ? xRaw : parseFloat(xRaw) || 0;
        
        console.log(`[CoordinateList] Control point ${cp.monu_num}: Y=${y} (parsed from ${yRaw}), X=${x} (parsed from ${xRaw})`);
        
        return {
          pointId: cp.monu_num || cp.id || `CP${index + 1}`,
          y: y,
          x: x,
          status: String(cp.type ?? '').toUpperCase() === 'OCP' ? 'OCP' : 'TRIG',
          description: displayTrigName(cp.monu_name || cp.name || cp.monu_num || `Control Point ${index + 1}`),
          surveyDate: '',
          // Additional fields for coordinate list display
          fieldBookPage: '', // Control points don't have field book entries
          calculationsPage: 0, // Control points are from national system (no calculations page)
          adjustment: {
            isDuplicate: false,
            observationCount: 1,
            method: 'gps' as const // Control points are GPS-fixed from national system
          }
        };
      });
      
      console.log('[CoordinateList] Converted trig points:', trigPoints.length);
      console.log('[CoordinateList] First converted trig point:', trigPoints[0]);
      
      // Prepend control points to trig beacons (they come first). A selected control point that the field file
      // also lists (Testvale's 689/S and 695/S, observed and imported) is one station: it is listed once, from
      // the registry, not again from the survey's points.
      const key = (id: unknown) => String(id ?? '').trim().toUpperCase();
      const selected = new Set(trigPoints.map(t => key(t.pointId)));
      const before = groupedPoints.trig.length;
      groupedPoints.trig = [...trigPoints, ...groupedPoints.trig.filter(p => !selected.has(key(p.pointId)))];
      listedTwice = before + trigPoints.length - groupedPoints.trig.length;
    }

    // Adopted beacons, converted the same way control points are: never in
    // the field book or the calculations, so fieldBookPage/calculationsPage
    // carry their not-a-page markers and the cross-references they DO have
    // (S.R. number, source survey date) ride on srNumber and surveyDate.
    if (adoptedBeacons && adoptedBeacons.length > 0) {
      console.log('[CoordinateList] Processing adopted beacons:', adoptedBeacons.length);

      const adoptedPoints: AdjustedCoordinate[] = adoptedBeacons.map((ab) => ({
        pointId: ab.point_name,
        y: typeof ab.y === 'number' ? ab.y : parseFloat(ab.y) || 0,
        x: typeof ab.x === 'number' ? ab.x : parseFloat(ab.x) || 0,
        // Found in this survey, whatever the earlier one recorded: P/WS prints F/WS (app-shared/adoptedStatus.js).
        status: adoptedStatus(ab.status),
        description: ab.description || '',
        surveyDate: ab.survey_date || '',
        srNumber: ab.sr_number,
        fieldBookPage: '',
        calculationsPage: 0,
        adjustment: {
          isDuplicate: false,
          observationCount: 1,
          method: 'computed' as const
        }
      }));

      groupedPoints.adopted = [...groupedPoints.adopted, ...adoptedPoints];
    }
    
    // Generate cover page
    const totalPoints = adjustedCoordinates.length
      + (projectControlPoints?.length || 0)
      + (adoptedBeacons?.length || 0)
      - listedTwice;
    this.generateCoverPage(pdf, surveyorInfo, totalPoints);
    
    // Generate continuous list with all sections
    // Sections flow into each other, separated by section headers.
    // CALCULATED POINTS print before FOUND BEACONS; SECTION_HEADINGS above is
    // the order, not this comment.
    const allSections = this.sectionsFor(groupedPoints);
    
    console.log('[CoordinateList] 📋 Sections to render:');
    allSections.forEach((section, index) => {
      console.log(`  ${index + 1}. ${section.name}: ${section.points.length} points`);
    });
    
    this.generateContinuousList(
      pdf,
      allSections,
      lookupStore.fieldBookPageLookup
    );
    
    // A new jsPDF opens with an empty page and the title page adds its own, so page 1 was blank: the list (and
    // the record it went into) carried a blank page before its title page. Drop it: the title page is page 1.
    if (pdf.getNumberOfPages() > 1) pdf.deletePage(1);

    // Use actual PDF page count to avoid off-by-one errors
    // this.currentPage represents the last page number used, not the next page
    const pageCount = this.currentPage - 100 + 1;  // +1 to include the current page
    return { pdf, pageCount };
  }
  
  /**
   * The parcel designation for the cover and page headers: the shared
   * general-plan phrase when the workflow surveyOf (and the sheet's stands) are
   * known, else the caller's projectTitle — so documents without a surveyOf
   * render exactly as before.
   */
  private designationFor(surveyorInfo: SurveyorInfo): string {
    return surveyOfForSurveyor(surveyorInfo)
  }
  
  /**
   * Generate cover page for Coordinate List
   */
  private generateCoverPage(
    pdf: jsPDF,
    surveyorInfo: SurveyorInfo,
    totalPoints: number
  ): void {
    pdf.addPage();
    
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(16);
    pdf.text('CO-ORDINATE LIST', this.options.marginLeft, 50);
    
    let yPosition = 70;
    pdf.setFontSize(12);
    
    pdf.text('SURVEY OF:', this.options.marginLeft, yPosition);
    pdf.setFont('helvetica', 'normal');
    // Wrapped to the page: the designation of a township survey ("STANDS 1343 - 1345, 1694 SEBANGA PARK TOWNSHIP
    // OF SEBANGA PARK OF SEBANGA POORT") is longer than a line and used to run off the edge ("... OF SE").
    const designationLines: string[] = pdf.splitTextToSize(
      this.designationFor(surveyorInfo),
      pdf.internal.pageSize.getWidth() - this.options.marginLeft - 30 - this.options.marginRight,
    );
    pdf.text(designationLines, this.options.marginLeft + 30, yPosition);
    yPosition += 15 + (designationLines.length - 1) * 14;
    
    pdf.setFont('helvetica', 'bold');
    pdf.text('DISTRICT:', this.options.marginLeft, yPosition);
    pdf.setFont('helvetica', 'normal');
    pdf.text(surveyorInfo.district || '', this.options.marginLeft + 30, yPosition);
    yPosition += 15;
    
    // Survey details
    pdf.setFont('helvetica', 'bold');
    pdf.text('S.R. No.:', this.options.marginLeft, yPosition);
    pdf.setFont('helvetica', 'normal');
    pdf.text(srNumberValue(surveyorInfo.srNumber), this.options.marginLeft + 30, yPosition);
    yPosition += 15;
    
    pdf.setFont('helvetica', 'bold');
    pdf.text('Land Surveyor:', this.options.marginLeft, yPosition);
    pdf.setFont('helvetica', 'normal');
    pdf.text(surveyorInfo.name, this.options.marginLeft + 40, yPosition);
    yPosition += 10;
    
    // No licence number: it is stated once, on the DSG certificate where the surveyor certifies the survey.
    yPosition += 5;
    
    pdf.setFont('helvetica', 'bold');
    pdf.text('Survey Date:', this.options.marginLeft, yPosition);
    pdf.setFont('helvetica', 'normal');
    pdf.text(surveyorInfo.surveyDate, this.options.marginLeft + 40, yPosition);
    yPosition += 15;
    
    pdf.setFont('helvetica', 'bold');
    pdf.text('Total Points:', this.options.marginLeft, yPosition);
    pdf.setFont('helvetica', 'normal');
    pdf.text(`${totalPoints}`, this.options.marginLeft + 40, yPosition);
    
    // Footer
    pdf.setFontSize(10);
    pdf.setFont('helvetica', 'italic');
    // Use central meridian from project settings, fallback to 31 if not specified
    const loValue = surveyorInfo.centralMeridian ?? 31;
    const footerText = `Lo ${loValue}° CO-ORDINATES - Metres`;
    const footerWidth = pdf.getTextWidth(footerText);
    const footerX = (pdf.internal.pageSize.getWidth() - footerWidth) / 2;
    pdf.text(footerText, footerX, pdf.internal.pageSize.getHeight() - 20);
  }
  
  /**
   * Group points by type based on description and status
   * Points are assigned to ONE category only, with priority order:
   * 1. TRIG BEACONS (highest priority)
   * 2. ADOPTED BEACONS (carried from a previous approved survey)
   * 3. WORKING STATIONS
   * 4. CALCULATED POINTS ⭐ NEW: Not physically beaconed
   * 5. FOUND BEACONS
   * 6. FOUND, NOT ADOPTED
   * 7. PLACED BEACONS (lowest priority)
   *
   * CALCULATED POINTS is tested before the provenances because a split vertex
   * carries '-' yet is not a found or a placed beacon. ADOPTED BEACONS is
   * keyed on `srNumber`, not on the Status column: the status of an adopted
   * row is kept verbatim from the import file (F for the usual case), so
   * reading it as a section would file the row under FOUND BEACONS and the
   * S.R. citation would be lost. See the note on SECTION_HEADINGS.
   */
  private groupPointsByType(points: AdjustedCoordinate[]): GroupedPoints {
    const grouped: GroupedPoints = {
      trig: [],
      adopted: [],
      working: [],
      found: [],
      foundNotAdopted: [],
      calculated: [],
      placed: []
    };

    points.forEach(point => {
      // The Status column is what the surveyor states deliberately, so it
      // decides the section; the description is only consulted when the status
      // is silent. It used to be the other way round, and a station coded WS
      // was filed by whatever its description happened to mention.
      const { kind, provenance } = parseBeaconStatus(point.status);

      if (kind === 'TRIG' || kind === 'OCP' || this.isTrigBeacon(point)) {
        grouped.trig.push(point);
      } else if (point.srNumber) {
        // An adopted beacon: coordinates carried from the survey record its
        // srNumber names. Its status ("F" in the usual case) says how the mark
        // was recorded in THAT survey and must not re-file it here.
        grouped.adopted.push(point);
      } else if (kind === 'WS' || kind === 'WSU' || this.isWorkingStation(point)) {
        grouped.working.push(point);
      } else if (this.isCalculatedPoint(point)) {
        grouped.calculated.push(point);
      } else if (provenance === 'F') {
        grouped.found.push(point);
      } else if (provenance === 'FN') {
        grouped.foundNotAdopted.push(point);
      } else if (provenance === '-') {
        // A point defined by a figure split, not surveyed -- neither found
        // nor placed. It belongs with the calculated points because that is
        // the section for a position computed rather than observed, which is
        // what this is. Filing it as placed would tell the Surveyor-General a
        // mark exists in the ground that never was.
        grouped.calculated.push(point);
      } else if (this.isFoundBeacon(point)) {
        grouped.found.push(point);
      } else {
        // Everything else is a placed beacon. Nothing falls through: a point
        // that matched no rule used to be dropped, and a beacon missing from a
        // lodged co-ordinate list is the worst outcome on offer.
        grouped.placed.push(point);
      }
    });
    
    console.log('[CoordinateList] 📊 Point grouping:');
    console.log(`  - TRIG: ${grouped.trig.length}`);
    console.log(`  - ADOPTED: ${grouped.adopted.length}`);
    console.log(`  - WORKING: ${grouped.working.length}`);
    console.log(`  - FOUND: ${grouped.found.length}`);
    console.log(`  - FOUND, NOT ADOPTED: ${grouped.foundNotAdopted.length}`);
    console.log(`  - CALCULATED: ${grouped.calculated.length}`);
    console.log(`  - PLACED: ${grouped.placed.length}`);
    
    return grouped;
  }

  /**
   * Turn a grouping into the named, ordered, non-empty sections the
   * Co-ordinate List actually prints -- the single place `generateCoordinateList`
   * and any check of it should read, so a section can no longer exist in the
   * grouping but not in the rendered document (see SECTION_HEADINGS above).
   */
  private sectionsFor(
    grouped: GroupedPoints
  ): Array<{ name: string; points: AdjustedCoordinate[] }> {
    // Points adopted from another survey are not all beacons: SR 237 adopts SR 236's working station SCENIC (P/WS)
    // with its beacons. Then the heading names both, by the same test that files a survey's own working stations.
    const adoptsStation = grouped.adopted.some((p) => {
      const { kind } = parseBeaconStatus(p.status);
      return kind === 'WS' || kind === 'WSU' || this.isWorkingStation(p);
    });
    const heading = (key: keyof GroupedPoints) =>
      key === 'adopted' && adoptsStation ? ADOPTED_WITH_STATIONS_HEADING
        : key === 'trig' ? controlSectionHeading(grouped.trig)
        : SECTION_HEADINGS[key];
    // Every section in ascending order of beacon name (compareBeaconNames), sorted here, where the sections are
    // printed from: the project's control points and the adopted beacons are added to the trig and adopted groups
    // after grouping, so sorting the grouping alone left the TRIG BEACONS / OCP section in selection order
    // (333/S, 6091/V, 332/S, 334/S). Sorted in place, so each section is still the grouping's own list.
    for (const list of Object.values(grouped)) list.sort((p: AdjustedCoordinate, q: AdjustedCoordinate) => compareBeaconNames(p.pointId, q.pointId));
    return (Object.keys(SECTION_HEADINGS) as Array<keyof GroupedPoints>)
      .map(key => ({ name: heading(key), points: grouped[key] }))
      .filter(section => section.points.length > 0);
  }

  /**
   * Check if point is a trig beacon or TSM (Town Survey Mark)
   * TSMs are identified by pointId starting with 'TSM' followed by numbers
   */
  private isTrigBeacon(point: AdjustedCoordinate): boolean {
    const desc = (point.description || '').toLowerCase();
    const status = (point.status || '').toLowerCase();
    const pointId = (point.pointId || '').toUpperCase();
    
    // Check if pointId matches TSM#### pattern (e.g., TSM5025, TSM5026)
    const isTSM = /^TSM\d+$/.test(pointId);
    
    return status === 'trig' ||
           isTSM ||
           // the designation of a trig station (170/P) or an official control point (6091/V)
           officialControlKindByName(pointId) !== undefined ||
           desc.includes('trig') || 
           desc.includes('town survey mark') ||
           desc.includes('tsm');
  }
  
  /**
   * Check if point is a working station
   */
  private isWorkingStation(point: AdjustedCoordinate): boolean {
    const desc = (point.description || '').toLowerCase();
    const status = (point.status || '').toLowerCase();
    // No bare `desc.includes('ws')`: that is true of "brass screws in concrete"
    // and of anything else with those two letters adjacent. An explicit WS/WSU
    // status is handled by the caller; this is only the description fallback.
    return desc.includes('working station') ||
           status.includes('working');
  }
  
  /**
   * Check if point is a found beacon
   */
  private isFoundBeacon(point: AdjustedCoordinate): boolean {
    const status = (point.status || '').toLowerCase();
    return status === 'f' || status.includes('found');
  }
  
  /**
   * Check if point is a calculated point
   * ⭐ NEW: Calculated points are not physically beaconed
   */
  private isCalculatedPoint(point: AdjustedCoordinate): boolean {
    return isCalculatedRow(point);
  }
  
  /**
   * Check if point is a placed beacon
   */
  private isPlacedBeacon(point: AdjustedCoordinate): boolean {
    const status = (point.status || '').toLowerCase();
    const desc = (point.description || '').toLowerCase();
    
    // Default classification: if status is 'new' or empty, treat as placed beacon
    // This ensures all points are included in the coordinate list
    if (status === 'new' || status === '' || status === 'n') {
      return true;
    }
    
    return status === 'p' || 
           status.includes('placed') || 
           status.includes('peg') ||
           desc.includes('iron peg') ||
           desc.includes('iron pipe');
  }
  
  /**
   * Generate continuous list with all sections flowing together
   */
  private generateContinuousList(
    pdf: jsPDF,
    sections: Array<{ name: string; points: AdjustedCoordinate[] }>,
    fieldBookLookup: Record<string, string>
  ): void {
    let isFirstPage = true;
    let currentY = 0;
    let currentSectionIndex = 0;
    let pointIndexInSection = 0;
    let isFirstPageOfDocument = true;

    // Nothing to lay out. The caller filters out empty sections, so an empty coordinate
    // list leaves no sections at all -- and the code below indexes sections[0] directly.
    // The document is still valid: generateCoverPage() has already added the cover page.
    if (sections.length === 0) {
      return;
    }

    // Start first page
    pdf.addPage();
    this.addPageNumber(pdf, this.currentPage);
    this.generatePageHeader(pdf, '', true, this.surveyorInfo);
    currentY = this.generateTableHeader(pdf, sections[0].name, true);
    
    // Add the first section header (TRIG BEACONS / TSMs, etc.)
    currentY = this.addSectionHeader(pdf, sections[0].name, currentY);
    
    while (currentSectionIndex < sections.length) {
      const section = sections[currentSectionIndex];
      const remainingPoints = section.points.slice(pointIndexInSection);
      
      if (remainingPoints.length === 0) {
        // Move to next section
        currentSectionIndex++;
        pointIndexInSection = 0;
        
        if (currentSectionIndex < sections.length) {
          // Add section header with line break
          const nextSection = sections[currentSectionIndex];
          currentY = this.addSectionHeader(pdf, nextSection.name, currentY);
          
          // Check if we need a new page after section header
          if (currentY > pdf.internal.pageSize.getHeight() - this.options.marginBottom - 20) {
            pdf.addPage();
            this.currentPage++;
            this.addPageNumber(pdf, this.currentPage);
            this.generatePageHeader(pdf, '', false, this.surveyorInfo);
            currentY = this.generateTableHeader(pdf, nextSection.name, false);
          }
        }
        continue;
      }
      
      // Render points on current page
      const result = this.renderPointsOnPageContinuous(
        pdf,
        remainingPoints,
        fieldBookLookup,
        currentY
      );
      
      pointIndexInSection += result.renderedCount;
      currentY = result.endY;
      
      // Check if we need a new page
      if (result.needsNewPage && (pointIndexInSection < section.points.length || currentSectionIndex < sections.length - 1)) {
        pdf.addPage();
        this.currentPage++;
        this.addPageNumber(pdf, this.currentPage);
        this.generatePageHeader(pdf, '', false, this.surveyorInfo);
        
        // Determine which section name to show in header
        const headerSection = currentSectionIndex < sections.length ? sections[currentSectionIndex].name : '';
        currentY = this.generateTableHeader(pdf, headerSection, false);
      }
    }
  }
  
  /**
   * Add section header with line break
   */
  private addSectionHeader(pdf: jsPDF, sectionName: string, currentY: number): number {
    const rowHeight = COORDINATE_ROW_HEIGHT;
    const headerHeight = 10;
    
    console.log(`[CoordinateList] 📋 Adding section header: "${sectionName}" at Y=${currentY}`);
    
    // Check if we have space for section header
    if (currentY + headerHeight > pdf.internal.pageSize.getHeight() - this.options.marginBottom) {
      console.log(`[CoordinateList] ⚠️ Not enough space for section header, will trigger new page`);
      return currentY; // Will trigger new page in main loop
    }
    
    // Add blank line
    currentY += rowHeight;
    
    // Add section header
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.text(sectionName, this.options.marginLeft, currentY);
    console.log(`[CoordinateList] ✅ Section header "${sectionName}" rendered at Y=${currentY}`);
    currentY += rowHeight;
    
    return currentY;
  }
  
  /**
   * Generate page header with title
   */
  private generatePageHeader(
    pdf: jsPDF, 
    groupName: string, 
    isFirstPage: boolean,
    surveyorInfo: SurveyorInfo
  ): void {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(14);
    
    // Main title
    pdf.text('CO-ORDINATE LIST', this.options.marginLeft, 25);
    
    // S.R. No. on right
    pdf.setFontSize(12);
    const srText = `S.R. No. ${srNumberValue(surveyorInfo.srNumber)}`;
    const srWidth = pdf.getTextWidth(srText);
    pdf.text(srText, pdf.internal.pageSize.getWidth() - this.options.marginRight - srWidth, 25);
    
    // Project title - split into multiple lines if needed
    pdf.setFontSize(10);
    const surveyOfText = `SURVEY OF: ${this.designationFor(surveyorInfo)}`;
    const maxWidth = pdf.internal.pageSize.getWidth() - 2 * this.options.marginLeft;
    const lines = pdf.splitTextToSize(surveyOfText, maxWidth);
    let yPos = 35;
    lines.forEach((line: string) => {
      pdf.text(line, this.options.marginLeft, yPos);
      yPos += 7;
    });
    
    // District - with proper label/value separation
    pdf.setFont('helvetica', 'bold');
    pdf.text('DISTRICT:', this.options.marginLeft, yPos + 3);
    pdf.setFont('helvetica', 'normal');
    pdf.text(surveyorInfo.district || '', this.options.marginLeft + 30, yPos + 3);
    
    // Group name (only on first page of group)
    if (isFirstPage) {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(11);
      pdf.text(groupName, this.options.marginLeft, 65);
    }
  }
  
  /**
   * Generate table header (repeats on every page)
   */
  private generateTableHeader(pdf: jsPDF, groupName: string, isFirstPage: boolean): number {
    let yPos = 58;
    
    // Table header
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    
    // REFERENCES section
    pdf.text('REFERENCES', this.options.marginLeft, yPos);
    // Use central meridian from project settings, fallback to 31 if not specified
    const loValue = this.surveyorInfo.centralMeridian ?? 31;
    console.log('[CoordinateList] Table header - centralMeridian:', this.surveyorInfo.centralMeridian, 'using:', loValue);
    pdf.text(`Lo ${loValue}°`, this.options.marginLeft + COL.y, yPos);
    pdf.text('DESCRIPTION', this.options.marginLeft + COL.description, yPos);
    yPos += 5;
    
    pdf.setFontSize(10);
    pdf.text('F/B', this.options.marginLeft, yPos);
    pdf.text('Calcs', this.options.marginLeft + COL.calcs, yPos);
    pdf.text('Beacons/', this.options.marginLeft + COL.beaconsCentre, yPos, { align: 'center' });
    pdf.text('CO-ORDINATES', this.options.marginLeft + COL.y, yPos);
    yPos += 4;
    
    pdf.text('Stations', this.options.marginLeft + COL.beaconsCentre, yPos, { align: 'center' });
    pdf.text('Metres', this.options.marginLeft + COL.metres, yPos);
    pdf.text('F = Found', this.options.marginLeft + COL.description, yPos);
    pdf.text('F/P', this.options.marginLeft + COL.fpRight - pdf.getTextWidth('F/P'), yPos);
    pdf.text('F/B', this.options.marginLeft + COL.fbRefRight - pdf.getTextWidth('F/B'), yPos);
    yPos += 4;
    
    pdf.text('Y', this.options.marginLeft + COL.y, yPos);
    pdf.text('X', this.options.marginLeft + COL.x, yPos);
    pdf.text('P = Placed', this.options.marginLeft + COL.description, yPos);
    yPos += 6;
    
    // CONSTANTS row (on every page)
    pdf.setFont('helvetica', 'normal');
    pdf.text('CONSTANTS', this.options.marginLeft + COL.beaconsRight, yPos, { align: 'right' });
    pdf.text('± 0.00', this.options.marginLeft + COL.y, yPos);
    pdf.text('± 0.00', this.options.marginLeft + COL.x, yPos);
    yPos += 8;
    
    return yPos; // Return starting Y position for data rows
  }
  
  /**
   * Render points on current page until full (continuous mode)
   * Returns rendered count, end Y position, and whether new page is needed
   */
  private renderPointsOnPageContinuous(
    pdf: jsPDF,
    points: AdjustedCoordinate[],
    fieldBookLookup: Record<string, string>,
    startY: number
  ): { renderedCount: number; endY: number; needsNewPage: boolean } {
    let yPos = startY;
    const maxY = pdf.internal.pageSize.getHeight() - this.options.marginBottom;
    const rowHeight = COORDINATE_ROW_HEIGHT;
    let renderedCount = 0;
    
    // Table rows
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    
    for (const point of points) {
      // The description wraps in its column; each further line makes the row taller.
      const descLimit = COL.fpRight - COL.description - 5;
      const descLines = wrapToWidth(pdf, displayDescription(point), descLimit);
      const extra = (descLines.length - 1) * WRAPPED_LINE_HEIGHT;
      // Check if we have space for this row
      if (yPos + rowHeight + extra > maxY) {
        return { renderedCount, endY: yPos, needsNewPage: true };
      }
      
      // F/B column - BLANK (for manual entry, not for cross-reference)
      // This column is intentionally left blank
      
      // Calcs column - Calculations Part 1 page reference (from adjusted coordinate)
      // Skip for TRIG beacons from national system (calculationsPage === 0)
      // An ADOPTED beacon cites the survey record it was adopted from instead:
      // it has no page of this document, and 112/2021 is exactly the reference
      // the Calcs column exists to carry for it.
      if (point.srNumber) {
        // "S.R. 236/2026", set smaller only if it would not clear the beacons column beside it.
        const cite = adoptedSrCitation(point.srNumber);
        const room = COL.beacons - COL.calcs - 1;
        const size = pdf.getFontSize();
        let fs = size;
        while (fs > 7 && pdf.setFontSize(fs) && pdf.getTextWidth(cite) > room) fs -= 0.5;
        pdf.text(cite, this.options.marginLeft + COL.calcs, yPos);
        pdf.setFontSize(size);
      } else {
        const calcsPage = point.calculationsPage === 0 ? '' : (point.calculationsPage?.toString() || '-');
        if (calcsPage) {
          pdf.text(calcsPage, this.options.marginLeft + COL.calcs, yPos);
        }
      }
      
      // Point - Point ID
      pdf.text(point.pointId, this.options.marginLeft + COL.beaconsCentre, yPos, { align: 'center' });
      
      // Y coordinate (Westing) - use banker's rounding to 2 decimals
      const coords = toCoordinateListPrecision(point);
      
      // Debug: Log first few points to verify coordinates
      if (renderedCount < 5) {
        console.log(`[CoordinateList] Rendering point ${point.pointId}: y=${point.y} -> ${coords.y}, x=${point.x} -> ${coords.x}`);
      }
      
      pdf.text(coords.y, this.options.marginLeft + COL.y, yPos);
      
      // X coordinate (Southing) - use banker's rounding to 2 decimals
      pdf.text(coords.x, this.options.marginLeft + COL.x, yPos);
      
      // Description, trimmed to the width actually available before the F/P
      // column rather than to a character count. A count cannot know how wide
      // the glyphs are: "50mm iron pipe in concrete" and "IIIIIIIIIIIIIIIIIIIIIIIIII"
      // are both 26 characters and differ by half a column, so a cap tuned for
      // one font size silently overruns at the next.
      // Derived from the columns either side rather than tuned by hand, so it
      // follows them if they move. The gap keeps the description visibly
      // separate from F/P, whose right-justified glyph starts a little before
      // its nominal edge.
      descLines.forEach((text, i) => {
        pdf.text(text, this.options.marginLeft + COL.description, yPos + i * WRAPPED_LINE_HEIGHT);
      });
      
      // F/P status (skip for TRIG beacons from national system)
      // RIGHT-JUSTIFIED
      if (point.srNumber) {
        // An ADOPTED beacon: F/P reads the status verbatim from the import
        // file ("F" for the usual case, "-" when the column was blank -- this
        // survey neither found nor placed the mark), and F. B cites the survey
        // date of the record it was adopted from, not a page of this
        // document's field book, which it was never in.
        const { fp } = fpAndFieldBookCells(point);
        pdf.text(fp || '-', this.options.marginLeft + COL.fpRight, yPos, { align: 'right' });

        // The F. B cell is narrow and sits hard against F/P, so "February
        // 2021" ran back into the status. The month is abbreviated and the
        // date set on ONE line at a smaller size ("Sep 2026"): stacked month
        // over year, the second line reached into the next row and the dates
        // of consecutive adopted beacons overprinted each other. The size
        // steps down only if the line would not clear the F/P cell.
        const dateLines = formatAdoptedSurveyDateLines(point.surveyDate);
        if (dateLines.bottom) {
          const line = `${dateLines.top} ${dateLines.bottom}`;
          const room = COL.fbRefRight - COL.fpRight - 2.5;
          let size = 8;
          pdf.setFontSize(size);
          while (size > 6 && pdf.getTextWidth(line) > room) { size -= 0.5; pdf.setFontSize(size); }
          pdf.text(line, this.options.marginLeft + COL.fbRefRight, yPos, { align: 'right' });
          pdf.setFontSize(10);
        } else {
          pdf.text(
            dateLines.top || '-',
            this.options.marginLeft + COL.fbRefRight,
            yPos,
            { align: 'right' },
          );
        }
      } else if (point.calculationsPage !== 0) {
        // ⭐ CRITICAL: both cells say whether the position was observed. See
        // fpAndFieldBookCells, which decides them; this only places them.
        const { fp, fb } = fpAndFieldBookCells(point);

        pdf.text(fp, this.options.marginLeft + COL.fpRight, yPos, { align: 'right' });

        // F.B column - Field Book page reference (cross-reference to Field Book)
        // RIGHT-JUSTIFIED
        pdf.text(fb, this.options.marginLeft + COL.fbRefRight, yPos, { align: 'right' });
      }
      
      yPos += rowHeight + extra;
      renderedCount++;
    }
    
    return { renderedCount, endY: yPos, needsNewPage: false };
  }
  
  /**
   * Helper: Add page number to top right
   *
   * Bold, because this number is what every cross-reference in the document
   * resolves against: the Field Book's F/B cells, Calculations Part 1's F/B
   * cells and the S.R. citations all name a page of this list. It is set in the
   * base-14 style rather than a heavier face so the x below still lands the
   * number hard against the right margin -- getTextWidth is called after
   * setFont, so it measures the bold glyphs and not the normal ones.
   */
  private addPageNumber(pdf: jsPDF, pageNum: number): void {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    const pageText = pageNum.toString();
    const pageWidth = pdf.getTextWidth(pageText);
    pdf.text(pageText, pdf.internal.pageSize.getWidth() - this.options.marginRight - pageWidth, 15);
  }
  
  /**
   * Calculate expected page count for coordinate list
   */
  calculatePageCount(adjustedCoordinates: AdjustedCoordinate[]): number {
    const groupedPoints = this.groupPointsByType(adjustedCoordinates);
    const pointsPerPage = 40;
    
    let totalPages = 1; // Cover page
    
    // Every section, counted from the grouping itself rather than named one by
    // one. The hand-written list had already fallen behind: it never counted
    // CALCULATED POINTS, so the page total ran short whenever a survey had any.
    for (const section of Object.values(groupedPoints)) {
      if (section.length > 0) {
        totalPages += Math.ceil(section.length / pointsPerPage);
      }
    }
    
    return totalPages;
  }
}
