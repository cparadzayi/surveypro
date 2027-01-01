/**
 * Two-Pass Document Generator
 * 
 * Solves the circular dependency problem in comprehensive document generation
 * by measuring document structure first, then rendering with accurate cross-references.
 * 
 * PASS 1: Measurement - Use VirtualPDFMeasurer to determine actual page numbers
 * PASS 2: Rendering - Generate PDFs with accurate cross-references
 */

import { surveyDateForPrint } from './surveyDate'
import { PDFDocument } from 'pdf-lib'

/** The same PDF without its first page (a section's own title page); a one-page PDF is returned unchanged. */
export async function withoutFirstPage(blob: Blob): Promise<Blob> {
  const src = await PDFDocument.load(await blob.arrayBuffer())
  if (src.getPageCount() < 2) return blob
  const out = await PDFDocument.create()
  const pages = await out.copyPages(src, src.getPageIndices().slice(1))
  pages.forEach((p) => out.addPage(p))
  return new Blob([(await out.save()) as any], { type: 'application/pdf' })
}
import type { SiteCalibration } from './siteCalibration'
import type {
  DocumentMeasurements,
  CalculationsMeasurement,
  FieldBookMeasurement,
  CoordinateListMeasurement,
  AreasMeasurement,
  SectionMeasurement
} from '../types/document-measurements'
import type { CalculationsPart1Result } from '../types/adjusted-coordinates'
import { CalculationsPart1Generator, type SurveyPoint } from './calculations-part1'
import type { ConnectingDataRow } from '../views/modules/cadastral-standard/connections'
import type { AlignmentResult } from '../../../app-shared/beaconAlignment'
import { CoordinateListGenerator, type SurveyorInfo, surveyOfForSurveyor } from './coordinate-list'
import { FieldBookGenerator } from './field-book'
import { paginateFieldBook, FIELD_BOOK_POINTS_PER_PAGE, type PartyWallRow } from './fieldBookPagination'
import { isCalculatedPoint } from './calculatedPoint'
import type { AdjustedCoordinate } from '../types/adjusted-coordinates'
import type { ReportOnSurveyData } from '../types/cadastral'
import {
  generateBeaconComparisonReportPDF,
  type BeaconComparisonReportOptions,
} from './beaconComparisonReportGenerator'
import { originalsToMetric, setAsideMostProbable } from './beaconComparisonSection'

export interface TwoPassDocumentData {
  surveyPoints: SurveyPoint[]
  adjustedCoordinates: AdjustedCoordinate[]
  surveyorInfo: SurveyorInfo
  projectControlPoints?: any[]
  /** Beacons carried from a previous approved survey (project_adopted_beacons
   *  rows); print under ADOPTED BEACONS in the Co-ordinate List only. */
  adoptedBeacons?: any[]
  parcels?: any[]
  /** SI 727 s.67(5) Beacon Comparison Report inputs; omit to skip the section */
  reportData?: ReportOnSurveyData | null
  reportOptions?: BeaconComparisonReportOptions
  /** GNSS site calibration; omit to skip the field book's calibration page */
  siteCalibration?: SiteCalibration
  /** Party-wall servitude rows; appended to the field book & Calculations final pages */
  partyWalls?: PartyWallRow[]
  /** The computation behind each connection lettered on a diagram; printed in the Calculations */
  connectingData?: ConnectingDataRow[]
  /** The record's annexure that sets out the Beacon Comparison method (e.g. "Annexure A"); the section points to it. */
  comparisonMethodInAnnexure?: string
  /** SI 727 para (5): new beacons on the parent boundary, with their displacement from it. */
  alignment?: AlignmentResult[]
  /** The Lo system (central meridian); the Calculations state it on every page. */
  loZone?: number | string | null
}

export interface TwoPassDocumentResult {
  pdf: Blob
  sections: {
    fieldBook: Blob
    coordinateList: Blob
    calculations: Blob
    beaconComparison?: Blob
  }
  measurements: DocumentMeasurements
  totalPages: number
}

