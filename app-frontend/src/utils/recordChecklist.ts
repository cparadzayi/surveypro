/**
 * The Surveyor-General's "Check list to be submitted with every survey record", worked through against the
 * Complete Survey Record as it was printed (GET /survey-projects/:id/record-check reads the PDF back) and the
 * project's data. The wording of the items is the form's.
 *
 * An item is `passed` only where something was compared, and says what. Where the app cannot see the matter
 * (a signature, an erasure, a fence) it is `confirm`, never a tick: the form ends "I certify that I have
 * personally carried out the above checks", and that certificate is the surveyor's. Nothing here changes a record.
 */
import type { ManifestFile } from './planFileClassifier'
import type { RecordComposition } from './recordComposition'
import type { PermitFinding } from './permitCheck'
import { compareBeaconNames, displayDescription, fpAndFieldBookCells } from './coordinate-list'
import { isLinePoint, isOfficialControlStatus, parseBeaconStatus, pointStatusOrDefault } from './beaconStatus'
import { designationStandNames, isOutsideFigureParcel, isRemainderParcel, isRoadParcel } from './designationParcels'
import { filesForDocument, resolveLodgementDocuments } from './lodgementDocuments'
import { composeSurveySource } from './planDesignation'
import { bankersRound, shoelaceAreaYX } from './registryGeometry'
import { comparisonPoints } from './beaconComparisonSection'
import { signedCoordinate } from './calculations-part1'
import { checkConversion, UNIT_NAME } from './metricConversion'
import { issuedSrNumber } from './srNumber'
import { deriveAbutters } from '../../../app-shared/abutters'
import { SI727_SCALE_LADDER } from '../../../app-shared/si727Scales'

export type ChecklistStatus = 'passed' | 'attention' | 'na' | 'confirm'
export interface ChecklistResult {
  status: ChecklistStatus
  /** What was compared, what is wrong, why it does not apply, or what the surveyor has to look at. */
  text: string
  /** The workflow step (its dbKey) where a thing needing attention is put right. */
  step?: string
}
export interface ChecklistItem extends ChecklistResult { key: string; no: number | null; label: string }
export interface ChecklistSection { id: 'A' | 'B' | 'C' | 'D'; title: string; items: ChecklistItem[] }
export interface ChecklistNotice { level: 'attention' | 'note'; text: string; step?: string }

export interface CheckedPoint { name: string; status?: string | null; y: number; x: number; description?: string | null; adopted_from?: string | null; survey_date?: string | null }
export interface PrintFinding { level: 'error' | 'warning'; code: string; message: string }
/** What the server read back from the printed record. */
export interface RecordCheck {
  record: { name: string; mtimeMs: number } | null
  pages?: string[]
  /** For each page, how many areas of a diagram are painted in the figure's and in the road's colour; null on other pages. */
  washes?: ({ figure: number; road: number } | null)[]
  points?: CheckedPoint[]
  findings?: PrintFinding[]
  alignment?: { beacon: string; band: string }[]
  connections?: { stand: string; from: string; to: string; distance: number | null }[]
  diagrams?: { file: string; findings: PrintFinding[] }[]
  /** The newest General Plan saved, read page by page; null when none is. */
  generalPlan?: { file: string; mtimeMs: number; pages: string[] } | null
}
export interface ChecklistInput {
  project: any
  steps: any
  parcels: any[]
  check: RecordCheck
  files: ManifestFile[]
  composition: RecordComposition | null
  permit: PermitFinding[] | null
}

const pass = (text: string): ChecklistResult => ({ status: 'passed', text })
const fix = (text: string, step?: string): ChecklistResult => ({ status: 'attention', text, step })
const na = (text: string): ChecklistResult => ({ status: 'na', text })
const yours = (text: string): ChecklistResult => ({ status: 'confirm', text })

const few = (list: string[], n = 8) => list.length > n ? `${list.slice(0, n).join(', ')} and ${list.length - n} more` : list.join(', ')
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const plain = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
/** A printed figure: "-103 527.82", "+ 2 176 499,96". */
const figure = (s: string) => Number(s.replace(/[\s+]/g, '').replace(',', '.'))
/** A co-ordinate as the Co-ordinate List prints it, in hundredths. */
const printed = (v: number) => Math.round(Math.sign(v) * bankersRound(Math.abs(v), 2) * 100)
const same = (p: { y: number; x: number }, q: { y: number; x: number }) => printed(p.y) === Math.round(q.y * 100) && printed(p.x) === Math.round(q.x * 100)

// ---- the printed pages ----

export interface ListRow { calcs: string; name: string; y: number; x: number; description: string; rest: string; section: number }

/** The scale stated on a plan, as the figure after "1 :". */
const statedScale = (text: string): number | null => figure(/Scale\s+1\s*:\s*(\d+(?: \d{3})*)/.exec(text)?.[1] ?? '') || null

const LIST_ROW = /^(?:(S\.R\. \S+|\d+) {2})?(\S.*?) {2}([+-]?\d{1,3}(?: \d{3})*\.\d\d) {2}([+-]\d{1,3}(?: \d{3})*\.\d\d)(?: {2}(.*))?$/

/** The Co-ordinate List's rows, section by section (a new section at each heading in capitals). */
export function listRows(pages: string[]): ListRow[] {
  const rows: ListRow[] = []
  let heading = ''
  let section = -1
  let inRow = false
  for (const line of pages.flatMap((p) => p.split('\n'))) {
    const m = LIST_ROW.exec(line.trim())
    const carriedOn: boolean = inRow && !m && /[a-z]/.test(line) && !line.trim().includes('  ')
    inRow = !!m || carriedOn
    if (m) rows.push({ calcs: m[1] ?? '', name: m[2], y: figure(m[3]), x: figure(m[4]), description: (m[5] ?? '').split('  ')[0], rest: m[5] ?? '', section: Math.max(section, 0) })
    // A section carried onto the next page repeats its heading, if it is printed at all.
    else if (/^[A-Z][A-Z/. ]*(BEACONS|STATIONS|POINTS|MARKS|O\.C\.Ps?)[A-Z/. ()]*$/.test(line.trim()) && line.trim() !== heading) { heading = line.trim(); section++ }
    // A long description is carried on below its row, in brackets or not ("12mm iron peg in concreted / cairn").
    else if (carriedOn) rows[rows.length - 1].description += ` ${line.trim()}`
  }
  return rows
}

export interface DiagramPage {
  text: string
  land: string
  letters: { letter: string; y: number; x: number; name: string }[]
  sides: { side: string; metres: number; seconds: number }[]
  figure: string[]
  areaM2: number | null
  /** What the last printed figure of the area is worth, in square metres. */
  areaUnit: number
  scale: number | null
}

export function readDiagram(text: string): DiagramPage {
  const letters: DiagramPage['letters'] = []
  const sides: DiagramPage['sides'] = []
  for (const line of text.split('\n')) {
    const side = /^([A-Z]\d*[A-Z]\d*) {2}(\d[\d ]*,\d\d) {2}\1 {2}(\d+) +(\d\d) +(\d\d)(?= |$)/.exec(line)
    if (side) sides.push({ side: side[1], metres: figure(side[2]), seconds: Number(side[3]) * 3600 + Number(side[4]) * 60 + Number(side[5]) })
    const at = /(?:^| {2})([A-Z]\d*) {2}([+-] ?\d[\d ]*,\d\d) {2}([+-] ?\d[\d ]*,\d\d) {2}(\S.*)$/.exec(line)
    if (at) letters.push({ letter: at[1], y: figure(at[2]), x: figure(at[3]), name: at[4].trim() })
  }
  const area = /represents\s+([\d ]+(?:,\d+)?)\s*(hectares?|square metres?)/i.exec(text)
  const hectares = /^h/i.test(area?.[2] ?? '')
  return {
    text, letters, sides,
    figure: (/The figure\s+([A-Z0-9.]+)/.exec(text)?.[1] ?? '').split('.').filter(Boolean),
    land: (/of land called\s+([\s\S]*?)\s+situate in/i.exec(text)?.[1] ?? '').replace(/\s+/g, ' ').trim(),
    areaM2: area ? figure(area[1]) * (hectares ? 10_000 : 1) : null,
    areaUnit: (hectares ? 10_000 : 1) / 10 ** (area?.[1].split(',')[1]?.length ?? 0),
    scale: statedScale(text),
  }
}

