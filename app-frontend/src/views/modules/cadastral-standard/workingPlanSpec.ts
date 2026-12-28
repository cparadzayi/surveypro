import { subjectSides } from './sideAnnotations'
import { parseBeaconStatus, isLinePoint } from '@/utils/beaconStatus'
import { insetScaleToFit } from '../../../../../app-shared/insetScales'
import { isReferenceMarkName } from '../../../../../app-shared/beaconName'
import { displayTrigName } from '../../../../../app-shared/trigName'
import { isNamedLand, withStandWord } from '../../../../../app-shared/standSubject'
import { isRoadName } from '../../../../../app-shared/roadParcel'
import { designationPhrase, formatStandRanges, fullDesignationPhrase } from '@/utils/planDesignation'
import { isRemainderParcel } from '@/utils/designationParcels'
/**
 * Builds the Working Plan module's `spec` from what SurveyPlanMapView already
 * holds: the final coordinate list (as the beacons FeatureCollection, which has
 * already had the swapped-coordinate correction applied) and each parcel's
 * NAMED ring from metadata.cape_lo_points.
 *
 * Sourcing rings from cape_lo_points is what lets this avoid proximity matching
 * (planPayload.ts's beaconsForParcel, VERTEX_TOL = 0.05 m). Snapping ring
 * vertices to the nearest beacon fails by drawing a plausible WRONG plan; a
 * named ring either resolves or it doesn't.
 */

/**
 * SI 727 Fifth Schedule conventional signs (pp. 3306-3307).
 *
 *   placed          beacon placed                        open circle
 *   found           beacon found and adopted             concentric circles
 *   foundNotAdopted beacon found and not adopted         concentric circles, struck
 *   rm              reference mark                       circle with a cross
 *   ws              survey station, marked               circle with a filled centre
 *   wsu             survey station, unmarked             filled dot
 *   trig            trigonometrical beacon / TSM         black triangle in a circle
 *   ocp             official control point               inverted black triangle in a circle
 *
 * 'peg' is retained as an alias of 'placed' for the description-based fallback,
 * which predates these codes; the renderer draws both as a beacon placed.
 */
export type WorkingPlanSymbol =
  | 'placed' | 'peg' | 'found' | 'foundNotAdopted'
  | 'rm' | 'ws' | 'wsu' | 'trig' | 'ocp'

export interface WorkingPlanBeacon {
  name: string
  X: number
  Y: number
  symbol: WorkingPlanSymbol
  label: 'auto'
  /**
   * A control point's monument NAME -- "Mnyami" under trig beacon 170/P. Only
   * control points (trig beacons / official control points) carry one, and the
   * renderer letters it centred below the sign. Absent on every other beacon.
   */
  cpName?: string
}

export interface WorkingPlanParcel {
  label: string
  ring: string[]
  /** A road digitised as a parcel: its width, from the road sides of the other parcels tagged along it, so it is
   *  lettered "Road 12,00m" as the diagrams letter it. */
  widthM?: number
}

/** Free text placed at a ground coordinate -- a neighbouring property's name. */
export interface WorkingPlanNote {
  text: string
  X: number
  Y: number
  /** The side the name belongs to (ring order), so the renderer keeps it on that side of the stubs drawn from
   *  the side's corners: 1344 of SR 237 was set below the 1344/1345 offshoot, in 1345. */
  side?: { from: string; to: string }
  /** The stretch of a side this neighbour holds when several share the side (from the cadastral base): the
   *  name stands square off the middle of the stretch. Ends in Lo, X southing and Y westing. */
  piece?: { a: { X: number; Y: number }; b: { X: number; Y: number } }
}

/**
 * The examination docket asks the Working Plan for "14. Area of property",
 * singular. Per-stand areas are a GENERAL PLAN check ("10. Area of stands
 * checked"), so the working plan states one figure rather than a table.
 *
 * That figure is the parent's REGISTERED area when it has been captured -- on a
 * subdivision the property is the land being subdivided, and its registered
 * area is the authority. Falling back to the computed total of the surveyed
 * parcels keeps the item satisfied when no registered area is to hand, but it
 * is our arithmetic rather than the title's.
 */
/** A name lettered along a side: the renderer rotates it and places it clear of
 *  the figure. Used for roads and servitudes alike -- both are adjoining
 *  features named along the boundary they abut. */
export interface WorkingPlanRoad {
  name: string
  from: string
  to: string
  /** What this label is: the feature's own name (the only one a beacon is said to abut), its
   *  width, or where it leads. Absent means the name. */
  part?: 'name' | 'width' | 'dest'
}

export interface WorkingPlanInsetBeacon {
  name: string
  X: number
  Y: number
  /** The station's own conventional sign. The inset renderer draws the whole
   *  Fifth Schedule set, so a working station appears as a working station. */
  symbol: WorkingPlanSymbol
  /** Monument name lettered as a second line under a control point's sign. */
  cpName?: string
}

export interface WorkingPlanInset {
  /**
   * A hint only. The renderer draws the trig inset as a map to the finest round scale at which its stations,
   * their names, the caption and the north arrow fit the cell without touching, and states that scale in the
   * caption; it no longer takes the scale from here.
   */
  scale: number
  beacons: WorkingPlanInsetBeacon[]
}

/** The party-wall servitude statement's rows: the stands a wall joins and its beacon-pair boundary. */
export interface WorkingPlanPartyWall {
  stands: string
  boundary: string
}

/**
 * Which working plan this is. A survey that encloses General Plans gets the General Plan's working plan: the
 * outside figure alone, one label naming every stand it holds, and the party-wall servitude table. A survey
 * of diagrams only keeps the original sheet, which draws each stand.
 */
export type WorkingPlanKind = 'general' | 'diagrams'

/** One sheet of a multi-sheet General Plan, as the working plan states it: its number, its stands, its part of the figure. */
export interface WorkingPlanSheet {
  number: number
  /** "STANDS 1665 - 1737, 1868" -- the stand numbers ON this sheet. */
  stands: string
  /** This sheet's part of the outside figure, in the survey's own X (southing) and Y (westing). */
  polygon: Array<{ X: number; Y: number }>
}

export interface WorkingPlanSpec {
  /**
   * A General Plan of several sheets: each sheet's number and stands, lettered inside its part of the figure.
   * Absent for a single sheet.
   */
  sheets?: WorkingPlanSheet[]
  /** The cut(s) that divide the outside figure between the sheets, drawn as the split line. */
  splitLines?: Array<Array<{ X: number; Y: number }>>
  /**
   * The paper. Left out, the renderer chooses: A4, and A3 only when a figure that does not fit 1:2500 on A4
   * does on A3, so the plan can still be plotted at 1:2500.
   */
  sheetSize?: 'A4' | 'A3'
  /** Absent means 'diagrams', the original sheet. */
  kind?: WorkingPlanKind
  /** The party-wall servitude table of a General Plan's working plan. */
  partyWalls?: WorkingPlanPartyWall[]
  /** 'auto', or the denominator the surveyor picked in the plan-scale dropdown (2500 for 1:2500). */
  scale: 'auto' | number
  /** The A4 sheet's way up. A working plan is usually landscape; portrait suits a tall figure. */
  orientation: 'landscape' | 'portrait'
  beacons: WorkingPlanBeacon[]
  parcels: WorkingPlanParcel[]
  title: string[]
  certificate: { line1: string; line2: string }
  approvalBox: boolean
  /** Locality diagram. Omitted entirely when no calibration was imported. */
  inset?: WorkingPlanInset
  /** Surrounding properties. Omitted when no contiguous side was tagged. */
  notes?: WorkingPlanNote[]
  /**
   * Abutting neighbours, marked with outward stubs at the terminals they
   * touch -- the same mark the diagram draws, from the same helpers. Not
   * de-duplicated the way the NAMES are: each tagged side is a real abutment,
   * and dropping one would understate what adjoins the land.
   */
  contiguous?: Array<{ from: string; to: string; end?: 'from' | 'to' | 'both' | 'mid' }>
  /** Roads and servitudes, lettered along the side they abut. */
  roads?: WorkingPlanRoad[]
  /**
   * A road's boundary carried on past the figure: the road side (from -> to, ring order) and the terminals its
   * Boundaries & Abutters setting names, as the diagram draws them (roadOffshootSegments). None at a terminal
   * where the road turns onto another road side. SR 237: the road past SLE is stand 1345's boundary.
   */
  roadOffshoots?: Array<{ from: string; to: string; end: 'from' | 'to' | 'both'; name?: string }>
  /**
   * The remaining extent's own boundary -- the sides no new subdivision shares.
   * Drawn dashed, as pre-existing parent boundary. A shared side is left out:
   * the stand that shares it already draws it solid, and a dashed line over the
   * top would contradict it.
   */
  remainderBoundary?: Array<{ from: string; to: string }>
  /** What to letter the remaining extent. Absent when there is no remainder. */
  remainderLabel?: string
  /** The remainder's full ring of beacon names, so its label can be centred on
   *  the parcel. Its unshared sides alone do not give the centre. */
  remainderRing?: string[]
  /** Survey Record number, already prefixed for printing. */
  srNumber?: string
  /**
   * Properties the surveyor names at a beacon, by beacon name, for land the plan does not draw (the property
   * south of a far found beacon, the township round a corner). Lettered round the beacon on the sheet and in the
   * insets; toward is a compass point (N ... NW) giving the side. Absent when none were entered.
   */
  beaconAbutters?: BeaconAbutters
  /**
   * What the cadastral base says each beacon stands on, for land the sheet does not draw (POST
   * /cadastral-base/beacon-abutters): bearing in degrees from true north toward the parcel. Lettered only at a
   * beacon with no beaconAbutters entry: the typed names are the override.
   */
  baseAbutters?: BaseAbutters
  /**
   * Where the cadastral base's boundaries leave each corner of a drawn ring, as a point on the line (Lo): an
   * offshoot stub at that corner runs along the neighbour's own boundary instead of carrying the stand's side on.
   */
  baseOffshoots?: Record<string, Array<{ X: number; Y: number }>>
  /**
   * Where base parcels divide part-way along a drawn side at a point that is no beacon of the sheet (SR 236:
   * 99B, 100B and 101B on stand 1694's side), with the points its base lines run toward: an offshoot stub each.
   */
  baseDivisions?: Array<{ X: number; Y: number; dirs: Array<{ X: number; Y: number }> }>
  /**
   * The survey's connections (a corner tied to a beacon off its boundary, SR 237's SLE -> DB), drawn as a dashed
   * line where both ends are drawn: on the figure, or in the inset that holds the far end. Both ends are beacons
   * of the sheet; absent when there are none.
   */
  connections?: Array<{ from: string; to: string }>
}