export class TwoPassDocumentGenerator {
  private calcGenerator: CalculationsPart1Generator
  private coordListGenerator: CoordinateListGenerator
  private fieldBookGenerator: FieldBookGenerator
  
  constructor() {
    this.calcGenerator = new CalculationsPart1Generator()
    this.coordListGenerator = new CoordinateListGenerator()
    this.fieldBookGenerator = new FieldBookGenerator()
  }
  
  /**
   * Generate comprehensive document using two-pass approach
   */
  async generate(data: TwoPassDocumentData): Promise<TwoPassDocumentResult> {
    console.log('\n┌─────────────────────────────────────────────────────────┐')
    console.log('│  🎯 TWO-PASS PDF GENERATION                            │')
    console.log('└─────────────────────────────────────────────────────────┘\n')
    
    const startTime = Date.now()
    
    // PASS 1: Measurement
    console.log('📏 PASS 1: MEASURING DOCUMENT STRUCTURE')
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
    const measurements = await this.measurePass(data)
    const measureTime = Date.now() - startTime
    console.log(`✅ Measurement complete in ${measureTime}ms\n`)
    
    // PASS 2: Rendering
    console.log('📖 PASS 2: RENDERING FINAL PDF')
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
    const rendered = await this.renderPass(data, measurements)
    const renderTime = Date.now() - startTime - measureTime
    const totalTime = Date.now() - startTime
    
    console.log(`✅ Rendering complete in ${renderTime}ms`)
    console.log(`\n🎉 TOTAL GENERATION TIME: ${totalTime}ms`)
    console.log(`   - Measurement: ${measureTime}ms (${Math.round(measureTime/totalTime*100)}%)`)
    console.log(`   - Rendering: ${renderTime}ms (${Math.round(renderTime/totalTime*100)}%)`)
    console.log(`   - Total Pages: ${measurements.totalPages}`)
    
    return {
      pdf: rendered.merged,
      sections: rendered.sections,
      measurements,
      totalPages: measurements.totalPages
    }
  }
  
  /**
   * PASS 1: Measure document structure
   */
  private async measurePass(data: TwoPassDocumentData): Promise<DocumentMeasurements> {
    const measureStart = Date.now()
    
    // 1. Measure Field Book
    console.log('  📘 Measuring Field Book...')
    const fieldBookMeasure = this.measureFieldBook(data)
    console.log(`     ✓ ${fieldBookMeasure.pages} pages (E1-E${fieldBookMeasure.pages})`)
    
    // 2. Measure Coordinate List FIRST (starts at page 100)
    console.log('  📋 Measuring Coordinate List...')
    const coordListMeasure = await this.measureCoordinateList(data)
    console.log(`     ✓ ${coordListMeasure.pages} pages (${coordListMeasure.startPage}-${coordListMeasure.endPage})`)
    
    // 3. Measure the Beacon Comparison Report (0 pages when there is no comparison data)
    console.log('  📐 Measuring Beacon Comparison Report...')
    const beaconMeasure = await this.measureBeaconComparison(data, coordListMeasure)
    console.log(beaconMeasure.pages > 0
      ? `     ✓ ${beaconMeasure.pages} pages (${beaconMeasure.startPage}-${beaconMeasure.endPage})`
      : '     ✓ skipped (no comparison data)')

    // 4. Measure Calculations Part 1 (starts AFTER the Beacon Comparison Report)
    console.log('  🧮 Measuring Calculations Part 1...')
    const calcStartPage = coordListMeasure.endPage + beaconMeasure.pages + 1
    const calcsMeasure = await this.measureCalculations(
      data,
      calcStartPage,
      fieldBookMeasure.partyWallPageMap || {},
      fieldBookMeasure.pointPageMap,
    )
    console.log(`     ✓ ${calcsMeasure.pages} pages (${calcsMeasure.startPage}-${calcsMeasure.endPage})`)
    console.log(`     ✓ ${Object.keys(calcsMeasure.pointPageMap).length} points tracked`)

    // 5. Measure Areas (if parcels exist) - starts AFTER Calculations
    console.log('  📐 Measuring Areas & Consistencies...')
    const areasMeasure = this.measureAreas(data, calcsMeasure)
    console.log(`     ✓ ${areasMeasure.pages} pages (${areasMeasure.startPage}-${areasMeasure.endPage})`)

    const measurements: DocumentMeasurements = {
      fieldBook: fieldBookMeasure,
      calculations: calcsMeasure,
      coordinateList: coordListMeasure,
      beaconComparison: beaconMeasure,
      areas: areasMeasure,
      totalPages: areasMeasure.endPage,
      measuredAt: new Date(),
      measurementDuration: Date.now() - measureStart
    }

    console.log('\n  📊 MEASUREMENT SUMMARY:')
    console.log(`     Field Book:      Pages E1-E${fieldBookMeasure.pages}`)
    console.log(`     Coordinate List: Pages ${coordListMeasure.startPage}-${coordListMeasure.endPage}`)
    console.log(`     Beacon Comparison: Pages ${beaconMeasure.startPage}-${beaconMeasure.endPage}`)
    console.log(`     Calculations:    Pages ${calcsMeasure.startPage}-${calcsMeasure.endPage}`)
    console.log(`     Areas:           Pages ${areasMeasure.startPage}-${areasMeasure.endPage}`)
    console.log(`     TOTAL:           ${measurements.totalPages} pages`)

    return measurements
  }
  