const SECTION_START: [string, RegExp][] = [
  ['fieldBook', /^ELECTRONIC FIELD BOOK/m], ['list', /^CO-ORDINATE LIST/m], ['comparison', /^BEACON COMPARISON REPORT/m],
  ['areas', /^AREA AND CONSISTENCY/m], ['calculations', /^CALCULATIONS\b/m], ['report', /^Report on Survey$/m],
  ['dispensation', /^DISPENSATION CERTIFICATE/im], ['dsg', /^DSG\/1\/96/m], ['diagrams', /DEDUCTIONS FROM THIS DIAGRAM/],
  ['generalPlans', /OUTSIDE FIGURE DATA/], ['workingPlan', /^WORKING PLAN OF/m], ['annexure', /^ANNEXURE A/im],
]
/** The record's pages by part; a page with no heading of its own carries on the part before it. */
export function recordParts(pages: string[]): Record<string, string[]> {
  const parts: Record<string, string[]> = Object.fromEntries(SECTION_START.map(([k]) => [k, [] as string[]]))
  let at = 'cover'
  for (const page of pages) {
    at = SECTION_START.find(([, re]) => re.test(page))?.[0] ?? at
    ;(parts[at] ??= []).push(page)
  }
  return parts
}

// ---- the checks ----

function gather(input: ChecklistInput) {
  const { project, steps, parcels, check } = input
  const pages = check.pages ?? []
  const points = check.points ?? []
  const parts = recordParts(pages)
  const byName = new Map(points.map((p) => [p.name, p]))
  const zone = /\d+/.exec(String(steps?.['project-setup']?.lo_zone ?? project?.central_meridian ?? ''))?.[0] ?? ''
  const ringOf = (p: any): string[] => (Array.isArray(p?.metadata?.cape_lo_points) ? p.metadata.cape_lo_points : [])
    .map((v: any) => String(v?.id ?? '').trim()).filter(Boolean)
  const nameOf = (p: any) => String(p?.stand ?? p?.designation ?? '').trim()
  const stands = new Set(designationStandNames(parcels))
  const lots = parcels.filter((p) => stands.has(nameOf(p)))
  const own = points.filter((p) => !p.adopted_from)
  const notes = Object.values(steps?.['survey-plan']?.sideAnnotations ?? {}).flat() as any[]
  const curved = steps?.['report-on-survey']?.report_data?.curvilinearBoundaries?.applicable
  const river = notes.some((n) => /\b(river|stream|spruit)\b/i.test(String(n?.label ?? '')))
  const washOf = new Map(pages.map((text, i) => [text, check.washes?.[i] ?? null]))
  const servitudes: any[] = Array.isArray(steps?.servitudes?.servitudes) ? steps.servitudes.servitudes : []
  return {
    ...input, pages, points, parts, byName, zone, ringOf, nameOf, lots, own, notes, servitudes, river,
    curved: curved === true,
    findings: check.findings ?? [],
    rows: listRows(parts.list),
    diagrams: parts.diagrams.map((text) => ({ ...readDiagram(text), wash: washOf.get(text) ?? null })),
    connections: check.connections ?? [],
    alignment: check.alignment ?? [],
    gnss: !!steps?.['site-calibration']?.site_calibration
      || /GNSS|GPS|RTK/i.test(`${project?.instruments ?? ''} ${project?.instrument_description ?? ''}`),
    roads: parcels.filter(isRoadParcel),
    used: new Set<string>(),
  }
}
type Facts = ReturnType<typeof gather>

/** The messages of these findings of the print check, which are then not repeated among the notices. */
function found(c: Facts, ...codes: RegExp[]): string[] {
  const hits = c.findings.filter((f) => codes.some((re) => re.test(f.code)))
  hits.forEach((f) => c.used.add(f.message))
  return hits.map((f) => f.message)
}

const joined = (c: Facts, part: string) => c.parts[part].join('\n')
const mapOf = (c: Facts) => joined(c, 'workingPlan')

// -- shared by several items --

const CO_ORDINATES = /^(NEAR_MISS|TEMPLATE_DATA)$/

function curves(c: Facts, what: string): ChecklistResult {
  if (c.curved || c.river) return yours(`This survey has a ${c.curved ? 'curved boundary' : 'river'}. The app does not check ${what}.`)
  return na('No river or curved boundary is recorded in this survey.')
}

function servitude(c: Facts, where: string): ChecklistResult {
  if (!c.servitudes.length) return na('No servitude or party wall is recorded in this survey.')
  const data = /party-?wall/i.test(where)
  return data
    ? yours(`${count(c.servitudes.length, 'servitude is', 'servitudes are')} recorded and the statement is printed. Look the entries over.`)
    : fix(`${count(c.servitudes.length, 'servitude is', 'servitudes are')} recorded, but no party-wall statement was found here.`, 'servitudes')
}

/** The parcels whose own sides must name their neighbours: the stands, or the outside figure of a General Plan. */
const outlined = (c: Facts) => {
  const outside = c.composition?.includesGeneralPlans && !c.composition.includesDiagrams ? c.parcels.filter(isOutsideFigureParcel) : []
  return outside.length ? outside : c.lots
}

/** Their sides that nothing answers for: no neighbour typed, and no other parcel of the survey along them. */
function nameless(c: Facts): string[] {
  const at = (names: string[]) => names.map((n) => c.byName.get(n)).filter((p): p is CheckedPoint => !!p).map((p) => ({ name: p.name, y: p.y, x: p.x }))
  const rings = c.parcels.filter((p) => !isOutsideFigureParcel(p)).map((p) => ({ id: c.nameOf(p), kind: 'stand', status: 'approved' as const, ring: at(c.ringOf(p)) }))
  return [...outlined(c)].sort((a, b) => compareBeaconNames(c.nameOf(a), c.nameOf(b))).flatMap((lot) => {
    const name = c.nameOf(lot)
    const ring = at(c.ringOf(lot))
    if (ring.length < 3) return []
    const typed = new Set((c.steps?.['survey-plan']?.sideAnnotations?.[lot.id] ?? []).filter((a: any) => String(a?.label ?? '').trim()).map((a: any) => a.side))
    const sides = deriveAbutters({ subject: { ring }, base: rings.filter((r) => r.id !== name && r.ring.length >= 3) }).sides
    const open = sides.filter((s) => !typed.has(s.side) && !s.pieces.length).map((s) => `${s.from}-${s.to}`)
    return open.length ? [`${name}: ${open.join(', ')}`] : []
  })
}

function neighbours(c: Facts, plan: string): ChecklistResult {
  const none = nameless(c)
  if (none.length) return yours(`No neighbour is typed for these sides, so ${plan} names one only if the cadastral base has it. Look at ${few(none)}.`)
  return outlined(c).length ? pass('Every side of the figure has a neighbour typed or adjoins another parcel of the survey.') : yours('No parcels were found to check.')
}

/** Road sides with no name or no width, as "Garden Drive (1343, 1344)". */
function roadGaps(c: Facts, what: 'label' | 'widthM'): string[] {
  const gaps = new Map<string, Set<string>>()
  for (const lot of c.parcels) for (const a of c.steps?.['survey-plan']?.sideAnnotations?.[lot.id] ?? []) {
    if (a?.role !== 'road' || String(a?.[what] ?? '').trim()) continue
    const road = String(a?.label ?? '').trim() || `side ${a.side}`
    gaps.set(road, (gaps.get(road) ?? new Set()).add(c.nameOf(lot)))
  }
  return [...gaps].map(([road, lots]) => `${road} (${few([...lots].sort(compareBeaconNames), 4)})`)
}
const roadSides = (c: Facts) => c.parcels.flatMap((p) => c.steps?.['survey-plan']?.sideAnnotations?.[p.id] ?? []).filter((n: any) => n?.role === 'road')