export type BaseAbutters = Record<string, Array<{ label: string; bearing?: number; distanceM?: number }>>

/**
 * The request for the base's beacon abutters: every beacon of the sheet as { name, y, x } (y westing, x
 * southing), and the rings the sheet draws (its parcels and the remainder), so the base leaves those out.
 */
export function baseAbutterRequest(
  spec: Pick<WorkingPlanSpec, 'beacons' | 'parcels' | 'remainderRing'>,
  township?: string,
  subjects: WorkingPlanSpecResult['sideSubjects'] = [],
) {
  const at = new Map(spec.beacons.map(b => [b.name, [b.Y, b.X] as [number, number]]))
  const ringOf = (names: string[]) => names.map(n => at.get(n)).filter((p): p is [number, number] => !!p)
  const drawn = [...spec.parcels.map(p => p.ring), ...(spec.remainderRing ? [spec.remainderRing] : [])]
    .map(ringOf).filter(r => r.length >= 3)
  return {
    beacons: spec.beacons.map(b => ({ name: b.name, y: b.Y, x: b.X })),
    drawn,
    ...(subjects.length ? { subjects } : {}),
    ...(township ? { township } : {}),
  }
}

type SideAnnotationList = NonNullable<WorkingPlanSpecContext['sideAnnotations']>[string]

/**
 * The surveyor's side tags with the base's proposals added on the sides the surveyor left untagged (a tagged
 * side, whatever it says, is the surveyor's). Keyed by parcel id, as sideAnnotationsBySubject is.
 */
export function withBaseSides(
  tagged: WorkingPlanSpecContext['sideAnnotations'],
  fromBase: Record<string, SideAnnotationList>,
): NonNullable<WorkingPlanSpecContext['sideAnnotations']> {
  const out: NonNullable<WorkingPlanSpecContext['sideAnnotations']> = { ...(tagged ?? {}) }
  for (const [id, list] of Object.entries(fromBase ?? {})) {
    const own = out[id] ?? []
    const taken = new Set(own.filter(a => String(a?.label ?? '').trim() !== '').map(a => String(a.side ?? '').toUpperCase()))
    const added = (list ?? []).filter(a => a?.side && !taken.has(String(a.side).toUpperCase()))
    if (added.length) out[id] = [...own.filter(a => !added.some(b => b.side === a.side)), ...added]
  }
  return out
}

export type BeaconAbutters = Record<string, Array<{ label: string; toward?: string }>>

/**
 * The surveyor's abutting-property notes, one beacon per line: "DB: S Sebanga Park Township" or
 * "SLE: 1345; 973; SE Road; E Shurugwi Township". Names are separated by ';'; a leading compass point (N, NE,
 * E, SE, S, SW, W, NW) followed by a space says which side of the beacon the property lies. Blank lines and
 * lines without a beacon name are ignored.
 */
export function parseBeaconAbutters(text: string | null | undefined): BeaconAbutters {
  const out: BeaconAbutters = {}
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const m = /^\s*([^:]+?)\s*:\s*(.*)$/.exec(raw)
    if (!m) continue
    const names = m[2].split(';').map(x => x.trim()).filter(Boolean).map(x => {
      const d = /^(N|NE|E|SE|S|SW|W|NW)\s+(.+)$/i.exec(x)
      return d ? { label: d[2].trim(), toward: d[1].toUpperCase() } : { label: x }
    })
    if (names.length) out[m[1]] = [...(out[m[1]] ?? []), ...names]
  }
  return out
}

export interface WorkingPlanSpecResult {
  spec: WorkingPlanSpec
  /** Parcels that could not be drawn, surfaced to the surveyor as a warning. */
  skippedParcels: string[]
  /** How many beacons the coordinate list supplied. Zero is its own diagnosis. */
  beaconCount: number
  /** Ring names no beacon matched, deduped, in first-seen order. */
  missingBeacons: string[]
  /** Parcels that stored no named ring at all. */
  parcelsWithoutNamedRing: string[]
  /**
   * The rings whose sides were read for neighbours, keyed by parcel id, each corner { name, y, x } in the ring's
   * own side order (AB, BC, ...): what the cadastral base is asked to propose side tags for.
   */
  sideSubjects: Array<{ key: string; ring: Array<{ name: string; y: number; x: number }> }>
}

export interface WorkingPlanSpecContext {
  /** The surveyor's named abutting properties per beacon (parseBeaconAbutters), passed to the sheet as they are. */
  beaconAbutters?: BeaconAbutters
  /** The survey's connections by beacon name (generated and the surveyor's own); kept when both ends are on the sheet. */
  connections?: Array<{ from: string; to: string }>
  /**
   * The sheets a stored cut divides the outside figure into (deriveStoredSheets), and the cut polylines. With
   * two or more sheets a General Plan's working plan draws the split line and letters each part with its sheet
   * number and stands.
   */
  sheets?: Array<{ sheetNumber: number; stands: string[]; ring: Array<{ y: number; x: number }> }>
  cuts?: Array<Array<{ y: number; x: number }>>
  /** 'general' when the record encloses General Plans; anything else draws the stands. */
  kind?: WorkingPlanKind
  /** The party-wall statement rows (buildPartyWallStatementRows), carried on a General Plan's working plan. */
  partyWalls?: WorkingPlanPartyWall[]
  /** From exportBeaconsAsGeoJSON() — point coordinates are [Y, X] in Cape Lo. */
  beacons: GeoJSON.FeatureCollection
  /** parcels.value, each carrying metadata.cape_lo_points. */
  parcels: any[]
  projectInfo: any
  config: any
  /**
   * The Outside Figure parcel's id, from getOutsideFigureParcel(). It is the
   * remainder-of-parent figure General Plans draw around, not a stand on this
   * sheet — the SI 727 path excludes it the same way, tagging it
   * `isOutsideFigure` so the backend suppresses its label. Left undefined,
   * behaviour is unchanged: the parcel draws like any other.
   */
  outsideFigureId?: unknown
  /**
   * The imported GNSS site calibration, from siteCalibrationFrom(). Its pairs
   * are the national control the survey was actually tied to, which is what a
   * locality inset is for -- deliberately not a proximity search of the control
   * registry, which would show trigs this survey never observed.
   */
  calibration?: { pairs?: Array<{ pointId?: string; controlNorthing?: number; controlEasting?: number }> }
  /**
   * The national control chosen in Control Point Selection. The other way a
   * survey states what it is tied to: a traverse connection, or a job whose
   * calibration report was never imported, has these and no calibration at all,
   * and the inset then had nothing to show and vanished. Still not a proximity
   * search of the registry -- the surveyor picked these.
   */
  controlPoints?: Array<{ name?: string; X?: number; Y?: number; monuName?: string; description?: string; type?: string }>
  /**
   * Beacons carried from a previous approved survey (project_adopted_beacons rows). They are not coordinate
   * points -- never visited in the field -- so they were not on the sheet at all. A station or control point
   * among them (an adopted working station such as 177/2024 ST1, status P/WS) is a mark of this survey and
   * is drawn; so is an adopted beacon that one of the drawn boundary rings is built from. Other adopted
   * beacons stay off: they are on the Co-ordinate List, and a far found beacon is only clutter here.
   */
  adoptedBeacons?: Array<{ point_name?: string; y?: number | string; x?: number | string; status?: string; description?: string; sr_number?: string }>
  /**
   * Side annotations per parcel id, from sideAnnotationsBySubject. Sides tagged
   * `contiguous` name the neighbouring property along that side -- the only
   * place the data model records a surrounding property's designation.
   */
  sideAnnotations?: Record<string, Array<{
    side?: string; role?: string; label?: string; widthM?: number
    end?: 'from' | 'to' | 'both' | 'mid'
    /** Where the road leads at each end of the side (docket item 10). */
    destinationFrom?: string; destinationTo?: string
  }>>
}

/**
 * Is this parcel the remaining extent?
 *
 * Recognised by designation as well as by the Outside Figure flag: real data
 * designates it "REM", while getOutsideFigureParcel() only matches "outside
 * figure" -- so REM was drawn as an ordinary stand, solid boundary and all.
 *
 * Anchored and bounded, so a stand called REMBRANDT is a stand.
 */
const REMAINDER_NAME = /^(rem|rem\.|rem\.?\/|remainder|outside[\s_]*figure)$/i

function isRemainder(p: any, outsideFigureId: unknown): boolean {
  if (outsideFigureId !== undefined && outsideFigureId !== null && p?.id === outsideFigureId) return true
  // Shared with the designation-parcel rule set (designationParcels) so the
  // work plan's remaining-extent handling and every document's denominator can
  // never disagree about which parcel is the remainder.
  return isRemainderParcel(p)
}

/** What to letter it. The app's internal "Outside Figure" wording is not a
 *  cadastral label; REM is the conventional abbreviation a surveyor reads. */
function remainderLabelFor(p: any): string {
  const name = String(p?.designation ?? p?.stand ?? '').trim()
  return /^outside[\s_]*figure$/i.test(name) ? 'REM' : (name || 'REM')
}

/** A ring shorter than this is not a polygon. */
const MIN_RING = 3

/**
 * The inset box, in sheet millimetres, mirroring LAYOUT.inset.box in the
 * renderer (working-plan.js). Duplicated rather than imported because that
 * module is backend-only; if the box is ever resized there, the scale computed
 * here goes stale and the inset over- or under-fills.
 */
const INSET_BOX_MM = { w: 291.97 - 162.9, h: 196.13 - 109.69 }

// The ladder and the padding live in app-shared: the renderer has to choose a
// scale again whenever the inset box is split between several insets, and two
// copies would drift.

/**
 * Trigonometrical station or reference mark, from the Zimbabwe control
 * designation: Primary, Secondary, Tertiary and Quaternary monuments are all
 * trig stations and carry the triangle. Anything else -- BASE, RM7, a TSM --
 * is a reference mark and carries the double circle.
 */
/**
 * The control point ids the surveyor chose, read out of the workflow state.
 *
 * Two shapes reach these views, which is why this reads three places. The
 * database column carries step_data, and Control Point Selection is the step
 * that records the ids there (older projects carry the same list under project
 * setup). The composable's reactive state has no step_data at all -- it puts
 * them on projectInfo -- and that is the shape the Survey Plan view is handed,
 * so reading step_data alone found nothing and the locality inset stayed empty.
 * The in-memory copy is preferred because it is the live one.
 *
 * Anything that is not a usable id is dropped rather than fetched and 404'd.
 */
