/**
 * The permit check: what the subdivision permit says, typed once from the paper, held to what the survey's
 * documents say. Masunungure's Report on Survey cited SD/06 where the permit is S05/2026, and nothing noticed.
 *
 * It reports and never decides: the title deed, not the permit, settles the name of the land. Each lot's area may vary
 * from the planned layout by `AREA_VARIANCE`, the surveyor's own statement of the practice (Dec 2026); it is not from
 * SI 727 and is printed on no document. Nothing here stops a record.
 */
import { composeSurveySource } from './planDesignation'
import { designationStandNames, isOutsideFigureParcel, isRemainderParcel, isRoadParcel } from './designationParcels'
import { bankersRound, computeRegistryAreaM2 } from './registryGeometry'
import { formatSurveyDate, parseSurveyDate } from './surveyDate'

/** How far a lot's surveyed area may be from the area planned for it. */
export const AREA_VARIANCE = 0.1

export interface PermitDetails {
  number: string
  /** Who issued it: "City of Gweru". */
  authority: string
  /** Date of issue, yyyy-mm-dd. */
  date: string
  land: string
  deedNo: string
  owners: string
  /** Area of the land being subdivided, as the permit writes it ("2.0 ha"), often rounded. */
  area: string
  /** Its area as the title deed writes it, which the surveyed pieces are added up against. Not on the permit. */
  deedArea: string
  /** One lot per line, "Lot 1, 4000"; "Lots 1-4, 4000" names several. */
  lots: string
  /** Months from issue within which the permit says to lodge; blank when it sets no time. */
  lodgeMonths: string
  /** Differences the surveyor has looked at and is leaving (`PermitFinding.key`). */
  settled: string[]
}

export const blankPermit = (): PermitDetails => ({
  number: '', authority: '', date: '', land: '', deedNo: '', owners: '', area: '', deedArea: '', lots: '', lodgeMonths: '', settled: [],
})

/** The saved details, or null when none were entered. */
export function permitFrom(saved: any): PermitDetails | null {
  if (!saved || typeof saved !== 'object') return null
  const p = blankPermit()
  for (const k of Object.keys(p) as (keyof PermitDetails)[]) if (k !== 'settled') p[k] = String(saved[k] ?? '').trim()
  p.settled = Array.isArray(saved.settled) ? saved.settled.map(String) : []
  return Object.entries(p).some(([k, v]) => k !== 'settled' && v) ? p : null
}

export interface PermitLot { name: string; areaM2: number | null }

/** An area in square metres: "4000", "4 000 m²", "4,000", "2.0 ha", "0,4 ha"; null when it cannot be read. */
export const parseArea = (text: string): number | null => writtenArea(text)?.m2 ?? null

/** The area, and what its last written figure is worth: "2.0234 ha" is written to 1 m², "2.0 ha" to 1 000 m². */
export function writtenArea(text: string): { m2: number; unit: number } | null {
  const m = /^([\d.,\s]+?)\s*(ha\.?|hectares?|m2|m²|sq\.?\s*m\.?|square metres?)?$/i.exec(String(text ?? '').trim())
  if (!m) return null
  const hectares = /^h/i.test(m[2] ?? '')
  let n = m[1].replace(/\s/g, '')
  n = !hectares && /^\d{1,3}(,\d{3})+$/.test(n) ? n.replace(/,/g, '') : n.replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(n)) return null
  // To the square centimetre: 0.4 * 10000 is not exact.
  return { m2: Math.round(Number(n) * (hectares ? 10_000 : 1) * 10_000) / 10_000, unit: (hectares ? 10_000 : 1) / 10 ** (n.split('.')[1]?.length ?? 0) }
}