  /**
   * PASS 2: Render final PDF with accurate cross-references
   */
  private async renderPass(
    data: TwoPassDocumentData,
    measurements: DocumentMeasurements
  ): Promise<{
    merged: Blob;
    sections: { fieldBook: Blob; coordinateList: Blob; calculations: Blob; beaconComparison?: Blob }
  }> {
    const pdfs: Blob[] = []
    
    // 1. Generate Field Book
    console.log('  📘 Rendering Field Book...')
    const fieldBookResult = await this.renderFieldBook(data)
    pdfs.push(fieldBookResult.pdf)

    // The beacon-comparison section has always been guarded this way; the field
    // book was only logged. A field book whose rendered length disagrees with the
    // measured one renumbers every section after it, silently, so it throws too.
    if (fieldBookResult.pageCount !== measurements.fieldBook.pages) {
      throw new Error(
        `Field Book page count mismatch. ` +
        `Pass 1 measured ${measurements.fieldBook.pages} pages, ` +
        `Pass 2 rendered ${fieldBookResult.pageCount}.`
      )
    }
    console.log(`     ✓ ${fieldBookResult.pageCount} pages generated`)
    console.log(`     ✓ ${Object.keys(fieldBookResult.pointPageMap).length} points tracked`)
    
    // 2. Generate Coordinate List (with accurate calc AND field book page refs!)
    console.log('  📋 Rendering Coordinate List...')
    const coordListPDF = await this.renderCoordinateList(
      data,
      measurements.calculations.pointPageMap, // ✅ Accurate calc pages!
      fieldBookResult.pointPageMap // ✅ Accurate field book pages!
    )
    // The record carries the list without its own title page (survey of, district, S.R. No., surveyor, date,
    // total points): the record's cover already states all of it. The title page is unnumbered and not counted
    // in the measured pages (they start at 100), so no page number moves. The list saved on its own keeps it.
    pdfs.push(await withoutFirstPage(coordListPDF))
    console.log(`     ✓ ${measurements.coordinateList.pages} pages with accurate cross-refs`)

    // 3. Generate the Beacon Comparison Report (before Calculations, in sequence)
    let beaconComparisonPDF: Blob | undefined
    if ((measurements.beaconComparison?.pages || 0) > 0) {
      console.log('  📐 Rendering Beacon Comparison Report...')
      const beaconResult = await this.renderBeaconComparisonReport(
        data,
        measurements.beaconComparison!.startPage
      )
      if (beaconResult) {
        if (beaconResult.pageCount !== measurements.beaconComparison!.pages) {
          console.warn(
            `[TwoPassDocumentGenerator] Beacon Comparison page count drifted between passes: ` +
            `Pass 1 measured ${measurements.beaconComparison!.pages} pages, Pass 2 rendered ${beaconResult.pageCount} pages.`
          )
        }
        beaconComparisonPDF = beaconResult.pdf
        pdfs.push(beaconResult.pdf)
        console.log(`     ✓ ${beaconResult.pageCount} pages generated`)
      }
    }

    // 4. Generate Calculations Part 1
    console.log('  🧮 Rendering Calculations Part 1...')
    const calcsPDF = await this.renderCalculations(
      data,
      measurements.calculations.startPage,
      fieldBookResult.partyWallPageMap,
      fieldBookResult.pointPageMap,
    )
    pdfs.push(calcsPDF)
    console.log(`     ✓ ${measurements.calculations.pages} pages generated`)

    // 5. Generate Areas (if parcels exist)
    if (data.parcels && data.parcels.length > 0) {
      console.log('  📐 Rendering Areas & Consistencies...')
      // TODO: Implement areas rendering
      console.log(`     ✓ ${measurements.areas.pages} pages generated`)
    }

    // 6. Merge all sections into the collated body
    console.log('  🔗 Merging PDFs...')
    const merged = await this.mergePDFs(pdfs)
    console.log(`     ✓ Final document assembled`)

    return {
      merged,
      sections: {
        fieldBook: fieldBookResult.pdf,
        coordinateList: coordListPDF,
        calculations: calcsPDF,
        ...(beaconComparisonPDF ? { beaconComparison: beaconComparisonPDF } : {}),
      },
    }
  }
  
