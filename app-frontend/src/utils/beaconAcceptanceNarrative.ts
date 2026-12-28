/**
 * Automatic composition of the "Found Beacons" clause of a Report on Survey.
 *
 * Worded as the surveyor's Report on Survey template (Dec 2026), e.g.
 *   "Beacons 102B, 102C, 96C, 97Z, OF2, DB, were found in good order. After comparison of coordinates between
 *    S.R. 10367, S.R. 70/94 and this survey all the found beacons/stations were accepted. The coordinates of all found
 *    beacons from this survey were adopted as final coordinates."
 * With exceptions: "... all the found beacons/stations except 87D and RM15 were accepted. The coordinates of all
 * found and accepted beacons from this survey were adopted as final coordinates."
 *
 * The accepted/rejected split is computed from the s.67(5) comparison result
 * already carried on each FoundBeacon — useFoundBeaconsComparison.ts's
 * buildFoundBeacons() sets `adopted` and `discrepancy.withinTolerance` straight
 * from the engine's ACCEPT/REJECT verdict — plus the surveyor's own exercise of
 * `adopted`/`rejectionReason` on imported beacons.
 */

import type { FoundBeacon, ReportOnSurveyData } from '../types/cadastral';
import { compareCoordinates67 } from '../../../app-shared/coordinateComparison67';
import { isCoordinateComparison, comparisonClass, comparisonPoints, comparisonOptions } from './beaconComparisonSection';
import { srReference } from './srNumber';
import { parseBeaconStatus } from './beaconStatus';

export { srReference };

export interface FoundBeaconsNarrative {
  /** Found beacons whose positions were accepted. */
  acceptedFound: FoundBeacon[];
  /** Found beacons NOT adopted (the exceptions). */
  rejectedFound: FoundBeacon[];
  /** Previous-survey reference (SR ../GP ../Deed) when known. */
  previousSurveySR?: string;
  /** Sentence 1: "Beacons A, B and reference marks RM1 were found (from SR ...)." */
  foundSentence: string;
  /** Sentence 2: acceptance verdict after comparison, naming exceptions. */
  comparisonSentence: string;
  /** Sentence 3: adoption of final coordinates. */
  adoptionSentence: string;
  /** The three sentences concatenated into one paragraph. */
  fullText: string;
}

const REF_MARK_PATTERN = /^rm[-\s]?/i;

/** True when the beacon id denotes a reference mark (RM15, RM-3, ...). */
export function isReferenceMark(beaconId: string): boolean {
  return REF_MARK_PATTERN.test(beaconId.trim());
}

/** A point of the field data, as the Report on Survey is given it: its name, status and description. */
export interface FieldPoint { pointId?: string; id?: string; name?: string; status?: string; description?: string }

/** What a found point is: a working station (WS/WSU, or described as one), a reference mark (RM, or so named or
 * described), else a beacon. Read from the field data where the point is there, else from its name alone. */
export function foundKindOf(name: string, field?: FieldPoint): 'beacon' | 'station' | 'rm' {
  const { kind } = parseBeaconStatus(field?.status);
  const desc = String(field?.description ?? '').toLowerCase();
  if (kind === 'WS' || kind === 'WSU' || desc.includes('working station')) return 'station';
  if (kind === 'RM' || isReferenceMark(name) || desc.includes('reference mark')) return 'rm';
  return 'beacon';
}

/**
 * "beacons/stations/reference marks", naming only the kinds the found points are (surveyor's instruction,
 * Dec 2026): SR 236's six found beacons read "beacons", a survey with a working station found too
 * "beacons/stations". Singular when there is one found point in all.
 */
