import jsPDF from 'jspdf'
import { useSurveyLookupStore } from '../stores/surveyLookup'
import type { AdjustedCoordinate, CalculationsPart1Result } from '../types/adjusted-coordinates'
import { VirtualPDFMeasurer } from './VirtualPDFMeasurer'
import type { CalculationsMeasurement } from '../types/document-measurements'
import { paginateFieldBook, computePartyWallPaginate, partyWallGrid, FIELD_BOOK_LAYOUT, type PartyWallRow } from './fieldBookPagination'
import { isCalculatedPoint } from './calculatedPoint'
import { formatDateDDMMYYYY } from './dateFormat'
import type { ConnectingDataRow } from '../views/modules/cadastral-standard/connections'
import type { AlignmentResult } from '../../../app-shared/beaconAlignment'
import type { MostProbableResult67 } from '../../../app-shared/coordinateComparison67'
import { UNIT_NAME, type ConvertedList } from './metricConversion'
import { srReference } from './srNumber'
import { isLinePoint } from './beaconStatus'
import { withStandWord } from '../../../app-shared/standSubject'
import { bankersRound, formatSwing } from './dms'
import { loSystemPhrase } from './reportOnSurveyNarrativeGenerator'

/** What the Calculations state beyond their own computations. */
export interface CalculationsExtras {
  /** The Lo system (central meridian) the survey is co-ordinated on; printed at the head of every page. */
  loZone?: number | string | null
  /** The most probable position of each beacon the Beacon Comparison set aside (mostProbablePositions). */
  mostProbable?: MostProbableResult67 | null
  /** The original co-ordinates of the compared beacons, from the old measure to metres (originalsToMetric). */
  conversion?: ConvertedList[] | null
}

// Survey point interface for calculations
export interface SurveyPoint {
  pointId: string
  y: number
  x: number
  status: string
  description: string
  surveyDate: string
  observationIndex?: number
}

// Duplicate point analysis interface
export interface DuplicateAnalysis {
  pointId: string
  observations: SurveyPoint[]
  meanY: number
  meanX: number
  residualsY: number[]
  residualsX: number[]
  maxResidualY: number
  maxResidualX: number
  withinTolerance: boolean
}

// Survey tolerance standards (in meters) - based on Zimbabwe Survey Regulations
export const SURVEY_TOLERANCES = {
  // For cadastral surveys - varies by point type and method
  CADASTRAL_PRIMARY: 0.050,     // 50mm for primary control points
  CADASTRAL_SECONDARY: 0.100,   // 100mm for secondary points
  CADASTRAL_BOUNDARY: 0.150,    // 150mm for boundary points
  TRAVERSE_CLOSURE: 0.200       // 200ms for traverse closure
}

/**
 * Format a coordinate with an explicit sign, matching the CO-ORDINATE LIST
 * (which stamps + on non-negative values and - on negatives via
 * toCoordinateListPrecision). The calculations tables keep their own three
 * decimals; only the sign convention is aligned.
 */
export function signedCoordinate(value: number, fractionDigits = 3): string {
  const text = value.toFixed(fractionDigits)
  return value >= 0 ? `+${text}` : text
}

export class CalculationsPart1Generator {
  private currentPage = 116; // Starting page for Calculations Part 1
  
  /**
   * Generate lookup table for field book page cross-referencing
   */
  // Generate lookup table during PDF field book generation
  // IMPORTANT: Must match the actual Field Book PDF generation
  // Dynamic calculation: A4 page (297mm) - margins/headers (80mm) = 217mm available
  // Row height: ~8mm → 217mm / 8mm ≈ 27 points per page
  /**
   * @param authoritativeMap - The field book's own pointPageMap. Supply it
   * whenever the field book has already been paginated for this run: only the
   * field book knows whether a calibration page opened the book at E1, and that
   * decision shifts every point page by one. Recomputing the map here without
   * that knowledge is what made Calculations cite E1 for observations the field
   * book recorded on E2.
   */
  private generateFieldBookPageLookup(
    surveyPoints: SurveyPoint[],
    authoritativeMap?: Record<string, string>,
  ): Record<string, string> {
    const lookup: Record<string, string> = {};

    // The field book renders every point -- observations on the point pages,
    // computed ones in the CALCULATED POINTS block -- so every point may carry
    // a page. The partition below exists because the fallback estimate has to
    // paginate the same way the field book does: observations first, the
    // block after them.
    const observed = surveyPoints.filter(pt => !isCalculatedPoint(pt));
    const calculated = surveyPoints.filter(pt => isCalculatedPoint(pt));
    if (calculated.length) {
      console.log(`[CalculationsPart1] 🧮 ${calculated.length} calculated point(s) cite the field book's CALCULATED POINTS block`);
    }

    console.log(`[CalculationsPart1] 📊 Field Book lookup: ${surveyPoints.length} total, ${observed.length} observed, ${calculated.length} calculated`);

    if (authoritativeMap) {
      // Read through the point list rather than assigning the whole map:
      // it is keyed on what the field book rendered, and every entry that
      // survives the partition above is one of those.
      for (const pt of surveyPoints) {
        const page = authoritativeMap[pt.pointId];
        if (page !== undefined) lookup[pt.pointId] = page;
      }
    } else {
      // Fallback for callers that have not paginated the field book yet. The
      // field book renders observations first and the calculated block after
      // them, but the calibration offset is unknowable from here -- so this is
      // an ESTIMATE, correct only for a survey with no calibration report. A
      // calibrated survey that reaches this branch will mis-cite by one page.
      console.warn(
        '[CalculationsPart1] No field book page map supplied; estimating F/B ' +
        'references without a calibration offset. Pass the field book\'s ' +
        'pointPageMap to cite a calibrated survey correctly.',
      );
      const { pointPageMap } = paginateFieldBook(
        observed.map(pt => ({ id: pt.pointId, description: pt.description ?? '' })),
        { hasCalibration: false, hasCover: false, calculated: calculated.map(pt => ({ id: pt.pointId })) },
      )
      Object.assign(lookup, pointPageMap)
    }

    // Persist lookup in Pinia for canonical reference
    const lookupStore = useSurveyLookupStore();
    lookupStore.setFieldBookPageLookup(lookup);
    return lookup;
  }
  
  private options = {
    format: 'a4' as const,
    orientation: 'portrait' as const,
    unit: 'mm' as const,
    marginLeft: 20,
    marginRight: 20,
    marginTop: 20,
    marginBottom: 20
  }
  
  /**
   * Helper: Add page number to top right
   */
  private addPageNumber(pdf: jsPDF, pageNum: number): void {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    const pageText = pageNum.toString();
    const pageWidth = pdf.getTextWidth(pageText);
    pdf.text(pageText, pdf.internal.pageSize.getWidth() - this.options.marginRight - pageWidth, 15);
  }

