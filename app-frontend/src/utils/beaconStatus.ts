/**
 * The Status column, read once, for everything that needs it.
 *
 * A status answers two independent questions:
 *
 *   WHAT KIND of mark it is -- working station, reference mark, trig beacon.
 *   This picks the SI 727 Fifth Schedule conventional sign the working plan
 *   draws, and the heading the point falls under in the Co-ordinate List.
 *
 *   HOW IT CAME TO BE THERE -- found or placed. This is the Co-ordinate List's
 *   own column, which the Surveyor-General's form heads "F = Found P = Placed".
 *
 * The vocabulary could only carry one of them at a time. A station set out for
 * this survey and a station recovered from an earlier one were both "WS", and
 * coding either "P" or "F" instead lost the fact that it was a station at all.
 * The SG's sample coordinate list states both at once: ST1AD sits under the
 * "Working Stations" heading and carries P in the F/P column.
 *
 * So a status may name both halves, separated by a slash -- "WS/P", "WS/F". A
 * bare "WS", "P" or "TRIG" still means precisely what it always meant, so no
 * existing record changes meaning and no file has to be re-coded.
 */

/** Kinds that pick a conventional sign and a Co-ordinate List section. */
export type BeaconKind = 'WS' | 'WSU' | 'RM' | 'TRIG' | 'OCP';

/** How the mark came to be there: the F/P column. `-` is neither -- the point
 *  was defined (a split vertex), not surveyed, so the column shows a dash. */
export type BeaconProvenance = 'F' | 'FN' | 'P' | '-';

/**
 * A point on line ("LP", alone or as "P/LP"): observed, but not adopted as a final beacon of the survey. It stays in
 * the field book and the Calculations, without the red line that certifies final co-ordinates there; a point without
 * that line is not in the Co-ordinate List and not on the working plan (surveyor's rule, Dec 2026: Hertfordshire 6B).
 */
const LINE_POINT = 'LP';

export interface BeaconStatus {
  /** The kind of mark, or null when the status names only a provenance. */
  kind: BeaconKind | null;
  /** Found / found-not-adopted / placed, or null when not stated. */
  provenance: BeaconProvenance | null;
  /** A point on line, not a final beacon (LP). */
  linePoint: boolean;
  /** Exactly what was recorded, for any column that prints it verbatim. */
  raw: string;
}

const KINDS = new Set<string>(['WS', 'WSU', 'RM', 'TRIG', 'OCP']);
const PROVENANCES = new Set<string>(['F', 'FN', 'P', '-']);

/**
 * Split a status into the two facts it can carry.
 *
 * Order is not significant: a surveyor who writes "P/WS" means the same thing
 * as "WS/P", and there is nothing to be gained by refusing one of them. A half
 * that cannot be read is dropped without discarding the half that can.
 */
export function parseBeaconStatus(status: string | null | undefined): BeaconStatus {
  const raw = String(status ?? '');
  const result: BeaconStatus = { kind: null, provenance: null, linePoint: false, raw };

  for (const part of raw.split('/')) {
    const token = part.trim().toUpperCase();
    if (!token) continue;
    if (token === LINE_POINT) {
      result.linePoint = true;
      continue;
    }
    if (result.kind === null && KINDS.has(token)) {
      result.kind = token as BeaconKind;
    } else if (PROVENANCES.has(token)) {
      // "F/FN" contradicts itself -- F is found AND adopted, FN is found and
      // NOT adopted -- and 87D of Brackenhurst is recorded exactly that way.
      // Taking whichever came first drew a rejected beacon as an accepted one.
      // FN is the narrower claim, so it stands whichever side of the slash it
      // was written on.
      if (result.provenance === null || token === 'FN') {
        result.provenance = token as BeaconProvenance;
      }
    }
  }

  return result;
}

/** The kind half, or null. */
export function statusKind(status: string | null | undefined): BeaconKind | null {
  return parseBeaconStatus(status).kind;
}

/** The found/placed half, or null. */
export function statusProvenance(
  status: string | null | undefined,
): BeaconProvenance | null {
  return parseBeaconStatus(status).provenance;
}

/** True for a point that is not a final beacon: no red line, not in the Co-ordinate List, not on the working plan. */
export function isLinePoint(status: string | null | undefined): boolean {
  return parseBeaconStatus(status).linePoint;
}

/** The status as the field book prints it: the observation as recorded ("P/LP" is P), the LP code being for the app. */
export function observedStatus(status: string | null | undefined): string {
  const raw = String(status ?? '');
  if (!isLinePoint(raw)) return raw;
  return raw.split('/').map(t => t.trim()).filter(t => t && t.toUpperCase() !== LINE_POINT).join('/');
}

/** Every spelling the Status column accepts, for validation and for guidance. */
export const BEACON_STATUS_CODES = [...KINDS, ...PROVENANCES, LINE_POINT];

/**
 * Official control: the national trig network. Trig beacons (TRIG) and official control points (OCP,
 * the "6091/V" series) are one group. The survey did not establish either, so both stay out of the
 * field book and Calculations, both print in the Co-ordinate List's trig section, both are
 * read-only, and both belong in the trig inset and are selectable as control points.
 */
export type OfficialControlKind = 'TRIG' | 'OCP';

/** The kind a designation names, or undefined when it is not a control designation. */
export function officialControlKindByName(name: string | null | undefined): OfficialControlKind | undefined {
  const n = String(name ?? '').trim().toUpperCase();
  if (/^\d+\/V$/.test(n) || /^TSM\d+\/V$/.test(n)) return 'OCP';           // 6091/V, TSM894/V
  if (/^\d+\/[PSTQ]$/.test(n) || /^TSM\d+$/.test(n)) return 'TRIG';        // 170/P, 49/T, TSM5168
  return undefined;
}

/**
 * The status a point is given when its Status cell is blank: TRIG or OCP when its designation names official
 * control (689/S, 6091/V), else the given default. A trig listed in the field file with no status had been
 * printed as a placed beacon ("P") in the field book, the Calculations and the Co-ordinate List.
 */
export function pointStatusOrDefault(name: string | null | undefined, status: string | null | undefined, fallback = ''): string {
  const s = String(status ?? '').trim();
  if (s) return s;
  return officialControlKindByName(name) ?? fallback;
}

/** True when a Status column value names official control (TRIG or OCP). */
export function isOfficialControlStatus(status: string | null | undefined): boolean {
  const kind = parseBeaconStatus(status).kind;
  return kind === 'TRIG' || kind === 'OCP';
}

/**
 * True when a point is official control: its status says so, or, with no kind stated, its designation
 * does. A station typed in as a plain found beacon ("6091/V", status F) is still control.
 */
export function isOfficialControl(point: { id?: string | null; pointId?: string | null; name?: string | null; status?: string | null }): boolean {
  const parsed = parseBeaconStatus(point.status);
  if (parsed.kind) return parsed.kind === 'TRIG' || parsed.kind === 'OCP';
  return officialControlKindByName(point.id ?? point.pointId ?? point.name) !== undefined;
}