export function foundKindsPhrase(names: string[], fieldPoints?: FieldPoint[]): string {
  const byName = new Map((fieldPoints ?? []).map((p) => [String(p.pointId ?? p.id ?? p.name ?? '').trim().toUpperCase(), p]));
  const kinds = new Set(names.map((n) => foundKindOf(n, byName.get(n.trim().toUpperCase()))));
  const one = names.length === 1;
  const words = ([['beacon', 'beacon', 'beacons'], ['station', 'station', 'stations'], ['rm', 'reference mark', 'reference marks']] as const)
    .filter(([k]) => kinds.has(k)).map(([, s, p]) => (one ? s : p));
  return words.length ? words.join('/') : one ? 'beacon' : 'beacons';
}

/** Natural-language list: ["A","B","C"] -> "A, B, and C" (serial comma, as the
 *  sample reports use: "… 87D, 88X2 and reference marks …"). */
export function joinNatural(items: string[]): string {
  const cleaned = items.filter((i) => i.trim().length > 0);
  if (cleaned.length === 0) return '';
  if (cleaned.length === 1) return cleaned[0];
  if (cleaned.length === 2) return `${cleaned[0]} and ${cleaned[1]}`;
  return `${cleaned.slice(0, -1).join(', ')}, and ${cleaned[cleaned.length - 1]}`;
}

/**
 * True when a found beacon was NOT adopted. A beacon is taken to be rejected
 * when the surveyor said so (`adopted === false`) or, when the decision is
 * unset, the s.67(5) comparison or an explicit rejection reason flags it.
 * An untouched beacon (no engine verdict, no decision) is kept as accepted —
 * the report should not invent exceptions the surveyor never recorded.
 */
export function isFoundBeaconRejected(beacon: FoundBeacon): boolean {
  if (beacon.adopted === true) return false;
  if (beacon.adopted === false) return true;
  return beacon.discrepancy?.withinTolerance === false || !!beacon.rejectionReason;
}