export function selectedControlPointIds(workflowState: any): number[] {
  const steps = workflowState?.step_data ?? {}
  const ids =
    workflowState?.projectInfo?.controlPointIds ??
    steps['control-point-selection']?.control_point_ids ??
    steps['project-setup']?.control_point_ids ??
    []

  return (Array.isArray(ids) ? ids : [])
    .map((id: unknown) => Number(id))
    .filter((id: number) => Number.isInteger(id) && id > 0)
}

/**
 * Control registry rows, shaped for the locality inset.
 *
 * zim_control_points stores y_gauss = Westing and x_gauss = Southing, which is
 * the opposite of how the two names read. The inset wants X = Southing and
 * Y = Westing, so the pairing has to cross: getting it backwards puts the
 * control some 2 000 km from the survey and silently rescales the whole
 * locality diagram to swallow it.
 *
 * A row missing a name or either ordinate is dropped. An inset beacon built
 * from NaN draws at an undefined position and drags the scale with it, so
 * losing the row is much the lesser harm.
 */
export interface ControlPointForInset {
  name: string
  X: number
  Y: number
  /** The registry row's monument name (monu_name) -- "MNYAMI" for trig 170/P.
   *  Empty when the registry holds none; the working plan needs it to letter
   *  the name under the control point's sign. */
  monuName: string
  /** What the row names about the monument, for recovering a bare name when
   *  monu_name itself is empty: monu_name if present, else area_nm -- the same
   *  fallback Control Point Selection shows. */
  description: string
  /** The registry's kind (PRIM, SEC, TERT, QUART, TSM or OCP). An OCP is drawn with the official control
   *  point's sign; the rest are trig beacons. */
  type?: string
}

export function controlPointsForInset(
  rows: Array<Record<string, any>> | null | undefined,
): ControlPointForInset[] {
  const out: ControlPointForInset[] = []

  for (const row of rows ?? []) {
    const name = String(row?.monu_num ?? row?.name ?? row?.monuNum ?? '').trim()
    const Y = Number(row?.y_gauss ?? row?.yGauss ?? row?.y)   // Westing
    const X = Number(row?.x_gauss ?? row?.xGauss ?? row?.x)   // Southing
    if (!name || !Number.isFinite(X) || !Number.isFinite(Y)) continue
    const monuName = String(row?.monu_name ?? row?.monuName ?? '').trim()
    out.push({
      name, X, Y,
      monuName,
      description: monuName || String(row?.area_nm ?? row?.areaNm ?? row?.areaName ?? '').trim(),
      ...(row?.type ? { type: String(row.type).toUpperCase() } : {}),
    })
  }

  return out
}

/**
 * The sign of an official control point recognised by its DESIGNATION in the survey's own coordinate list,
 * or undefined when the name is not one. A point is official control by what it is, not by how it was
 * coded: a station typed into the CSV as a plain found beacon ("6091/V", status F) is still control.
 *
 *   170/P  49/T  333/S  88/Q   Primary, Secondary, Tertiary, Quaternary stations: trig beacons
 *   TSM5168                    Town Survey Mark: a trig beacon / TSM, the same sign (as the Co-ordinate List counts it)
 *   6091/V                     the V series: an official control point (the inverted triangle)
 *
 * An explicit status of TRIG, OCP, RM, WS or WSU still decides first; see beaconSymbol.
 */
export function officialControlSymbol(name: string | null | undefined): 'trig' | 'ocp' | undefined {
  const n = String(name ?? '').trim().toUpperCase()
  if (/^\d+\/[PSTQ]$/.test(n) || /^TSM\d+$/.test(n)) return 'trig'
  if (/^\d+\/V$/.test(n)) return 'ocp'
  return undefined
}

export function insetSymbolFor(pointId: string | null | undefined): 'trig' | 'ocp' | 'rm' {
  const id = String(pointId ?? '').trim()
  if (/\/V$/i.test(id)) return 'ocp'
  return /\/[PSTQ]$/i.test(id) ? 'trig' : 'rm'
}

/**
 * The official control points the survey lists that stand BEYOND its own ground.
 *
 * Control is part of the trig network and belongs in the trig inset, where the surveyor general looks for
 * it; left among the survey's marks it was either lost off the figure or set in the outlying-marks map
 * with the survey's own far beacons, which is a measured map of the survey and not of the network. One
 * inside the survey's band stays on the figure, where it is a mark of the job. The band is the
 * renderer's own (a tenth of the figure's size, between 30 and 150 m), so a mark counts as outlying
 * here exactly when the renderer would set it aside. A beacon a parcel is built from never leaves.
 */
export function outlyingControl(beacons: WorkingPlanBeacon[], ringNames: Set<string>): WorkingPlanBeacon[] {
  const ring = beacons.filter(b => ringNames.has(b.name))
  if (ring.length === 0) return []
  // Ground east/north, matching the renderer: e = -Y, n = -X.
  const e = ring.map(b => -b.Y), n = ring.map(b => -b.X)
  const e0 = Math.min(...e), e1 = Math.max(...e), n0 = Math.min(...n), n1 = Math.max(...n)
  const pad = Math.min(150, Math.max(30, Math.max(e1 - e0, n1 - n0) * 0.10))
  return beacons.filter(b =>
    (b.symbol === 'trig' || b.symbol === 'ocp') && !ringNames.has(b.name)
    && (-b.Y < e0 - pad || -b.Y > e1 + pad || -b.X < n0 - pad || -b.X > n1 + pad))
}

function insetScaleFor(points: Array<{ X: number; Y: number }>): number {
  // Ground east/north, matching the renderer: e = -Y, n = -X.
  const e = points.map(p => -p.Y)
  const n = points.map(p => -p.X)
  const spanE = Math.max(...e) - Math.min(...e)
  const spanN = Math.max(...n) - Math.min(...n)
  return insetScaleToFit(spanE, spanN, INSET_BOX_MM.w, INSET_BOX_MM.h)
}

/**
 * The locality inset: the control the survey was tied to, plus the survey
 * itself. Without that last marker the inset shows four trig stations and no
 * indication of where the job is, which is the one thing a locality diagram
 * has to convey.
 */
function buildInset(
  calibration: WorkingPlanSpecContext['calibration'],
  controlPoints: WorkingPlanSpecContext['controlPoints'],
  figure: WorkingPlanBeacon[],
  outlying: WorkingPlanBeacon[] = [],
  connections: Array<{ from: string; to: string }> = [],
): WorkingPlanInset | undefined {
  const control: WorkingPlanInsetBeacon[] = []
  const add = (name: string, X: number, Y: number, cpName?: string, symbol?: WorkingPlanSymbol) => {
    if (!name || !Number.isFinite(X) || !Number.isFinite(Y)) return
    if (control.some(c => c.name === name)) return
    const beacon: WorkingPlanInsetBeacon = { name, X, Y, symbol: symbol ?? insetSymbolFor(name) }
    if (cpName) beacon.cpName = cpName
    control.push(beacon)
  }

  // Resolve each selected control point's monument name BEFORE anything is
  // added, because the collection is de-duplicated by designation and the
  // station's first entry is the one that survives. Registry monu_name is
  // authoritative -- "MNYAMI" under 170/P. When it is empty the same
  // description recovery the main figure uses stands in: a TSM row carries no
  // monument name, but its area or the coordinate list's description names it.
  // Without this the calibration pair -- added first, claiming the
  // designation -- drew the trig bare, beside a registry row that names it.
  const monumentByKey = new Map<string, string>()
  for (const cp of controlPoints ?? []) {
    const key = controlKey(cp?.name)
    const monu = String(cp?.monuName ?? '').trim()
    if (key && monu) monumentByKey.set(key, monu)
  }
  const nameByKey = new Map<string, string>()
  for (const cp of controlPoints ?? []) {
    const key = controlKey(cp?.name)
    if (!key) continue
    const name = controlPointNameFor(
      String(cp?.name ?? '').trim(), String(cp?.description ?? ''), monumentByKey,
    )
    if (name) nameByKey.set(key, name)
  }

  // The calibration first: those pairs are control the surveyor actually
  // observed, so where a station appears in both they are the coordinates to
  // show, and the selected list must not add it a second time.
  for (const pair of calibration?.pairs ?? []) {
    add(String(pair?.pointId ?? '').trim(), Number(pair?.controlNorthing), Number(pair?.controlEasting),
      nameByKey.get(controlKey(pair?.pointId)))
  }
  for (const cp of controlPoints ?? []) {
    // The registry names the kind: an OCP is drawn with the official control point's sign, in the same inset
    // as the trig beacons.
    add(String(cp?.name ?? '').trim(), Number(cp?.X), Number(cp?.Y), nameByKey.get(controlKey(cp?.name)),
      String(cp?.type ?? '').toUpperCase() === 'OCP' ? 'ocp' : undefined)
  }
  // Official control the survey itself lists beyond its own ground, with the sign it is drawn with.
  for (const b of outlying) add(b.name, b.X, b.Y, b.cpName, b.symbol)
  if (control.length === 0 || figure.length === 0) return undefined

  // A real station inside the site, drawn with its own conventional sign --
  // the reference sheet marks the site with BASE, a working station, not with a
  // synthetic point. Preference runs marked station, unmarked station, then
  // reference mark; failing all three, the boundary beacon nearest the middle
  // of the figure, which is still a real beacon with a real name.
  const cx = figure.reduce((t, b) => t + b.X, 0) / figure.length
  const cy = figure.reduce((t, b) => t + b.Y, 0) / figure.length
  const preferred = ['ws', 'wsu', 'rm']
  // First, though, a corner the survey is tied from to a mark off the figure (SR 237: SLE -> DB): the main
  // figure draws that tie leaving the corner, so the locality map marks the site with the same beacon.
  const onFigure = new Set(figure.map(b => b.name))
  const tiedFrom = connections
    .map(c => (onFigure.has(c.from) && !onFigure.has(c.to) ? c.from : onFigure.has(c.to) && !onFigure.has(c.from) ? c.to : ''))
    .find(Boolean)
  const chosen =
    figure.find(b => b.name === tiedFrom) ??
    preferred.map(s => figure.find(b => b.symbol === s)).find(Boolean) ??
    figure.reduce((best, b) =>
      Math.hypot(b.X - cx, b.Y - cy) < Math.hypot(best.X - cx, best.Y - cy) ? b : best)
  const site: WorkingPlanInsetBeacon = {
    name: chosen.name,
    X: chosen.X,
    Y: chosen.Y,
    symbol: chosen.symbol,
    ...(chosen.cpName ? { cpName: chosen.cpName } : {}),
  }
  const beacons = [...control, site]
  return { scale: insetScaleFor(beacons), beacons }
}