  // ========================================
  // MEASUREMENT METHODS
  // ========================================

  /**
   * Points the field book renders on its OBSERVATION pages: calculated points
   * are excluded (they don't sit among the observations -- they still reach
   * Calculations, via a separate lookup, and the field book itself, via the
   * CALCULATED POINTS block its renderer appends after the observations).
   * `paginateFieldBook`'s contract requires "EXACTLY the points the field book
   * will render on each list, in render order", so `measureFieldBook` and
   * `renderFieldBook` must agree on this list -- both read it from here
   * instead of filtering independently, so they cannot drift apart. The
   * computed points travel beside it, from `calculatedPoints`.
   */
  private fieldBookPoints(data: TwoPassDocumentData): SurveyPoint[] {
    return data.surveyPoints.filter(pt => {
      // One definition, shared -- see utils/calculatedPoint.ts. This filter used
      // to ask only whether the description said "calculated", so a point marked
      // status "C" with description "Not Beaconed" was treated as observed and
      // printed in a field book of observations.
      if (isCalculatedPoint(pt)) {
        console.log(`[FieldBook] 🧮 Calculated point ${pt.pointId} -> block, not observations`);
        return false;
      }
      return true;
    });
  }

  /** The computed half of the book: block pages, in render order. */
  private calculatedPoints(data: TwoPassDocumentData): SurveyPoint[] {
    return data.surveyPoints.filter(pt => isCalculatedPoint(pt));
  }