/** The lots typed, and the lines that could not be read. */
export function parsePermitLots(text: string): { lots: PermitLot[]; unread: string[] } {
  const lots: PermitLot[] = []
  const unread: string[] = []
  for (const line of String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean)) {
    const cut = line.indexOf(',')
    const name = (cut < 0 ? line : line.slice(0, cut)).trim()
    const rest = cut < 0 ? '' : line.slice(cut + 1).trim()
    const areaM2 = rest ? parseArea(rest) : null
    if (!name || (rest && areaM2 === null)) { unread.push(line); continue }
    const range = /^(lots?|stands?)?\s*(\d+)\s*[-–]\s*(\d+)$/i.exec(name)
    if (!range) { lots.push({ name, areaM2 }); continue }
    const [from, to] = [Number(range[2]), Number(range[3])]
    if (to < from || to - from > 5000) { unread.push(line); continue }
    const word = range[1] ? `${range[1].replace(/s$/i, '')} ` : ''
    for (let n = from; n <= to; n++) lots.push({ name: `${word}${n}`, areaM2 })
  }
  return { lots, unread }
}

export interface SurveyFacts {
  land: string
  /** Deed numbers in Project Setup, blanks left out. */
  deeds: string[]
  client: string
  /** The reference in the saved Report on Survey; null when no report is saved. */
  reference: string | null
  surveyDate: string
  parcels: { name: string; kind: 'lot' | 'remainder' | 'road'; areaM2: number }[]
}

/** What the survey's own records say, from the project row, the workflow's step data and the land_parcels rows. */
export function surveyFacts(project: any, stepData: any, parcels: any[]): SurveyFacts {
  const lots = new Set(designationStandNames(parcels))
  const seen = new Set<string>()
  const report = stepData?.['report-on-survey']?.report_data
  return {
    land: composeSurveySource(project?.township, project?.parent_property) || String(project?.designation ?? ''),
    deeds: [project?.deed_of_transfer_no, project?.original_title_deed_no].map((d) => String(d ?? '').trim()).filter(Boolean),
    client: String(project?.client_name ?? '').trim(),
    reference: report ? String(report.purpose?.reference ?? '').trim() : null,
    surveyDate: String(stepData?.['project-setup']?.survey_date ?? project?.survey_date ?? ''),
    parcels: (parcels ?? []).flatMap((p) => {
      const name = String(p?.stand ?? p?.designation ?? '').trim()
      if (isOutsideFigureParcel(p) || seen.has(name)) return []
      const kind = isRoadParcel(p) ? 'road' as const : isRemainderParcel(p) ? 'remainder' as const : lots.has(name) ? 'lot' as const : null
      if (!kind) return []
      seen.add(name)
      let ring = (p?.geom ?? p?.geometry)?.coordinates
      while (Array.isArray(ring?.[0]?.[0])) ring = ring[0]
      return [{ name, kind, areaM2: Array.isArray(ring) && ring.length >= 4 ? computeRegistryAreaM2(ring) : Number(p?.area_m2) || 0 }]
    }),
  }
}

/** Project details a permit can supply, by the names `PUT /survey-projects/:id` takes. */
export interface PermitProjectFields { deedOfTransferNo?: string; clientName?: string }

export interface PermitFinding {
  /** `differs` is for the surveyor to settle; `note` is for information; `agrees` needs nothing. */
  level: 'differs' | 'note' | 'agrees'
  topic: string
  text: string
  /** Names this difference as it stands, so that settling it lapses when either side changes. */
  key: string
  settled: boolean
  /** What the permit would put on the project; `empty` when nothing is there to replace. */
  use?: { fields: PermitProjectFields; empty: boolean }
}

const words = (s: string) => s.toLowerCase().replace(/,?\s+(in the\s+)?[a-z]+ district\.?\s*$/, '').split(/[^a-z0-9]+/).filter((w) => w && !['the', 'of', 'a', 'and'].includes(w))
const plain = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')
const isRemainderName = (s: string) => /^(the\s+)?rem(ainder|aining extent)?\b/i.test(s.trim())
const lotKey = (s: string) => plain(s.replace(/^\s*(stand|lot|erf)\s+/i, ''))
const m2 = (n: number) => `${String(bankersRound(n, 0)).replace(/\B(?=(\d{3})+$)/g, ' ')} m²`

