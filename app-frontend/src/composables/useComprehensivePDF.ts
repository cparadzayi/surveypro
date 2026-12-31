/**
 * Composable for generating Comprehensive_Latest PDF
 * Combines Calculations Part 1 + Area & Consistency sections
 * 
 * Single source of truth for comprehensive PDF generation across:
 * - MapLibreAreaView (Area Computation workflow)
 * - SurveyPlanMapView (Survey Plan export)
 */

import { useAreaConsistencyPDF } from './useAreaConsistencyPDF'
import { saveDocument } from '@/services/documentStorage'
import { listCoordinatePoints } from '@/services/spatial'
import type { Parcel } from './useAreaCompliance'
import { PDFDocument } from 'pdf-lib'
import { generateNarrativeReportOnSurveyPDF } from '@/utils/reportOnSurveyNarrativeGenerator'
import { isReportDataEmpty } from '@/utils/reportDataFromWorkflow'
import { completeSurveyRecordFileName } from '@/utils/srNumber'
import type { ReportOnSurveyData } from '@/types/cadastral'
import { buildDispensationCertificateBlob, type DispensationInput } from './useDispensationCertificate'
import { plansInOrder, savedCertificates, submittedPapers, type Enclosure } from '@/utils/recordEnclosures'
import { buildDSGCertificateBlob, type DSGCertificateData } from './useDSGCertificate'
import { checklistFilledLines, checklistFormBlob } from '@/utils/recordChecklistForm'
import { loadRecordChecklist } from '@/services/recordChecklist'

export interface NarrativeReportOptions {
  surveyorName: string
  licenseNumber: string
  firm: string
  address: string
  surveyDate: string
  surveyOf: string
  district?: string
  assistant?: string
  /** SI 727 para (5) results, stated in the report's Beacons on line paragraph. */
  alignment?: import('../../../app-shared/beaconAlignment').AlignmentResult[]
  /** The Lo system (central meridian) the "Survey based on" line states. */
  loZone?: number | string | null
  /** The survey's field data: the found beacons' sentence names only the kinds found (beacons, stations, RMs). */
  fieldPoints?: import('../utils/beaconAcceptanceNarrative').FieldPoint[]
  /** What the survey adopted from earlier surveys: see utils/adoptedBasis.ts. */
  adopted?: import('../utils/adoptedBasis').AdoptedBasis
}

export interface ComprehensivePDFOptions {
  computedParcels: Parcel[]
  calcPart1Blob: Blob
  projectName: string
  projectId: number  // Added for fetching coordinate points
  lastDisplayedPageNumber: number
  beaconLabels?: Array<{ parcelId: string; label: string; position: [number, number] }>
  workingDirectory?: string
  onNewParcels?: (parcels: Parcel[]) => Promise<void>
  skipParcelTracking?: boolean // Set to true for Survey Plan export (no parcel tracking needed)
  /** Narrative Report of Survey, appended at the very end; omit to skip it */
  reportData?: ReportOnSurveyData | null
  narrativeOptions?: NarrativeReportOptions
  /** Dispensation Certificate, appended after the narrative; omit to skip it */
  dispensation?: DispensationInput
  /** DSG Certificate (1/96), appended after the dispensation; omit to skip it */
  dsg?: DSGCertificateData
  /** The plans (each stand's Diagram, the Working Plan), appended last in this order; omit to leave them out */
  plans?: { label: string; blob: Blob }[]
  /** Annexures (e.g. the Beacon Comparison method), appended after the plans: the end of the record's own documents */
  annexures?: { label: string; blob: Blob }[]
  /** Everything else the cover letter lists, read from the project's folders (services/recordEnclosures.ts). */
  enclosures?: Enclosure[]
  /** The land and district headed on the Surveyor-General's checklist, made here unless `enclosures` holds the surveyor's own. */
  checklist?: { surveyOf: string; district?: string }
  /**
   * Asked before each slow stage and once more just before anything is written. Returning true stops
   * the run with `cancelled: true` and nothing saved. After the save has started it is not asked again:
   * a half-written record (file saved, parcels not marked) is worse than a finished one.
   */
  shouldCancel?: () => boolean
  /** Called once, just before the first write, so a UI can stop offering Cancel. */
  onSaveStart?: () => void
  /** The Lo system (central meridian), stated on every Area & Consistency page; defaults to narrativeOptions.loZone. */
  loZone?: number | string | null
}

export interface ComprehensivePDFResult {
  success: boolean
  /** True when the user cancelled before anything was saved. */
  cancelled?: boolean
  filePath?: string
  /** The name it was saved under: <S.R. number>_Complete_Survey_Record.pdf. */
  fileName?: string
  error?: string
  pdfBlob?: Blob
  areasOnlyBlob?: Blob
  /** The narrative section on its own, for the Reports folder copy */
  narrativeBlob?: Blob
  /** The dispensation certificate section on its own */
  dispensationBlob?: Blob
  /** The DSG certificate section on its own */
  dsgBlob?: Blob
  /** How the checklist was filled in, and what it leaves to the surveyor */
  checklistNotes?: string[]
}