function roads(c: Facts, coloured = false): ChecklistResult {
  if (!roadSides(c).length) return na('No side of this survey is recorded as a road.')
  const unnamed = roadGaps(c, 'label')
  const noWidth = roadGaps(c, 'widthM')
  if (unnamed.length || noWidth.length) {
    return fix([unnamed.length && `Road without a name: ${few(unnamed)}.`, noWidth.length && `Road without a width: ${few(noWidth)}.`].filter(Boolean).join(' '), 'servitudes')
  }
  const names = [...new Set(roadSides(c).map((n: any) => `${n.label} ${n.widthM} m`))]
  const named = `Named, with widths: ${few(names)}.`
  if (!coloured) return pass(named)
  // A diagram is its parcel's by its corners; the remainder's and the road parcel's sides are on no diagram.
  const onRoad = c.diagrams.map((d) => {
    const corners = new Set(d.letters.map((l) => l.name))
    const lot = c.lots.find((p) => corners.size > 0 && new Set(c.ringOf(p)).size === corners.size && c.ringOf(p).every((n) => corners.has(n)))
    const road = lot && (c.steps?.['survey-plan']?.sideAnnotations?.[lot.id] ?? []).some((a: any) => a?.role === 'road')
    return { d, known: !!lot && !!d.wash, road }
  })
  const bare = onRoad.filter((o) => o.road && o.d.wash && !o.d.wash.road).map((o) => o.d.land || 'a diagram')
  if (bare.length) return fix(`No road colour is on: ${few(bare, 4)}. Make the record again.`, 'survey-plan')
  if (!onRoad.length || onRoad.some((o) => !o.known)) return yours(`${named} Check the colour wash on the print.`)
  const washed = onRoad.filter((o) => o.road).length
  return washed ? pass(`${named} The road colour is on ${washed === 1 ? 'the diagram' : `all ${washed} diagrams`} with a side on a road.`) : pass(`${named} No diagram has a side on a road.`)
}

/** The band of colour along the inside of the figure, as painted in the record. */
function colourWash(c: Facts): ChecklistResult {
  const bare = perDiagram(c, (d) => d.wash && !d.wash.figure ? ['no colour along its boundary'] : [])
  if (bare.length) return fix(`${few(bare, 4)}. Make the record again.`, 'survey-plan')
  if (!c.diagrams.length || c.diagrams.some((d) => !d.wash)) return yours('Check the colour wash on the print.')
  return pass(`The figure is washed in colour along its boundary on ${all(c)}.`)
}

function inOrder(names: string[]): string | null {
  for (let i = 1; i < names.length; i++) if (compareBeaconNames(names[i - 1], names[i]) > 0) return `${names[i - 1]} is before ${names[i]}`
  return null
}

/** The Calculations page a list row cites, and whether the beacon is worked on it. */
/** Official control is taken from the register: it has no field-book date and, unobserved, no calculations page. */
const isControl = (p?: CheckedPoint) => !!p && isOfficialControlStatus(pointStatusOrDefault(p.name, p.status))

function wrongReferences(c: Facts): string[] {
  const numbered = new Map<string, string>()
  for (const page of c.pages) {
    const no = page.split('\n').slice(0, 2).map((l) => /(?:^| {2})(\d{3,})$/.exec(l.trim())?.[1]).find(Boolean)
    if (no) numbered.set(no, page)
  }
  return c.rows.filter((r) => {
    const p = c.byName.get(r.name)
    if (!p || p.adopted_from || (isControl(p) && !r.calcs)) return false
    const page = numbered.get(r.calcs)
    return !page || !page.split('\n').some((l) => l.startsWith(`${r.name}  `))
  }).map((r) => r.name)
}

/** Points the list has to carry: not a point on line, nor one left out by its status. */
const listed = (c: Facts) => c.points.filter((p) => !isLinePoint(p.status))

function listFigures(c: Facts): ChecklistResult {
  const bad = found(c, CO_ORDINATES, /^POINT_NOT_PRINTED$/)
  const rows = new Map(c.rows.map((r) => [r.name, r]))
  const missing = listed(c).filter((p) => !rows.has(p.name)).map((p) => p.name)
  const off = listed(c).filter((p) => rows.has(p.name) && !same(p, rows.get(p.name)!)).map((p) => p.name)
  const uncited = wrongReferences(c)
  if (bad.length) return fix(few(bad, 3), 'survey-plan')
  if (missing.length || off.length) return fix([missing.length && `Not on the list: ${few(missing)}.`, off.length && `Differs from the survey's points: ${few(off)}.`].filter(Boolean).join(' '), 'survey-plan')
  if (uncited.length) return fix(`The calculations page the list gives does not hold: ${few(uncited)}.`, 'survey-plan')
  return pass(`${listed(c).length} of ${listed(c).length} co-ordinates agree with the survey's points, and each point is on the calculations page the list gives.`)
}

function descriptions(c: Facts, points: CheckedPoint[]): string[] {
  const rows = new Map(c.rows.map((r) => [r.name, r]))
  return points.filter((p) => {
    const row = rows.get(p.name)
    if (!row) return false // said by the item on the co-ordinates
    // An adopted beacon is found in the survey that adopts it, whatever it was in its own (app-shared/adoptedStatus.js).
    const fp = p.adopted_from ? 'F' : fpAndFieldBookCells({ status: p.status ?? '', description: p.description ?? '', fieldBookPage: '' } as any).fp
    const said = displayDescription({ status: p.status ?? '', description: p.description ?? '' } as any)
    return plain(row.description) !== plain(said) || (fp !== '-' && !row.rest.split('  ').includes(fp))
  }).map((p) => p.name)
}

/** The page's own figure: what each side's printed distance and direction miss the printed co-ordinates by. */
function sideMisfits(d: DiagramPage): string[] {
  const at = new Map(d.letters.map((l) => [l.letter, l]))
  return d.sides.filter((s) => {
    const [a, b] = (s.side.match(/[A-Z]\d*/g) ?? []).map((l) => at.get(l))
    if (!a || !b) return true
    const t = (s.seconds / 3600) * Math.PI / 180
    // What rounding can account for: the distance to 0.01 m, the direction to 10", and 5 mm for a side printed at
    // the direction of the straight line of beacons it lies on (app-shared/straightLine.js).
    const slack = 0.005 + s.metres * (5.1 / 206265) + 0.01
    return Math.hypot(b.y - a.y - s.metres * Math.sin(t), b.x - a.x - s.metres * Math.cos(t)) > slack
  }).map((s) => s.side)
}

/** Diagrams for which `wrong` finds something, as "1343: ...". */
const perDiagram = (c: Facts, wrong: (d: Facts['diagrams'][number]) => string[]) => c.diagrams.flatMap((d) => {
  const w = wrong(d)
  return w.length ? [`${d.land || 'a diagram'}: ${few(w, 5)}`] : []
})
const onAll = (c: Facts, bad: string[], ok: string, step = 'survey-plan') => bad.length ? fix(few(bad, 4), step) : pass(ok)
const all = (c: Facts) => c.diagrams.length === 1 ? 'the diagram' : c.diagrams.length === 2 ? 'both diagrams' : `all ${c.diagrams.length} diagrams`

function blankNumber(c: Facts, field: string, label: string): ChecklistResult {
  const value = String(c.project?.[field] ?? '').trim()
  if (!value) return fix(`No ${label} is entered, so the space prints empty.`, 'project-setup')
  const lacking = c.diagrams.filter((d) => !d.text.includes(value)).length
  return lacking ? fix(`${value} is entered but is not on ${count(lacking, 'diagram')}. Make the record again.`, 'survey-plan') : pass(c.diagrams.length ? `${value}, printed on ${all(c)}.` : value)
}