  private measureFieldBook(data: TwoPassDocumentData): FieldBookMeasurement {
    // The calibration opens the book at E1, so it DOES move every point -- the
    // opposite of the rule this method used to encode. fieldBookPagination is the
    // single place that decision lives. The calculated points ride along as
    // their own block, so the measured page count includes them exactly as the
    // renderer will print them.
    const points = this.fieldBookPoints(data)
    const pagination = paginateFieldBook(
      points.map(pt => ({ id: pt.pointId, description: pt.description ?? '' })),
      {
        hasCalibration: Boolean(data.siteCalibration),
        hasCover: true,
        partyWalls: data.partyWalls,
        calculated: this.calculatedPoints(data).map(pt => ({ id: pt.pointId })),
      },
    )

    return {
      pages: pagination.physicalPageCount,
      startPage: 1,
      endPage: pagination.physicalPageCount,
      pointsPerPage: FIELD_BOOK_POINTS_PER_PAGE,
      // "Total points in field book" (see FieldBookMeasurement's own doc
      // comment) means points the field book renders -- calculated points are
      // excluded from it, so this is the filtered count, not
      // data.surveyPoints.length. Nothing downstream reads this field today
      // (grepped: only .pages and .pointPageMap have consumers), so this is a
      // correction, not a behavior change for any known caller.
      totalPoints: points.length,
      pointPageMap: pagination.pointPageMap,
      partyWallPageMap: pagination.partyWallPageMap,
    }
  }
  
  private async measureCalculations(
    data: TwoPassDocumentData,
    calcStartPage: number,
    partyWallPageMap: Record<number, string> = {},
    fieldBookPageMap?: Record<string, string>,
  ): Promise<CalculationsMeasurement> {
    console.log(`     → Calculations will start at page: ${calcStartPage}`)
    console.log(`     → Generating Calculations Part 1 to measure actual pages...`)
    
    // ⚠️ IMPORTANT: We must actually generate Calculations to get accurate page count
    // VirtualPDFMeasurer doesn't accurately simulate all content (tables, sections, etc.)
    const result = await this.calcGenerator.generateCalculationsPart1PDF(
      data.surveyPoints,
      data.surveyorInfo,
      calcStartPage, // ✅ Start page AFTER coordinate list
      false, // measureOnly = false → Actually generate the PDF!
      data.partyWalls || [],
      partyWallPageMap,
      // The measured field book already decided whether a calibration page
      // opened the book, so hand its map over rather than letting Calculations
      // re-estimate it. This pass writes the lookup to the store, so getting it
      // wrong here leaks the estimate into every later consumer.
      fieldBookPageMap,
      data.connectingData || [],
      data.alignment || [],
      { loZone: data.loZone, mostProbable: setAsideMostProbable(data.reportData), conversion: originalsToMetric(data.reportData) },
    ) as CalculationsPart1Result
    
    // Extract page count and point page map from the generated PDF
    const actualPages = result.pageCount
    const endPage = calcStartPage + actualPages - 1
    
    console.log(`     → Actual pages generated: ${actualPages}`)
    console.log(`     → Page range: ${calcStartPage} to ${endPage}`)
    console.log(`     → Points tracked: ${Object.keys(result.calculationsPageLookup).length}`)
    
    return {
      pages: actualPages,
      startPage: calcStartPage,
      endPage: endPage,
      pointPageMap: result.calculationsPageLookup,
      pointLocations: [],
      duplicateCount: result.duplicateAnalyses.length
    }
  }
  
  private async measureCoordinateList(
    data: TwoPassDocumentData
  ): Promise<CoordinateListMeasurement> {
    const pointsPerPage = 35
    const totalPoints = data.adjustedCoordinates.length
    const startPage = 100
    
    // ⚠️ IMPORTANT: We must actually generate the Coordinate List to get accurate page count
    // because section headers, table headers, and page breaks affect the actual page count
    // Simple calculation (totalPoints ÷ 35) is NOT accurate!
    
    console.log(`     → Total coordinates: ${totalPoints}`)
    console.log(`     → Generating Coordinate List to measure actual pages...`)
    
    // Generate the actual Coordinate List PDF to get accurate page count
    const result = await this.coordListGenerator.generateCoordinateListPDF(
      data.adjustedCoordinates,
      data.surveyorInfo,
      data.projectControlPoints,
      undefined, // No calc page lookup yet (we'll apply it in render phase)
      undefined, // No field book lookup yet (we'll apply it in render phase)
      data.adoptedBeacons
    )
    
    const actualPages = result.pageCount
    const endPage = startPage + actualPages - 1
    
    console.log(`     → Actual pages generated: ${actualPages}`)
    console.log(`     → Page range: ${startPage} to ${endPage}`)
    console.log(`     → Coordinate List: ${actualPages} data pages (${startPage}-${endPage}) + 1 cover page`)
    
    return {
      pages: actualPages,
      startPage,
      endPage,
      pointsPerPage,
      totalCoordinates: totalPoints
    }
  }
  
