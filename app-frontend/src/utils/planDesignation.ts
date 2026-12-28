import { placeCase } from '../../../app-shared/placeCase';
import { isNamedLand, parcelsOfLand } from '../../../app-shared/standSubject';
/**
 * Builds the lodgement cover-letter subject. Unlike the general-plan title
 * wording (which clips the " of ..." clause) this keeps the full township
 * phrase — inclusive of the parent-property clause — so the letter states the
 * same designation as the accompanying documents.
 */

/** Compress stand names into "a - b, c" ranges. Port of the backend formatStandRanges. */
export function formatStandRanges(standNames: string[]): string {
  if (!standNames || standNames.length === 0) return '';

  const numeric: number[] = [];
  const nonNumeric: string[] = [];
  for (const name of standNames) {
    const n = parseInt(name, 10);
    if (!isNaN(n) && String(n) === String(name).trim()) numeric.push(n);
    else if (name != null && String(name).trim() !== '') nonNumeric.push(String(name));
  }

  numeric.sort((a, b) => a - b);

  const parts: string[] = [];
  let i = 0;
  while (i < numeric.length) {
    let j = i;
    while (j + 1 < numeric.length && numeric[j + 1] === numeric[j] + 1) j++;
    parts.push(j === i ? String(numeric[i]) : `${numeric[i]} - ${numeric[j]}`);
    i = j + 1;
  }
  for (const name of nonNumeric) parts.push(name);
  return parts.join(', ');
}

/** Extract the township phrase from a surveyOf string. Mirrors _buildTitleBlockTexts. */
export function extractTownship(surveyOf: string): string {
  const raw = (surveyOf || '').trim();
  const withoutStandsPrefix = raw.replace(/^Stands?\s+[\d,\s\-–]+/i, '').trim();
  return withoutStandsPrefix.replace(/\s+of\s+.+$/i, '').trim();
}

/**
 * The township phrase a certificate header shows: the designation with its
 * leading stand ranges stripped but the " of ..." clause kept, e.g.
 * "STANDS 271-339, 346-349 MAGLAS TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A"
 * → "MAGLAS TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A".
 *
 * Narrower than extractTownship (which clips the " of ..." clause for the
 * general-plan title block) and deliberately not the project's short name.
 */
export function townshipPhrase(surveyOf: string): string {
  const raw = (surveyOf || '').trim();
  return raw.replace(/^Stands?\s+[\d,\s\-–]+/i, '').trim();
}

/** Build the plan-title subject, e.g. "STANDS 207 - 270, 340 - 345 MAGLAS TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A". */
export function buildPlanDesignation(standNames: string[], surveyOf: string): string {
  const ranges = formatStandRanges(standNames);
  const township = townshipPhrase(surveyOf);
  let out: string;
  if (ranges) out = parcelsOfLand(ranges, township);
  else if (township) out = township;
  else return '';
  return out.toUpperCase();
}

/**
 * Compose the township phrase from the structured project fields — e.g.
 * "Brackenhurst Township of Stand 87 Brackenhurst Township". Stand ranges are
 * deliberately absent: the sheet builders rebuild them from the surveyed
 * parcels. An empty township yields '' so callers can fall back to the stored
 * designation/surveyOf for legacy projects; an empty parent yields just the
 * township (the checkbox-off "whole township" case).
 */
export function composeSurveySource(township: string, parentProperty?: string): string {
  const land = landOf(township, parentProperty);
  // Title case, joining words lower: "Brackenhurst Township of Stand 87 Brackenhurst Township".
  return land ? placeCase(land) : '';
}

/**
 * The land a survey is of: "<township> of <parent>", the township alone, or the
 * parent alone. Land outside a township (a farm, a lot of a farm) has no
 * township, so the parent names it by itself: "Lot 7 of Testvale". Requiring a
 * township there made the surveyor repeat the farm's name, and every document
 * printed "Testvale of Lot 7 of Testvale".
 */
export function landOf(township?: string, parentProperty?: string): string {
  const t = String(township || '').trim().replace(/\s+/g, ' ');
  const p = String(parentProperty || '').trim().replace(/\s+/g, ' ');
  return t && p ? `${t} of ${p}` : (t || p);
}

/** Build the designation subject from the structured fields: "STANDS <range> <TOWNSHIP> OF <PARENT>". */
export function composeDesignation(standNames: string[], township: string, parentProperty?: string): string {
  return buildPlanDesignation(standNames, composeSurveySource(township, parentProperty));
}

/** Collapse stray whitespace so a pasted surveyOf string prints cleanly. */
export function normalizeDesignation(surveyOf: string): string {
  return (surveyOf || '').trim().replace(/\s+/g, ' ');
}

/**
 * The one parcel-designation phrase shared by the Coordinate List, General
 * Plans, Working Plan and Dispensation Certificate. Mirrors the backend
 * general-plan title block (pdfkitGeoPDF.js _buildTitleBlockTexts): when the
 * actual stand names of the sheet are known the phrase is rebuilt from the
 * stand ranges + township, so every document states the designation the same
 * way the general plan does. Without stands the authored surveyOf is the
 * designation, used as written.
 */
