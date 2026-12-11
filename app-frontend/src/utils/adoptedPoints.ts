import { adoptedStatus } from '../../../app-shared/adoptedStatus'

/**
 * The survey's own coordinate points with its adopted beacons added (project_adopted_beacons: beacons carried
 * from a previous approved survey, cited by its S.R. number).
 *
 * An adopted beacon is never in coordinate_points (a re-import replaces that table wholesale), but it can still
 * be a corner of a stand or the far end of a connection: SR 237's stand 973 has 97Z, REMA, 1345A and SLE from
 * SR 236/2026, and its connection runs SLE -> DB. The Survey Plan screen matches every corner, connection and
 * area to its points by name or position, so without them the diagram lost those corners and the connection.
 *
 * A name the survey has itself is the survey's: the adopted row is left out. Adopted rows carry `adopted: true`
 * and their `sr_number`. The Co-ordinate List takes adopted beacons separately and must not be fed this list.
 */
export interface PointRow {
  name: string
  y: number
  x: number
  description?: string
  status?: string
  survey_date?: string
  adopted?: boolean
  sr_number?: string
}

export function withAdoptedPoints<T extends { name: string; y: number; x: number }>(
  points: T[],
  adopted: Array<{ point_name?: string | null; y: number | string; x: number | string; status?: string | null; description?: string | null; sr_number?: string | null; survey_date?: string | null }> | null | undefined,
): Array<T | PointRow> {
  const have = new Set(points.map(p => String(p?.name ?? '').trim()).filter(Boolean))
  const out: Array<T | PointRow> = [...points]
  for (const a of adopted ?? []) {
    const name = String(a?.point_name ?? '').trim()
    const y = Number(a?.y), x = Number(a?.x)
    if (!name || have.has(name) || !Number.isFinite(y) || !Number.isFinite(x)) continue
    have.add(name)
    out.push({
      name, y, x,
      description: String(a.description ?? ''),
      status: adoptedStatus(a.status), // found in this survey (app-shared/adoptedStatus.js)
      survey_date: a.survey_date ?? undefined,
      adopted: true,
      sr_number: a.sr_number ?? undefined,
    })
  }
  return out
}