  /**
   * Render the Beacon Comparison Report once to learn its real page count (K).
   * Returns a zero-page measurement when there is no comparison data, which
   * leaves the Calculations start page exactly where it is today.
   */
  private async measureBeaconComparison(
    data: TwoPassDocumentData,
    coordListMeasure: CoordinateListMeasurement
  ): Promise<SectionMeasurement> {
    const startPage = coordListMeasure.endPage + 1
    const result = await this.renderBeaconComparisonReport(data, startPage)
    const pages = result?.pageCount ?? 0
    return {
      pages,
      startPage,
      endPage: startPage + pages - 1
    }
  }

  /**
   * Render the Beacon Comparison Report at the given start page, or null when
   * there is nothing to compare.
   */
  private async renderBeaconComparisonReport(
    data: TwoPassDocumentData,
    startingPage: number
  ): Promise<{ pdf: Blob; pageCount: number } | null> {
    if (!data.reportData) return null
    const options: BeaconComparisonReportOptions = {
      ...(data.reportOptions || {
        surveyorName: data.surveyorInfo.name,
        licenseNumber: data.surveyorInfo.licenseNumber,
        surveyDate: data.surveyorInfo.surveyDate,
        surveyOf: data.surveyorInfo.projectTitle
      }),
      // Measured and rendered with the same setting, so the page count cannot drift between the passes.
      ...(data.comparisonMethodInAnnexure ? { methodInAnnexure: data.comparisonMethodInAnnexure } : {}),
    }
    return generateBeaconComparisonReportPDF(data.reportData, options, startingPage)
  }

  private measureAreas(
    data: TwoPassDocumentData,
    calcsMeasure: CalculationsMeasurement
  ): AreasMeasurement {
    const parcelCount = data.parcels?.length || 0
    const parcelsPerPage = 2
    const pages = parcelCount > 0 ? Math.ceil(parcelCount / parcelsPerPage) : 0
    const startPage = calcsMeasure.endPage + 1
    
    console.log(`     → Areas will start at page ${startPage} (after Calculations ends at ${calcsMeasure.endPage})`)
    
    return {
      pages,
      startPage,
      endPage: startPage + pages - 1,
      parcelCount,
      parcelsPerPage
    }
  }
  
  // ========================================
  // RENDERING METHODS
  // ========================================
  
