/**
 * The survey's S.R. number, once the Surveyor-General's office has issued it, for every document that prints one.
 *
 * It is entered once, with the other office numbers (Survey Plan step, or project setup), and saved on the project
 * (survey_projects.sr_no, projectInfo.srNo). The documents used to read other fields: the Report on Survey and the
 * Beacon Comparison read their own saved report's srNumber, the Co-ordinate List read nothing. So Brackenhurst's
 * diagrams printed S.R. 188/2026 while its Report on Survey, Co-ordinate List and Beacon Comparison printed
 * ".... / 2026". Every document now takes the number from here.
 */
import type { ReportOnSurveyData } from '../types/cadastral'

/** Values that mean "not issued yet". */
const NOT_ISSUED = /^(n\/?a|-+|\.+(\s*\/\s*\d{4})?|this survey)$/i

/** The first issued number among the candidates (the project's own first), or '' when none is issued yet. */
export function issuedSrNumber(...candidates: Array<string | null | undefined>): string {
  for (const c of candidates) {
    const v = String(c ?? '').trim()
    if (v && !NOT_ISSUED.test(v)) return v
  }
  return ''
}

/**
 * The report data with the issued S.R. number put in: the report's own number and the Beacon Comparison's
 * "Current Survey" (which reads "This Survey" until a number exists). Unchanged when none is issued.
 */
export function withIssuedSrNumber<T extends ReportOnSurveyData | null | undefined>(reportData: T, srNumber: string): T {
  if (!reportData || !srNumber) return reportData
  const out: any = { ...reportData, srNumber }
  const bc = (reportData as any).beaconComparison
  if (bc && (!bc.currentSRNumber || NOT_ISSUED.test(String(bc.currentSRNumber).trim()))) {
    out.beaconComparison = { ...bc, currentSRNumber: srNumber }
  }
  return out
}

/**
 * How every survey record document cites a survey record: "S.R. 10367, S.R. 70/94" -- one abbreviation, "S.R.",
 * throughout (the surveyor's instruction, Dec 2026). A bare number (or list of them) is an S.R.
 * number; a reference already naming its kind (SR, S.R., GP, Deed ...) is kept, with "SR" written "S.R.".
 */
export function srReference(ref: string): string {
  // A list of survey records names each one: "10367, 70/94" is "S.R. 10367, S.R. 70/94", not "S.R. 10367, 70/94".
  const parts = ref.split(/\s*[,;]\s*/).filter(Boolean);
  if (parts.length > 1) return parts.map(srReferenceOne).join(', ');
  return srReferenceOne(ref);
}

function srReferenceOne(ref: string): string {
  const r = ref.trim().replace(/^s\.?\s*r\.?\s*(no\.?)?\s*(?=\d)/i, '');
  if (r !== ref.trim()) return `S.R. ${r}`;
  return /^\d/.test(r) ? `S.R. ${r}` : r;
}


/**
 * An S.R. number as part of a file name: "236/2026" -> "236-2026". The slash used to be read as a folder break, so
 * the Report on Survey was saved as reports/236/2026_ReportOnSurvey.pdf, beside an older reports/ReportOnSurvey.pdf.
 */
export function srFileStem(sr: string | null | undefined, fallback: string): string {
  const s = String(sr ?? '').trim().replace(/\s*[\\/]+\s*/g, '-').replace(/[<>:"|?*]/g, '').replace(/\s+/g, '_');
  return s || fallback;
}

/**
 * The Complete Survey Record's file name, tagged with the issued S.R. number: "236-2026_Complete_Survey_Record.pdf".
 * Until the office issues a number (the record prints ".... / 2026"), the project's name tags it instead.
 * It was "Comprehensive_Latest.pdf" for every survey.
 */
export function completeSurveyRecordFileName(sr: string | null | undefined, projectName?: string | null): string {
  const issued = /\d\s*\//.test(String(sr ?? '')) || /^\s*\d+\s*$/.test(String(sr ?? ''));
  const tag = issued ? srFileStem(sr, 'Survey') : srFileStem(projectName, 'Survey');
  return `${tag}_Complete_Survey_Record.pdf`;
}