/** Compose the full Found Beacons paragraph from comparison-derived data. */
export function buildFoundBeaconsNarrative(
  reportData: ReportOnSurveyData,
  /** The survey's field data: says which found points are stations or reference marks. */
  fieldPoints?: FieldPoint[],
): FoundBeaconsNarrative {
  const found = (reportData.beacons ?? []).filter((b) => b.status === 'found');
  const rejectedFound = found.filter(isFoundBeaconRejected);
  const acceptedFound = found.filter((b) => !isFoundBeaconRejected(b));

  const previousSurveySR =
    reportData.beaconComparison?.originalSRNumber?.trim() ||
    found
      .map((b) => b.originalData?.srNumber?.trim() || '')
      .find((sr) => sr.length > 0) ||
    undefined;

  const allNames = found.map((b) => b.beaconId.trim()).filter((n) => n.length > 0);
  const beaconNames = allNames.filter((n) => !isReferenceMark(n));
  const rmNames = allNames.filter((n) => isReferenceMark(n));

  // The sample reports comma-separate the beacon list without a conjunction
  // ("Beacons 86B, 86C, 87A, 87B, 87C, 87D, 88X2 and reference marks RM15 and
  // RM16"); "and" only joins the beacon group to the reference-mark group.
  const parts: string[] = [];
  if (beaconNames.length) parts.push(`${beaconNames.length === 1 ? 'Beacon' : 'Beacons'} ${beaconNames.join(', ')}`);
  if (rmNames.length) parts.push(`${rmNames.length === 1 ? 'reference mark' : 'reference marks'} ${joinNatural(rmNames)}`);

  let foundSentence: string;
  if (parts.length === 0) {
    foundSentence = 'No beacons were found.';
  } else {
    // "... Beacons A, B and reference marks RM1 from previous survey (SR ...),
    //  were found." — the previous-survey clause qualifies the beacon list, so
    //  it sits before the "were found" clause, matching the report's wording.
    // The previous survey is named in the comparison sentence ("between S.R. ... and this survey"), not here.
    foundSentence = parts.join(' and ');
    const itemCount = beaconNames.length + rmNames.length;
    foundSentence += itemCount === 1 ? ', was found' : ', were found';
    // "in good order" only when every found beacon's condition was recorded as good (or excellent): the report
    // does not vouch for a beacon nobody described.
    if (found.every((b) => b.condition === 'good' || b.condition === 'excellent')) foundSentence += ' in good order';
    foundSentence += '.';
  }

  // "between S.R. 10367, S.R. 70/94 and this survey": the original survey(s) the comparison was made against.
  const between = previousSurveySR ? ` between ${srReference(previousSurveySR)} and this survey` : '';

  const rejectedNames = rejectedFound.map((b) => b.beaconId.trim()).filter((n) => n.length > 0);
  // Only the kinds of the beacons the comparison compared ("all the found beacons", not "beacons/stations" when
  // none is a station), so the sentence agrees with the Beacon Comparison's schedule; the field data only says
  // what kind each one is. Without a comparison of co-ordinates, every found point.
  const compared = isCoordinateComparison(reportData.beaconComparison)
    ? comparisonPoints(reportData).map((p) => p.name.trim()).filter((n) => n.length > 0)
    : [];
  const judgedNames = compared.length ? compared : allNames;
  const what = foundKindsPhrase(judgedNames, fieldPoints);
  let comparisonSentence = judgedNames.length === 1
    ? `After comparison of coordinates${between} the found ${what} ${rejectedNames.length ? 'was not' : 'was'} accepted.`
    : rejectedNames.length
    ? `After comparison of coordinates${between} all the found ${what} except ${joinNatural(rejectedNames)} were accepted.`
    : `After comparison of coordinates${between} all the found ${what} were accepted.`;

  let adoptionSentence = rejectedNames.length
    ? 'The coordinates of all found and accepted beacons from this survey were adopted as final coordinates.'
    : 'The coordinates of all found beacons from this survey were adopted as final coordinates.';

  // A comparison of co-ordinates that could not decide must not read as an acceptance. Worked out again from the
  // compared co-ordinates (as the Beacon Comparison section prints it), not from each beacon's saved flag, which
  // stays "accepted" when nothing was singled out.
  const comparison = reportData.beaconComparison;
  if (found.length && isCoordinateComparison(comparison)) {
    const verdict = compareCoordinates67(comparisonPoints(reportData), comparisonClass(comparison), comparisonOptions(comparison));
    if (verdict.networkWide) {
      comparisonSentence = 'The comparison of coordinates did not resolve: the distances between the found beacons disagree with the '
        + 'original data throughout (SI 727 Second Schedule para 7(5), see the Beacon Comparison), so no beacon could be singled '
        + 'out and their positions are not yet accepted.';
      adoptionSentence = 'No coordinates are adopted from the comparison until the disagreement is resolved.';
    } else if (verdict.unresolved.length) {
      const ends = [...new Set(verdict.unresolved.flatMap((l) => [l.from, l.to]))];
      const lines = verdict.unresolved.map((l) => `${l.from} - ${l.to}`);
      const others = found.map((b) => b.beaconId.trim()).filter((n) => n && !ends.includes(n) && !rejectedNames.includes(n));
      comparisonSentence = (others.length
        ? `After comparison of coordinates${between}, the positions of ${joinNatural(others)} were accepted. `
        : '')
        + `The ${lines.length === 1 ? 'line' : 'lines'} ${joinNatural(lines)} ${lines.length === 1 ? 'exceeds' : 'exceed'} SI 727 Second Schedule para 7(5); `
        + `which of ${joinNatural(ends)} moved is not shown by the comparison, and ${ends.length === 1 ? 'its position is' : 'their positions are'} not yet accepted.`;
    }
  }

  return {
    acceptedFound,
    rejectedFound,
    previousSurveySR,
    foundSentence,
    comparisonSentence,
    adoptionSentence,
    fullText: `${foundSentence} ${comparisonSentence} ${adoptionSentence}`,
  };
}