/**
 * Append the narrative Report of Survey to the collated body.
 *
 * The report is not page-numbered in the record (it used to continue the numbering
 * after Areas). Nothing cross-references it, so this is a pure tail append.
 *
 * Returns the body unchanged (and no narrative blob) when there is no report data.
 */
export async function appendNarrativeReport(
  mergedPdfBytes: Uint8Array,
  areasOnlyBlob: Blob,
  calculationsEndPage: number,
  reportData: ReportOnSurveyData | null | undefined,
  narrativeOptions: NarrativeReportOptions | undefined
): Promise<{ merged: Uint8Array; narrativeBlob?: Blob }> {
  if (!reportData || isReportDataEmpty(reportData) || !narrativeOptions) {
    console.log('[ComprehensivePDF] ℹ️ No report data — skipping narrative Report of Survey')
    return { merged: mergedPdfBytes }
  }

  // The Report on Survey is a document of its own in the record and carries no page number
  // (areasOnlyBlob / calculationsEndPage used to set where its numbering started).
  void areasOnlyBlob; void calculationsEndPage
  console.log('[ComprehensivePDF] 📝 Appending Report of Survey (unnumbered)')

  const narrative = await generateNarrativeReportOnSurveyPDF(reportData, narrativeOptions)

  const bodyDoc = await PDFDocument.load(mergedPdfBytes)
  const narrativeDoc = await PDFDocument.load(await narrative.pdf.arrayBuffer())
  const copied = await bodyDoc.copyPages(narrativeDoc, narrativeDoc.getPageIndices())
  copied.forEach((page) => bodyDoc.addPage(page))

  return { merged: await bodyDoc.save(), narrativeBlob: narrative.pdf }
}

/**
 * Append the Dispensation Certificate to the collated body.
 *
 * The certificate is a self-contained formal document (own "Page i of N"
 * numbering, SG approval block), so it rides as a pure tail append like the
 * narrative — nothing else in the record cross-references it.
 *
 * Returns the body unchanged (and no blob) when no dispensation inputs are given.
 */
export async function appendDispensationCertificate(
  mergedPdfBytes: Uint8Array,
  dispensation: DispensationInput | undefined
): Promise<{ merged: Uint8Array; dispensationBlob?: Blob }> {
  if (!dispensation) {
    console.log('[ComprehensivePDF] ℹ️ No dispensation data — skipping Dispensation Certificate')
    return { merged: mergedPdfBytes }
  }
  console.log('[ComprehensivePDF] 📑 Appending Dispensation Certificate...')
  const { blob } = await buildDispensationCertificateBlob(dispensation)
  const bodyDoc = await PDFDocument.load(mergedPdfBytes)
  const certDoc = await PDFDocument.load(await blob.arrayBuffer())
  const copied = await bodyDoc.copyPages(certDoc, certDoc.getPageIndices())
  copied.forEach((page) => bodyDoc.addPage(page))
  return { merged: await bodyDoc.save(), dispensationBlob: blob }
}

/**
 * Append the DSG Certificate (1/96) to the collated body.
 *
 * Like the dispensation certificate, the DSG form is a self-contained formal
 * document, so it rides as a pure tail append — nothing cross-references it.
 *
 * Returns the body unchanged (and no blob) when no certificate data is given.
 */
export async function appendDSGCertificate(
  mergedPdfBytes: Uint8Array,
  dsg: DSGCertificateData | undefined
): Promise<{ merged: Uint8Array; dsgBlob?: Blob }> {
  if (!dsg) {
    console.log('[ComprehensivePDF] ℹ️ No DSG certificate data — skipping DSG Certificate')
    return { merged: mergedPdfBytes }
  }
  console.log('[ComprehensivePDF] 📄 Appending DSG Certificate (1/96)...')
  const { blob } = await buildDSGCertificateBlob(dsg)
  const bodyDoc = await PDFDocument.load(mergedPdfBytes)
  const certDoc = await PDFDocument.load(await blob.arrayBuffer())
  const copied = await bodyDoc.copyPages(certDoc, certDoc.getPageIndices())
  copied.forEach((page) => bodyDoc.addPage(page))
  return { merged: await bodyDoc.save(), dsgBlob: blob }
}

/**
 * Append the plans (each stand's Diagram, then the Working Plan) at the end of the record, each page at its own
 * paper size (A4 or A3). Self-contained sheets that nothing in the record cross-references, so a pure tail append.
 */
