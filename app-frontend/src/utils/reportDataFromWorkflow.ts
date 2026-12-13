/**
 * Adapter: cadastral workflow state → ReportOnSurveyData.
 *
 * Both the Beacon Comparison Report and the narrative Report of Survey are built
 * from workflow state at collation time, so the collated document never depends
 * on the user having visited the Report on Survey step. Two shapes are supported:
 *   - in-memory workflow state (CadastralStandardView / MapLibreAreaView)
 *   - backend workflow_state (SurveyPlanMapView), where the report lives under
 *     step_data['report-on-survey'].report_data
 */

import type { ReportOnSurveyData } from '../types/cadastral';
import { withProjectSurveyType } from './surveyTypes';

/**
 * Pull the report data out of whichever workflow shape was passed in. The purpose's survey type is
 * Project Setup's (`projectSurveyType`) when that is one of the list, whatever the report saved
 * (utils/surveyTypes.ts), so the record states the type the project was set up with.
 */
export function buildReportDataFromWorkflow(
  workflowState: any,
  projectSurveyType?: string | null
): ReportOnSurveyData | null {
  if (!workflowState) return null;

  const report = workflowState.reportOnSurvey
    ?? workflowState.step_data?.['report-on-survey']?.report_data;
  if (report) return withProjectSurveyType(report as ReportOnSurveyData, projectSurveyType);

  return null;
}

/**
 * True when the report carries nothing worth printing — no beacons, no purpose,
 * and no comments. Callers use this to skip the narrative append entirely.
 */
export function isReportDataEmpty(
  reportData: ReportOnSurveyData | null | undefined
): boolean {
  if (!reportData) return true;

  const hasBeacons = (reportData.beacons?.length || 0) > 0;
  const hasPurpose =
    !!reportData.purpose?.type?.trim() || !!reportData.purpose?.reference?.trim();
  const hasComments = !!reportData.unusualOccurrences?.trim();

  return !hasBeacons && !hasPurpose && !hasComments;
}