/** Whether the text cites the number itself: "S05/2026" is in "Permit S.05/2026", not in "SD05/2026" or "S05/20261". */
export function citesNumber(text: string, number: string): boolean {
  const chars = [...number.toUpperCase().replace(/[\s.]/g, '')]
  if (!chars.length) return false
  const body = chars.map((c) => c.replace(/[^A-Z0-9]/, '\\$&')).join('[\\s.]*')
  return new RegExp(`(?<![A-Z0-9])${body}(?![A-Z0-9])`).test(text.toUpperCase())
}

/** The last day to lodge: the same day of the month, or the month's last day where it has none. */
export function lodgeBy(date: string, months: string): Date | null {
  const from = parseSurveyDate(date)
  const n = Number(months)
  if (!from || !months.trim() || !Number.isInteger(n) || n <= 0) return null
  const last = new Date(from.getFullYear(), from.getMonth() + n + 1, 0)
  return new Date(last.getFullYear(), last.getMonth(), Math.min(from.getDate(), last.getDate()))
}

const findingKey = (topic: string, ...sides: string[]) => [topic, ...sides].join('|')

export function checkPermit(permit: PermitDetails, survey: SurveyFacts, today = new Date()): PermitFinding[] {
  const out: PermitFinding[] = []
  const add = (level: PermitFinding['level'], topic: string, text: string, ...sides: string[]) => {
    const key = findingKey(topic, ...sides)
    out.push({ level, topic, text, key, settled: level === 'differs' && permit.settled.includes(key) })
  }

  const supply = (topic: string, fields: PermitProjectFields, empty: boolean) => {
    const f = out.find((x) => x.topic === topic && x.level === 'differs')
    if (f) f.use = { fields, empty }
  }

  if (permit.number) {
    const ref = survey.reference
    if (ref === null) add('note', 'Permit number', `The Report on Survey is not saved yet. It must cite ${permit.number}.`)
    else if (citesNumber(ref, permit.number)) add('agrees', 'Permit number', `The Report on Survey cites ${permit.number}.`)
    else add('differs', 'Permit number', `The Report on Survey cites ${ref ? `"${ref}"` : 'no reference'}, but the permit is ${permit.number}.`, permit.number, ref)
  }

  if (permit.land) {
    if (words(permit.land).join(' ') === words(survey.land).join(' ')) add('agrees', 'Name of the land', survey.land)
    else add('differs', 'Name of the land', `The permit says "${permit.land}", the survey "${survey.land}". The title deed or the parent diagram decides which is right.`, permit.land, survey.land)
  }

  if (permit.deedNo) {
    if (survey.deeds.some((d) => citesNumber(d, permit.deedNo) || plain(d) === plain(permit.deedNo))) add('agrees', 'Title deed', permit.deedNo)
    else add('differs', 'Title deed', `The permit gives ${permit.deedNo}; Project Setup has ${survey.deeds.length ? survey.deeds.join(' and ') : 'no deed number'}.`, permit.deedNo, ...survey.deeds)
    supply('Title deed', { deedOfTransferNo: permit.deedNo }, !survey.deeds.length)
  }

  const owners = permit.owners.split(/[,;&\n]|\band\b/i).map((o) => o.trim()).filter(Boolean)
  if (owners.length) {
    const client = new Set(survey.client.toUpperCase().split(/[^A-Z0-9]+/))
    const missing = owners.filter((o) => plain(o) && !client.has(plain(o.split(/\s+/).pop()!)))
    if (!missing.length) add('agrees', 'Owners', survey.client)
    else add('differs', 'Owners', `The permit names ${permit.owners}; the project's client is ${survey.client || 'not given'}. Check who signs the beacon receipt.`, permit.owners, survey.client)
    supply('Owners', { clientName: permit.owners }, !survey.client)
  }

  const issued = parseSurveyDate(permit.date)
  const surveyed = parseSurveyDate(survey.surveyDate)
  if (issued && surveyed) {
    if (surveyed < issued) add('differs', 'Dates', `The survey is dated ${formatSurveyDate(surveyed)}, before the permit was issued on ${formatSurveyDate(issued)}.`, permit.date, survey.surveyDate)
    else add('agrees', 'Dates', `Surveyed after the permit was issued on ${formatSurveyDate(issued)}.`)
  }
  const by = lodgeBy(permit.date, permit.lodgeMonths)
  if (by) {
    const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000
    const left = day(by) - day(today)
    if (left < 0) add('differs', 'Lodging deadline', `The time to lodge ended on ${formatSurveyDate(by)}.`, permit.date, permit.lodgeMonths)
    else add('note', 'Lodging deadline', `Lodge by ${formatSurveyDate(by)}, ${left} day${left === 1 ? '' : 's'} from today.`)
  }

  const { lots } = parsePermitLots(permit.lots)
  if (lots.length && !survey.parcels.length) add('note', 'Lots', 'No parcels are digitised yet, so the lots cannot be compared.')
  else if (lots.length) {
    const surveyedLots = survey.parcels.filter((p) => p.kind === 'lot')
    const remainder = survey.parcels.find((p) => p.kind === 'remainder')
    const match = (l: PermitLot) => (isRemainderName(l.name) ? remainder : surveyedLots.find((p) => lotKey(p.name) === lotKey(l.name)))
    const permitted = new Set(lots.filter((l) => !isRemainderName(l.name)).map((l) => lotKey(l.name)))
    const absent = lots.filter((l) => !isRemainderName(l.name) && !match(l)).map((l) => l.name)
    const extra = surveyedLots.filter((p) => !permitted.has(lotKey(p.name))).map((p) => p.name)
    if (absent.length) add('differs', 'Lots', `On the permit but not surveyed: ${absent.join(', ')}.`, 'absent', ...absent)
    if (extra.length) add('differs', 'Lots', `Surveyed but not on the permit: ${extra.join(', ')}.`, 'extra', ...extra)
    if (!absent.length && !extra.length) add('agrees', 'Lots', `The survey has the permit's ${permitted.size} lot${permitted.size === 1 ? '' : 's'}.`)

    const rows = lots.flatMap((l) => {
      const p = match(l)
      return p && p.areaM2 > 0 && l.areaM2 ? [{ name: l.name, permit: l.areaM2, survey: p.areaM2 }] : []
    })
    if (rows.length) {
      const line = (r: (typeof rows)[number]) => {
        const pct = bankersRound(((r.survey - r.permit) / r.permit) * 100, 1)
        return `${r.name}: permit ${m2(r.permit)}, survey ${m2(r.survey)} (${pct > 0 ? '+' : ''}${pct}%)`
      }
      const off = (r: (typeof rows)[number]) => Math.abs(r.survey - r.permit) / r.permit
      const limit = `${AREA_VARIANCE * 100}%`
      // A township has hundreds: the ones furthest from the permit say what there is to look at.
      const list = (some: typeof rows) => {
        const shown = some.length > 12 ? [...some].sort((a, b) => off(b) - off(a)).slice(0, 12) : some
        return `${shown.map(line).join('; ')}${some.length > shown.length ? `; and ${some.length - shown.length} more, closer to the permit` : ''}`
      }
      const over = rows.filter((r) => off(r) > AREA_VARIANCE + 1e-9)
      const within = rows.filter((r) => !over.includes(r))
      if (over.length) add('differs', 'Areas', `Outside the ${limit} variance allowed from the planned layout: ${list(over)}.`, ...over.map((r) => `${r.name} ${r.permit} ${bankersRound(r.survey, 0)}`))
      if (within.length) add('agrees', 'Areas', `Within the ${limit} variance allowed from the planned layout: ${list(within)}.`)
    }
  }

  // The pieces surveyed are the whole of the land: they are added up against the deed, or against the permit's own figure
  // where the deed's was not typed. Held to the figures as written, with no limit of the app's own.
  const whole = writtenArea(permit.deedArea) ?? writtenArea(permit.area)
  const onDeed = !!writtenArea(permit.deedArea)
  const has = (kind: SurveyFacts['parcels'][number]['kind']) => survey.parcels.some((p) => p.kind === kind)
  if (whole && (onDeed || has('remainder')) && survey.parcels.length && survey.parcels.every((p) => p.areaM2 > 0)) {
    const total = survey.parcels.reduce((a, p) => a + p.areaM2, 0)
    const parts = ['lots', ...(has('remainder') ? ['remainder'] : []), ...(has('road') ? ['road'] : [])]
    const names = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0]
    const written = (onDeed ? permit.deedArea : permit.area) + (/[a-z²]\s*$/i.test(onDeed ? permit.deedArea : permit.area) ? '' : ' m²')
    const sum = `The ${names} add up to ${m2(total)}`
    const closer = onDeed ? '' : ' Type the area on the title deed for a closer check.'
    const off = total - whole.m2
    if (Math.abs(off) <= whole.unit / 2 + 1e-6) add('agrees', 'Total area', `${sum}, which is the ${onDeed ? "title deed's" : "permit's"} ${written} as written.${closer}`)
    else {
      const by = Math.abs(off) < 1 ? 'less than 1 m²' : m2(Math.abs(off))
      const pct = bankersRound((Math.abs(off) / whole.m2) * 100, 2)
      add('differs', 'Total area', `${sum}, ${by} ${off < 0 ? 'under' : 'over'} the ${onDeed ? "title deed's" : "permit's"} ${written} (${pct < 0.01 ? 'under 0.01' : pct}%).${has('remainder') ? '' : ' No remainder is digitised.'}${closer}`, written, String(bankersRound(total, 0)))
    }
  }
  return out
}