function comparison(c: Facts): ChecklistResult {
  const bad = found(c, /^COMPARISON_/)
  if (bad.length) return fix(few(bad, 3), 'found-beacons')
  const foundHere = c.own.filter((p) => parseBeaconStatus(p.status).provenance === 'F').map((p) => p.name)
  const adopted = c.points.filter((p) => p.adopted_from)
  const text = joined(c, 'comparison')
  if (!text) {
    if (foundHere.length) return fix(`${count(foundHere.length, 'beacon was', 'beacons were')} found (${few(foundHere)}), but the record has no comparison of co-ordinates.`, 'found-beacons')
    return na(adopted.length ? `No beacon was found and observed in this survey; its ${adopted.length} earlier beacons are adopted from S.R. ${[...new Set(adopted.map((p) => p.adopted_from))].join(', ')}.` : 'No beacon was found in this survey.')
  }
  const verdict = /(\d+) of (\d+) lines? within the limit;[^.]*\./.exec(text)
  const outside = verdict ? Number(verdict[2]) - Number(verdict[1]) : null
  const saved = new Set((c.steps?.['beacon-comparison']?.points ?? []).map((p: any) => p?.name))
  const left = foundHere.filter((n) => !saved.has(n))
  const but = left.length ? ` Found but not compared: ${few(left)}.` : ''
  // What the item asks is that the comparison is there and answers for every found beacon. A beacon set aside is an
  // answer; lines outside the limit that no beacon accounts for are a question left to the surveyor.
  const answered = !outside || (/set aside: /.test(verdict![0]) && !/do not show which beacon moved/.test(text.replace(/\s+/g, ' ')))
  if (left.length || !answered) return yours(`${verdict?.[0] ?? 'The comparison is in the record.'}${but}${answered ? '' : ' The lines outside the limit are for you to decide.'}`)
  const sketch = /BEACON COMPARISON SKETCH/.test(text) ? ', with the sketch' : ''
  return pass(`In the record${sketch}: all ${foundHere.length} found beacons are compared. ${verdict?.[0] ?? 'Its conclusion is printed with it.'}`)
}

/** The conversion worked out again from the saved lists, and held to the page printed and to the figures compared. */
function conversions(c: Facts): ChecklistResult {
  if (!c.parts.comparison.length) return na('All figures of this survey are in metres.')
  const report = c.steps?.['report-on-survey']?.report_data
  const compared = comparisonPoints(report ?? {})
  let worked: ReturnType<typeof checkConversion>
  try { worked = checkConversion(report?.beaconComparison?.metricConversion, compared) } catch (e: any) { return fix(e.message, 'found-beacons') }
  if (!worked) return yours('This survey is in metres. If the original co-ordinates were in Cape feet or roods, enter their list in Found Beacons Assessment: the Calculations then show the conversion.')
  if (worked.differs.length) return fix(`The comparison does not use the converted figures of: ${few(worked.differs)}.`, 'found-beacons')
  const text = joined(c, 'calculations').replace(/ {2,}/g, ' ')
  const f = (v: number) => signedCoordinate(bankersRound(Math.abs(v), 2) * Math.sign(v), 2)
  const rows = worked.lists.flatMap((l) => l.rows.map((r) => ({ r, l })))
  const unprinted = rows.filter(({ r, l }) => !text.includes(`1 ${UNIT_NAME[l.unit].one} = ${l.factor} m`) && l.unit !== 'metre'
    || !text.includes(`${r.name} ${f(r.y)} ${f(r.x)} ${f(r.yM)} ${f(r.xM)}`) || (!!l.carry && !text.includes(`${r.name} ${f(r.yC)} ${f(r.xC)}`))).map(({ r }) => r.name)
  if (unprinted.length) return fix(`The Calculations do not show the conversion of: ${few(unprinted)}. Make the record again.`, 'survey-plan')
  if (worked.missing.length) return yours(`The conversion is shown for ${rows.length} of ${compared.length} beacons. Not in the lists entered: ${few(worked.missing)}.`)
  const factors = [...new Set(worked.lists.filter((l) => l.unit !== 'metre').map((l) => `1 ${UNIT_NAME[l.unit].one} = ${l.factor} m`))]
  return pass(`Shown in the Calculations and recomputed for all ${rows.length} beacons${factors.length ? `: ${factors.join('; ')}` : ''}.`)
}