  /**
   * Generate Calculations Part 1 PDF document
   * Returns both the PDF and adjusted coordinates for use in Coordinate List
   * 
   * @param surveyPoints - Survey points to process
   * @param surveyorInfo - Surveyor information
   * @param startingPage - Starting page number (default 116)
   * @param measureOnly - If true, only measure without rendering (for two-pass generation)
   * @param partyWalls - Party-wall servitude rows; appended as a table on the final page(s)
   * @param partyWallPageMap - index -> field-book E-page of each row (the far-right column)
   * @param fieldBookPageMap - The field book's own pointPageMap. Pass it whenever the
   * field book has been paginated for this run, or the F/B column is estimated
   * without the calibration offset and every citation shifts by one page on a
   * calibrated survey. See generateFieldBookPageLookup.
   */
  async generateCalculationsPart1PDF(
    surveyPoints: SurveyPoint[],
    surveyorInfo: {
      name: string
      licenseNumber: string
      firm: string
      address: string
      surveyDate: string
      projectTitle: string
    },
    startingPage: number = 116,
    measureOnly: boolean = false,
    partyWalls: PartyWallRow[] = [],
    partyWallPageMap: Record<number, string> = {},
    fieldBookPageMap?: Record<string, string>,
    connectingData: ConnectingDataRow[] = [],
    alignment: AlignmentResult[] = [],
    extras: CalculationsExtras = {},
  ): Promise<CalculationsPart1Result | CalculationsMeasurement> {
    // Set the starting page for this generation
    this.currentPage = startingPage;
    const actualStartingPage = startingPage; // Save the actual starting page before it gets incremented
    
    // ⭐ MEASUREMENT MODE: Return measurements without rendering
    if (measureOnly) {
      console.log('[CalculationsPart1] 📏 MEASUREMENT MODE: Measuring document structure...')
      return this.measureCalculations(surveyPoints, surveyorInfo, startingPage)
    }
    
    // NORMAL MODE: Generate PDF
    const pdf = new jsPDF(this.options)
    try {
      // Use a consistent sorted list for field book page mapping
      const sortedFieldBookPoints = [...surveyPoints];
      // Find duplicate points
      const duplicateAnalyses = this.findDuplicatePoints(surveyPoints)

      // Note: Cover page is generated separately by CoverPageGenerator

      // ⭐ CRITICAL: Reset calculations page lookup BEFORE generation
      this.calculationsPageLookup = {};
      this.lowTitlePages = new Set();
      
      // First of all: the original co-ordinates from Cape measure to metres, because what follows uses the metres.
      this.generateConversionPages(pdf, extras.conversion ?? null);

      // Add combined points table
  const lookupStore = useSurveyLookupStore();
  const fieldBookPageLookup = this.generateFieldBookPageLookup(surveyPoints, fieldBookPageMap);
  lookupStore.setFieldBookPageLookup(fieldBookPageLookup);
  this.generateCombinedPointsTable(pdf, sortedFieldBookPoints, lookupStore.fieldBookPageLookup);

      // Add duplicate observation analysis before coordinate list
      if (duplicateAnalyses.length > 0) {
        this.generateCalculationsPages(pdf, duplicateAnalyses, surveyorInfo, sortedFieldBookPoints, lookupStore.fieldBookPageLookup);
        this.generateSummaryPage(pdf, duplicateAnalyses, surveyorInfo);
      }
      // ✅ If no duplicates, don't add any pages - Calculations Part 1 will be empty
      // This is correct because Calculations Part 1 is specifically for duplicate analysis

      // Append the party-wall servitude table (the same rows the field book's
      // last-page section carries) on the final Calculations page(s). The
      // far-right column cites the field-book E-page that records each wall.
      this.generatePartyWallPages(pdf, partyWalls, partyWallPageMap);

      // The connecting data the diagrams letter (new beacon -> parent beacon): the
      // examiners want the computation here, not only the distance on the diagram.
      this.generateConnectingDataPages(pdf, connectingData);
      // SI 727 para (5): each new beacon on the parent boundary, with its displacement from the line.
      this.generateAlignmentPages(pdf, alignment);
      // Beacon Comparison: where each beacon set aside most probably stands, from the beacons adopted.
      this.generateMostProbablePages(pdf, extras.mostProbable ?? null);

      // Note: Coordinate List is generated separately by CoordinateListGenerator;

      // Generate adjusted coordinates from calculations
      const adjustedCoordinates = this.generateAdjustedCoordinates(
        surveyPoints,
        duplicateAnalyses,
        lookupStore.fieldBookPageLookup
      );

      // Get the populated lookup
      const calculationsPageLookup = this.createCalculationsPageLookup(sortedFieldBookPoints);
      
      console.log('[CalculationsPart1] 📖 Calculations page lookup created:', {
        totalPoints: Object.keys(calculationsPageLookup).length,
        sample: Object.entries(calculationsPageLookup).slice(0, 10),
        pageRange: {
          min: Math.min(...Object.values(calculationsPageLookup)),
          max: Math.max(...Object.values(calculationsPageLookup))
        }
      });

      // Generation complete - return results
      
      // ⚠️ CRITICAL: jsPDF creates an initial empty page by default
      // We need to delete it before returning the PDF
      const totalPages = pdf.getNumberOfPages()
      if (totalPages > 0) {
        pdf.deletePage(1)  // Delete the first empty page
        console.log(`[CalculationsPart1] 📄 Deleted initial empty page. Pages: ${totalPages} → ${pdf.getNumberOfPages()}`)
      }
      
      const actualPageCount = pdf.getNumberOfPages()
      // The system the co-ordinates are on, at the head of every page (the empty first page is gone by now).
      // The co-ordinate table sets its title 10 mm lower: the line goes on that title's baseline there. Page numbers
      // here are counted before the empty first page was deleted, hence the + 1.
      CalculationsPart1Generator.stampSystem(pdf, extras.loZone, (page) => (this.lowTitlePages.has(page + 1) ? 25 : undefined))
      console.log(`[CalculationsPart1] 📄 Final page count: ${actualPageCount} pages`)
      
      return {
        pdf: new Blob([pdf.output('blob')], { type: 'application/pdf' }),
        adjustedCoordinates,
        duplicateAnalyses,  // ⭐ RETURN DUPLICATE ANALYSES
        pageCount: actualPageCount,  // ✅ Correct page count (after deleting empty page)
        startingPage: actualStartingPage, // Return the actual starting page, not the incremented one
        fieldBookPageLookup: lookupStore.fieldBookPageLookup,
        calculationsPageLookup,
        summary: {
          totalPoints: surveyPoints.length,
          duplicatePoints: duplicateAnalyses.length,
          adjustedPoints: duplicateAnalyses.length,
          singleObservations: surveyPoints.length - duplicateAnalyses.length
        }
      };
    } catch (error) {
      console.error('Error generating Calculations Part 1 PDF:', error);
      throw error;
    }
  }

  /**
   * Measure calculations document structure without rendering
   * Used in Pass 1 of two-pass generation
   */
  private measureCalculations(
    surveyPoints: SurveyPoint[],
    surveyorInfo: any,
    startingPage: number
  ): CalculationsMeasurement {
    console.log('[CalculationsPart1] 📏 Starting measurement pass...')
    const startTime = Date.now()
    
    // Create virtual PDF measurer
    const measurer = new VirtualPDFMeasurer()
    this.currentPage = startingPage
    
    // Find duplicate points
    const duplicateAnalyses = this.findDuplicatePoints(surveyPoints)
    console.log(`[CalculationsPart1] Found ${duplicateAnalyses.length} duplicate points to analyze`)
    
    // Reset calculations page lookup
    this.calculationsPageLookup = {}
    
    // Measure calculations pages
    if (duplicateAnalyses.length > 0) {
      this.measureCalculationsPages(measurer, duplicateAnalyses, surveyorInfo)
    } else {
      // No duplicates - single page with message
      measurer.addPage()
      this.currentPage++
    }
    
    const measurement: CalculationsMeasurement = {
      pages: measurer.getPageCount(),
      startPage: startingPage,
      endPage: startingPage + measurer.getPageCount() - 1,
      pointPageMap: measurer.getPointPageMap(),
      pointLocations: Array.from(measurer.getPointLocations().values()),
      duplicateCount: duplicateAnalyses.length
    }
    
    const duration = Date.now() - startTime
    console.log(`[CalculationsPart1] ✅ Measurement complete in ${duration}ms:`)
    console.log(`  - Pages: ${measurement.pages}`)
    console.log(`  - Page range: ${measurement.startPage}-${measurement.endPage}`)
    console.log(`  - Points tracked: ${Object.keys(measurement.pointPageMap).length}`)
    
    // Log summary
    measurer.logSummary()
    
    return measurement
  }

