/**
 * Is what the Complete Survey Record copies from earlier steps still true of the survey? The rule is
 * app-shared/recordFreshness.js (verify:print uses it too); this binds it to the frontend's banker's rounding.
 */
import { bankersRound } from '@/utils/dms'
import { recordFreshness as sharedFreshness } from '../../../app-shared/recordFreshness'
import type { FreshnessInput, FreshnessResult } from '../../../app-shared/recordFreshness'

export type { FreshnessInput, FreshnessResult, FreshnessPoint, FreshnessReportBeacon, FreshnessServitude } from '../../../app-shared/recordFreshness'

export function recordFreshness(input: FreshnessInput): FreshnessResult {
  return sharedFreshness(input, { round2: (v) => bankersRound(v, 2) })
}