/**
 * What the permit offers the Report on Survey's reference: the permit cited in full ("S05/2026 of the City of Gweru,
 * dated 18 November 2026"), to fill in while the reference is empty or to put in place of one that does not cite it. Null when there is nothing to offer, a difference the surveyor chose to leave included.
 */
export function permitReference(permit: PermitDetails | null, reference: string): { number: string; text: string; fill: boolean } | null {
  const ref = reference.trim()
  if (!permit?.number || citesNumber(ref, permit.number)) return null
  if (ref && permit.settled.includes(findingKey('Permit number', permit.number, ref))) return null
  const issued = parseSurveyDate(permit.date)
  const dated = issued?.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  const by = permit.authority ? ` of the ${permit.authority.replace(/^the\s+/i, '')}` : ''
  return { number: permit.number, text: `${permit.number}${by}${dated ? `${by ? ',' : ''} dated ${dated}` : ''}`, fill: !ref }
}

/**
 * The reference the saved Report on Survey is to carry once the permit has been held to the paper and saved: the permit's,
 * in place of an empty or other one. Null when the report has it, when the difference was left on purpose, and when the
 * survey rests on another authority ("in terms of an Order of the High Court ..."), which only the surveyor replaces.
 */
export function referenceFromPermit(permit: PermitDetails | null, reference: string): string | null {
  if (/^in terms of\b/i.test(reference.trim())) return null
  return permitReference(permit, reference)?.text ?? null
}

