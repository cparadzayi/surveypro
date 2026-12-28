/**
 * Is what the Complete Survey Record copies from earlier steps still true of the survey?
 *
 * The record redraws most of itself from the project as it stands, but three sections are copied from what was
 * saved at their own step: the Report on Survey's beacon table (the Beacon Comparison's found beacons, saved by
 * Found Beacons Assessment), the DSG Certificate's text, and the Dispensation Certificate's servitudes. A re-import,
 * a beacon reclassified or a stand redrawn after that step leaves the copy stale, and it used to print as it was.
 *
 * The rounding (banker's, to 2 dp) is passed in as `round2`: each side has its one implementation
 * (app-frontend utils/dms.ts, app-backend utils/zim-geo.js) and this module adds no copy.
 *
 * Stateless, as the diagram redraw is: nothing is stamped when a step is saved; the copy is held to the current
 * data at the moment the record is made. Two kinds of answer:
 *  - `problems`: the copy says something the survey no longer says. The record is not made; each names the step
 *    to open and save again. The surveyor's own entries (conditions, acceptance, servitudes) are never rewritten.
 *  - The DSG Certificate's "Survey of" may be reworded by the surveyor, so its wording is not compared. What is held
 *    to the line the DSG step composes now: its stand numbers (a stand added or dropped since), and the land it
 *    names (the names and numbers in order, the district and generic words such as Stand, Lot, Township and "of"
 *    left out), so a certificate saved before the land was renamed is caught too (Testvale: "LOTS 1-2 OF TESTVALE
 *    OF LOT 7 OF TESTVALE" against "LOTS 1-2 OF LOT 7 OF TESTVALE", the same numbers).
 *
 * A found point that is NOT in the Report on Survey is not a problem: the report lists the beacons compared with an
 * earlier survey, and a station or a beacon with no earlier co-ordinates is rightly left out of that.
 */
const key = (s) => String(s ?? '').trim().toUpperCase()
const isPlaced = (status) => /^P/i.test(String(status ?? '').trim())
/** The numbers a designation names (stands, ranges, a parent's number), sorted: wording and case do not count. */
const numbersIn = (s) => (s.match(/\d+[A-Z]?/gi) ?? []).map((n) => n.toUpperCase()).sort().join(' ')
/** Words that say what kind of land, not which: a surveyor may add, drop or change them. */
const GENERIC = new Set(['STAND', 'STANDS', 'LOT', 'LOTS', 'OF', 'THE', 'AND', 'A', 'AN', 'TOWNSHIP', 'BEING', 'PORTION', 'WHOLE'])
/** The land a designation names: its names and numbers in order, the district and generic words left out. */
const landIn = (s) => String(s ?? '')
  .replace(/[,\s]+[A-Z' -]*\bDISTRICT\b\.?\s*$/i, '')
  .toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w && !GENERIC.has(w)).join(' ')

export function recordFreshness(input, { round2 }) {
  const twoDp = (v) => round2(v)
  const fmt = (v) => twoDp(v).toFixed(2)
  const problems = []
  const byName = new Map()
  for (const p of input.points ?? []) if (!byName.has(key(p.name))) byName.set(key(p.name), p)
  const REPORT = 'Open Found Beacons Assessment and save it again, then the Report on Survey.'

  // The Report on Survey's beacon table.
  const gone = []
  const nowPlaced = []
  const moved = []
  for (const b of input.reportBeacons ?? []) {
    const p = byName.get(key(b.beaconId))
    if (!p) { gone.push(b.beaconId); continue }
    // A beacon the comparison set aside is not held to the list: it may have been placed again under its name.
    if (b.adopted === false) continue
    if (b.status === 'found' && isPlaced(p.status)) nowPlaced.push(b.beaconId)
    const c = b.currentCoordinates
    if (c && Number.isFinite(c.y) && Number.isFinite(c.x) && (twoDp(c.y) !== twoDp(p.y) || twoDp(c.x) !== twoDp(p.x))) {
      moved.push(`${b.beaconId} (compared at Y ${fmt(c.y)}, X ${fmt(c.x)}; the Co-ordinate List gives Y ${fmt(p.y)}, X ${fmt(p.x)})`)
    }
  }
  if (gone.length) problems.push(`The Report on Survey lists ${list(gone)}, no longer ${gone.length === 1 ? 'a point' : 'points'} of this survey. ${REPORT}`)
  if (nowPlaced.length) problems.push(`The Report on Survey lists ${list(nowPlaced)} as found; the Co-ordinate List now records ${nowPlaced.length === 1 ? 'it' : 'them'} as placed. ${REPORT}`)
  if (moved.length) problems.push(`The Beacon Comparison holds this survey's co-ordinates as they were: ${moved.join('; ')}. ${REPORT}`)

  // The Dispensation Certificate's servitudes.
  if (input.servitudes?.length) {
    const parcels = new Set((input.parcelIds ?? []).map(key))
    const stale = []
    for (const s of input.servitudes) {
      const missingParcel = [s.subjectId, s.adjoiningSubjectId].filter((id) => id != null && id !== '' && !parcels.has(key(id)))
      const missingBeacon = [s.fromBeacon, s.toBeacon].filter((n) => n && !byName.has(key(n)))
      if (missingParcel.length || missingBeacon.length) stale.push(`${s.fromBeacon ?? '?'}-${s.toBeacon ?? '?'}`)
    }
    if (stale.length) {
      problems.push(`The Dispensation Certificate's servitude${stale.length === 1 ? '' : 's'} ${list(stale)} name${stale.length === 1 ? 's' : ''} a stand or beacon no longer in this survey. Open the Servitudes step and generate the certificate again.`)
    }
  }

  // The DSG Certificate's "Survey of": its stand numbers, not its wording.
  const was = String(input.dsgSurveyOf ?? '').trim()
  const now = String(input.dsgSurveyOfNow ?? '').trim()
  if (was && now && numbersIn(was) !== numbersIn(now)) {
    problems.push(`The DSG Certificate is of "${was}"; the survey's stands now make it "${now}". Open the DSG Certificate step and generate it again.`)
  } else if (was && now && landIn(was) !== landIn(now)) {
    problems.push(`The DSG Certificate is of "${was}"; the survey's land is now named "${now}". Open the DSG Certificate step and generate it again.`)
  }

  return { problems }
}

function list(names) {
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}