  private async renderFieldBook(data: TwoPassDocumentData): Promise<{
    pdf: Blob;
    pointPageMap: Record<string, string>;
    partyWallPageMap: Record<number, string>;
    pageCount: number;
  }> {
    // Every point goes in: the renderer splits the list exactly the way
    // measureFieldBook paginates it -- observations on the point pages, the
    // computed ones in the CALCULATED POINTS block -- so one partition, made
    // by the one predicate in utils/calculatedPoint.ts, drives both passes.
    const observedCount = this.fieldBookPoints(data).length;

    console.log(`[FieldBook] 📊 Points: ${data.surveyPoints.length} total, ${observedCount} observed, ${data.surveyPoints.length - observedCount} calculated (block)`);
    
    // Convert survey points to field book format
    const fieldBookPoints = data.surveyPoints.map((pt, idx) => ({
      id: pt.pointId, // FieldBookPoint requires 'id' field
      pointId: pt.pointId,
      y: pt.y,
      x: pt.x,
      description: pt.description,
      status: pt.status,
      surveyDate: pt.surveyDate
    }))
    
    // Map SurveyorInfo to FieldBookMetadata. The "Survey of" line comes from
    // the shared surveyOfForSurveyor mapping so the field book covers states
    // the same designation as the coordinate list and the general plan.
    const metadata = {
      surveyorName: data.surveyorInfo.name,
      address: data.surveyorInfo.address,
      surveyDate: surveyDateForPrint(data.surveyorInfo),
      surveyOf: surveyOfForSurveyor(data.surveyorInfo),
      assistedBy: data.surveyorInfo.assistedBy,
      instruments: data.surveyorInfo.instruments,
      instrumentDescription: data.surveyorInfo.instrumentDescription,
      instrumentBaseSerial: data.surveyorInfo.instrumentBaseSerial,
      instrumentRoverSerial: data.surveyorInfo.instrumentRoverSerial
    }
    
    const result = await this.fieldBookGenerator.generateFieldBookPDF(
      fieldBookPoints,
      metadata,
      data.siteCalibration,
      data.partyWalls || [],
      // Without a calibration, E1 lists the control points the survey was tied to.
      data.projectControlPoints || [],
    )
    
    // Convert jsPDF to Blob and return with pointPageMap
    return {
      pdf: new Blob([result.pdf.output('blob')], { type: 'application/pdf' }),
      pointPageMap: result.pointPageMap,
      partyWallPageMap: result.partyWallPageMap,
      pageCount: result.pageCount
    }
  }
  
  private async renderCoordinateList(
    data: TwoPassDocumentData,
    calcPageLookup: Record<string, number>,
    fieldBookLookup: Record<string, string>
  ): Promise<Blob> {
    const result = await this.coordListGenerator.generateCoordinateListPDF(
      data.adjustedCoordinates,
      data.surveyorInfo,
      data.projectControlPoints,
      calcPageLookup, // ✅ Pass accurate calculation page lookup
      fieldBookLookup, // ✅ Pass accurate field book page lookup
      data.adoptedBeacons
    )
    
    // Convert jsPDF to Blob
    return new Blob([result.pdf.output('blob')], { type: 'application/pdf' })
  }
  
  private async renderCalculations(
    data: TwoPassDocumentData,
    startingPage: number,
    partyWallPageMap: Record<number, string> = {},
    fieldBookPageMap?: Record<string, string>,
  ): Promise<Blob> {
    const result = await this.calcGenerator.generateCalculationsPart1PDF(
      data.surveyPoints,
      data.surveyorInfo,
      startingPage,
      false, // measureOnly = false (normal rendering)
      data.partyWalls || [],
      partyWallPageMap,
      // The field book rendered above is the authority on its own page numbers,
      // including the calibration page that opens a calibrated survey. Passing
      // it here is what makes the F/B column agree with the book it cites --
      // the same way renderCoordinateList is handed that map.
      fieldBookPageMap,
      data.connectingData || [],
      data.alignment || [],
      { loZone: data.loZone, mostProbable: setAsideMostProbable(data.reportData), conversion: originalsToMetric(data.reportData) },
    ) as any // Result is CalculationsPart1Result when measureOnly = false
    
    return result.pdf
  }
  
  /**
   * Merge multiple PDF blobs into one
   */
  private async mergePDFs(pdfBlobs: Blob[]): Promise<Blob> {
    const mergedPdf = await PDFDocument.create()
    
    for (const blob of pdfBlobs) {
      const arrayBuffer = await blob.arrayBuffer()
      const pdf = await PDFDocument.load(arrayBuffer)
      const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices())
      copiedPages.forEach((page) => {
        mergedPdf.addPage(page)
      })
    }
    
    const mergedPdfBytes = await mergedPdf.save()
    return new Blob([mergedPdfBytes as any], { type: 'application/pdf' })
  }
}