/**
 * The land's name for Project Setup's two boxes. A survey whose setup names a township (or, as Masunungure's, a
 * subdivision) there keeps that shape: "Subdivision C" of "Lot 4 of the Umsungwe Block". Otherwise the parent names it alone.
 */
export function landForSetup(land: string, township: string): { township: string; parentProperty: string } {
  const name = land.trim().replace(/\s+/g, ' ')
  if (!township.trim()) return { township: '', parentProperty: name }
  const m = /^(.+?) of (.+)$/i.exec(name)
  return m ? { township: m[1], parentProperty: m[2] } : { township: township.trim(), parentProperty: name }
}

/** What to put on the project from the permit: only details it has none of, and none the surveyor chose to leave. */
export function permitFillsProject(findings: PermitFinding[]): PermitProjectFields {
  return Object.assign({}, ...findings.filter((f) => f.use?.empty && !f.settled).map((f) => f.use!.fields))
}

/** The differences still to settle, for the warning shown before a record is made. Empty when there are none. */
export function permitWarnings(findings: PermitFinding[]): string[] {
  const open = findings.filter((f) => f.level === 'differs' && !f.settled)
  return open.length
    ? [`The permit and the survey differ (Project Setup > Permit check):\n${open.map((f) => `  • ${f.topic}: ${f.text}`).join('\n')}`]
    : []
}