export async function appendPlans(
  mergedPdfBytes: Uint8Array,
  plans: { label: string; blob: Blob }[] | undefined
): Promise<Uint8Array> {
  if (!plans || plans.length === 0) return mergedPdfBytes
  const bodyDoc = await PDFDocument.load(mergedPdfBytes)
  for (const plan of plans) {
    console.log(`[ComprehensivePDF] 🗺️ Appending ${plan.label}...`)
    const planDoc = await PDFDocument.load(await plan.blob.arrayBuffer())
    const copied = await bodyDoc.copyPages(planDoc, planDoc.getPageIndices())
    copied.forEach((page) => bodyDoc.addPage(page))
  }
  return bodyDoc.save()
}

/**
 * Close the record with the papers submitted with it. Their pages are noted in the PDF's keywords, because the figures on
 * them are other surveys': `npm run verify:print` holds only the record's own pages to this survey's co-ordinates.
 */
export async function appendSubmittedPapers(recordBytes: Uint8Array, papers: { label: string; blob: Blob }[]): Promise<Uint8Array> {
  if (!papers.length) return recordBytes
  const before = (await PDFDocument.load(recordBytes)).getPageCount()
  const doc = await PDFDocument.load(await appendPlans(recordBytes, papers))
  doc.setKeywords([`submitted-papers:${before + 1}-${doc.getPageCount()}`])
  return doc.save()
}

/**
 * Check the record just saved against the Surveyor-General's form, read back as it was printed, and save it again with
 * the form filled in. Whatever goes wrong, the saved record stands, with a blank form to be filled in by hand.
 */
export async function fillChecklist(input: {
  projectId: number; workingDirectory: string; fileName: string; filePath?: string
  heading: { surveyOf: string; district?: string }; ownDocuments: Uint8Array; papers: { label: string; blob: Blob }[]
}): Promise<{ blob?: Blob; notes: string[] }> {
  const blank = (why: string) => ({ notes: [`⚠ The checklist is blank: ${why}. Fill it in by hand, or make the record again.`] })
  try {
    const { form, record, project } = await loadRecordChecklist(input.projectId)
    const saved = (input.filePath ?? input.fileName).split(/[\\/]/).pop()
    if (!form || record?.name !== saved) return blank('the saved record could not be read back')
    const bytes = await appendSubmittedPapers(input.ownDocuments, [
      { label: 'Checklist', blob: checklistFormBlob({ ...input.heading, sections: form.sections, project }) }, ...input.papers,
    ])
    const blob = new Blob([bytes as any], { type: 'application/pdf' })
    const result = await saveDocument({
      workingDirectory: input.workingDirectory, documentType: 'calculations-part1', fileName: input.fileName, pdfBlob: blob, overwrite: true,
    })
    return result.success ? { blob, notes: checklistFilledLines(form.sections) } : blank(`the filled-in form could not be saved (${result.error})`)
  } catch (error) {
    console.error('[ComprehensivePDF] checklist not filled in:', error)
    return blank('the record could not be checked')
  }
}

/**
 * Generate Comprehensive_Latest PDF with Calculations Part 1 + Area & Consistency
 * 
 * @param options - Configuration options for PDF generation
 * @returns Result object with success status and file path
 */