/**
 * Beacon kind, read from the description.
 *
 * Deliberately NOT from `status`: that records whether the beacon was found (F)
 * or placed (P), which says nothing about whether it is a peg, a reference mark
 * or a trig station. An unrecognised description draws a peg rather than
 * promoting the beacon on a guess.
 */
/**
 * Beacon kind from the CSV status code, where the surveyor gave one that says
 * what the beacon IS. Returns undefined for codes that do not.
 *
 * F (found) and P (placed) predate these codes and are deliberately not mapped
 * here. SI 727's Fifth Schedule does distinguish them -- a placed beacon is an
 * open circle, a beacon found and adopted is concentric circles -- but the
 * renderer cannot yet draw that distinction, and re-mapping them now would
 * alter every plan already produced. Pending the Fifth Schedule symbol work.
 *
 * WS (working station) currently draws as a reference mark, which is how the
 * reference sheet treats BASE. Whether SI 727's Fifth Schedule prescribes a
 * distinct symbol for a working station is NOT settled -- this maps to the
 * nearest honest existing symbol rather than inventing one.
 */
function statusSymbol(status: string | null | undefined): WorkingPlanSymbol | undefined {
  // A status can name a kind and a provenance at once -- "WS/P" is a working
  // station that was placed. The drawing wants the kind: the F/P half belongs
  // to the Co-ordinate List's own column, not to a conventional sign.
  const { kind, provenance } = parseBeaconStatus(status)

  if (kind) {
    return ({ RM: 'rm', WS: 'ws', WSU: 'wsu', TRIG: 'trig', OCP: 'ocp' } as const)[kind]
  }

  // No kind stated, so the provenance is all there is to draw from -- which is
  // exactly what a bare "P" or "F" has always meant.
  //
  // "-" is neither found nor placed -- a figure-split point defined by a
  // click, with no mark in the ground at all. The spec that introduces it
  // only settles the Co-ordinate List's F/P column; it says nothing about a
  // conventional sign, so drawing NONE was considered. It does not work here:
  // WorkingPlanBeacon.symbol is not optional, and an explicit "-" returning
  // undefined would fall through to the description check below it, exactly
  // the "status decides, description is only a fallback" bug this same
  // function had to fix for every other code. So the deliberate choice is
  // 'peg' -- the vocabulary's own no-claim sign, already what an unrecognised
  // description draws, and the least specific one on offer: it does not
  // assert a discovery (found/foundNotAdopted) that never happened.
  if (provenance) {
    return ({ P: 'placed', F: 'found', FN: 'foundNotAdopted', '-': 'peg' } as const)[provenance]
  }

  return undefined
}

export function beaconSymbol(
  description: string | null | undefined,
  status?: string | null,
  name?: string | null,
): WorkingPlanSymbol {
  // The NAME is the authority for a reference mark: a point the surveyor
  // numbered RM16 is a reference mark even when its row carries no description
  // or status to say so -- which is exactly how CSV-imported points arrive.
  if (isReferenceMarkName(name)) return 'rm'
  // An explicit status beats the description: RM15 is a reference mark because
  // the surveyor coded it RM, not because of what the notes happen to say.
  // A status that names a KIND decides (RM, WS, WSU, TRIG, OCP). One that says only found or placed does
  // not: a station typed in as found is still official control if its designation says so.
  if (!parseBeaconStatus(status).kind) {
    const official = officialControlSymbol(name)
    if (official) return official
  }
  const fromStatus = statusSymbol(status)
  if (fromStatus) return fromStatus

  const d = (description ?? '').toLowerCase()
  if (/\btrig\b|\btrigonometrical\b/.test(d)) return 'trig'
  if (/\breference mark\b|\brm\b|\brm\d/.test(d)) return 'rm'
  return 'peg'
}

/**
 * The parcel's boundary as beacon names, in ring order. Empty when the parcel
 * cannot supply one — a QGIS import with no cape_lo_points, an unnamed vertex,
 * or a ring too short to close.
 */
export function ringNames(parcel: any): string[] {
  const pts = parcel?.metadata?.cape_lo_points
  if (!Array.isArray(pts) || pts.length < MIN_RING) return []

  const names = pts.map((p: any) => String(p?.id ?? '').trim())
  if (names.some((n: string) => n === '')) return []

  // geom repeats the first vertex to close the ring; cape_lo_points normally
  // does not. If one has crept in, drop it so the first leg isn't drawn twice.
  // >= (not >) so a degenerate ring like ['A','B','A'] -- two distinct points
  // with a closing duplicate -- pops to ['A','B'] and correctly fails the
  // length check below, instead of being accepted as a two-point "polygon".
  if (names.length >= MIN_RING && names[0] === names[names.length - 1]) names.pop()

  return names.length >= MIN_RING ? names : []
}

/** Up to the four heading lines the module accepts. The first names the
 *  document -- the renderer sets it larger than the rest.
 *
 *  The designation line is the shared general-plan phrase: built from the
 *  workflow surveyOf (with the actual stands drawn on this sheet) so the
 *  Working Plan states the same parcel designation as the General Plan,
 *  Coordinate List and Dispensation Certificate. */
export function workingPlanTitle(projectInfo: any, standNames: string[] = []): string[] {
  const lines = ['WORKING PLAN OF']
  const designation = String(projectInfo?.designation ?? '').trim()
  const surveyOf = String(projectInfo?.surveyOf ?? '').trim()
  const parent = String(projectInfo?.parentProperty ?? '').trim()
  // Land outside a township: the survey is OF the parent itself ("Lot 7 of Testvale"), so it is named once,
  // in full ("LOTS 1-2 OF LOT 7 OF TESTVALE"), with no "OF ..." line repeating it. designationPhrase would keep
  // only the part before its first "of" (taking it for a township) and the parent line would add it again.
  const ofParentAlone = !!parent && surveyOf.toUpperCase() === parent.toUpperCase()
  const phrase = ofParentAlone
    ? fullDesignationPhrase(surveyOf, standNames)
    : designationPhrase(surveyOf || designation, standNames)
  const district = String(projectInfo?.district ?? '').trim()
  const land = phrase || designation.toUpperCase()
  if (surveyOf || designation) lines.push(land)
  if (parent && !ofParentAlone) lines.push(`OF ${parent.toUpperCase()}`)
  // A stand of a township is named in full by its designation: no district line unless a parent is named
  // ("STANDS 973 SHURUGWI TOWNSHIP", not followed by "SELUKWE DISTRICT"). A farm or a subdivided parent keeps it.
  const townshipOnly = !parent && /\bTOWNSHIP\b/i.test(land)
  if (district && !townshipOnly) lines.push(`${district.toUpperCase()} DISTRICT`)
  return lines.slice(0, 4)
}

/**
 * The Survey Record number as it should print.
 *
 * Captured values vary -- "12345", "SR 12345", "S.R. No. 12345" -- so the
 * prefix is added only when the surveyor has not already written one.
 * Prefixing blindly would put "SR SR 12345" on the sheet.
 */
function srNumberFrom(projectInfo: any): string | undefined {
  const raw = String(projectInfo?.srNo ?? '').trim()
  if (!raw) return undefined
  return /^s\.?\s*r\.?/i.test(raw) ? raw : `S.R. No. ${raw}`
}

function certificateFrom(config: any): { line1: string; line2: string } {
  const raw = config?.surveyDate
  const when = raw ? new Date(raw) : null
  // timeZone: 'UTC' -- `new Date('2026-07-01')` parses as UTC midnight, so
  // without pinning the render zone too, any negative-offset local timezone
  // renders it as the last day of the PREVIOUS month.
  const month = config?.surveyedIn ? String(config.surveyedIn) : when && !Number.isNaN(when.getTime())
    ? when.toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    : ''
  // No surveyor name: the diagram renderer signs "Land Surveyor" unqualified and
  // the working plan matches it. The name belongs on the certificate the
  // surveyor signs, not pre-printed by us.
  return {
    line1: month ? `Surveyed in ${month} by me,` : 'Surveyed by me,',
    line2: 'Land Surveyor',
  }
}

/** Words that name a feature TYPE. A part containing one is a complete name;
 *  a part with none is a fragment of the name continued on the next side. */
/**
 * A road or servitude name as it should be SET, from the way a surveyor tagged
 * it. They letter these out on the plan -- 'M  A  I  N   R  O  A  D' -- which
 * is a drawing instruction, not the name. Rendered literally it costs three
 * times the room, and that extra width is what pushed road names off the sheet.
 *
 * The lettering is undone and the name set in title case: 'Main Road'.
 *
 * A label that was NOT lettered out is left as its words, case aside, so
 * 'Klein Road' stays two words instead of collapsing into one. The test is
 * whether most of its pieces are single characters -- which is what letter
 * spacing looks like and ordinary words never do.
 */
export function roadNameCase(raw: unknown): string {
  const s = String(raw ?? '').trim()
  if (!s) return ''
  const pieces = s.split(/(\s+)/)
  const words = pieces.filter((_, i) => i % 2 === 0).filter(Boolean)
  const singles = words.filter(w => w.length === 1).length
  const lettered = words.length > 2 && singles / words.length >= 0.7

  let out: string[]
  if (!lettered) {
    out = words
  } else {
    // Rebuilt from the GAPS: a wide gap separated words, a narrow one only
    // separated letters. Surveyors letter with two spaces between letters and
    // three or more between words.
    out = []
    let cur = ''
    for (let i = 0; i < pieces.length; i++) {
      if (i % 2 === 0) { cur += pieces[i]; continue }
      if (pieces[i].length >= 3) { if (cur) out.push(cur); cur = '' }
    }
    if (cur) out.push(cur)
  }
  // Title case, not word-by-word capitals: 'Right of Way', never 'Right Of
  // Way'. The connecting words stay down unless they open the name.
  const MINOR = new Set(['of', 'the', 'and', 'on', 'at', 'to', 'in', 'for', 'a'])
  return out
    .map((w, i) => {
      const lower = w.toLowerCase()
      if (i > 0 && MINOR.has(lower)) return lower
      return lower.charAt(0).toUpperCase() + lower.slice(1)
    })
    .join(' ')
}

const FEATURE_WORDS = [
  'ROAD', 'STREET', 'LANE', 'AVENUE', 'DRIVE', 'WAY',
  'SERVITUDE', 'RIVER', 'STREAM', 'RAILWAY',
]

/** Whitespace-insensitive, so 'R  O  A  D' reads the same as 'ROAD' -- surveyors
 *  letter these spaced out, and the spacing is deliberate. */