export function designationPhrase(surveyOf: string, standNames: string[] = []): string {
  const ranges = formatStandRanges(standNames);
  const township = extractTownship(surveyOf);
  let out: string;
  if (ranges) out = parcelsOfLand(ranges, township);
  else out = normalizeDesignation(surveyOf);
  return out ? out.toUpperCase() : '';
}

/**
 * The lodgement-designation phrase with the parent-property clause kept, in
 * caps, e.g. "STANDS 271 - 288, 290 - 339, 346 - 349 MAGLAS TOWNSHIP OF SHABANI
 * MINE SURFACE RIGHTS A". Used by the Coordinate List and Field Book cover so
 * the lodged documents state the same full designation as the cover letter.
 * When the actual stand names of the sheet are known the phrase is rebuilt from
 * the stand ranges + full township phrase; without stands the authored surveyOf
 * is used as written.
 */
export function fullDesignationPhrase(surveyOf: string, standNames: string[] = []): string {
  const ranges = formatStandRanges(standNames);
  const township = townshipPhrase(surveyOf);
  let out: string;
  if (ranges) out = parcelsOfLand(ranges, township);
  else out = normalizeDesignation(surveyOf);
  return out ? out.toUpperCase() : '';
}

/**
 * "SURVEY OF <designation>" — the dispensation certificate title. Unlike the
 * general-plan phrase (designationPhrase) it keeps the full township name, e.g.
 * "SURVEY OF STANDS 271 - 339, 346 - 349 MAGLAS TOWNSHIP OF SHABANI MINE
 * SURFACE RIGHTS A": the certificate is a legal document, names the parent land
 * in full, and has no separate parent-property line to carry it.
 */
export function surveyOfTitle(surveyOf: string, standNames: string[] = []): string {
  const phrase = fullDesignationPhrase(surveyOf, standNames);
  return phrase ? `SURVEY OF ${phrase.toUpperCase()}` : '';
}

/**
 * Compress stand names into compact "a-b, c" ranges for the Report on Survey
 * header (the general-plan formatter above uses spaced dashes; the report
 * states runs without them, e.g. "Stand 403-405").
 */
function compactStandRanges(standNames: string[]): string[] {
  const numeric: number[] = [];
  const nonNumeric: string[] = [];
  for (const name of standNames || []) {
    const n = parseInt(name, 10);
    if (!isNaN(n) && String(n) === String(name).trim()) numeric.push(n);
    else if (name != null && String(name).trim() !== '') nonNumeric.push(String(name));
  }

  numeric.sort((a, b) => a - b);
  const uniqueNumeric = Array.from(new Set(numeric));
  const uniqueNonNumeric = Array.from(new Set(nonNumeric));

  const parts: string[] = [];
  let i = 0;
  while (i < uniqueNumeric.length) {
    let j = i;
    while (j + 1 < uniqueNumeric.length && uniqueNumeric[j + 1] === uniqueNumeric[j] + 1) j++;
    parts.push(j === i ? String(uniqueNumeric[i]) : `${uniqueNumeric[i]}-${uniqueNumeric[j]}`);
    i = j + 1;
  }
  for (const name of uniqueNonNumeric) parts.push(name);
  return parts;
}

/** The report's subject: "Stand" for a single range, "Stands" for several; a lot or a remainder by itself. */
function reportStands(ranges: string[], land = ''): string {
  return parcelsOfLand(ranges.join(', '), land, ranges.filter((r) => !isNamedLand(r)).length > 1 ? 'Stands' : 'Stand');
}

export interface ReportSurveyOfInput {
  /** Stand names of the surveyed parcels. */
  standNames?: string[];
  /** Township from Project Setup, title-cased as entered. */
  township?: string;
  /** Immediate parent property from Project Setup. */
  parentProperty?: string;
  /** SI 727 Seventh Schedule (b): 'the whole' | 'the remainder' | 'a portion'. */
  wholePortion?: string;
  /** Authored designation (from Project Setup) used when no township is known. */
  fallbackSurveyOf?: string;
}

/**
 * "Survey of" line for the Report on Survey: the stands of the surveyed parcels
 * plus the township phrase, in the practitioner-report wording, e.g.
 * "Stand 403-405 Brackenhurst Township of Stand 87 Brackenhurst Township".
 *
 * Singular "Stand" for a single range, plural "Stands" for several; the
 * whole/remainder/portion clause is appended only where it is not 'the whole',
 * and an empty township falls back to the authored designation.
 */
export function composeReportSurveyOf(input: ReportSurveyOfInput): string {
  const { standNames, township, parentProperty, wholePortion } = input;
  const ranges = compactStandRanges(standNames || []);
  const t = String(township || '').trim().replace(/\s+/g, ' ');
  const p = String(parentProperty || '').trim().replace(/\s+/g, ' ');

  let out = '';
  if (t || p) {
    const phrase = landOf(t, p);
    if (ranges.length > 0) {
      out = reportStands(ranges, phrase);
    } else {
      out = phrase;
    }
  } else if (ranges.length > 0) {
    out = reportStands(ranges);
  } else {
    return normalizeDesignation(String(input.fallbackSurveyOf || '').trim());
  }

  const w = String(wholePortion || '').trim().toLowerCase();
  if (w && w !== 'the whole') out += `, being ${w}`;
  return out;
}
