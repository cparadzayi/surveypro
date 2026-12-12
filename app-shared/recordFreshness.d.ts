export interface FreshnessPoint {
  name: string
  /** As recorded: F, P, F/WS, ... An adopted beacon is found in the adopting survey. */
  status?: string | null
  y: number
  x: number
}

export interface FreshnessReportBeacon {
  beaconId: string
  status?: string
  /** False for a beacon the comparison set aside: it may since have been placed again at its most probable position. */
  adopted?: boolean
  currentCoordinates?: { y: number; x: number } | null
}

export interface FreshnessServitude {
  subjectId?: string | number | null
  adjoiningSubjectId?: string | number | null
  fromBeacon?: string | null
  toBeacon?: string | null
}

export interface FreshnessInput {
  /** The survey's points: the Co-ordinate List (coordinate_points) and the adopted beacons. */
  points: FreshnessPoint[]
  reportBeacons?: FreshnessReportBeacon[] | null
  servitudes?: FreshnessServitude[] | null
  /** Ids of the survey's parcels as they stand. */
  parcelIds?: Array<string | number>
  dsgSurveyOf?: string | null
  /** The line the DSG Certificate step composes from the survey as it stands (composeCertificateSurveyOf). */
  dsgSurveyOfNow?: string | null
}

export interface FreshnessResult {
  problems: string[]
}

export function recordFreshness(input: FreshnessInput, opts: { round2: (v: number) => number }): FreshnessResult