function namesAFeature(label: string): boolean {
  const squashed = label.replace(/\s+/g, '').toUpperCase()
  return FEATURE_WORDS.some(w => squashed.includes(w))
}

/** Is a point inside a ring? Ray casting; the ring is open (no closing vertex). */
function insideRing(X: number, Y: number, ring: Array<{ X: number; Y: number }>): boolean {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].X, yi = ring[i].Y, xj = ring[j].X, yj = ring[j].Y
    if ((yi > Y) !== (yj > Y) && X < ((xj - xi) * (Y - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

type NoteCandidate = WorkingPlanNote & { length: number }
/** `key` is what de-duplication groups on, and it is NOT the label text: a road
 *  contributes up to three labels and two different roads can share one, e.g.
 *  both being 12,00m wide. Keying on the text would silently drop the second
 *  road's width. */
type RoadCandidate = WorkingPlanRoad & { length: number; key: string }

const sideLength = (sd: { a: [number, number]; b: [number, number] }) =>
  Math.hypot(sd.b[0] - sd.a[0], sd.b[1] - sd.a[1])

/**
 * One name, one label.
 *
 * Adjoining features are tagged per side per parcel, so three stands abutting a
 * single remainder each tag it and the sheet letters that remainder three
 * times, millimetres apart. Real output showed exactly that.
 *
 * The key collapses whitespace, because the same neighbour gets typed with
 * different letter-spacing on different sides ('R  E  M.  /' and 'R E M. /' are
 * one remainder). The winner is the candidate on the LONGEST side: the most
 * legible place to letter it, and stable as parcels are re-digitised.
 *
 * Grouping is by name, never by proximity or role-blind merging. A name
 * deliberately lettered across consecutive sides -- 'MAIN' then 'ROAD' around a
 * corner -- is two different names and survives untouched.
 */
/**
 * One neighbour's name per straight run of sides: notes of the same name whose sides meet end to end in a
 * straight line (within 2 degrees) are one label; every other side keeps its own. A note that does not know its
 * side falls back to one per name. The label stands off the middle of the WHOLE run, between its end beacons:
 * Masunungure's Subdivision D runs along Lot 3, the remainder, Lot 2 and Lot 1 from A4 to PG6, and was set
 * beside Lot 3's side alone.
 */
function oncePerStraightRun(
  notes: NoteCandidate[], byName: Map<string, { X: number; Y: number }>,
): NoteCandidate[] {
  const key = (t: string) => t.replace(/\s+/g, ' ').trim().toUpperCase()
  const parent = notes.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  const vec = (n: NoteCandidate) => {
    const a = n.side && byName.get(n.side.from), b = n.side && byName.get(n.side.to)
    return a && b ? { a, b, ends: [n.side!.from, n.side!.to] } : null
  }
  const straight = (p: NonNullable<ReturnType<typeof vec>>, q: NonNullable<ReturnType<typeof vec>>) => {
    if (!p.ends.some(e => q.ends.includes(e))) return false
    const ux = p.b.X - p.a.X, uy = p.b.Y - p.a.Y, vx = q.b.X - q.a.X, vy = q.b.Y - q.a.Y
    const l = Math.hypot(ux, uy) * Math.hypot(vx, vy)
    return l > 0 && Math.abs(ux * vy - uy * vx) / l < Math.sin((2 * Math.PI) / 180)
  }
  for (let i = 0; i < notes.length; i++) {
    for (let j = 0; j < i; j++) {
      if (key(notes[i].text) !== key(notes[j].text)) continue
      const p = vec(notes[i]), q = vec(notes[j])
      if (!p || !q || straight(p, q)) parent[find(i)] = find(j)
    }
  }
  const best = new Map<number, NoteCandidate>()
  const members = new Map<number, NoteCandidate[]>()
  notes.forEach((n, i) => {
    const r = find(i), held = best.get(r)
    if (!held || n.length > held.length) best.set(r, n)
    members.set(r, [...(members.get(r) ?? []), n])
  })
  return [...best.entries()].map(([r, n]) => {
    const group = members.get(r)!
    const w = vec(n)
    if (group.length < 2 || !w || !group.every(m => vec(m))) return n
    // The run's ends: of every beacon its sides end at, the two farthest apart.
    const ends = [...new Set(group.flatMap(m => [m.side!.from, m.side!.to]))]
    let from = w.ends[0], to = w.ends[1], far = -1
    for (const p of ends) for (const q of ends) {
      const P = byName.get(p)!, Q = byName.get(q)!
      const d = Math.hypot(P.X - Q.X, P.Y - Q.Y)
      if (d > far) { far = d; from = p; to = q }
    }
    const F = byName.get(from)!, T = byName.get(to)!
    const dx = (F.X + T.X) / 2 - (w.a.X + w.b.X) / 2, dy = (F.Y + T.Y) / 2 - (w.a.Y + w.b.Y) / 2
    return { ...n, X: n.X + dx, Y: n.Y + dy, side: { from, to }, length: far }
  })
}

function longestPerName<T extends { length: number }>(items: T[], nameOf: (x: T) => string): T[] {
  const best = new Map<string, T>()
  for (const it of items) {
    const key = nameOf(it).replace(/\s+/g, ' ').trim().toUpperCase()
    const held = best.get(key)
    if (!held || it.length > held.length) best.set(key, it)
  }
  return [...best.values()]
}

/** How far outside the boundary a neighbour's name sits, as a fraction of the
 *  parcel's own size -- so it scales with the figure instead of assuming a
 *  drawing scale the adapter does not know. */
const NOTE_OFFSET_FRACTION = 0.14

/**
 * SI number format: comma decimal, space thousands. Mirrors formatSI() in
 * app-backend/src/services/diagram/numberFormat.js, which is the original and
 * is backend-only -- so a road width reads identically on the diagram and on
 * the working plan.
 */
function formatWidthSI(value: number, decimals = 2): string {
  const fixed = Math.abs(Number(value) || 0).toFixed(decimals)
  const [intPart, dec] = fixed.split('.')
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return dec != null ? `${grouped},${dec}` : grouped
}

/**
 * What the surveyor tagged on each side, turned into sheet features.
 *
 * The three roles are drawn differently because they are different things:
 * `contiguous` names the neighbouring PROPERTY and is placed outside that side,
 * while `road` and `servitude` are adjoining FEATURES and are lettered along
 * the side, which is how the diagram renderer treats them too.
 *
 * A road's width is appended to its name, matching the diagram. A servitude's
 * width is appended as well -- the diagram carries it in the width of the strip
 * it draws, and the working plan draws no strip, so leaving it off would
 * understate what burdens the land.
 */
/**
 * Step a name outward until it is clear of every parcel drawn, not just the one
 * whose side it was tagged on. The offset is a fraction of the parcel's own
 * size, so on a plan of several stands a name can otherwise land inside the
 * next stand along and read as if it belonged there.
 */
function pushClearOfFigure(
  X: number, Y: number, ux: number, uy: number, step: number,
  rings: Array<Array<{ X: number; Y: number }>>,
): { X: number; Y: number } {
  // Enough steps to cross a neighbouring parcel of similar size: a name tagged
  // on a shared edge starts INSIDE the parcel on the other side of it, and a
  // short walk only moves it deeper in.
  let x = X, y = Y
  for (let k = 0; k < 24; k++) {
    if (!rings.some(r => insideRing(x, y, r))) return { X: x, Y: y }
    x += ux * step
    y += uy * step
  }
  return { X: x, Y: y }
}

/** Is this side also a side of another parcel drawn on the plan? */
function sharedWithDrawnParcel(
  from: string, to: string, otherRings: string[][],
): boolean {
  return otherRings.some(r => {
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length]
      if ((a === from && b === to) || (a === to && b === from)) return true
    }
    return false
  })
}

/**
 * Whether the side from-to lies along a side of one of the rings without sharing its two beacons, as Masunungure's
 * 2A-RD lies along RD-1D, which runs on past 2A. A remainder side along a new lot's side is the lot's boundary,
 * drawn solid. A road strip is not a surveyed parcel, so its ring is not passed in for that: a remainder side
 * along it is dashed. The road strip's width is found with the same test.
 */
function alongDrawnParcel(
  from: string, to: string, otherRings: string[][], byName: Map<string, { X: number; Y: number }>,
): boolean {
  const P = byName.get(from), Q = byName.get(to)
  if (!P || !Q) return false
  const tol = 0.05   // metres: the rounding slop of a lodged co-ordinate
  const onSeg = (p: { X: number; Y: number }, a: { X: number; Y: number }, b: { X: number; Y: number }) => {
    const len = Math.hypot(b.Y - a.Y, b.X - a.X)
    if (!(len > 0)) return false
    const uy = (b.Y - a.Y) / len, ux = (b.X - a.X) / len
    const t = (p.Y - a.Y) * uy + (p.X - a.X) * ux
    const off = Math.abs(-(p.Y - a.Y) * ux + (p.X - a.X) * uy)
    return off <= tol && t >= -tol && t <= len + tol
  }
  return otherRings.some(r => r.some((n, i) => {
    const a = byName.get(n), b = byName.get(r[(i + 1) % r.length])
    return !!a && !!b && onSeg(P, a, b) && onSeg(Q, a, b)
  }))
}

function sideFeatures(
  ring: Array<{ name: string; X: number; Y: number }>,
  annotations: Array<{ side?: string; role?: string; label?: string; widthM?: number }> | undefined,
  allRings: Array<Array<{ X: number; Y: number }>> = [],
  otherRings: string[][] = [],
): { notes: NoteCandidate[]; roads: RoadCandidate[]; contiguous: WorkingPlanSpec['contiguous']; roadOffshoots: NonNullable<WorkingPlanSpec['roadOffshoots']> } {
  const notes: NoteCandidate[] = []
  const roadOffshoots: NonNullable<WorkingPlanSpec['roadOffshoots']> = []
  const roads: RoadCandidate[] = []
  const contiguous: NonNullable<WorkingPlanSpec['contiguous']> = []
  const linear: Array<{ i: number; label: string; widthM: number; role: string; destFrom: string; destTo: string }> = []
  const tagged = (annotations ?? []).filter(a => String(a?.label ?? '').trim() !== '')
  if (tagged.length === 0 || ring.length < MIN_RING) return { notes, roads, contiguous, roadOffshoots }

  const sides = subjectSides(ring.map(p => [p.X, p.Y] as [number, number]))
  if (sides.length === 0) return { notes, roads, contiguous, roadOffshoots }

  const cx = ring.reduce((t, p) => t + p.X, 0) / ring.length
  const cy = ring.reduce((t, p) => t + p.Y, 0) / ring.length
  const spanX = Math.max(...ring.map(p => p.X)) - Math.min(...ring.map(p => p.X))
  const spanY = Math.max(...ring.map(p => p.Y)) - Math.min(...ring.map(p => p.Y))
  const offset = Math.hypot(spanX, spanY) * NOTE_OFFSET_FRACTION

  for (const a of tagged) {
    const wanted = String(a.side ?? '').trim().toUpperCase()
    // A stale side id survives a re-digitise. Skipping beats placing a label at
    // NaN, which would corrupt every coordinate in the sheet.
    const i = sides.findIndex(sd => sd.side === wanted)
    if (i < 0) continue
    const label = String(a.label).trim()
    const role = String(a.role ?? '')

    if (role === 'contiguous') {
      const side = sides[i]
      const mx = (side.a[0] + side.b[0]) / 2
      const my = (side.a[1] + side.b[1]) / 2
      // Straight out from the middle of the side, square to it, as the diagram letters a neighbour (the line
      // from the figure's centre through the midpoint slid the name toward one beacon on a skewed figure).
      // Outward is the normal whose side the figure's own ring is not on; a degenerate side falls back to
      // the centre's direction.
      const sx = side.b[0] - side.a[0], sy = side.b[1] - side.a[1]
      const sl = Math.hypot(sx, sy)
      let ux = 0, uy = 0
      if (sl > 0) {
        ux = sy / sl; uy = -sx / sl
        const probe = sl * 1e-3
        if (insideRing(mx + ux * probe, my + uy * probe, ring)) { ux = -ux; uy = -uy }
      } else {
        const dx = mx - cx, dy = my - cy
        const len = Math.hypot(dx, dy)
        ux = len > 0 ? dx / len : 0
        uy = len > 0 ? dy / len : 0
      }
      const at = pushClearOfFigure(
        mx + ux * offset, my + uy * offset, ux, uy, offset, allRings,
      )
      notes.push({ text: label, X: at.X, Y: at.Y, length: sideLength(sides[i]),
        side: { from: ring[i].name, to: ring[(i + 1) % ring.length].name } })
      // Every abutment is marked, even where several sides share one name --
      // EXCEPT where the neighbour is another parcel on this plan. There the
      // shared boundary is already drawn, and a stub would mark a line the
      // reader can already see.
      const from = ring[i].name
      const to = ring[(i + 1) % ring.length].name
      if (!sharedWithDrawnParcel(from, to, otherRings)) {
        contiguous.push({ from, to, end: (a as any).end ?? 'both' })
      }
    } else if (role === 'road' || role === 'servitude') {
      const want = String((a as any).offshoots ?? '')
      if (role === 'road' && (want === 'from' || want === 'to' || want === 'both')) {
        // A terminal where the next side is a road too is a turn of the road, which that side carries on.
        const n = ring.length
        const isRoad = (k: number) => tagged.some(t => String(t.role ?? '') === 'road'
          && String(t.side ?? '').trim().toUpperCase() === sides[((k % n) + n) % n]?.side)
        const fromOk = want !== 'to' && !isRoad(i - 1)
        const toOk = want !== 'from' && !isRoad(i + 1)
        if (fromOk || toOk) {
          roadOffshoots.push({
            from: ring[i].name, to: ring[(i + 1) % n].name,
            end: fromOk && toOk ? 'both' : fromOk ? 'from' : 'to',
            // lettered along each offshoot too, so the road reads on past the corner (SR 237: Road before SLE and after SLC)
            ...(roadNameCase(label) ? { name: roadNameCase(label) } : {}),
          })
        }
      }
      linear.push({
        i, label, widthM: Number(a.widthM), role,
        destFrom: String(a.destinationFrom ?? '').trim(),
        destTo: String(a.destinationTo ?? '').trim(),
      })
    }
  }
  // A linear feature lettered around a corner -- 'M A I N' then 'R O A D' -- is
  // one name across consecutive sides. Merge such a run, but ONLY when at most
  // one part names a feature type: 'Main Road' beside 'Klein Road' is two roads
  // and merging them would invent a third.
  linear.sort((a, b) => a.i - b.i)
  let k = 0
  while (k < linear.length) {
    let end = k
    while (
      end + 1 < linear.length &&
      linear[end + 1].i === linear[end].i + 1 &&
      linear[end + 1].role === linear[end].role
    ) end++
    let run = linear.slice(k, end + 1)
    if (run.length > 1 && run.filter(x => namesAFeature(x.label)).length > 1) run = [linear[k]]

    const parts = run.map(x => x.label)
    const width = run.map(x => x.widthM).find(w => Number.isFinite(w) && w > 0)
    // Each part is un-lettered on its own, THEN joined: a name carried around a
    // corner arrives as 'M A I N' and 'R O A D', two annotations whose word
    // break lives between them rather than inside either one's spacing.
    const base = parts.map(roadNameCase).filter(Boolean).join(' ')
    // Destinations, lettered ASCII: the Fifth Schedule uses arrowheads, which
    // an ANSI_1252 R12 file cannot carry as text. Drawing them as geometry is
    // the faithful form and is still to do.
    const df = run.map(x => x.destFrom).find(Boolean)
    const dt = run.map(x => x.destTo).find(Boolean)
    const dest = [df ? `<- ${df}` : '', dt ? `${dt} ->` : ''].filter(Boolean).join('   ')
    // Letter it on the longest side of the run.
    const best = run.reduce((a, b) => (sideLength(sides[b.i]) > sideLength(sides[a.i]) ? b : a))
    const on = {
      from: ring[best.i].name,
      to: ring[(best.i + 1) % ring.length].name,
      length: run.reduce((t, x) => t + sideLength(sides[x.i]), 0),
    }
    // Name, width and destinations are THREE labels, not one string. Surveyors
    // letter road names spaced out -- 'K  L  E  I  N   R  O  A  D' -- which more
    // than doubles the character count, and gluing the width and destinations on
    // the end took one Brackenhurst label past two thirds of the figure width.
    // No position on the sheet could hold a label that size, so the renderer's
    // search failed on every candidate and fell back to the first one, which put
    // the road name straight across the stands it was meant to sit beside.
    // Placed separately, each part fits and is positioned on its own merits.
    roads.push({ name: base, key: `name:${base}`, ...on })
    if (width) roads.push({ name: `${formatWidthSI(width)}m`, key: `width:${base}`, ...on })
    if (dest) roads.push({ name: dest, key: `dest:${base}`, ...on })
    k += run.length
  }

  return { notes, roads, contiguous, roadOffshoots }
}

/**
 * A monument designation or name, reduced to the form used for matching.
 * Case- and punctuation-insensitive: "170/P" (the registry row) and "170P"
 * (the coordinate list's spelling of the same mark) match, and only the
 * surveyor's typing kept them apart. Letters and digits are all that survive.
 */
export function controlKey(s: unknown): string {
  return String(s ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, '')
}

/** A word that names the mark's KIND rather than the mark itself. */
const KIND_WORD = /\b(trig(onometric(al)?)?|beacon|tsm|ocp|official|control|bench|\bb\.?\s*m\.?\b|reference|working|survey|station|peg|iron|pin|pipe|metal|plane|stone|monument|marks?)\b/i

/** A word that names the mark's STATE rather than the mark itself. */
const STATE_WORD = /^(found|placed|new|existing|established|observed|reestablished|point|coordinates|coords)$/i

/**
 * The monument NAME to letter under a control point's sign -- "MNYAMI" under
 * trig beacon 170/P. The registry is authoritative: the control the surveyor
 * selected, matched by designation, is the mark's own name.
 *
 * The fallback reads the beacon's DESCRIPTION. Real data lands the monument
 * name there too -- the coordinate list is what actually reaches the sheet --
 * but a surveyor may also have typed "TRIG BEACON", which is a description of
 * the mark's KIND, not a name, and must not be promoted into one. Only a
 * description that reads as a name is accepted: the kind words and the state
 * words are struck, and what must be left is exactly one plain alphabetic
 * word -- "MNYAMI" from "MNYAMI", "TRIG BEACON MNYAMI" or "MNYAMI TRIG
 * STATION". Digits and other tokens are context, not the name: "TSM MNYAMI
 * 1950" still letters "MNYAMI", and "TRIG BEACON MNYAMI FOUND" leaves over
 * nothing but its kind and its state. "TRIG BEACON" names nothing, "TRIG
 * BEACON FOUND" names a state, and "170/P" is the designation already
 * lettered beneath the sign, not a name to repeat.
 */
function controlPointNameFor(
  name: string,
  description: string,
  registry: Map<string, string>,
): string | undefined {
  const key = controlKey(name)
  const named = registry.get(key)
  if (named) return displayTrigName(named)

  const d = String(description ?? '').trim()
  if (!d) return undefined

  const token = (t: string) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
  const words = d.split(/\s+/).map(token)
    .filter((t) => t && /^[A-Za-z]{2,}$/.test(t))
  const residue = words.filter((t) => !KIND_WORD.test(t) && !STATE_WORD.test(t))

  if (residue.length !== 1) return undefined

  const candidate = residue[0]
  if (controlKey(candidate) === key) return undefined
  return displayTrigName(candidate)
}

/** The plan-scale dropdown's '1:2500' as 2500; 'auto', blank or anything else leaves the renderer to choose. */
/** A beacon this close to the split line (rounding of a lodged coordinate) is on it. */
const SPLIT_LINE_TOL_M = 0.02

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

export function fixedScaleOf(value: unknown): 'auto' | number {
  const m = /^\s*1\s*:\s*(\d+)\s*$/.exec(String(value ?? ''))
  const n = m ? Number(m[1]) : NaN
  return Number.isFinite(n) && n > 0 ? n : 'auto'
}

export function buildWorkingPlanSpec(
  ctx: WorkingPlanSpecContext,
): WorkingPlanSpecResult {
  const byName = new Map<string, { X: number; Y: number; description: string; status: string }>()
  const ringPoints = new Set((ctx.parcels ?? []).flatMap(p => ringNames(p)))
  for (const f of ctx.beacons?.features ?? []) {
    if (f.geometry?.type !== 'Point') continue
    const props = (f.properties ?? {}) as Record<string, unknown>
    const name = String(props.name ?? '').trim()
    if (!name || byName.has(name)) continue
    // A point on line (LP) is no final beacon: not in the Co-ordinate List, so not on the sheet, unless a boundary
    // is drawn through it (the record refuses that: a corner has to be a final beacon).
    if (isLinePoint(String(props.status ?? '')) && !ringPoints.has(name)) continue
    const [Y, X] = (f.geometry as GeoJSON.Point).coordinates as [number, number]
    if (!Number.isFinite(X) || !Number.isFinite(Y)) continue
    byName.set(name, {
      X, Y,
      description: String(props.description ?? ''),
      status: String(props.status ?? ''),
    })
  }

  // Adopted beacons that belong on the sheet: stations and control (WS, WSU, RM, TRIG, OCP by status), and any
  // a drawn ring is built from. Never overriding a point the survey has itself.
  {
    const inRing = new Set<string>()
    for (const p of ctx.parcels ?? []) for (const n of ringNames(p)) inRing.add(n)
    for (const a of ctx.adoptedBeacons ?? []) {
      const name = String(a?.point_name ?? '').trim()
      if (!name || byName.has(name)) continue
      const Y = Number(a.y), X = Number(a.x)
      if (!Number.isFinite(X) || !Number.isFinite(Y)) continue
      const status = String(a.status ?? '')
      if (!(inRing.has(name) || parseBeaconStatus(status).kind)) continue
      byName.set(name, { X, Y, description: String(a.description ?? ''), status })
    }
  }

  const parcels: WorkingPlanParcel[] = []
  const skippedParcels: string[] = []
  const missingBeacons: string[] = []
  const missingSeen = new Set<string>()
  const parcelsWithoutNamedRing: string[] = []
  const sideSubjects: WorkingPlanSpecResult['sideSubjects'] = []
  const notes: NoteCandidate[] = []
  const remainderNotes = new Set<NoteCandidate>() // those tagged on the remainder's own sides
  const roads: RoadCandidate[] = []
  const contiguous: NonNullable<WorkingPlanSpec['contiguous']> = []
  const roadOffshoots: NonNullable<WorkingPlanSpec['roadOffshoots']> = []
  const mutationAreas: Array<{ label: string; area: number }> = []
  let remainderArea: { label: string; area: number } | null = null
  let remainderRing: string[] | null = null
  let remainderLabel: string | null = null
  const used: string[] = []
  const seen = new Set<string>()
  // A General Plan's working plan draws the outside figure and not the stands inside it. The stands' own
  // corners are still in the coordinate list, so they are remembered and kept off the sheet.
  const general = ctx.kind === 'general'
  const standNames: string[] = []
  const standRingNames = new Set<string>()
  let generalRing: string[] | null = null

  // Every drawn ring, so a label can be kept out of ALL of them, and the same
  // rings by beacon NAME so a side shared with another parcel can be spotted.
  const allRings: Array<Array<{ X: number; Y: number }>> = []
  const namedRings: Array<{ id: string; names: string[] }> = []
  for (const p of ctx.parcels ?? []) {
    const rr = ringNames(p)
    if (rr.length && rr.every(n => byName.has(n))) {
      allRings.push(rr.map(n => ({ X: byName.get(n)!.X, Y: byName.get(n)!.Y })))
      namedRings.push({ id: String(p?.id ?? ''), names: rr })
    }
  }

  for (const p of ctx.parcels ?? []) {
    // The Outside Figure is excluded by design, not by failure -- it must not
    // land in skippedParcels, which is a warning surfaced to the surveyor as
    // "Not drawn (no named boundary points)". Reporting it there would train
    // surveyors to ignore a real warning.
    if (isRemainder(p, ctx.outsideFigureId)) {
      remainderLabel = remainderLabelFor(p)
      // Not drawn as a stand, but it IS the remaining extent and its area is
      // the whole point of the check.
      const ofRing = ringNames(p)
      if (general && ofRing.length >= MIN_RING && ofRing.every(n => byName.has(n))) generalRing = ofRing
      if (ofRing.length && ofRing.every(n => byName.has(n))) {
        remainderRing = ofRing
        // Its SIDES are annotated like any other parcel's, and its boundary is
        // drawn, so its neighbours must be marked. Skipping this with the rest
        // of the remainder's handling lost every abutment on a side only the
        // remainder holds -- 87C on the Brackenhurst sheet, whose offshoot
        // simply stopped appearing.
        sideSubjects.push({ key: String(p?.id ?? ''), ring: ofRing.map(n => ({ name: n, y: byName.get(n)!.Y, x: byName.get(n)!.X })) })
        const rf = sideFeatures(
          ofRing.map(n => ({ name: n, ...byName.get(n)! })),
          ctx.sideAnnotations?.[String(p?.id ?? '')],
          allRings,
          namedRings.filter(r => r.id !== String(p?.id ?? '')).map(r => r.names),
        )
        notes.push(...rf.notes)
        for (const n of rf.notes) remainderNotes.add(n)
        roads.push(...rf.roads)
        contiguous.push(...(rf.contiguous ?? []))
        roadOffshoots.push(...rf.roadOffshoots)
      }
      const ofArea = Number(p?.area_m2)
      if (Number.isFinite(ofArea) && ofArea > 0) {
        remainderArea = { label: 'Remaining Extent', area: ofArea }
      }
      continue
    }
    const label = String(p?.stand ?? p?.designation ?? p?.id ?? '').trim() || '(unnamed)'
    const ring = ringNames(p)
    // Two different failures, deliberately kept apart: a parcel that stores no
    // named ring is a Compute Area & Consistency problem, while a ring naming a
    // point the coordinate list lacks is an import problem. Collapsing them is
    // what let the guard send a surveyor to recompute areas that were fine.
    if (ring.length === 0) {
      skippedParcels.push(label)
      parcelsWithoutNamedRing.push(label)
      continue
    }
    const missing = ring.filter(n => !byName.has(n))
    if (missing.length > 0) {
      skippedParcels.push(label)
      for (const n of missing) {
        if (!missingSeen.has(n)) { missingSeen.add(n); missingBeacons.push(n) }
      }
      continue
    }
    if (general) {
      standNames.push(label)
      for (const n of ring) standRingNames.add(n)
      continue
    }
    for (const n of ring) {
      if (!seen.has(n)) { seen.add(n); used.push(n) }
    }
    parcels.push({ label, ring })
    const area = Number(p?.area_m2)
    if (Number.isFinite(area) && area > 0) mutationAreas.push({ label, area })

    sideSubjects.push({ key: String(p?.id ?? ''), ring: ring.map(n => ({ name: n, y: byName.get(n)!.Y, x: byName.get(n)!.X })) })
    const feats = sideFeatures(
      ring.map(n => ({ name: n, ...byName.get(n)! })),
      ctx.sideAnnotations?.[String(p?.id ?? '')],
      allRings,
      namedRings.filter(r => r.id !== String(p?.id ?? '')).map(r => r.names),
    )
    notes.push(...feats.notes)
    roads.push(...feats.roads)
    contiguous.push(...(feats.contiguous ?? []))
    roadOffshoots.push(...feats.roadOffshoots)
  }

  // The working plan shows the WHOLE final coordinate list -- reference marks,
  // working stations and control included -- not just the parcel corners. The
  // renderer takes the figure extent from ring vertices alone, so these extra
  // points cannot shrink the figure. Ring vertices come first so the drawing
  // order stays stable as the coordinate list grows.
  if (general && generalRing) {
    for (const n of generalRing) if (!seen.has(n)) { seen.add(n); used.push(n) }
    const ranges = formatStandRanges(standNames)
    parcels.push({ label: ranges ? withStandWord(ranges, standNames.filter(n => !isNamedLand(n)).length === 1 ? 'STAND' : 'STANDS') : 'STANDS', ring: generalRing })
  }
  // A stand's corner stays off a General Plan's working plan, EXCEPT where it stands on the split line: the cut
  // runs down boundaries between stands (889A-890C), and the sheet has to show the marks it runs through.
  const onSplitLine = (n: string): boolean => {
    const b = byName.get(n)
    if (!b) return false
    return (ctx.cuts ?? []).some(c => c.some((p, i) => i > 0 && distToSegment(b.X, b.Y, c[i - 1].x, c[i - 1].y, p.x, p.y) <= SPLIT_LINE_TOL_M))
  }
  const emitted = [...used, ...[...byName.keys()].filter(n => !seen.has(n) && !(general && standRingNames.has(n) && !onSplitLine(n)))]
  const controlNames = new Map<string, string>()
  for (const cp of ctx.controlPoints ?? []) {
    const num = controlKey(cp?.name)
    const monu = String(cp?.monuName ?? '').trim()
    if (num && monu) controlNames.set(num, monu)
  }
  const beacons: WorkingPlanBeacon[] = emitted.map(name => {
    const b = byName.get(name)!
    const symbol = beaconSymbol(b.description, b.status, name)
    // Only control points -- trig and official control point signs -- earn a
    // name beneath them; lettered there, not beside, because it names the mark.
    const cpName = (symbol === 'trig' || symbol === 'ocp')
      ? controlPointNameFor(name, b.description, controlNames)
      : undefined
    return {
      name, X: b.X, Y: b.Y, symbol, label: 'auto' as const,
      ...(cpName ? { cpName } : {}),
    }
  })

  // The inset's site marker is the FIGURE centre, so it must come from the ring
  // vertices -- averaging the whole coordinate list would drag it toward
  // whatever distant control happens to be listed.
  const figureBeacons = beacons.filter(b => seen.has(b.name))

  /**
   * A neighbour note names land that lies OFF the plan. Once the sheet draws
   * the remaining extent and letters it, the remainder is not a neighbour --
   * so a side tagged "R  E  M.  /" put that name on the sheet a second time,
   * and the second copy is positioned by the outward-offset rule rather than
   * by the parcel it names. On the Brackenhurst plan it landed 36 units from
   * the "88" label, inside stand 88, while the remainder's own REM sat
   * correctly 80 units away.
   *
   * Narrow on purpose. A neighbouring STAND keeps its note even though it is
   * drawn and numbered -- the reader still needs to know which parcel abuts
   * that side -- and a sheet with no remainder of its own keeps a "Rem./" note,
   * because there it really is land off the plan. Both are tests.
   *
   * Surveyors letter these spaced out, so the comparison ignores spacing:
   * 'R  E  M.  /' and 'REM' are the same name.
   */
  // The remainder's own sides: everything the new stands do not already draw.
  // Derived before the notes, because whether the sheet letters its remainder
  // decides whether a note naming it is a duplicate or a real neighbour.
  const remainderId = (ctx.parcels ?? []).find(p => isRemainder(p, ctx.outsideFigureId))?.id
  // A road digitised as a parcel is road reserve of the land being subdivided, not a surveyed parcel: the
  // remainder's side along it is the remainder's own boundary, dashed (Masunungure: 2A-RD and RD-3C, along the road
  // strip). Only the new lots draw a remainder side solid.
  const roadIds = new Set((ctx.parcels ?? [])
    .filter(p => isRoadName(p?.stand) || isRoadName(p?.designation)).map(p => String(p?.id ?? '')))
  // A sheet with no remainder excludes nothing here: every named ring is drawn.
  // Said outright, rather than by comparing ids against a sentinel that matches none.
  const drawnRings = namedRings
    .filter(r => remainderId == null || r.id !== String(remainderId))
    .filter(r => !roadIds.has(r.id))
    .map(r => r.names)

  // The road parcel's width, as the diagrams letter it: the width most often tagged on the road sides of the other
  // parcels that lie along its outline.
  for (const road of parcels.filter(p => isRoadName(p.label))) {
    const count = new Map<number, number>()
    for (const p of ctx.parcels ?? []) {
      const ring = ringNames(p)
      if (ring.length < MIN_RING || !ring.every(n => byName.has(n))) continue
      const sides = subjectSides(ring.map(n => [byName.get(n)!.X, byName.get(n)!.Y] as [number, number]))
      for (const a of ctx.sideAnnotations?.[String(p?.id ?? '')] ?? []) {
        const w = Number(a?.widthM)
        if (a?.role !== 'road' || !(w > 0)) continue
        const i = sides.findIndex(sd => sd.side === String(a.side ?? '').trim().toUpperCase())
        if (i < 0) continue
        const from = ring[i], to = ring[(i + 1) % ring.length]
        if (!alongDrawnParcel(from, to, [road.ring], byName)) continue
        count.set(w, (count.get(w) ?? 0) + 1)
      }
    }
    const best = [...count.entries()].sort((x, y) => y[1] - x[1])[0]
    if (best) road.widthM = best[0]
  }
  const remainderBoundary = (remainderRing ?? []).flatMap((name, i) => {
    const from = name
    const to = remainderRing![(i + 1) % remainderRing!.length]
    return sharedWithDrawnParcel(from, to, drawnRings) || alongDrawnParcel(from, to, drawnRings, byName) ? [] : [{ from, to }]
  })

  const squash = (t: unknown) => String(t ?? '').replace(/\s+/g, '').toUpperCase()
  // The renderer letters the remainder only when it has a boundary to letter
  // it inside, so that is the exact condition under which it stops being a
  // neighbour.
  const lettersItsOwnRemainder = remainderLabel != null && remainderBoundary.length > 0
  const namesThisSheet = (t: string) => lettersItsOwnRemainder
    && (squash(t) === squash(remainderLabel) || REMAINDER_NAME.test(squash(t)))

  // Nor is the parcel under survey a neighbour on its own sheet. The remainder's sides are tagged "Lot B /" for its own
  // diagram; here both parcels are drawn and lettered, so Lot B was named as abutting itself (Hertfordshire 525).
  // Only at a side that meets that parcel: a property elsewhere may bear the same number in another township.
  const bare = (t: unknown) => squash(t).replace(/^STANDS?(?=\d)/, '').replace(/[/.]+$/, '')
  const namesDrawnParcel = (n: NoteCandidate) => !general && remainderNotes.has(n) && parcels.some(p => bare(p.label) === bare(n.text)
    && (!n.side || p.ring.includes(n.side.from) || p.ring.includes(n.side.to)))

  // Nor is a neighbour named across a side it shares with this parcel when the sheet draws that neighbour: it is
  // drawn and lettered there already, and its name, pushed clear of every drawn ring, crossed the neighbour and
  // was set beyond the far boundary (Testvale: "Lot 2" west of the Remainder, "Lot 1" east of Lot 1, and
  // "Remainder of ..." off the paper). This replaces "two stands side by side still name each other".
  const hasSide = (ring: string[], side: { from: string; to: string }) => ring.some((a, i) => {
    const b = ring[(i + 1) % ring.length]
    return (a === side.from && b === side.to) || (a === side.to && b === side.from)
  })
  const namesTheRemainder = (t: string) => REMAINDER_NAME.test(squash(t)) || /^REM(AINDER)?(OF|[./]|$)/.test(squash(t))
    || (remainderLabel != null && squash(t) === squash(remainderLabel))
  const namesDrawnNeighbour = (n: NoteCandidate) => !general && !!n.side && (
    parcels.some(p => bare(p.label) === bare(n.text) && hasSide(p.ring, n.side!))
    || (!!remainderRing && hasSide(remainderRing, n.side) && namesTheRemainder(n.text)))

  // Every side is lettered (SR 237: State Land on SLA-SLB and on SLB-SLC), except that one name along one
  // straight line is lettered once, on its longest piece: 'Rem./' beyond two stands side by side is one line.
  const finalNotes: WorkingPlanNote[] = oncePerStraightRun(
    notes.filter(n => !namesThisSheet(n.text) && !namesDrawnParcel(n) && !namesDrawnNeighbour(n)), byName)
    .map(({ text, X, Y, side }) => ({ text, X, Y, ...(side ? { side } : {}) }))
  const finalRoads: WorkingPlanRoad[] = longestPerName(roads, r => r.key)
    .map(({ name, from, to, key }) => ({
      name, from, to, part: key.split(':')[0] as 'name' | 'width' | 'dest',
    }))

  const srNumber = srNumberFrom(ctx.projectInfo)

  // Official control standing beyond the survey belongs in the trig inset, not on the figure's sheet.
  const outlying = outlyingControl(beacons, seen)
  const onSheet = outlying.length > 0 ? beacons.filter(b => !outlying.includes(b)) : beacons
  const sheetNames = new Set(onSheet.map(b => b.name))
  const ties = new Map<string, { from: string; to: string }>()
  for (const c of ctx.connections ?? []) {
    const from = String(c?.from ?? '').trim(), to = String(c?.to ?? '').trim()
    if (from && to && from !== to && sheetNames.has(from) && sheetNames.has(to)) ties.set(`${from}>${to}`, { from, to })
  }
  const connections = [...ties.values()]
  const inset = buildInset(ctx.calibration, ctx.controlPoints, figureBeacons, outlying, connections)

  return {
    spec: {
      scale: fixedScaleOf(ctx.config?.scale),
      ...(general && (ctx.sheets?.length ?? 0) > 1 ? {
        sheets: [...ctx.sheets!].sort((a, b) => a.sheetNumber - b.sheetNumber).map(sh => ({
          number: sh.sheetNumber,
          stands: withStandWord(formatStandRanges(sh.stands), sh.stands.filter(n => !isNamedLand(n)).length === 1 ? 'STAND' : 'STANDS'),
          polygon: sh.ring.map(p => ({ X: p.x, Y: p.y })),
        })),
        splitLines: (ctx.cuts ?? []).filter(c => c.length >= 2).map(c => c.map(p => ({ X: p.x, Y: p.y }))),
      } : {}),
      ...(general ? { kind: 'general' as const, partyWalls: (ctx.partyWalls ?? []).map(r => ({ stands: r.stands, boundary: r.boundary })) } : {}),
      // The General Plan's sheet is always portrait: the party-wall table runs down it.
      orientation: general || ctx.config?.orientation === 'portrait' ? 'portrait' : 'landscape',
      beacons: onSheet,
      parcels,
      // A road digitised as a parcel is drawn, but it is no stand and is not named in the title (Masunungure:
      // "LOTS 1-4, ROAD OF ..." read "LOTS 1-4 OF ...").
      title: workingPlanTitle(ctx.projectInfo, (general ? standNames : parcels.map(p => p.label)).filter(n => !isRoadName(n))),
      certificate: certificateFrom(ctx.config),
      approvalBox: true,
      // Omitted, not empty: an empty inset box would assert there was no
      // control rather than that none was imported.
      ...(inset ? { inset } : {}),
      ...(finalNotes.length > 0 ? { notes: finalNotes } : {}),
      ...(finalRoads.length > 0 ? { roads: finalRoads } : {}),
      ...(contiguous.length > 0 ? { contiguous } : {}),
      ...(roadOffshoots.length > 0 ? { roadOffshoots } : {}),
      ...(!general && remainderBoundary.length > 0 ? { remainderBoundary } : {}),
      ...(!general && remainderLabel ? { remainderLabel } : {}),
      ...(!general && remainderRing && remainderRing.length >= 3 ? { remainderRing } : {}),
      ...(srNumber ? { srNumber } : {}),
      ...(ctx.beaconAbutters && Object.keys(ctx.beaconAbutters).length > 0 ? { beaconAbutters: ctx.beaconAbutters } : {}),
      ...(connections.length > 0 ? { connections } : {}),
    },
    skippedParcels,
    beaconCount: byName.size,
    missingBeacons,
    parcelsWithoutNamedRing,
    sideSubjects,
  }
}

/** Most names to list in one alert before summarising the rest. */
const MAX_NAMED_BEACONS = 8

/**
 * Why nothing could be drawn, in terms the surveyor can act on.
 *
 * This exists because the guard's single fixed message was wrong the first time
 * it fired in anger: it told a surveyor to run Compute Area & Consistency when
 * all three parcels already stored correct beacon names and the real problem was
 * an empty coordinate list. The adapter can tell these cases apart, so it does.
 */
export function workingPlanEmptyReason(result: WorkingPlanSpecResult): string {
  const { beaconCount, missingBeacons, parcelsWithoutNamedRing, skippedParcels } = result
  if (result.spec.kind === 'general' && result.spec.parcels.length === 0 && beaconCount > 0) {
    return "This record encloses General Plans, so the Working Plan draws the Outside Figure, and the project has no Outside Figure with named boundary points. Digitise it, or run Compute Area & Consistency, and try again."
  }

  if (beaconCount === 0) {
    return 'The coordinate list for this project is empty, so no boundary point can be '
      + 'matched. Import the coordinate list in Step 2 (CSV Import), then generate the '
      + 'Working Plan again.'
  }

  if (missingBeacons.length > 0) {
    const shown = missingBeacons.slice(0, MAX_NAMED_BEACONS).join(', ')
    const rest = missingBeacons.length - MAX_NAMED_BEACONS
    return `These boundary points are not in the coordinate list: ${shown}`
      + (rest > 0 ? `, and ${rest} more` : '')
      + '. Import or rename them in Step 2 (CSV Import), then generate the Working Plan again.'
  }

  if (parcelsWithoutNamedRing.length > 0) {
    return 'No parcel stores its beacon names. Run Compute Area & Consistency so each parcel '
      + 'records the names of its boundary points, then generate the Working Plan again.'
  }

  if (skippedParcels.length === 0) {
    return 'There is no stand to draw — the only parcel in this project is the Outside Figure, '
      + 'which a Working Plan does not draw.'
  }

  return 'No parcel could be drawn on the Working Plan.'
}