  /**
   * Measure calculations pages structure
   * Simulates generateCalculationsPages but with VirtualPDFMeasurer
   */
  private measureCalculationsPages(
    measurer: VirtualPDFMeasurer,
    analyses: DuplicateAnalysis[],
    surveyorInfo: any
  ): void {
    const pageHeight = measurer.internal.pageSize.getHeight()
    const maxY = pageHeight - 20 // Leave space at bottom
    let yPosition = 0
    let isFirstAnalysis = true
    
    analyses.forEach((analysis, idx) => {
      // Calculate space needed for this analysis (same logic as real generation)
      const headerHeight = 20 // Title + table header
      const observationHeight = analysis.observations.length * 6 // 6mm per observation
      const summaryHeight = 30 // Mean, residuals, tolerance
      const separatorHeight = 10 // Space for separator line
      const totalHeight = headerHeight + observationHeight + summaryHeight + separatorHeight
      
      // Check if we need a new page
      if (isFirstAnalysis || yPosition + totalHeight > maxY) {
        measurer.addPage()
        
        if (isFirstAnalysis) {
          // First page has title
          measurer.text('DUPLICATE POINT ANALYSIS', 15, 30)
          yPosition = 45
          isFirstAnalysis = false
        } else {
          yPosition = 30
          this.currentPage++
        }
      }
      
      // Separator line
      if (yPosition > 45) {
        yPosition += 8
      }
      
      // Point ID title
      measurer.text(`Point: ${analysis.pointId}`, 15, yPosition)
      
      // ⭐ CRITICAL: Record point location
      measurer.recordPointLocation(analysis.pointId)
      this.calculationsPageLookup[analysis.pointId] = this.currentPage
      
      yPosition += 8
      
      // Table header
      yPosition += 5
      
      // Observations (simulate rows)
      analysis.observations.forEach(() => {
        yPosition += 5
      })
      
      // Summary
      yPosition += 3
      yPosition += 5 // Mean Y/X
      yPosition += 5 // Max residuals
      yPosition += 5 // Tolerance check
      yPosition += 10 // Spacing
    })
  }