export async function generateComprehensiveLatestPDF(
  options: ComprehensivePDFOptions
): Promise<ComprehensivePDFResult> {
  const {
    computedParcels,
    calcPart1Blob,
    projectName,
    projectId,
    lastDisplayedPageNumber,
    beaconLabels = [],
    workingDirectory,
    onNewParcels,
    skipParcelTracking = false,
    reportData,
    narrativeOptions,
    dispensation,
    dsg,
    plans,
    annexures,
    enclosures = [],
    checklist,
    shouldCancel,
    onSaveStart,
    loZone = narrativeOptions?.loZone ?? null,
  } = options
  const cancelResult: ComprehensivePDFResult = { success: false, cancelled: true }
  const stopRequested = () => shouldCancel?.() === true

  try {
    console.log('[ComprehensivePDF] 📄 Generating Comprehensive_Latest PDF...')
    console.log('[ComprehensivePDF] 📊 Last displayed page number:', lastDisplayedPageNumber)
    console.log('[ComprehensivePDF] 📊 Total parcels:', computedParcels.length)

    if (computedParcels.length === 0) {
      return {
        success: false,
        error: 'No parcels to include in PDF. Please digitize at least one parcel first.'
      }
    }

    // Load coordinate points for spatial matching of beacon names
    console.log('[ComprehensivePDF] 📍 Loading coordinate points for project:', projectId)
    const coordinatePoints = await listCoordinatePoints(projectId)
    if (stopRequested()) return cancelResult
    console.log(`[ComprehensivePDF] 📍 Loaded ${coordinatePoints.length} coordinate points for beacon name matching`)

    // Use the existing PDF generation composable to create Area & Consistency section
    // and merge it with Calculations Part 1
    const { generateAreaConsistencyPDF } = useAreaConsistencyPDF()

    // Generate merged PDF with continuous page numbering
    const areaResult = await generateAreaConsistencyPDF(
      computedParcels,
      projectName,
      calcPart1Blob,
      lastDisplayedPageNumber,
      beaconLabels,
      coordinatePoints,  // Pass coordinate points for spatial matching
      loZone,
    )

    if (stopRequested()) return cancelResult
    if (!areaResult) {
      return {
        success: false,
        error: 'PDF generation returned no data'
      }
    }

    const areasOnlyBlob = areaResult.areasOnly

    // Fold the narrative Report of Survey in at the very bottom of the record.
    const withNarrative = await appendNarrativeReport(
      areaResult.merged,
      areasOnlyBlob,
      lastDisplayedPageNumber,
      reportData,
      narrativeOptions
    )
    const mergedPdfBytes = withNarrative.merged
    const narrativeBlob = withNarrative.narrativeBlob

    // Fold the Dispensation Certificate in at the very bottom of the record.
    const withDispensation = await appendDispensationCertificate(withNarrative.merged, dispensation)
    const withDSG = await appendDSGCertificate(withDispensation.merged, dsg)
    // The annexures follow the plans, and the submitted papers close the record (tail appends: nothing cross-references them).
    const ownDocuments = await appendPlans(withDSG.merged, [
      ...savedCertificates(enclosures), ...plansInOrder(plans ?? [], enclosures), ...(annexures ?? []),
    ])
    const papers = submittedPapers(enclosures)
    const makesForm = checklist && !papers.some((p) => p.label === 'Checklist') ? checklist : null
    // The form is filled in from the record as printed, which has to be saved first: until then it is blank.
    const finalMergedBytes = await appendSubmittedPapers(ownDocuments, makesForm
      ? [{ label: 'Checklist', blob: checklistFormBlob({ ...makesForm, sections: null }) }, ...papers] : papers)
    const dispensationBlob = withDispensation.dispensationBlob
    const dsgBlob = withDSG.dsgBlob

    console.log('[ComprehensivePDF] ✅ PDF generated successfully')

    // The last point at which stopping leaves everything as it was.
    if (stopRequested()) return cancelResult
    onSaveStart?.()

    // Create blob
    const blob = new Blob([finalMergedBytes as any], { type: 'application/pdf' })
    const filename = completeSurveyRecordFileName(reportData?.srNumber, projectName)

    // Save to project folder if working directory provided
    if (workingDirectory) {
      console.log('[ComprehensivePDF] 💾 Saving to Calculations folder...')

      const saveResult = await saveDocument({
        workingDirectory,
        documentType: 'calculations-part1',
        fileName: filename,
        pdfBlob: blob,
        // The Complete Survey Record is a rolling snapshot — regenerating must
        // replace the previous one rather than 409 on the overwrite gate.
        overwrite: true
      })

      if (saveResult.success) {
        console.log('[ComprehensivePDF] ✅ Saved to:', saveResult.filePath)

        const filled = makesForm
          ? await fillChecklist({ projectId, workingDirectory, fileName: filename, filePath: saveResult.filePath, heading: makesForm, ownDocuments, papers })
          : null

        // Mark new parcels as included in PDF (only for Area Computation workflow)
        if (!skipParcelTracking && onNewParcels) {
          await onNewParcels(computedParcels)
        }

        return {
          success: true,
          filePath: saveResult.filePath,
          checklistNotes: filled?.notes,
          pdfBlob: filled?.blob ?? blob,
          areasOnlyBlob,
          narrativeBlob,
          dispensationBlob,
          dsgBlob,
          fileName: filename
        }
      } else {
        console.error('[ComprehensivePDF] ❌ Failed to save PDF:', saveResult.error)
        
        // Return blob for download fallback. saveResult.error is already a
        // complete, actionable message from the backend (e.g. the file is open
        // in another program), so surface it verbatim rather than re-wrapping.
        return {
          success: false,
          error: saveResult.error,
          pdfBlob: blob,
          narrativeBlob,
          dispensationBlob,
          dsgBlob,
          fileName: filename
        }
      }
    } else {
      // No working directory - return blob for download
      console.log('[ComprehensivePDF] ℹ️ No working directory - returning blob for download')
      
      return {
        success: true,
        pdfBlob: blob,
        areasOnlyBlob,
        narrativeBlob,
        dispensationBlob,
        dsgBlob,
        fileName: filename
      }
    }
  } catch (error: any) {
    console.error('[ComprehensivePDF] ❌ Error generating comprehensive PDF:', error)
    return {
      success: false,
      error: error.message || 'Unknown error occurred'
    }
  }
}

/**
 * Composable export
 */
export function useComprehensivePDF() {
  return {
    generateComprehensiveLatestPDF
  }
}
