/**
 * Report on Survey wording for a survey based on what an earlier survey left: its site calibration (the
 * calibration parameters) and the stations and beacons adopted from it (project_adopted_beacons).
 *
 * Worded as the surveyor's own sample reports (Maglas, SR 79/2019 and Kandodo, Dec 2026):
 *   Survey based on : Trig Lo 31° by adopting Calibration Parameters and station BM1 from my previous survey
 *                     S.R. 79/2019. Station St1k was adopted from my previous survey S.R. 46/2023. St1k was
 *                     occupied as a base station in a RTK GPS survey.
 *   Found Beacons   : ... Beacons C1 and D1 were adopted from my previous survey S.R. 50/2024.
 *   Adopted Beacons : None.                          (a survey with no found beacons)
 *
 * "my previous survey" when the record is one of the surveyor's own surveys, else "previous survey".
 */
import { srReference } from './srNumber';
import { parseBeaconStatus } from './beaconStatus';
import { compareBeaconNames } from './coordinate-list';

export interface AdoptedPointRef {
  name: string;
  /** The survey record it was adopted from ("236/2026"). */
  srNumber: string;
  /** A working station (WS/WSU, or described as one), not a beacon. */
  isStation: boolean;
}

export interface AdoptedBasis {
  /** The S.R. number of the survey whose site calibration this survey uses (the calibration's sharedFrom). */
  calibrationFrom?: string | null;
  /** The adopted stations and beacons. */
  points: AdoptedPointRef[];
  /** The surveyor's own survey record numbers, so their earlier surveys read "my previous survey". */
  ownSrNumbers?: string[];
}

/** An adopted-beacons row (project_adopted_beacons) as a reference: a station by its status or description. */
export function adoptedPointRef(row: { point_name: string; sr_number?: string | null; status?: string | null; description?: string | null }): AdoptedPointRef {
  const { kind } = parseBeaconStatus(row.status ?? '');
  return {
    name: String(row.point_name).trim(),
    srNumber: String(row.sr_number ?? '').trim(),
    isStation: kind === 'WS' || kind === 'WSU' || /working station/i.test(String(row.description ?? '')),
  };
}

/** "236/2026" from "S.R. 236/2026", "SR236/2026" or "236 / 2026", for comparing record numbers. */
export function srKey(sr: string | null | undefined): string {
  return String(sr ?? '').replace(/^\s*s\.?\s*r\.?\s*(no\.?)?\s*/i, '').replace(/\s+/g, '').toUpperCase();
}

const list = (items: string[]) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

function whose(sr: string, basis: AdoptedBasis): string {
  const own = (basis.ownSrNumbers ?? []).some((o) => srKey(o) === srKey(sr));
  return `${own ? 'my previous survey' : 'previous survey'} ${srReference(sr)}`;
}

/** The record numbers in order: the calibration's first, then the others in the order they are named. */
function bySurvey(basis: AdoptedBasis, points: AdoptedPointRef[]): Array<{ sr: string; names: string[]; calibration: boolean }> {
  const groups = new Map<string, { sr: string; names: string[]; calibration: boolean }>();
  const group = (sr: string) => {
    const k = srKey(sr);
    if (!groups.has(k)) groups.set(k, { sr, names: [], calibration: false });
    return groups.get(k)!;
  };
  if (basis.calibrationFrom?.trim()) group(basis.calibrationFrom.trim()).calibration = true;
  for (const p of [...points].sort((a, b) => compareBeaconNames(a.name, b.name))) if (p.srNumber) group(p.srNumber).names.push(p.name);
  return [...groups.values()];
}

/**
 * "Survey based on" for a survey that adopts a calibration or a station from an earlier survey, or '' when it
 * adopts neither (the usual wording then applies). `lo` is "Lo 29°"; `equipment` is "using Trimble ... equipment".
 */
export function adoptedSurveyBasisText(basis: AdoptedBasis | undefined, lo: string, equipment: string, gnss: boolean): string {
  if (!basis) return '';
  const stations = basis.points.filter((p) => p.isStation);
  const groups = bySurvey(basis, stations).filter((g) => g.calibration || g.names.length);
  if (!groups.length) return '';
  const what = (g: { names: string[]; calibration: boolean }) => [
    ...(g.calibration ? ['Calibration Parameters'] : []),
    ...(g.names.length ? [`${g.names.length === 1 ? 'station' : 'stations'} ${list(g.names)}`] : []),
  ];
  const sentences: string[] = [];
  const [first, ...rest] = groups;
  sentences.push(`${lo ? `Trig ${lo} ` : ''}by adopting ${list(what(first))} from ${whose(first.sr, basis)}`);
  for (const g of rest) {
    const things = what(g);
    const station = !g.calibration && g.names.length;
    sentences.push(station
      ? `${g.names.length === 1 ? 'Station' : 'Stations'} ${list(g.names)} ${g.names.length === 1 ? 'was' : 'were'} adopted from ${whose(g.sr, basis)}`
      : `${list(things)} were adopted from ${whose(g.sr, basis)}`);
  }
  const names = stations.map((s) => s.name).sort(compareBeaconNames);
  if (names.length && gnss) {
    sentences.push(`${list(names)} ${names.length === 1 ? 'was occupied as a base station' : 'were occupied as base stations'} in a RTK GPS survey${equipment ? `, ${equipment}` : ''}`);
  } else if (equipment) {
    sentences[sentences.length - 1] += `, ${equipment}`;
  }
  sentences[0] = sentences[0].charAt(0).toUpperCase() + sentences[0].slice(1);
  return sentences.map((s) => `${s}.`).join(' ');
}

/** "Beacons 97Z, DB and SLE were adopted from my previous survey S.R. 236/2026." for the adopted beacons. */
export function adoptedBeaconsText(basis: AdoptedBasis | undefined): string {
  if (!basis) return '';
  const beacons = basis.points.filter((p) => !p.isStation);
  return bySurvey({ ...basis, calibrationFrom: null }, beacons)
    .filter((g) => g.names.length)
    .map((g) => `${g.names.length === 1 ? 'Beacon' : 'Beacons'} ${list(g.names)} ${g.names.length === 1 ? 'was' : 'were'} adopted from ${whose(g.sr, basis)}.`)
    .join(' ');
}

/** True when the survey is based on an earlier survey's calibration or adopted stations or beacons. */
export function isAdoptedBasis(basis: AdoptedBasis | undefined): boolean {
  return !!basis && (!!basis.calibrationFrom?.trim() || basis.points.length > 0);
}