function areas(c: Facts): ChecklistResult {
  const text = joined(c, 'areas')
  const missing = c.lots.filter((p) => !new RegExp(`Stand/Erf: *${c.nameOf(p).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} *$`, 'mi').test(text)).map(c.nameOf)
  if (!c.lots.length || missing.length) return fix(missing.length ? `No area and consistency page for: ${few(missing)}.` : 'No parcels are digitised.', 'area-computation')
  const misfits = [...text.matchAll(/\d+°\d\d'\d\d" +(-?\d+\.\d\d) +(-?\d+\.\d\d)/g)].flatMap((m) => [Math.abs(Number(m[1])), Math.abs(Number(m[2]))])
  return pass(`${count(c.lots.length, 'parcel')} printed with area and consistency; the largest dy or dx on a side is ${Math.max(0, ...misfits).toFixed(2)} m.`)
}

function lodgedPermit(c: Facts): ChecklistResult {
  const held = filesForDocument('Permit/Instruction and layout', c.files)
  if (!c.files.length) return yours("The project's folder could not be read. Confirm that the permit is lodged and in force.")
  if (!held.length) return fix("No permit or instruction is in the project's folder. Upload it in Project Setup.", 'project-setup')
  const late = c.permit?.find((f) => f.topic === 'Lodging deadline' && !f.settled)
  if (late?.level === 'differs') return fix(late.text, 'project-setup')
  const files = `Held: ${few(held.map((f) => f.name), 3)}.`
  if (late?.level === 'note') return pass(`${files} Still in force. ${late.text}`)
  return yours(`${files} ${late?.text ?? "The permit's date and the months allowed to lodge are not in Project Setup's permit check, so confirm that it is still in force."}`)
}

function alignment(c: Facts): ChecklistResult {
  const bad = found(c, /^ALIGNMENT_(CORRECT|NOT_STATED)$/)
  const stay = found(c, /^ALIGNMENT_MAY_STAY$/)
  if (bad.length) return fix(few(bad, 3), 'survey-plan')
  if (!c.alignment.length) return na('No new beacon of this survey lies on the line between two found beacons.')
  if (stay.length) return yours(few(stay, 3))
  return pass(`Stated in the Calculations: ${few(c.alignment.map((r) => r.beacon))} on line.`)
}

function connections(c: Facts): ChecklistResult {
  const bad = found(c, /^CONNECTION_/)
  if (bad.length) return fix(`${few(bad, 3)}.`, 'survey-plan')
  if (!c.connections.length) return yours('The record has no connecting data. Confirm that no connection is needed (SI 727, section 44).')
  return pass(c.connections.map((k) => `${k.stand}: ${k.from} to ${k.to}${k.distance == null ? '' : ` ${k.distance.toFixed(2)} m`}`).join('; ') + '. Recomputed from the co-ordinates, and lettered on the diagrams.')
}

function adoptedComparison(c: Facts): ChecklistResult {
  const adopted = c.points.filter((p) => p.adopted_from)
  if (!adopted.length) return na('No co-ordinates are adopted from an earlier survey.')
  return yours(`${count(adopted.length, 'beacon is', 'beacons are')} adopted from S.R. ${[...new Set(adopted.map((p) => p.adopted_from))].join(', ')} (${few(adopted.map((p) => p.name))}). The app does not check this comparison.`)
}

const sr = (c: Facts) => issuedSrNumber(c.project?.sr_no)
const landWords = (c: Facts) => plain(composeSurveySource(c.project?.township, c.project?.parent_property) || c.project?.designation)
const roadway = (c: Facts, what: string) => c.roads.length
  ? yours(`${count(c.roads.length, 'road is', 'roads are')} digitised in this survey. The app does not check ${what}.`)
  : na('No road is laid out as a parcel in this survey.')

type Check = (c: Facts) => ChecklistResult
const GNSS = (what: string): Check => (c) => c.gnss ? na(`GNSS survey: ${what}.`) : yours('The app holds no angles or taped distances to check this from.')

const SECTION_A: [string, Check][] = [
  ['Field book cover completed and details checked', (c) => {
    const cover = c.parts.fieldBook[0] ?? ''
    const blank = ['Land Surveyor', 'Survey of', 'Surveyed in', 'Instruments', 'Address'].filter((k) => !new RegExp(`^${k} *: *\\S`, 'm').test(cover))
    return blank.length ? fix(`Not filled in on the cover: ${blank.join(', ')}.`, 'project-setup') : pass('Surveyor, survey, date, instruments and address are printed. Read them once.')
  }],
  ['Pages dated and numbered', (c) => {
    const pages = c.parts.fieldBook.slice(1)
    const numbers = pages.map((p) => /ELECTRONIC FIELD BOOK {2}E(\d+)/.exec(p)?.[1] ?? '')
    if (!pages.length || numbers.some((n, i) => Number(n) !== i + 1)) return fix('The field book pages are not numbered in order from E1.', 'field-book')
    const undated = pages.flatMap((p) => p.split('\n')).map((l) => l.split('  ')).filter((r) => r.length >= 5 && c.byName.has(r[0]) && !isControl(c.byName.get(r[0])) && !r.some((v) => /^\d\d\/\d\d\/\d{4}$/.test(v))).map((r) => r[0])
    if (undated.length) return fix(`No date is printed for: ${few(undated)}.`, 'csv-import')
    const none = c.own.length > 0 && c.own.every((p) => !p.survey_date)
    return pass(`Pages E1 to E${pages.length}, every observation dated.${none ? ' The field file gave no dates, so the survey date from Project Setup is printed.' : ''}`)
  }],
  ['Beacon description and party wall statements entered in field book', (c) => {
    const blank = c.own.filter((p) => !String(p.description ?? '').trim()).map((p) => p.name)
    if (blank.length) return fix(`No description for: ${few(blank)}.`, 'csv-import')
    if (!c.servitudes.length) return pass(`All ${c.own.length} points are described. No party wall is recorded.`)
    return /party-?wall/i.test(joined(c, 'fieldBook')) ? pass(`All ${c.own.length} points are described, and the party-wall servitudes are listed.`) : fix('Party walls are recorded but not listed in the field book.', 'field-book')
  }],
  ['No overwriting or erasures', () => yours('The app prints a clean record. Confirm that the copy you lodge has not been altered by hand.')],
  ['Co-ordinates on list checked from calculations and referenced to calculations and field notes', listFigures],
  ['Description of survey, system, units and constant on each page of the list', (c) => {
    const bad = c.parts.list.flatMap((p, i) => {
      const lacks = [[/SURVEY OF: *\S/, 'the survey'], [new RegExp(`Lo ${c.zone || '\\d+'}°`), 'the system'], [/Metres/, 'the units'], [/CONSTANTS +\S/, 'the constants']].filter(([re]) => !(re as RegExp).test(p)).map(([, w]) => w)
      return lacks.length ? [`list page ${i + 1} lacks ${lacks.join(', ')}`] : []
    })
    return !c.parts.list.length ? fix('The record has no Co-ordinate List.', 'coordinate-list') : onAll(c, bad, `On ${count(c.parts.list.length, 'page')}: Lo ${c.zone}°, metres, constants and the survey's description.`)
  }],
  ['Descriptions of beacons and stations checked from field book, stated as placed or found, and referenced', (c) => {
    const bad = descriptions(c, listed(c).filter((p) => !p.adopted_from))
    return bad.length ? fix(`Description or F/P differs from the survey's points: ${few(bad)}.`, 'survey-plan') : pass('Every description and every F or P agrees with the field data.')
  }],
  ['List in alphabetical and numerical order', (c) => {
    const bad = [...new Set(c.rows.map((r) => r.section))].map((s) => inOrder(c.rows.filter((r) => r.section === s).map((r) => r.name))).filter((v): v is string => !!v)
    return !c.rows.length ? fix('No rows were read from the Co-ordinate List.', 'coordinate-list') : onAll(c, bad, `${c.rows.length} rows, each section in order.`)
  }],
  ['Descriptions of adopted beacons checked and referenced', (c) => {
    const adopted = c.points.filter((p) => p.adopted_from)
    if (!adopted.length) return na('No beacons are adopted from an earlier survey.')
    const rows = new Map(c.rows.map((r) => [r.name, r]))
    const bad = [...new Set([...descriptions(c, adopted), ...adopted.filter((p) => !rows.get(p.name)?.calcs.startsWith('S.R.')).map((p) => p.name)])]
    return bad.length ? fix(`Not described or not referenced as adopted: ${few(bad)}.`, 'csv-import') : pass(`${few(adopted.map((p) => p.name))}: described, and referenced to ${[...new Set(adopted.map((p) => rows.get(p.name)!.calcs))].join(', ')}.`)
  }],
  ['Conversions from local origins', (c) => c.steps?.['report-on-survey']?.report_data?.surveyBasis?.localSystem ? yours('The survey is based on a local system. The app does not check the conversion.') : na(`The survey is on Lo ${c.zone}°, not on a local system.`)],
  ['Conversions to metric', conversions],
  ['Base reduction', GNSS('no base was measured')],
  ['Reduction of measured distances, transcription', GNSS('no distances were taped')],
  ['Error figure', GNSS('no triangulation')],
  ['Horizontal observations, means', GNSS('no horizontal angles')],
  ['Traverses oriented and adjusted', GNSS('no traverse')],
  ['Polars to beacons and stations within limits', GNSS('no polars')],
  ['Comparison of co-ordinates (or sketch), Reg. 67(5)', comparison],
  ['Comparison if any co-ordinates adopted (Reg. 5, or Reg. 15 on some copies of the form)', adoptedComparison],
  ['Consistency check and area given in calculations', areas],
  ['Planning approval (or permit) lodged and still in force', lodgedPermit],
  ['Report signed and dated', (c) => c.parts.report.length ? yours('The Report on Survey is in the record. Sign and date it.') : fix('The record has no Report on Survey.', 'report-on-survey')],
]

const SECTION_B: [string, Check][] = [
  ['Description', (c) => {
    // The title block's lines are interleaved with the sheet's own lettering, so look for each word of the title.
    const t = plain(mapOf(c))
    const lacks = [...c.lots.length <= 3 ? c.lots.map(c.nameOf) : [], ...(composeSurveySource(c.project?.township, c.project?.parent_property) || '').split(/\s+/).filter((w) => w.length > 2)].filter((w) => !t.includes(plain(w)))
    return lacks.length ? fix(`Not found in the title: ${few(lacks)}.`, 'survey-plan') : pass('The title names the land as Project Setup does.')
  }],
  ['District', (c) => plain(mapOf(c)).includes(`${plain(c.project?.district)}DISTRICT`) ? pass(`${c.project.district} District.`) : yours('The title has no district line; the app leaves it off when a stand is named by its township alone. Confirm that this is what you want.')],
  ['True North', (c) => /\bT {1,3}N\b/.test(mapOf(c)) ? pass('The north point is drawn.') : fix('No north point was found.', 'survey-plan')],
  ['Scale', (c) => scaleOf([statedScale(mapOf(c))])],
  ['Co-ordinate axes and values', (c) => {
    const n = (axis: string) => (mapOf(c).match(new RegExp(`\\b${axis} = [+-]?\\d`, 'g')) ?? []).length
    return n('X') >= 2 && n('Y') >= 2 ? pass(`${n('Y')} Y and ${n('X')} X values are printed.`) : fix('Fewer than two values were found on an axis.', 'survey-plan')
  }],
  ['Plot of co-ordinated points', (c) => {
    if (c.composition?.includesGeneralPlans) return yours("With a General Plan the working plan draws the outside figure's beacons only. Check them on the print.")
    const words = new Set(mapOf(c).split(/\s+/))
    // A beacon named after a stand on the sheet is lettered with its suffix alone (1345C is C in 1345).
    const missing = listed(c).filter((p) => !words.has(p.name) && !mapOf(c).includes(p.name) && !c.lots.some((l) => p.name.startsWith(c.nameOf(l)) && c.ringOf(l).includes(p.name))).map((p) => p.name)
    return missing.length ? fix(`Not named on the plan: ${few(missing)}.`, 'survey-plan') : pass(`All ${listed(c).length} points are named on the plan.`)
  }],
  ['Depiction of beacons and stations', (c) => {
    const unread = listed(c).filter((p) => { const s = parseBeaconStatus(p.status)
      return !s.kind && !s.provenance && displayDescription({ status: p.status ?? '', description: p.description ?? '' } as any) !== 'Not Beaconed'
    }).map((p) => p.name)
    return unread.length ? fix(`No found, placed or station status for: ${few(unread)}, so no sign can be chosen.`, 'csv-import') : pass("Every point has a status, and the app draws its sign from it.")
  }],
  ['Surrounding properties', (c) => neighbours(c, 'the plan')],
  ['Road names and width', (c) => roads(c)],
  ['Roadway data by computation', (c) => roadway(c, 'the roadway data')],
  ['Statements of vested roads', (c) => roadway(c, 'the vesting statement')],
  ['Area of vested roads', (c) => roadway(c, 'which roads vest')],
  ['Curvilinear and rectilinear area plus total', (c) => curves(c, 'these areas')],
  ['Indicatory data', (c) => curves(c, 'indicatory data')],
  ['Servitude designated and statements added', (c) => servitude(c, mapOf(c))],
  ['River reduction', (c) => curves(c, 'the river reduction')],
  ['River name and flow', (c) => curves(c, 'the river name and flow')],
  ['Alignment statement', alignment],
  ['Prescribed insets', (c) => {
    const insets = mapOf(c).match(/INSET \d+ \([^)]*\)/g) ?? []
    return !insets.length ? na('Everything is drawn on the main figure.') : insets.some((i) => /NOT TO SCALE/i.test(i)) ? yours(`${few(insets)}: one is not to scale.`) : pass(`${few(insets)}, each to a stated scale.`)
  }],
  ['Should any fences be shown', () => yours('Fences are not recorded in the app. Add any that matter.')],
  ['Signed and dated', (c) => yours(`${/Surveyed in [^\n]*/.exec(mapOf(c))?.[0]?.replace(/ by me,?.*$/, '') ?? 'No survey date was found on the plan'}. Sign it.`)],
]

function scaleOf(scales: (number | null)[]): ChecklistResult {
  if (!scales.length || scales.some((s) => !s)) return fix('No scale was found.', 'survey-plan')
  const odd = scales.filter((s) => !SI727_SCALE_LADDER.includes(s!))
  const said = [...new Set(scales)].map((s) => `1:${s}`).join(', ')
  return odd.length ? fix(`Not a prescribed scale: ${odd.map((s) => `1:${s}`).join(', ')}.`, 'survey-plan') : pass(`${said}, prescribed by SI 727.`)
}

const SECTION_C: [string, Check][] = [
  ['Directions or angles deleted', (c) => onAll(c, perDiagram(c, (d) => /DIRECTIONS/.test(d.text) && !/\bANGLES\b/.test(d.text) ? [] : ['the heading is not DIRECTIONS alone']), `Headed DIRECTIONS on ${all(c)}.`)],
  ['Trig system and constant', (c) => onAll(c, perDiagram(c, (d) => new RegExp(`Lo ${c.zone || '\\d+'}°`).test(d.text) && /Constants/.test(d.text) ? [] : ['system or constants missing']), `Lo ${c.zone}° and constants on ${all(c)}.`)],
  ['Data: co-ordinates etc.', (c) => {
    const saved = (c.check.diagrams ?? []).flatMap((d) => d.findings.filter((f) => f.level === 'error').map((f) => `${d.file}: ${f.message}`))
    const bad = perDiagram(c, (d) => d.letters.filter((l) => { const p = c.byName.get(l.name); return !p || !same(p, l) }).map((l) => l.name))
    return onAll(c, [...bad, ...saved], `${c.diagrams.reduce((n, d) => n + d.letters.length, 0)} co-ordinates on ${all(c)} agree with the Co-ordinate List.`)
  }],
  ['Beacon names', (c) => {
    const rings = c.lots.map((l) => [...c.ringOf(l)].sort().join('|'))
    return onAll(c, perDiagram(c, (d) => rings.includes(d.letters.map((l) => l.name).sort().join('|')) ? [] : [`its beacons are those of no parcel (${few(d.letters.map((l) => l.name))})`]), `The beacons on ${all(c)} are those of the parcel digitised.`)
  }],
  ['Data lettering agrees with figure and verbal definition', (c) => onAll(c, perDiagram(c, (d) => {
    const letters = d.letters.map((l) => l.letter)
    const closed = [...letters, letters[0]]
    return d.figure.join() === closed.join() && d.sides.map((s) => s.side).join() === letters.map((l, i) => l + closed[i + 1]).join() ? [] : ['the letters of the sides, co-ordinates and figure differ']
  }), `Sides, co-ordinates and "The figure ..." use the same letters on ${all(c)}.`)],
  ['Consistency', (c) => onAll(c, perDiagram(c, sideMisfits), `Every side's distance and direction fit its co-ordinates within rounding on ${all(c)}.`)],
  ['Connections', connections],
  ['Area', (c) => onAll(c, perDiagram(c, (d) => {
    const m2 = Math.abs(shoelaceAreaYX(d.letters))
    return d.areaM2 !== null && Math.abs(m2 - d.areaM2) <= d.areaUnit ? [] : [`prints ${d.areaM2 ?? 'no'} m², its co-ordinates give ${m2.toFixed(1)} m²`]
  }), `Each area agrees with the area from the co-ordinates printed beside it.`)],
  ['Servitude depicted, data and statements correct (incl. party walls)', (c) => c.servitudes.length ? yours(`${count(c.servitudes.length, 'servitude is', 'servitudes are')} recorded. Check each on its diagram.`) : na('No servitude or party wall is recorded in this survey.')],
  ['Radii of curves', (c) => curves(c, 'radii')],
  ['Co-ordinates of centres', (c) => curves(c, 'centres')],
  ['Indicatory data', (c) => curves(c, 'indicatory data')],
  ['Beacon descriptions', (c) => onAll(c, perDiagram(c, (d) => {
    const groups = [...d.text.matchAll(/^(All|[A-Z]\d*(?:, [A-Z]\d*)*) +: +(.+)$/gm)].map((m) => ({ letters: m[1].split(', '), all: m[1] === 'All', said: plain(m[2]) }))
    return d.letters.filter((l) => !groups.some((g) => (g.all || g.letters.includes(l.letter)) && plain(c.byName.get(l.name)?.description).startsWith(g.said))).map((l) => l.name)
  }), `Descriptions on ${all(c)} agree with the field data.`)],
  ['Surrounding properties', (c) => neighbours(c, 'the diagram')],
  ['North pointer oriented', (c) => onAll(c, perDiagram(c, (d) => /\bT {1,3}N\b/.test(d.text) ? [] : ['no north point was found']), `The north point is on ${all(c)}.`)],
  ['Scale', (c) => scaleOf(c.diagrams.map((d) => d.scale))],
  ['Plot of figure correct', () => yours('Drawn from the co-ordinates checked above. Scale a side or two on the print.')],
  ['Check that there are no new sides of more than 6 000 m', (c) => {
    const long = perDiagram(c, (d) => d.sides.filter((s) => s.metres > 6000).map((s) => `${s.side} ${s.metres} m`))
    return onAll(c, long, `The longest side is ${Math.max(0, ...c.diagrams.flatMap((d) => d.sides.map((s) => s.metres))).toFixed(2)} m.`)
  }],
  ['Plot of curvilinear boundary', (c) => curves(c, 'the plot')],
  ['River name and flow', (c) => curves(c, 'the river name and flow')],
  ['Colour wash', colourWash],
  ['Roads colour washed, named and width given', (c) => roads(c, true)],
  ['Topography, if any on the working plan or General Plan', () => yours('The app records no topography. Add any that matters.')],
  ['Size of figure if over 650 mm squared', (c) => {
    const mm = c.diagrams.map((d) => Math.max(...[d.letters.map((l) => l.y), d.letters.map((l) => l.x)].map((v) => Math.max(...v) - Math.min(...v))) * 1000 / (d.scale || Infinity))
    const largest = Math.round(Math.max(0, ...mm))
    return largest > 650 ? yours(`The largest figure is ${largest} mm across.`) : na(`The largest figure is ${largest} mm across.`)
  }],
  ['Common data agrees', (c) => {
    const seen = new Map<string, { metres: number; seconds: number; land: string }>()
    let shared = 0
    const bad: string[] = []
    for (const d of c.diagrams) d.sides.forEach((s, i) => {
      const [a, b] = [d.letters[i], d.letters[(i + 1) % d.letters.length]].map((l) => l?.name)
      if (!a || !b) return
      const back = seen.get(`${b}|${a}`) ?? seen.get(`${a}|${b}`)
      if (!back) { seen.set(`${a}|${b}`, { ...s, land: d.land }); return }
      shared++
      const turn = (Math.abs(back.seconds - s.seconds) % 648000)
      if (Math.abs(back.metres - s.metres) > 0.001 || Math.min(turn, 648000 - turn) > 0.5) bad.push(`${a}-${b} differs between ${back.land} and ${d.land}`)
    })
    return shared ? onAll(c, bad, `${count(shared, 'side')} shared by two diagrams print the same distance and direction.`) : na('No two diagrams share a side.')
  }],
  ['Lines defining difference in tenure', () => yours('Tenure is not recorded in the app.')],
  ['Verbal definition', (c) => onAll(c, perDiagram(c, (d) => d.figure.length > 3 && d.areaM2 && d.land ? [] : ['incomplete']), `The figure, its area and the land are stated on ${all(c)}.`)],
  ['Description', (c) => {
    const land = landWords(c)
    const drawn = c.diagrams.map((d) => plain(d.land))
    const bad = [...perDiagram(c, (d) => plain(d.land).endsWith(land) ? [] : ['does not name the land as Project Setup does']), ...c.lots.map(c.nameOf).filter((n) => !drawn.some((d) => d.includes(plain(n)))).map((n) => `no diagram for ${n}`)]
    return onAll(c, bad, `${all(c).replace(/^./, (l) => l.toUpperCase())}: the parcel, of ${composeSurveySource(c.project?.township, c.project?.parent_property) || c.project?.designation}.`)
  }],
  ['District', (c) => onAll(c, perDiagram(c, (d) => plain(d.text).includes(`DISTRICTOF${plain(c.project?.district)}`) ? [] : ['district differs from Project Setup']), `${c.project?.district} on ${all(c)}.`)],
  ['Certificate date and signature', (c) => {
    const undated = perDiagram(c, (d) => /Surveyed in \S+/.test(d.text) ? [] : ['no survey date'])
    return undated.length ? fix(few(undated), 'project-setup') : yours(`Dated ${/Surveyed in (.*?) by me/.exec(c.diagrams[0]?.text ?? '')?.[1] ?? ''}. Sign each diagram.`)
  }],
  ['Copies compared', () => yours('Compare the printed copies.')],
  ['Amendments initialled', () => yours('Initial anything changed by hand.')],
  ['No erasures', () => yours('Confirm that no print has been altered.')],
  ['Reg. 5 data', adoptedComparison],
]
const DEEDS: [string, string, string][] = [
  ['Immediate parent diagram number', 'parent_diagram_no', 'parent diagram number'],
  ['Immediate parent title deed', 'deed_of_transfer_no', 'title deed number'],
  ['Original title diagram number', 'original_title_diagram_no', 'original title diagram number'],
  ['Original title deed number', 'original_title_deed_no', 'original title deed number'],
]

const gp = (c: Facts) => (c.parts.generalPlans.length ? c.parts.generalPlans : c.check.generalPlan?.pages ?? []).join('\n')
const LOOK = (text: string): Check => () => yours(text)
const SECTION_D: [string, Check][] = [
  ['Prescribed co-ordinates given and checked from list', (c) => {
    const rows = [...gp(c).matchAll(/(\S+) {2}([+-] ?\d[\d ]*,\d\d) {2}([+-] ?\d[\d ]*,\d\d)/g)].map((m) => ({ name: m[1], y: figure(m[2]), x: figure(m[3]) })).filter((r) => c.byName.has(r.name))
    const bad = rows.filter((r) => !same(c.byName.get(r.name)!, r)).map((r) => r.name)
    return bad.length ? fix(`Differs from the Co-ordinate List: ${few(bad)}.`, 'survey-plan') : rows.length ? pass(`${rows.length} co-ordinates agree with the Co-ordinate List.`) : yours("The plan's co-ordinates could not be read.")
  }],
  ['Trig system', (c) => new RegExp(`Lo ${c.zone || '\\d+'}°`).test(gp(c)) ? pass(`Lo ${c.zone}°.`) : fix('The system was not found on the plan.', 'survey-plan')],
  ['Constant', (c) => /Constants/.test(gp(c)) ? pass('Printed with the co-ordinates.') : fix('The constants were not found on the plan.', 'survey-plan')],
  ['Consistency of outside figure and sides summed', LOOK('The figure is in the Area & Consistency pages. The app does not sum sides along its lines.')],
  ['Consistency of blocks and sides summed', LOOK('The app does not check blocks.')],
  ['Consistency of each stand', areas],
  ['Prescribed connections', (c) => c.connections.length ? connections(c) : yours('The record has no connecting data. Confirm that none is needed.')],
  ['Sum of sides on common line agree', LOOK('The app does not sum sides along a common line.')],
  ['Area of stands', (c) => {
    const text = gp(c)
    const off = c.lots.filter((l) => {
      const m2 = Math.abs(shoelaceAreaYX(c.ringOf(l).map((n) => c.byName.get(n)).filter((p): p is CheckedPoint => !!p).map((p) => ({ y: bankersRound(p.y, 2), x: bankersRound(p.x, 2) }))))
      const said = [...text.matchAll(new RegExp(`(?:^|\\s)${c.nameOf(l).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} {2}(\\d[\\d ]*(?:,\\d+)?)(?= {2}|$)`, 'gm'))].map((m) => figure(m[1]))
      return !said.some((v) => Math.abs(v - m2) <= 1 || Math.abs(v * 10_000 - m2) <= 1)
    }).map(c.nameOf)
    return !off.length && c.lots.length ? pass(`${c.lots.length} areas agree with the co-ordinates.`) : yours(`The app could not match the printed area of: ${few(off)}. Check them.`)
  }],
  ['Servitude depicted, data and statements correct (incl. party walls)', (c) => servitude(c, gp(c))],
  ['Roadway data and widths', LOOK('Check the widths of the roads laid out; the app does not check them.')],
  ['Radii of curves', (c) => curves(c, 'radii')],
  ['Co-ordinates of centres', (c) => curves(c, 'centres')],
  ['Indicatory lines', (c) => curves(c, 'indicatory lines')],
  ['River reduction and flow', (c) => curves(c, 'the river')],
  ['Beacon descriptions', (c) => /DESCRIPTION OF BEACONS/i.test(gp(c)) ? pass('The Description of Beacons is on the plan.') : fix('No Description of Beacons was found.', 'survey-plan')],
  ['Heading', LOOK('Read the heading.')],
  ['Description', (c) => (composeSurveySource(c.project?.township, c.project?.parent_property) || String(c.project?.designation ?? '')).split(/\s+/).every((w) => plain(gp(c)).includes(plain(w))) ? pass('The land is named as in Project Setup.') : fix('The plan does not name the land as Project Setup does. Make it again.', 'survey-plan')],
  ['District', (c) => plain(gp(c)).includes(`DISTRICTOF${plain(c.project?.district)}`) ? pass(`${c.project.district}.`) : fix('The district differs from Project Setup.', 'survey-plan')],
  ['Stands numbered correctly on figure', (c) => {
    const words = new Set(gp(c).split(/\s+/))
    const missing = c.lots.map(c.nameOf).filter((n) => !words.has(n))
    return missing.length ? yours(`Not read on the plan: ${few(missing)}.`) : pass(`All ${c.lots.length} stand numbers are on the plan.`)
  }],
  ['All surrounding properties', LOOK('Check the neighbours round the outside figure.')],
  ['True North and zero meridian', LOOK('Check both on the print.')],
  ['Scale', (c) => scaleOf([statedScale(gp(c))])],
  ['Co-ordinate axes', (c) => /Y = [+-]/.test(gp(c)) && /X = [+-]/.test(gp(c)) ? pass('Y and X values are printed.') : fix('No axis values were found.', 'survey-plan')],
  ['Reference marks (co-ordinate and plot)', (c) => c.points.some((p) => parseBeaconStatus(p.status).kind === 'RM') ? yours('Check each reference mark on the plan.') : na('No reference mark is in this survey.')],
  ['Plot of all co-ordinated points', LOOK('Check on the print.')],
  ['Sides checked by scaling', LOOK('Scale some sides on the print.')],
  ['Prescribed size of plan', LOOK('Check the printed sheet.')],
  ['Prescribed margins', LOOK('Check the printed sheet.')],
  ['Signed', LOOK('Sign the plan.')],
  ['Date of survey', (c) => /Surveyed in \S+/.test(gp(c)) ? pass(/Surveyed in (.*?)(?: by me|\n|$)/.exec(gp(c))![0].replace(/ by me$/, '') + '.') : fix('No date of survey was found.', 'project-setup')],
  ['Certificates correct', LOOK('Read the certificates.')],
  ['Amendments initialled', LOOK('Initial anything changed by hand.')],
  ['Topography accords with working plan', LOOK('The app records no topography.')],
  ['Original and immediate title deed and diagram numbers', (c) => {
    const blank = DEEDS.filter(([, f]) => !String(c.project?.[f] ?? '').trim()).map(([, , l]) => l)
    return blank.length ? fix(`Not entered: ${blank.join(', ')}.`, 'project-setup') : yours('All four are entered. Check them on the plan.')
  }],
  ['Lines defining conditions of tenure', LOOK('Tenure is not recorded in the app.')],
  ['Statement re co-ordinates in High Density Development Townships', LOOK('Add it if this is a high density township.')],
  ['Every beacon and reference mark named', LOOK('Check on the print.')],
]

const run = (c: Facts, id: ChecklistSection['id'], title: string, items: [string, Check][]): ChecklistSection => ({
  id, title, items: items.map(([label, check], i) => ({ key: `${id}${i + 1}`, no: i + 1, label, ...check(c) })),
})

/** The form, worked through. Null when there is no Complete Survey Record to check. */
export function checkRecordAgainstForm(input: ChecklistInput): { sections: ChecklistSection[]; notices: ChecklistNotice[] } | null {
  if (!input.check.record) return null
  const c = gather(input)
  const sections = [run(c, 'A', 'Field book, co-ordinate list and calculations', SECTION_A)]
  sections.push(mapOf(c) ? run(c, 'B', 'Working plan', SECTION_B)
    : { id: 'B', title: 'Working plan', items: [{ key: 'B', no: null, label: 'Working plan', ...fix('The record holds no working plan.', 'survey-plan') }] })
  const plans = input.composition
  const wantDiagrams = plans ? plans.includesDiagrams : c.diagrams.length > 0
  if (wantDiagrams || c.diagrams.length) {
    const deeds = DEEDS.map(([label, field, said], i) => ({ key: `C-deed${i + 1}`, no: null, label, ...blankNumber(c, field, said) }))
    const s = run(c, 'C', 'Diagrams', c.diagrams.length ? SECTION_C : [])
    if (!c.diagrams.length) s.items.push({ key: 'C', no: null, label: 'Diagrams', ...fix('The record holds no diagram.', 'survey-plan') })
    sections.push({ ...s, items: [...s.items, ...deeds] })
  }
  if (plans?.includesGeneralPlans || c.parts.generalPlans.length) {
    sections.push(gp(c) ? run(c, 'D', 'General Plan', SECTION_D)
      : { id: 'D', title: 'General Plan', items: [{ key: 'D', no: null, label: 'General Plan', ...fix('No General Plan is in the record or saved in the project.', 'survey-plan') }] })
  }
  return { sections, notices: notices(c) }
}

const STEP_NAMES: Record<string, string> = {
  'project-setup': 'Project Setup', 'csv-import': 'Import CSV', 'site-calibration': 'Site Calibration', 'control-point-selection': 'Control Points',
  'field-book': 'Field Book', 'calculations-part1': 'Calculations', 'beacon-comparison': 'Beacon Comparison', servitudes: 'Boundaries & Abutters',
  'survey-plan': 'Survey Plan', 'report-on-survey': 'Report on Survey',
}

/** What the form has no line for, but the surveyor should know before lodging. */
function notices(c: Facts): ChecklistNotice[] {
  const out: ChecklistNotice[] = []
  const made = c.check.record!.mtimeMs
  // The record saves some steps itself while it is made, so a minute is allowed.
  const since = Object.entries(STEP_NAMES).filter(([k]) => Date.parse(c.steps?.[k]?.last_modified ?? '') > made + 60_000).map(([, label]) => label)
  if (since.length) out.push({ level: 'attention', text: `Saved since this record was made: ${since.join(', ')}. If that changed anything the record prints, make it again.`, step: 'survey-plan' })
  // Fields of the project row are saved without a step; the S.R. number is one, and the print check covers it.
  for (const f of c.findings) if (!c.used.has(f.message)) out.push({ level: f.level === 'error' ? 'attention' : 'note', text: `${f.message.replace(/^./, (l) => l.toUpperCase())}.`.replace(/\.\.$/, '.'), step: f.level === 'error' ? 'survey-plan' : undefined })
  const open = (c.permit ?? []).filter((f) => f.level === 'differs' && !f.settled)
  if (open.length) out.push({ level: 'attention', text: `The permit differs from the survey on: ${open.map((f) => f.topic).join(', ')}.`, step: 'project-setup' })
  const papers = resolveLodgementDocuments(c.files, c.composition).filter((d) => ['Beacon receipt', 'Searches', 'Permit/Instruction and layout'].includes(d.label) && !d.present).map((d) => d.label)
  if (papers.length && c.files.length) out.push({ level: 'note', text: `Not in the project's folder, so not in the record: ${papers.join(', ')}.` })
  if (!sr(c)) out.push({ level: 'note', text: 'The S.R. number is not entered yet, so its space prints empty.' })
  if (c.parcels.some((p) => isRemainderParcel(p) && !isOutsideFigureParcel(p)) && c.connections.length === 0) out.push({ level: 'note', text: 'This survey leaves a remainder, but the record prints no connecting data.', step: 'survey-plan' })
  return out
}

/** How the items stand, for the summary. */
export function tally(sections: ChecklistSection[]): Record<ChecklistStatus, number> {
  const n: Record<ChecklistStatus, number> = { passed: 0, attention: 0, na: 0, confirm: 0 }
  for (const s of sections) for (const i of s.items) n[i.status]++
  return n
}