  /**
   * Generate combined table of all survey points with F/B column
   */
  private generateCombinedPointsTable(pdf: jsPDF, surveyPoints: SurveyPoint[], lookup: Record<string, string>): void {
    const pointsPerPage = 35;
    const sortedPoints = [...surveyPoints];
    const totalPages = Math.ceil(sortedPoints.length / pointsPerPage);
    // Column offsets from the left margin, in mm. Beacon status and description
    // belong to the CO-ORDINATE LIST — this table carries coordinates only, so
    // F/B moves up into the space they used to occupy.
    const COL_Y = 25;
    const COL_X = 60;
    const COL_FB = 95;
    // The red rule certifies the coordinates, so it runs ID..X and stops short
    // of F/B — the field-book page is a cross-reference, not a coordinate.
    const RULE_WIDTH = 90;
    for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
      pdf.addPage();
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(12);
      const pageNumText = `${this.currentPage}`;
      const pageNumWidth = pdf.getTextWidth(pageNumText);
      pdf.text(pageNumText, pdf.internal.pageSize.getWidth() - this.options.marginRight - pageNumWidth, 20);
      pdf.setFontSize(14);
      pdf.text('CALCULATIONS', this.options.marginLeft, 25);
      this.lowTitlePages.add(pdf.getNumberOfPages());
      let yPosition = 40;
      pdf.setFontSize(10);
      pdf.text('ID', this.options.marginLeft, yPosition);
      pdf.text('Y (m)', this.options.marginLeft + COL_Y, yPosition);
      pdf.text('X (m)', this.options.marginLeft + COL_X, yPosition);
      pdf.text('F/B', this.options.marginLeft + COL_FB, yPosition);
      yPosition += 6;
      pdf.setFont('helvetica', 'normal');
      const startIdx = pageIndex * pointsPerPage;
      const endIdx = Math.min(startIdx + pointsPerPage, sortedPoints.length);
      for (let idx = startIdx; idx < endIdx; idx++) {
        const pt = sortedPoints[idx];
        
        // ⭐ CRITICAL: Record the page number for this point in the Combined Points Table
        // This ensures ALL points have a Calculations page reference, not just duplicates
        if (!this.calculationsPageLookup[pt.pointId]) {
          this.calculationsPageLookup[pt.pointId] = this.currentPage;
          console.log(`[CalculationsPart1] 📍 Point ${pt.pointId} → Page ${this.currentPage} (Combined Table)`);
        }
        
        // All rows: ID, Y and X in black above one continuous red rule
        const idX   = this.options.marginLeft;
        const lineY = yPosition + 0.8; // 0.8mm below text baseline

        pdf.setLineWidth(0.2); // solid thin line
        pdf.setTextColor(0, 0, 0); // text always black

        pdf.text(pt.pointId, idX, yPosition);
        pdf.text(signedCoordinate(pt.y), this.options.marginLeft + COL_Y, yPosition);
        pdf.text(signedCoordinate(pt.x), this.options.marginLeft + COL_X, yPosition);

        // The rule certifies a FINAL beacon: a point on line (LP) has none, and is then not in the Co-ordinate
        // List nor on the working plan either (utils/beaconStatus.ts, isLinePoint).
        if (!isLinePoint(pt.status)) {
          pdf.setDrawColor(220, 0, 0); // rule in red
          pdf.line(idX, lineY, idX + RULE_WIDTH, lineY);
          pdf.setDrawColor(0, 0, 0); // reset for the remaining column
        }

        // Use lookup table for F/B column
        const fieldBookPage = lookup[pt.pointId] || '-';
        pdf.text(fieldBookPage, this.options.marginLeft + COL_FB, yPosition);
        yPosition += 6;
      }
      this.currentPage++; // Increment page number after each page
    }
  }

  /**
   * Generate field book table (3 decimal places)
   */
  private generateFieldBookTable(pdf: jsPDF, surveyPoints: SurveyPoint[]): void {
    pdf.addPage();
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(14);
    pdf.text('FIELD BOOK COORDINATES', this.options.marginLeft, 30);
    let yPosition = 45;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.text('ID', this.options.marginLeft, yPosition);
    pdf.text('Y (m)', this.options.marginLeft + 25, yPosition);
    pdf.text('X (m)', this.options.marginLeft + 60, yPosition);
    pdf.text('F/B', this.options.marginLeft + 95, yPosition);
    yPosition += 6;
    pdf.setFont('helvetica', 'normal');
    // Use a consistent sorted list for field book page mapping
    const sortedPoints = [...surveyPoints];
    const lookup = this.generateFieldBookPageLookup(sortedPoints);
    let pageNum = 1;
    let pointCount = 0;
    sortedPoints.forEach((pt, idx) => {
      if (pointCount === 35) {
        pageNum++;
        pointCount = 0;
        pdf.addPage();
        yPosition = 30;
      }
      pdf.text(pt.pointId, this.options.marginLeft, yPosition);
      pdf.text(pt.y.toFixed(3), this.options.marginLeft + 25, yPosition);
      pdf.text(pt.x.toFixed(3), this.options.marginLeft + 60, yPosition);
      // Use canonical lookup for E-page
      pdf.text(lookup[pt.pointId], this.options.marginLeft + 95, yPosition);
      yPosition += 6;
      pointCount++;
    });
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
  }

  /**
   * Generate coordinate list table (2 decimal places)
   */
  // Grouping and sorting logic for coordinate list (same as UI)
  private getPointGroupOrder(point: SurveyPoint): number {
    const desc = (point.description || '').toLowerCase();
    const status = (point.status || '').toLowerCase();
    if (desc.includes('trig') || desc.includes('town survey mark')) return 1;
    if (status.includes('working station')) return 2;
    if (status.includes('adopted')) return 3;
    if (status.includes('found')) return 4;
    if (status.includes('placed')) return 5;
    if (status.includes('computed')) return 6;
    return 99;
  }

  private getSortedCoordinateList(surveyPoints: SurveyPoint[]): SurveyPoint[] {
    return [...surveyPoints].sort((a, b) => {
      const groupA = this.getPointGroupOrder(a);
      const groupB = this.getPointGroupOrder(b);
      if (groupA !== groupB) return groupA - groupB;
      return a.pointId.localeCompare(b.pointId);
    });
  }

  // ...existing code...

  private generateCoordinateListTable(pdf: jsPDF, surveyPoints: SurveyPoint[], lookup: Record<string, string>): void {
    const sortedPoints = this.getSortedCoordinateList(surveyPoints);
    const pointsPerPage = 35;
    const totalPages = Math.ceil(sortedPoints.length / pointsPerPage);
    const surveyTitle = 'SURVEY OF: STANDS 108, 167 - 256, 268 - 277, 282 - 296 ADVALOREM TOWNSHIP SHABANI MINE SURFACE RIGHTS A';
    const district = 'SHABANI';
    const constantsY = '+ 90 000.00';
    const constantsX = '+2 240 000.00';
    for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
      pdf.addPage();
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(12);
      const pageNumText = `${100 + pageIndex}`;
      const pageNumWidth = pdf.getTextWidth(pageNumText);
      pdf.text(pageNumText, (pdf.internal.pageSize.getWidth()) / 2, 18, { align: 'center' });

      pdf.setFontSize(16);
      pdf.text('CO-ORDINATE LIST', (pdf.internal.pageSize.getWidth()) / 2, 28, { align: 'center' });

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      pdf.text(surveyTitle, this.options.marginLeft, 36);
      pdf.text(`DISTRICT: ${district}`, this.options.marginLeft, 42);

      let yPosition = 50;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      pdf.line(this.options.marginLeft, yPosition - 6, 190, yPosition - 6);
      pdf.text('GROUP', this.options.marginLeft + 2, yPosition);
      pdf.text('F/B (OBS)', this.options.marginLeft + 25, yPosition);
      pdf.text('CALCS', this.options.marginLeft + 50, yPosition);
      pdf.text('POINT', this.options.marginLeft + 75, yPosition);
      pdf.text('Y', this.options.marginLeft + 100, yPosition);
      pdf.text('X', this.options.marginLeft + 125, yPosition);
      pdf.text('DESCRIPTION', this.options.marginLeft + 150, yPosition);
      pdf.text('STATUS', this.options.marginLeft + 175, yPosition);
      pdf.text('F/B', this.options.marginLeft + 195, yPosition);
      yPosition += 8;
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      const startIdx = pageIndex * pointsPerPage;
      const endIdx = Math.min(startIdx + pointsPerPage, sortedPoints.length);
      for (let idx = startIdx; idx < endIdx; idx++) {
        const pt = sortedPoints[idx];
        // Group logic
        const group = this.getPointGroupOrder(pt);
        // F/B (OBS): Use canonical lookup for field book page
        const fbObs = lookup[pt.pointId] || '-';
        // CALCS: Calculate page number in Calculations Part 1 PDF
        // Assume combined points table starts at page 100, 35 points per page
        const calcsPage = 100 + Math.floor(idx / pointsPerPage);
        // Other columns
        const colBeacon = pt.pointId;
        const colY = pt.y.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const colX = pt.x.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const colDesc = pt.description || '-';
        const colStatus = pt.status || '-';
        // F/B: Use canonical lookup again for reference
        const colFieldBook = lookup[pt.pointId] || '-';
        pdf.text(group === 99 ? '-' : group.toString(), this.options.marginLeft + 2, yPosition);
        pdf.text(fbObs, this.options.marginLeft + 25, yPosition);
        pdf.text(calcsPage.toString(), this.options.marginLeft + 50, yPosition);
        pdf.text(colBeacon, this.options.marginLeft + 75, yPosition);
        pdf.text(colY, this.options.marginLeft + 100, yPosition);
        pdf.text(colX, this.options.marginLeft + 125, yPosition);
        pdf.text(colDesc, this.options.marginLeft + 150, yPosition);
        pdf.text(colStatus, this.options.marginLeft + 175, yPosition);
        pdf.text(colFieldBook, this.options.marginLeft + 195, yPosition);
        yPosition += 6;
      }
      pdf.line(this.options.marginLeft, yPosition, 190, yPosition);
    }
  }

  /**
   * Find duplicate point observations in survey data
   */
  private findDuplicatePoints(surveyPoints: SurveyPoint[]): DuplicateAnalysis[] {
    const pointGroups = new Map<string, SurveyPoint[]>()
    
    // Group points by point ID
    surveyPoints.forEach((point, index) => {
      const observations = pointGroups.get(point.pointId) || []
      observations.push({
        ...point,
        observationIndex: index + 1
      })
      pointGroups.set(point.pointId, observations)
    })
    
    // Find points with multiple observations
    const duplicateAnalyses: DuplicateAnalysis[] = []
    
    pointGroups.forEach((observations, pointId) => {
      if (observations.length > 1) {
        const analysis = this.analyzeDuplicatePoint(pointId, observations)
        duplicateAnalyses.push(analysis)
      }
    })
    
    return duplicateAnalyses.sort((a, b) => a.pointId.localeCompare(b.pointId))
  }

  /**
   * Analyze duplicate point observations
   */
  private analyzeDuplicatePoint(pointId: string, observations: SurveyPoint[]): DuplicateAnalysis {
    // Calculate mean coordinates
    const meanY = observations.reduce((sum, obs) => sum + obs.y, 0) / observations.length
    const meanX = observations.reduce((sum, obs) => sum + obs.x, 0) / observations.length
    
    // Calculate residuals
    const residualsY = observations.map(obs => obs.y - meanY)
    const residualsX = observations.map(obs => obs.x - meanX)
    
    // Find maximum residuals
    const maxResidualY = Math.max(...residualsY.map(Math.abs))
    const maxResidualX = Math.max(...residualsX.map(Math.abs))
    
    // Determine tolerance based on point type
    const tolerance = this.getToleranceForPoint(observations[0])
    const withinTolerance = maxResidualY <= tolerance && maxResidualX <= tolerance
    
    return {
      pointId,
      observations,
      meanY,
      meanX,
      residualsY,
      residualsX,
      maxResidualY,
      maxResidualX,
      withinTolerance
    }
  }

  /**
   * Determine appropriate tolerance for point type
   */
  private getToleranceForPoint(point: SurveyPoint): number {
    const desc = point.description.toLowerCase()
    const status = point.status.toLowerCase()
    
    if (desc.includes('iron pipe') || status === 'f') {
      return SURVEY_TOLERANCES.CADASTRAL_PRIMARY
    } else if (desc.includes('iron peg') || status === 'p') {
      return SURVEY_TOLERANCES.CADASTRAL_SECONDARY
    } else {
      return SURVEY_TOLERANCES.CADASTRAL_BOUNDARY
    }
  }

  /**
   * Generate cover page
   */
  private generateCoverPage(pdf: jsPDF, surveyorInfo: any, duplicateCount: number): void {
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(18)
    
    // Title
    const title = 'CALCULATIONS PART 1'
    const titleWidth = pdf.getTextWidth(title)
    const titleX = (pdf.internal.pageSize.getWidth() - titleWidth) / 2
    pdf.text(title, titleX, 40)
    
    // Subtitle
    pdf.setFontSize(14)
    pdf.setFont('helvetica', 'normal')
    const subtitle = 'Duplicate Point Analysis and Mean Coordinate Calculations'
    const subtitleWidth = pdf.getTextWidth(subtitle)
    const subtitleX = (pdf.internal.pageSize.getWidth() - subtitleWidth) / 2
    pdf.text(subtitle, subtitleX, 55)
    
    // Project information
    let yPosition = 80
    pdf.setFontSize(12)
    pdf.setFont('helvetica', 'bold')
    
    pdf.text('Project:', this.options.marginLeft, yPosition)
    pdf.setFont('helvetica', 'normal')
    pdf.text(surveyorInfo.projectTitle, this.options.marginLeft + 30, yPosition)
    yPosition += 15
    
    pdf.setFont('helvetica', 'bold')
    pdf.text('Surveyor:', this.options.marginLeft, yPosition)
    pdf.setFont('helvetica', 'normal')
    pdf.text(surveyorInfo.name, this.options.marginLeft + 30, yPosition)
    yPosition += 10
    
    // No licence number: it is stated once, on the DSG certificate where the surveyor certifies the survey.
    yPosition += 5
    
    pdf.setFont('helvetica', 'bold')
    pdf.text('Survey Date:', this.options.marginLeft, yPosition)
    pdf.setFont('helvetica', 'normal')
    pdf.text(surveyorInfo.surveyDate, this.options.marginLeft + 30, yPosition)
    yPosition += 15
    
    pdf.setFont('helvetica', 'bold')
    pdf.text('Points Analyzed:', this.options.marginLeft, yPosition)
    pdf.setFont('helvetica', 'normal')
    pdf.text(`${duplicateCount} points with duplicate observations`, this.options.marginLeft + 30, yPosition)
    
    // Footer
    pdf.setFontSize(10)
    pdf.setFont('helvetica', 'italic')
    const footerText = 'SurveyPro - Professional Cadastral Survey Calculations'
    const footerWidth = pdf.getTextWidth(footerText)
    const footerX = (pdf.internal.pageSize.getWidth() - footerWidth) / 2
    pdf.text(footerText, footerX, pdf.internal.pageSize.getHeight() - 20)
  }

  /**
   * Generate detailed calculations pages
   * Fits multiple duplicate analyses on each page with line separators
   */
  private generateCalculationsPages(
    pdf: jsPDF,
    analyses: DuplicateAnalysis[],
    surveyorInfo: any,
    surveyPoints: SurveyPoint[],
    _lookup: Record<string, string>
  ): void {
    // Use Pinia store for cross-referencing
    const lookupStore = useSurveyLookupStore();
    const fieldBookPageLookup = lookupStore.fieldBookPageLookup;

    const pageHeight = pdf.internal.pageSize.getHeight();
    const maxY = pageHeight - this.options.marginBottom - 10; // Leave space at bottom
    let yPosition = 0;
    let isFirstAnalysis = true;

    analyses.forEach((analysis, idx) => {
      // Calculate space needed for this analysis
      const headerHeight = 20; // Title + table header
      const observationHeight = analysis.observations.length * 6; // 6mm per observation
      const summaryHeight = 30; // Mean, residuals, tolerance
      const separatorHeight = 10; // Space for separator line
      const totalHeight = headerHeight + observationHeight + summaryHeight + separatorHeight;

      // Check if we need a new page
      if (isFirstAnalysis || yPosition + totalHeight > maxY) {
        pdf.addPage();
        this.addPageNumber(pdf, this.currentPage);
        
        // Add page title on first page
        if (isFirstAnalysis) {
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(14);
          pdf.text('DUPLICATE POINT ANALYSIS', this.options.marginLeft, 30);
          yPosition = 45;
          isFirstAnalysis = false;
        } else {
          yPosition = 30;
          this.currentPage++;
        }
      }

      // Draw separator line if not first on page
      if (yPosition > 45) {
        pdf.setDrawColor(200, 200, 200);
        pdf.line(this.options.marginLeft, yPosition, 
                 pdf.internal.pageSize.getWidth() - this.options.marginRight, yPosition);
        yPosition += 8;
      }

      // Point ID title
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(11);
      pdf.text(`Point: ${analysis.pointId}`, this.options.marginLeft, yPosition);
      
      // ⭐ CRITICAL: Record the ACTUAL page number for this point
      this.calculationsPageLookup[analysis.pointId] = this.currentPage;
      console.log(`[CalculationsPart1] 📍 Point ${analysis.pointId} → Page ${this.currentPage}`);
      
      yPosition += 8;

      // Table header
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      pdf.text('Obs', this.options.marginLeft, yPosition);
      pdf.text('Y (m)', this.options.marginLeft + 15, yPosition);
      pdf.text('X (m)', this.options.marginLeft + 45, yPosition);
      pdf.text('Res Y (m)', this.options.marginLeft + 75, yPosition);
      pdf.text('Res X (m)', this.options.marginLeft + 105, yPosition);
      pdf.text('F/B', this.options.marginLeft + 135, yPosition);
      yPosition += 5;

      // Observations
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      analysis.observations.forEach(obs => {
        pdf.text(obs.observationIndex ? obs.observationIndex.toString() : '-', 
                 this.options.marginLeft, yPosition);
        pdf.text(signedCoordinate(obs.y), this.options.marginLeft + 15, yPosition);
        pdf.text(signedCoordinate(obs.x), this.options.marginLeft + 45, yPosition);
        const resY = (obs.y - analysis.meanY).toFixed(3);
        const resX = (obs.x - analysis.meanX).toFixed(3);
        pdf.text(resY, this.options.marginLeft + 75, yPosition);
        pdf.text(resX, this.options.marginLeft + 105, yPosition);
        const fbPage = fieldBookPageLookup[obs.pointId] || '-';
        pdf.text(fbPage, this.options.marginLeft + 135, yPosition);
        yPosition += 5;
      });

      // Summary
      yPosition += 3;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      pdf.text(`Mean Y: ${analysis.meanY.toFixed(3)}`, this.options.marginLeft, yPosition);
      pdf.text(`Mean X: ${analysis.meanX.toFixed(3)}`, this.options.marginLeft + 60, yPosition);
      yPosition += 5;
      
      pdf.setFont('helvetica', 'normal');
      pdf.text(`Max Res Y: ${analysis.maxResidualY.toFixed(3)} m`, this.options.marginLeft, yPosition);
      pdf.text(`Max Res X: ${analysis.maxResidualX.toFixed(3)} m`, this.options.marginLeft + 60, yPosition);
      yPosition += 5;
      
      const toleranceColor: [number, number, number] = analysis.withinTolerance ? [0, 128, 0] : [255, 0, 0];
      pdf.setTextColor(...toleranceColor);
      pdf.text(`Tolerance: ${analysis.withinTolerance ? 'PASS' : 'FAIL'}`, this.options.marginLeft, yPosition);
      pdf.setTextColor(0, 0, 0); // Reset to black
      yPosition += 8;
    });

    // Increment page counter for the last page used
    this.currentPage++;
  }

  /**
   * Generate summary page
   */
  private generateSummaryPage(
    pdf: jsPDF,
    analyses: DuplicateAnalysis[],
    surveyorInfo: any
  ): void {
    pdf.addPage()
    
    // Add page number
    this.addPageNumber(pdf, this.currentPage);
    this.currentPage++;
    
    // Page header
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(14)
    pdf.text('CALCULATIONS PART 1 - SUMMARY', this.options.marginLeft, 30)
    
    let yPosition = 50
    
    // Summary statistics
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(12)
    pdf.text('SUMMARY STATISTICS:', this.options.marginLeft, yPosition)
    yPosition += 15
    
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(10)
    
    const totalPoints = analyses.length
    const withinTolerance = analyses.filter(a => a.withinTolerance).length
    const exceedTolerance = totalPoints - withinTolerance
    
    pdf.text(`Total points with duplicate observations: ${totalPoints}`, this.options.marginLeft, yPosition)
    yPosition += 8
    pdf.text(`Points within tolerance: ${withinTolerance}`, this.options.marginLeft, yPosition)
    yPosition += 8
    pdf.text(`Points exceeding tolerance: ${exceedTolerance}`, this.options.marginLeft, yPosition)
    yPosition += 15
    
    // Points exceeding tolerance (if any)
    if (exceedTolerance > 0) {
      pdf.setFont('helvetica', 'bold')
      pdf.setTextColor(255, 0, 0) // Red
      pdf.text('POINTS EXCEEDING TOLERANCE:', this.options.marginLeft, yPosition)
      pdf.setTextColor(0, 0, 0) // Reset to black
      yPosition += 10
      
      pdf.setFont('helvetica', 'normal')
      analyses.filter(a => !a.withinTolerance).forEach(analysis => {
        const maxResidual = Math.max(analysis.maxResidualY, analysis.maxResidualX) * 1000
        pdf.text(`${analysis.pointId}: Max residual ${maxResidual.toFixed(1)} mm`, 
                 this.options.marginLeft + 10, yPosition)
        yPosition += 8
      })
      yPosition += 10
    }
    
    // Certification
    pdf.setFont('helvetica', 'bold')
    pdf.text('SURVEYOR CERTIFICATION:', this.options.marginLeft, yPosition)
    yPosition += 15
    
    pdf.setFont('helvetica', 'normal')
    pdf.text('I certify that the above calculations have been checked and are correct.', this.options.marginLeft, yPosition)
    yPosition += 8
    pdf.text('All duplicate observations have been analyzed in accordance with', this.options.marginLeft, yPosition)
    yPosition += 8
    pdf.text('the Survey Regulations and professional surveying standards.', this.options.marginLeft, yPosition)
    yPosition += 20
    
    // Signature block
    pdf.text('Surveyor:', this.options.marginLeft, yPosition)
    pdf.text(surveyorInfo.name, this.options.marginLeft + 40, yPosition)
    yPosition += 10
    
    // No licence number: it is stated once, on the DSG certificate where the surveyor certifies the survey.
    pdf.text('Date:', this.options.marginLeft, yPosition)
    pdf.text(formatDateDDMMYYYY(new Date()), this.options.marginLeft + 40, yPosition)
  }
  
  /**
   * Append the party-wall servitude table on the final Calculations page(s).
   *
   * A mirror of the field book's last-page section (same "Party-wall servitudes"
   * first row, same rows) with one extra far-right column — F/B — that cites the
   * field-book E-page recording each wall. Continuation pages repeat the column
   * header but not the heading. Uses computePartyWallPaginate, so the row layout
   * agrees with the field book renderer page for page.
   */
  private generatePartyWallPages(
    pdf: jsPDF,
    partyWalls: PartyWallRow[],
    partyWallPageMap: Record<number, string>,
  ): void {
    if (partyWalls.length === 0) return;

    const col1 = this.options.marginLeft;
    const col2 = col1 + 55;
    const col3 = col2 + 62;

    const pages = computePartyWallPaginate(partyWalls.length);
    pages.forEach((rowIndices, pageIndex) => {
      const pageNum = this.currentPage;

      pdf.addPage();
      this.addPageNumber(pdf, pageNum);

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(14);
      pdf.text('CALCULATIONS', this.options.marginLeft, FIELD_BOOK_LAYOUT.titleY);

      const grid = partyWallGrid(pageIndex === 0);
      if (grid.headingY !== null) {
        // The first row of the table is the section heading.
        pdf.setFontSize(11);
        pdf.text('Party-wall servitudes', this.options.marginLeft, grid.headingY);
      }

      pdf.setFontSize(9);
      pdf.text('STANDS', col1, grid.headerY);
      pdf.text('BOUNDARY', col2, grid.headerY);
      pdf.text('F/B', col3, grid.headerY);
      pdf.line(col1, grid.ruleY, col1 + 160, grid.ruleY);
      let yPosition = grid.firstRowY;

      pdf.setFont('helvetica', 'normal');
      for (const dataRow of rowIndices) {
        const row = partyWalls[dataRow];
        pdf.text(row.stands || '-', col1, yPosition);
        pdf.text(row.boundary || '-', col2, yPosition);
        pdf.text(partyWallPageMap[dataRow] || '-', col3, yPosition);
        yPosition += FIELD_BOOK_LAYOUT.rowHeight;
      }

      this.currentPage++;
    });
  }
  
  /**
   * Append the CONNECTING DATA: for every connection lettered on a diagram (a new
   * beacon tied to a parent beacon of the survey), both beacons with their
   * co-ordinates, the differences, and the direction and distance computed from
   * them. Directions are south-oriented, as in the sides tables; the distance is
   * the figure on the diagram. Everything is from the final co-ordinates rounded to
   * 2 dp (banker's), so the co-ordinates and differences are printed to 2 dp.
   */
  private generateConnectingDataPages(pdf: jsPDF, rows: ConnectingDataRow[]): void {
    if (!rows || rows.length === 0) return;

    const left = this.options.marginLeft;
    const BLOCK_H = 31;
    const topY = 38;
    const bottomY = 275;
    const perPage = Math.max(1, Math.floor((bottomY - topY) / BLOCK_H));

    for (let start = 0; start < rows.length; start += perPage) {
      pdf.addPage();
      this.addPageNumber(pdf, this.currentPage);

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(14);
      pdf.text('CALCULATIONS', left, FIELD_BOOK_LAYOUT.titleY);
      pdf.setFontSize(11);
      pdf.text(start === 0 ? 'Connecting data' : 'Connecting data (continued)', left, FIELD_BOOK_LAYOUT.titleY + 8);

      let y = topY;
      for (const r of rows.slice(start, start + perPage)) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(10);
        pdf.text(`${withStandWord(r.stand)}: ${r.fromBeacon} to ${r.toBeacon}`, left, y);

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9);
        pdf.text(`${r.fromBeacon}`, left + 4, y + 6);
        pdf.text(`Y ${signedCoordinate(r.fromY, 2)}`, left + 30, y + 6);
        pdf.text(`X ${signedCoordinate(r.fromX, 2)}`, left + 80, y + 6);
        pdf.text(`${r.toBeacon}`, left + 4, y + 11);
        pdf.text(`Y ${signedCoordinate(r.toY, 2)}`, left + 30, y + 11);
        pdf.text(`X ${signedCoordinate(r.toX, 2)}`, left + 80, y + 11);
        pdf.text(`dY ${signedCoordinate(r.dY, 2)}`, left + 30, y + 16);
        pdf.text(`dX ${signedCoordinate(r.dX, 2)}`, left + 80, y + 16);
        pdf.text(`Direction ${r.direction}`, left + 30, y + 21);
        pdf.text(`Distance ${r.distance.toFixed(2)} m`, left + 80, y + 21);

        pdf.setDrawColor(180);
        pdf.line(left, y + 25, left + 170, y + 25);
        pdf.setDrawColor(0);
        y += BLOCK_H;
      }
      this.currentPage++;
    }
  }

  /**
   * BEACONS ON LINE (SI 727 para (5)): every new beacon on the parent property's boundary, the line between the
   * two parent beacons it stands between, its perpendicular displacement from that line, d (the distance to the
   * nearer of them), the two limits 0,06 + 0,000 25d and 0,06 + 0,000 5d (each at most one metre) and the result.
   */
  private generateAlignmentPages(pdf: jsPDF, rows: AlignmentResult[]): void {
    if (!rows || rows.length === 0) return;
    const left = this.options.marginLeft;
    const ROW_H = 6;
    const topY = 52;
    const bottomY = 275;
    const perPage = Math.max(1, Math.floor((bottomY - topY) / ROW_H));
    const cols = [0, 20, 48, 70, 96, 116, 138];
    const head = ['Beacon', 'Line', 'Offset m', 'd m (to)', 'Limit m', 'Move m', 'Result'];
    const result = (r: AlignmentResult) =>
      r.band === 'on-line' ? 'On line' : r.band === 'may-stay' ? 'Need not move (i)' : 'Correct (ii)';

    for (let start = 0; start < rows.length; start += perPage) {
      pdf.addPage();
      this.addPageNumber(pdf, this.currentPage);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(14);
      pdf.text('CALCULATIONS', left, FIELD_BOOK_LAYOUT.titleY);
      pdf.setFontSize(11);
      pdf.text(start === 0 ? 'Beacons on line (SI 727, Section 16(5))' : 'Beacons on line (continued)', left, FIELD_BOOK_LAYOUT.titleY + 8);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.text('Limit 0,06 + 0,000 25d m; need not be moved within 0,06 + 0,000 5d m; each at most 1 m. d: to the nearer terminal.', left, topY - 12);

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      head.forEach((h, i) => pdf.text(h, left + cols[i], topY - 4));
      pdf.setDrawColor(180);
      pdf.line(left, topY - 2.5, left + 175, topY - 2.5);
      pdf.setDrawColor(0);
      pdf.setFont('helvetica', 'normal');
      let y = topY + 2;
      for (const r of rows.slice(start, start + perPage)) {
        const cells = [
          r.beacon, `${r.from} - ${r.to}`, r.offset.toFixed(3), `${r.d.toFixed(2)} (${r.nearest})`,
          r.limit.toFixed(3), r.moveLimit.toFixed(3), result(r),
        ];
        cells.forEach((c, i) => pdf.text(c, left + cols[i], y));
        y += ROW_H;
      }
      this.currentPage++;
    }
  }

  /**
   * "System Lo 29° (Metres)" at the head of every page (units: surveyor's instruction, Dec 2026), centred on the title line: the co-ordinates on these pages mean
   * nothing without the system they are on. Nothing is printed when the zone is not a valid Lo zone.
   */
  static stampSystem(
    pdf: jsPDF,
    loZone: number | string | null | undefined,
    /** The baseline (mm) of a page whose title is not on the usual line; undefined keeps the usual one. */
    baselineOf: (page: number) => number | undefined = () => undefined,
    /** Printed after the zone: the Calculations and the Area & Consistency pages are in metres. */
    units = ' (Metres)',
  ): void {
    const lo = loSystemPhrase(loZone);
    if (!lo) return;
    const pages = pdf.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      pdf.setPage(i);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(10);
      pdf.text(`System ${lo}${units}`, pdf.internal.pageSize.getWidth() / 2, baselineOf(i) ?? FIELD_BOOK_LAYOUT.titleY, { align: 'center' });
    }
  }

  /**
   * CONVERSION TO METRIC of the original co-ordinates the Beacon Comparison uses: the factor, each beacon's figures as
   * the old survey records them and in metres, and, for a survey on an origin of its own, how it was brought onto the
   * first survey's system through the beacons both hold.
   */
  private generateConversionPages(pdf: jsPDF, lists: ConvertedList[] | null): void {
    const shown = (lists ?? []).filter((l) => l.rows.length);
    if (!shown.length) return;
    const left = this.options.marginLeft;
    const width = pdf.internal.pageSize.getWidth() - left - this.options.marginRight;
    const c2 = (v: number) => signedCoordinate(bankersRound(v, 2), 2);
    let y = 0;
    const newPage = (continued: boolean) => {
      pdf.addPage();
      this.addPageNumber(pdf, this.currentPage);
      this.currentPage++;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(14);
      pdf.text('CALCULATIONS', left, FIELD_BOOK_LAYOUT.titleY);
      pdf.setFontSize(11);
      pdf.text(`Conversion to metric of the original co-ordinates${continued ? ' (continued)' : ''}`, left, FIELD_BOOK_LAYOUT.titleY + 8);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      y = FIELD_BOOK_LAYOUT.titleY + 17;
    };
    const room = (h: number) => { if (y + h > 275) newPage(true); };
    const say = (text: string) => {
      const lines: string[] = pdf.splitTextToSize(text, width);
      room(lines.length * 4.5);
      for (const line of lines) { pdf.text(line, left, y); y += 4.5; }
    };
    const table = (heads: string[], at: number[], rows: string[][]) => {
      const head = () => {
        pdf.setFont('helvetica', 'bold');
        heads.forEach((h, i) => pdf.text(h, left + at[i], y, i ? { align: 'right' } : undefined));
        pdf.setDrawColor(180);
        pdf.line(left, y + 1.5, left + width, y + 1.5);
        pdf.setDrawColor(0);
        pdf.setFont('helvetica', 'normal');
        y += 6;
      };
      room(18);
      head();
      for (const r of rows) {
        if (y + 5.5 > 275) { newPage(true); head(); }
        r.forEach((t, i) => pdf.text(t, left + at[i], y, i ? { align: 'right' } : undefined));
        y += 5.5;
      }
      y += 2;
    };

    newPage(false);
    say('The original co-ordinates of the found beacons, used in the Beacon Comparison (SI 727 section 67(5)), are converted '
      + "to metres with the Surveyor-General's conversion factors. Metres = recorded figure x factor, to 2 decimal places. "
      + "The figures on this page are on the systems of the old surveys, not on the system of this survey.");
    y += 3;
    for (const l of shown) {
      const unit = UNIT_NAME[l.unit];
      const source = srReference(l.source);
      room(32);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10);
      for (const line of pdf.splitTextToSize(source, width)) { pdf.text(line, left, y); y += 5; }
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      say(l.unit === 'metre' ? 'Recorded in metres; no conversion is needed.' : `Recorded in ${unit.many}. 1 ${unit.one} = ${l.factor} m.`);
      y += 3;
      table(['Beacon', `Y (${unit.short})`, `X (${unit.short})`, 'Y (m)', 'X (m)'], [0, 62, 94, 130, 162],
        l.rows.map((r) => [r.name, c2(r.y), c2(r.x), c2(r.yM), c2(r.xM)]));
      if (l.carry) {
        const first = srReference(lists![0].source);
        say(`${source} is on an origin of its own. It is brought onto the system of ${first} through the beacons both surveys hold, `
          + `by a turn and a shift with no change of scale. Swing ${formatSwing(l.carry.swingSec)}.`);
        y += 3;
        table(['Common beacon', 'Y (m)', 'X (m)', 'Y there (m)', 'X there (m)', 'dY', 'dX'], [0, 56, 79, 106, 133, 149, 165],
          l.carry.common.map((k) => [k.here === k.there ? k.here : `${k.here} (there ${k.there})`, c2(k.yM), c2(k.xM), c2(k.yT), c2(k.xT), c2(k.dY), c2(k.dX)]));
        say('dY and dX: what is left at each common beacon after the turn and the shift.');
        y += 3;
        table(['Beacon', 'Y compared (m)', 'X compared (m)'], [0, 62, 94], l.rows.map((r) => [r.name, c2(r.yC), c2(r.xC)]));
      }
      y += 4;
    }
  }

  /**
   * MOST PROBABLE POSITION of each beacon the Beacon Comparison set aside: its original co-ordinates carried onto
   * this survey by the common shift and swing of the beacons adopted (a rigid fit, no change of scale). The
   * adopted beacons' differences from that fit are printed with it, as the measure of how well the position is
   * known; no limit is applied to them (SI 727 states none). Figures to 2 dp, banker's rounding, as the
   * Co-ordinate List.
   */
  private generateMostProbablePages(pdf: jsPDF, mp: MostProbableResult67 | null): void {
    if (!mp || !mp.positions.length) return;
    const left = this.options.marginLeft;
    const width = pdf.internal.pageSize.getWidth() - left - this.options.marginRight;
    const bottomY = 275;
    const c2 = (v: number) => signedCoordinate(bankersRound(v, 2), 2);
    let y = 0;
    const newPage = (continued: boolean) => {
      pdf.addPage();
      this.addPageNumber(pdf, this.currentPage);
      this.currentPage++;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(14);
      pdf.text('CALCULATIONS', left, FIELD_BOOK_LAYOUT.titleY);
      pdf.setFontSize(11);
      pdf.text(continued ? 'Most probable position of beacons set aside (continued)'
        : 'Most probable position of beacons set aside', left, FIELD_BOOK_LAYOUT.titleY + 8);
      y = FIELD_BOOK_LAYOUT.titleY + 17;
    };
    const room = (h: number) => { if (y + h > bottomY) newPage(true); };

    newPage(false);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    const swing = mp.swingSec;
    const intro = 'The Beacon Comparison (SI 727 section 67(5)) set aside the beacons below. The original co-ordinates of '
      + 'each are carried onto this survey by the common shift and swing of the found beacons adopted: a rigid fit of '
      + 'their original co-ordinates onto this survey\'s, with no change of scale. The adopted beacons\' differences '
      + 'from the fit show how well the position is known; SI 727 sets no limit on them.';
    for (const line of pdf.splitTextToSize(intro, width)) { pdf.text(line, left, y); y += 4.5; }
    y += 2;
    pdf.text(`Swing ${formatSwing(swing)}    Shift  dY ${c2(mp.shift.dY)}   dX ${c2(mp.shift.dX)}`
      + '    (survey = shift + original turned through the swing)', left, y);
    y += 9;

    // The beacons adopted, and how closely the fit carries each onto its surveyed position.
    const cols = [0, 20, 48, 78, 106, 136, 152];
    room(14 + mp.kept.length * 5.5);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.text('Beacons adopted', left, y);
    y += 6;
    pdf.setFontSize(9);
    ['Beacon', 'Survey Y', 'Survey X', 'Carried Y', 'Carried X', 'dY', 'dX'].forEach((h, i) => pdf.text(h, left + cols[i], y));
    pdf.text('Diff. m', left + width, y, { align: 'right' });
    pdf.setDrawColor(180);
    pdf.line(left, y + 1.5, left + width, y + 1.5);
    pdf.setDrawColor(0);
    pdf.setFont('helvetica', 'normal');
    y += 6;
    for (const k of mp.kept) {
      room(5.5);
      [k.name, c2(k.yS), c2(k.xS), c2(k.yF), c2(k.xF), c2(k.resY), c2(k.resX)].forEach((t, i) => pdf.text(t, left + cols[i], y));
      pdf.text(bankersRound(k.residual, 2).toFixed(2), left + width, y, { align: 'right' });
      y += 5.5;
    }
    y += 6;

    // Each beacon set aside: original, most probable, as found, and the difference.
    for (const p of mp.positions) {
      room(36);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10);
      pdf.text(p.name, left, y);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      const row = (label: string, a: string, b: string, dy: number) => {
        pdf.text(label, left + 4, y + dy);
        pdf.text(a, left + 48, y + dy);
        pdf.text(b, left + 90, y + dy);
      };
      row('Original', `Y ${c2(p.yH)}`, `X ${c2(p.xH)}`, 6);
      pdf.setFont('helvetica', 'bold');
      row('Most probable position', `Y ${c2(p.yP)}`, `X ${c2(p.xP)}`, 11);
      pdf.setFont('helvetica', 'normal');
      row('As found', `Y ${c2(p.yS)}`, `X ${c2(p.xS)}`, 16);
      row('As found - most probable', `dY ${c2(p.dY)}`, `dX ${c2(p.dX)}`, 21);
      pdf.text(`Distance ${bankersRound(p.distance, 2).toFixed(2)} m`, left + 132, y + 21);
      y += 31;
    }
  }

  /**
   * Generate Found Beacons section (matching template format)
   */
  private generateFoundBeaconsSection(
    pdf: jsPDF,
    surveyPoints: SurveyPoint[],
    fieldBookLookup: Record<string, string>
  ): void {
    // Filter found beacons
    const foundBeacons = surveyPoints.filter(p => 
      p.status.toLowerCase() === 'f' ||
      p.status.toLowerCase().includes('found')
    );
    
    if (foundBeacons.length === 0) return;
    
    pdf.addPage();
    this.addPageNumber(pdf, this.currentPage);
    
    // Section title
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.text('Found beacons', this.options.marginLeft, 30);
    
    // Generate table
    this.generateSimplePointTable(pdf, foundBeacons, fieldBookLookup, 45);
    
    this.currentPage++;
  }
  
  /**
   * Generate Placed Beacons section (matching template format)
   */
  private generatePlacedBeaconsSection(
    pdf: jsPDF,
    surveyPoints: SurveyPoint[],
    fieldBookLookup: Record<string, string>
  ): void {
    // Filter placed beacons
    const placedBeacons = surveyPoints.filter(p => 
      p.status.toLowerCase() === 'p' ||
      p.status.toLowerCase().includes('placed') ||
      p.status.toLowerCase().includes('peg')
    );
    
    if (placedBeacons.length === 0) return;
    
    pdf.addPage();
    this.addPageNumber(pdf, this.currentPage);
    
    // Section title
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.text('Placed beacons', this.options.marginLeft, 30);
    
    // Generate table
    this.generateSimplePointTable(pdf, placedBeacons, fieldBookLookup, 45);
    
    this.currentPage++;
  }
  
  /**
   * Generate simple point table (Point, Y, X, F.B) - matches template format
   */
  private generateSimplePointTable(
    pdf: jsPDF,
    points: SurveyPoint[],
    fieldBookLookup: Record<string, string>,
    startY: number
  ): void {
    let yPos = startY;
    
    // Table header
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.text('Point', this.options.marginLeft, yPos);
    pdf.text('Y', this.options.marginLeft + 40, yPos);
    pdf.text('X', this.options.marginLeft + 80, yPos);
    pdf.text('F.B', this.options.marginLeft + 120, yPos);
    
    yPos += 8;
    
    // Table rows
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    
    const maxY = pdf.internal.pageSize.getHeight() - 30;
    
    points.forEach((point, index) => {
      // Check if we need a new page
      if (yPos > maxY) {
        pdf.addPage();
        this.addPageNumber(pdf, this.currentPage);
        this.currentPage++;
        yPos = 30;
      }
      
      // Point ID
      pdf.text(point.pointId, this.options.marginLeft, yPos);
      
      // Y coordinate (3 decimal places) with explicit sign, like the CO-ORDINATE LIST
      pdf.text(signedCoordinate(point.y), this.options.marginLeft + 40, yPos);
      
      // X coordinate (3 decimal places) with explicit sign
      pdf.text(signedCoordinate(point.x), this.options.marginLeft + 80, yPos);
      
      // F.B (Field Book page)
      const fbPage = fieldBookLookup[point.pointId] || '-';
      pdf.text(fbPage, this.options.marginLeft + 120, yPos);
      
      yPos += 6;
    });
  }

  /**
   * Generate adjusted coordinates from survey data and duplicate analysis
   * This is the core output that feeds into the Coordinate List
   */
  private generateAdjustedCoordinates(
    surveyPoints: SurveyPoint[],
    duplicateAnalyses: DuplicateAnalysis[],
    fieldBookPageLookup: Record<string, string>
  ): AdjustedCoordinate[] {
    const adjustedCoordinates: AdjustedCoordinate[] = [];
    const duplicateMap = new Map<string, DuplicateAnalysis>();
    
    // Create map of duplicate analyses
    duplicateAnalyses.forEach(analysis => {
      duplicateMap.set(analysis.pointId, analysis);
    });
    
    // Every survey point name, so a conflict-split escape can never collide with a
    // genuine point (bnr-part8 — same rule the backend write doors use).
    const takenNames = new Set(surveyPoints.map(p => p.pointId));

    // Build one adjusted entry from a single observation (its own position).
    const fromObservation = (
      point: SurveyPoint,
      adjustment: AdjustedCoordinate['adjustment']
    ): AdjustedCoordinate => ({
      pointId: point.pointId,
      y: point.y,
      x: point.x,
      status: point.status,
      description: point.description,
      surveyDate: point.surveyDate,
      fieldBookPage: fieldBookPageLookup[point.pointId] || '-',
      calculationsPage: this.currentPage, // Will be updated in lookup
      adjustment,
    });
    
    // Get unique points (deduplicate)
    const uniquePoints = new Map<string, SurveyPoint>();
    surveyPoints.forEach(point => {
      if (!uniquePoints.has(point.pointId)) {
        uniquePoints.set(point.pointId, point);
      }
    });
    
    // Process each unique point
    uniquePoints.forEach((point, pointId) => {
      const duplicate = duplicateMap.get(pointId);
      
      if (duplicate && duplicate.withinTolerance) {
        // Same peg re-observed within the survey tolerance — certified mean (as today).
        adjustedCoordinates.push({
          pointId,
          y: duplicate.meanY,
          x: duplicate.meanX,
          status: point.status,
          description: point.description,
          surveyDate: point.surveyDate,
          fieldBookPage: fieldBookPageLookup[pointId] || '-',
          calculationsPage: this.currentPage, // Will be updated in lookup
          adjustment: {
            isDuplicate: true,
            observationCount: duplicate.observations.length,
            maxResidualY: duplicate.maxResidualY,
            maxResidualX: duplicate.maxResidualX,
            withinTolerance: true,
            method: 'mean'
          }
        });
        return;
      }

      if (duplicate && !duplicate.withinTolerance) {
        // Two DIFFERENT positions claim one name — the Calculations book flags this in
        // red, so the adjusted output must not erase it (bnr-part8: never average away a
        // conflict). Keep the first observation canonical and emit every extra as its own
        // point escaped `_dupl`, `_dupl2`, ... — mirroring the backend write doors so the
        // map shows both real positions.
        const [first, ...extras] = duplicate.observations;
        adjustedCoordinates.push(fromObservation(first, {
          isDuplicate: true,
          observationCount: duplicate.observations.length,
          maxResidualY: duplicate.maxResidualY,
          maxResidualX: duplicate.maxResidualX,
          withinTolerance: false,
          method: 'canonical'
        }));
        for (const extra of extras) {
          let escaped = `${pointId}_dupl`;
          let n = 1;
          while (takenNames.has(escaped)) escaped = `${pointId}_dupl${++n}`;
          takenNames.add(escaped);
          adjustedCoordinates.push(fromObservation({ ...extra, pointId: escaped }, {
            isDuplicate: true,
            observationCount: 1,
            maxResidualY: extra.y - first.y,
            maxResidualX: extra.x - first.x,
            withinTolerance: false,
            method: 'conflict'
          }));
        }
        return;
      }

      // Single observation - use as-is
      adjustedCoordinates.push(fromObservation(point, {
        isDuplicate: false,
        observationCount: 1,
        method: 'single'
      }));
    });
    
    return adjustedCoordinates.sort((a, b) => a.pointId.localeCompare(b.pointId));
  }

  /**
   * Create calculations page lookup map
   * Maps each point ID to its page number in Calculations Part 1
   * This is populated during generation as we track actual page numbers
   */
  private calculationsPageLookup: Record<string, number> = {};
  /** Pages (counted with the initial empty page) whose CALCULATIONS title is set at 25 mm, not 15. */
  private lowTitlePages = new Set<number>();
  
  private createCalculationsPageLookup(surveyPoints: SurveyPoint[]): Record<string, number> {
    // Return the lookup that was populated during generation
    return this.calculationsPageLookup;
  }
}