/**
 * The type of survey, chosen ONCE, in Project Setup (`survey_projects.survey_type`), and read from there by
 * every later step: the Report on Survey's "Purpose" (SI 727's subcategories (a)-(g), `reportPurpose.ts`),
 * the DSG Certificate's suggestions and the record. The two screens used to keep their own lists with their
 * own labels ("State Land" in Project Setup, "Subdivision of Private Land" in the report), and the report
 * saved its own choice, so one project could be State land in its setup and private land in its report.
 *
 * Listed in SI 727's order: (a)-(f), then what falls under (g) others.
 */
export const SURVEY_TYPES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'state-land', label: 'Subdivision of State Land' },
  { value: 'municipal-land', label: 'Subdivision of Municipal Land' },
  { value: 'private-land', label: 'Subdivision of Private Land' },
  { value: 'amended-title', label: 'Amended Title' },
  { value: 'servitude', label: 'Servitude' },
  { value: 'replacement', label: 'Replacement of Beacons' },
  { value: 'mining-lease', label: 'Mining Lease' },
  { value: 'subdivision', label: 'Subdivision (General)' },
  { value: 'other', label: 'Others' },
]

/** True for a value of the list (a project made elsewhere may hold "Cadastral" or nothing). */
export function isSurveyType(value: unknown): value is string {
  return typeof value === 'string' && SURVEY_TYPES.some((t) => t.value === value)
}

/** The list's label for a value; the value itself when it is not one of the list. */
export function surveyTypeLabel(value: string | null | undefined): string {
  return SURVEY_TYPES.find((t) => t.value === value)?.label ?? (value || '')
}

/**
 * The survey type a report states: the project's (Project Setup) when it is one of the list, else what
 * the report saved (a project from before this rule with no type in its setup keeps its report's).
 */
export function reportSurveyType(projectType: string | null | undefined, reportType: string | null | undefined): string {
  return isSurveyType(projectType) ? projectType : (reportType || '')
}

/** The report with its purpose type taken from the project (a copy; the report is not changed). */
export function withProjectSurveyType<T extends { purpose?: { type?: string } | null }>(
  report: T,
  projectType: string | null | undefined,
): T {
  if (!report || !isSurveyType(projectType) || report.purpose?.type === projectType) return report
  return { ...report, purpose: { ...(report.purpose ?? {}), type: projectType } } as T
}
