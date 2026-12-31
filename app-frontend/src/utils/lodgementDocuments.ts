/**
 * Canonical enclosed-documents list for the Surveyor-General lodgement letter,
 * plus folder-aware matching: SurveyPro-generated docs must live in their
 * designated output subfolder (deterministic, no cross-folder false positives),
 * while surveyor-supplied docs are matched by keyword anywhere under input/.
 */

import type { RecordComposition, PlanFamily } from './recordComposition';
import {
  classifyPlanFile,
  copiesPerPlan,
  tallyPlanFamily,
  type ManifestFile,
  type PlanFileFamily,
  type PlanFamilyTally,
} from './planFileClassifier';
import { formatDateDDMMYYYY } from './dateFormat';

// Re-exported so existing importers (useLodgementCheck, tests) need no change. The interface
// now lives with the classifier, which is what avoids a circular import between the two.
export type { ManifestFile };

/** Every enclosed-document label, both plan families included. */
const ALL_LODGEMENT_DOCUMENTS: string[] = [
  'Field book',
  'Coordinate List and Calculations',
  'Diagram',
  'General Plan',
  'Working Plan',
  'Report on Survey',
  'Dispensation Certificate',
  'Checklist',
  'DSG Certificate (1/96)',
  'Permit/Instruction and layout',
  'Beacon receipt',
  'Searches',
];

/**
 * The enclosed-document labels for a given record composition.
 *
 * An unconfirmed or absent composition yields the both-inclusive list, so a
 * project that never set one behaves as it always did (plus the Diagram row).
 */
export function lodgementDocumentsFor(composition?: RecordComposition | null): string[] {
  const gated = composition && composition.source === 'confirmed';
  const wantDiagrams = !gated || composition!.includesDiagrams;
  const wantGeneralPlans = !gated || composition!.includesGeneralPlans;
  // A Dispensation Certificate accompanies a record only when a General Plan
  // covers the whole record and the individual diagrams were dispensed with.
  // A record that still encloses diagrams — or encloses no General Plan at all —
  // has no dispensation to certify, so the row must not appear on the letter.
  const wantDispensation = !gated || (composition!.includesGeneralPlans && !composition!.includesDiagrams);
  return ALL_LODGEMENT_DOCUMENTS.filter((label) => {
    if (label === 'Diagram') return wantDiagrams;
    if (label === 'General Plan') return wantGeneralPlans;
    if (label === 'Dispensation Certificate') return wantDispensation;
    return true;
  });
}

/** Both-inclusive default, used where no composition is available. */
export const LODGEMENT_DOCUMENTS: string[] = lodgementDocumentsFor(null);

export interface LodgementDocumentStatus {
  /** Canonical identity. Never carries a count — consumers match on this. */
  label: string;
  /** What the letter prints on the row's own line. */
  displayLabel: string;
  present: boolean;
  /** Extra lines drawn under the row without a tick box. Absent for most rows. */
  detail?: string[];
}

type DocRule =
  | { kind: 'generated'; folders: string[]; keyword: RegExp }
  | { kind: 'external'; keyword: RegExp };

/** Which letter rows are counted plan rows, and which family each one owns. */
const ROW_FAMILY: Record<string, PlanFileFamily> = {
  'Diagram': 'diagram',
  'General Plan': 'general',
};

/** Plural display label for a counted row. The count itself now lives in the detail lines. */
function planRowLabel(label: string, plans: number): string {
  if (plans <= 1) return label;
  return label === 'Diagram' ? 'Diagrams' : 'General Plans';
}

/**
 * A lodged plan is a file directly in its family's folder (output/diagrams, output/general-plans). Its subfolders
 * hold what is not lodged: copies set aside when a diagram was redrawn (`superseded`), CAD archives unpacked
 * beside the plan, error reports. Counting them made SR 236's letter say 6 diagrams and 11 DXF for its 4.
 */
const directlyIn = (file: ManifestFile, folder: string): boolean => {
  const segments = (file.relDir || '').split('/').filter(Boolean);
  return segments[segments.length - 1] === folder;
};

/** Whether a counted plan row also lists its digital files ("PDF 4 · DXF 4"). Off while lodgement is on paper. */
export const LIST_DIGITAL_FILES = false;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The lines printed under a counted plan row.
 *
 * Diagrams state copies and never sheets — a diagram is always a single sheet. General plans
 * state sheets, and DROP the clause when the count is unknown rather than guessing, because an
 * under-reported sheet total on a document lodged with the Surveyor-General is worse than none.
 */
export function planRowDetail(family: PlanFileFamily, tally: PlanFamilyTally, listDigitalFiles = LIST_DIGITAL_FILES): string[] {
  if (tally.plans === 0) return [];

  const first = family === 'diagram'
    ? `${plural(tally.plans, 'diagram', 'diagrams')}, ${plural(tally.copies, 'copy', 'copies')}`
    : `${plural(tally.plans, 'general plan', 'general plans')}` +
      (tally.sheets === null ? '' : `, ${plural(tally.sheets, 'sheet', 'sheets')}`);

  // The Surveyor-General takes hard copies for now, so the letter does not list the digital files (PDF n, DXF n).
  // Set LIST_DIGITAL_FILES to true to print that line again.
  if (!listDigitalFiles) return [first];
  const types = [`PDF ${tally.plans}`];
  if (tally.dxf > 0) types.push(`DXF ${tally.dxf}`);

  return [first, types.join(' · ')];
}

/** Per-item matching rule. Generated items are folder-scoped; external items live under input/. */
const DOCUMENT_RULES: Record<string, DocRule> = {
  'Field book': { kind: 'generated', folders: ['field-book'], keyword: /field.?book/i },
  'Coordinate List and Calculations': { kind: 'generated', folders: ['coordinate-list', 'calculations'], keyword: /coordinate|calc|comprehensive|survey.?record/i },
  // Diagrams are saved as `diagram-<designation>.pdf` into output/diagrams. Folder-gated,
  // so a general plan that names its parent diagram number cannot tick this row.
  'Diagram': { kind: 'generated', folders: ['diagrams'], keyword: /diagram/i },
  // Plans are saved as `<planType>-<designation>.pdf`; the general-plans folder holds the
  // general-developed / general-undeveloped / general-plan slugs — all General Plan products,
  // all starting with "general". Folder-gated, so the keyword need only confirm the product.
  'General Plan': { kind: 'generated', folders: ['general-plans'], keyword: /general/i },
  'Working Plan': { kind: 'generated', folders: ['working-plans'], keyword: /working.?plan/i },
  'Report on Survey': { kind: 'generated', folders: ['survey-record', 'reports'], keyword: /report|survey.?record/i },
  'DSG Certificate (1/96)': { kind: 'generated', folders: ['certificates'], keyword: /dsg|1.?96/i },
  'Dispensation Certificate': { kind: 'generated', folders: ['certificates'], keyword: /dispensation/i },
  'Checklist': { kind: 'external', keyword: /check.?list/i },
  'Permit/Instruction and layout': { kind: 'external', keyword: /permit|instruction|layout/i },
  'Beacon receipt': { kind: 'external', keyword: /beacon.*receipt/i },
  'Searches': { kind: 'external', keyword: /search/i },
};

/** Data kept beside a paper (a search's co-ordinate list as CSV) is not a paper to lodge. */
const isDataFile = (name: string) => /\.(csv|txt|json|xml|zip|dxf|dwg|gpkg|prj)$/i.test(name);

/** The files that answer for one row. Whatever is filed under input/searches is a search, and nothing else. */
export function filesForDocument(label: string, files: ManifestFile[]): ManifestFile[] {
  const rule = DOCUMENT_RULES[label];
  return (files || []).filter((file) => {
    if (!rule) return false;
    const segments = (file.relDir || '').split('/').filter(Boolean);
    if (rule.kind === 'external') {
      if (segments[0] !== 'input' || isDataFile(file.name)) return false;
      const inSearches = segments.slice(1).some((s) => /^searches$/i.test(s));
      return inSearches ? label === 'Searches' : rule.keyword.test(file.name);
    }
    if (!rule.keyword.test(file.name)) return false;
    // A counted plan row takes only the files directly in its folder; other rows keep their subfolders
    // (the Report on Survey and certificates are saved under output/reports/<S.R. number>).
    if (ROW_FAMILY[label]) return rule.folders.some((folder) => directlyIn(file, folder));
    return segments.some((seg) => rule.folders.includes(seg));
  });
}

export function resolveLodgementDocuments(
  files: ManifestFile[],
  composition?: RecordComposition | null
): LodgementDocumentStatus[] {
  return lodgementDocumentsFor(composition).map((label) => {
    const matches = filesForDocument(label, files);

    const family = ROW_FAMILY[label];
    if (!family) {
      // Every other row is unchanged: presence is simply "a matching file exists". External
      // items are legitimately .jpg scans, so no PDF filter may be applied to them.
      return { label, displayLabel: label, present: matches.length > 0 };
    }

    const tally = tallyPlanFamily(matches, family);
    return {
      label,
      displayLabel: planRowLabel(label, tally.plans),
      present: tally.plans > 0,
      detail: planRowDetail(family, tally),
    };
  });
}

/** Enclosed-document labels that the comprehensive record itself always produces. */
export const RECORD_ENCLOSED_SECTIONS = ['Field book', 'Coordinate List and Calculations'] as const;

/**
 * Force the record's own sections to present. The comprehensive record encloses the
 * field book, coordinate list, and calculations by construction, but their split files
 * are written during generation — after the on-disk manifest is read — so the disk check
 * alone would show them missing on the generating run. Marking them present reflects that
 * they are always part of the record being produced.
 */
export function markRecordSectionsPresent(documents: LodgementDocumentStatus[]): LodgementDocumentStatus[] {
  const forced = new Set<string>(RECORD_ENCLOSED_SECTIONS);
  return documents.map((d) => (forced.has(d.label) ? { ...d, present: true } : d));
}

/**
 * Mark the plans the Complete Survey Record draws itself as enclosed: a Diagram of every stand (`diagrams`) and
 * the Working Plan. The record makes them afresh at generation, so the files on disk say nothing about what it
 * encloses: Testvale's record drew two diagrams while one was saved, and the letter said "1 diagram, 3 copies".
 * A count of 0 leaves the Diagram row as the disk found it (a record of General Plans encloses no diagrams).
 */
export function withRecordPlans(
  documents: LodgementDocumentStatus[],
  record: { diagrams: number; workingPlan: boolean; drawn?: { reportOnSurvey?: boolean; dispensation?: boolean; dsg?: boolean } },
): LodgementDocumentStatus[] {
  // The certificates the record draws from their saved steps are enclosed too, file or no file (fcmag3: its
  // Dispensation Certificate was in the record and missing from the letter, no PDF of it being in certificates/).
  const drawn: Record<string, boolean | undefined> = {
    'Report on Survey': record.drawn?.reportOnSurvey,
    'Dispensation Certificate': record.drawn?.dispensation,
    'DSG Certificate (1/96)': record.drawn?.dsg,
  }
  return documents.map((d) => {
    if (d.label === 'Diagram' && record.diagrams > 0) {
      const tally: PlanFamilyTally = { plans: record.diagrams, sheets: record.diagrams, copies: record.diagrams * copiesPerPlan('diagram'), dxf: 0 };
      return { ...d, displayLabel: planRowLabel(d.label, record.diagrams), present: true, detail: planRowDetail('diagram', tally, false) };
    }
    if (d.label === 'Working Plan' && record.workingPlan) return { ...d, present: true };
    if (drawn[d.label]) return { ...d, present: true };
    return d;
  });
}

export interface CompositionVerification {
  /** Families the record declares whose output folder holds nothing. */
  expectedMissing: PlanFamily[];
  /** Families the record does NOT declare whose output folder holds files. */
  unexpectedPresent: Array<{ family: PlanFamily; files: ManifestFile[] }>;
}

/** Output subfolder each gated family writes into. Mirrors planTypeOutputSubdir. */
const FAMILY_FOLDERS: Array<{ family: PlanFileFamily; folder: string }> = [
  { family: 'diagram', folder: 'diagrams' },
  { family: 'general', folder: 'general-plans' },
];

/**
 * Cross-check a confirmed composition against what is actually on disk, in both
 * directions. The absent direction catches "the plan was never generated"; the
 * present direction catches a leftover trial from an abandoned attempt — something
 * a fixed expected-list check cannot express at all.
 */
export function verifyAgainstManifest(
  composition: RecordComposition | null,
  files: ManifestFile[]
): CompositionVerification {
  const result: CompositionVerification = { expectedMissing: [], unexpectedPresent: [] };
  if (!composition || composition.source !== 'confirmed') return result;
  const list = files || [];
  for (const { family, folder } of FAMILY_FOLDERS) {
    const declared = family === 'diagram' ? composition.includesDiagrams : composition.includesGeneralPlans;
    const found = list.filter((file) => directlyIn(file, folder));
    // "Declared but never generated" must look only at lodged plan sheets: a folder holding
    // nothing but a stray .dxf (or a -summary.pdf) encloses no plan at all. The opposite
    // direction deliberately keeps ALL files — a leftover DXF in a family this record does
    // not declare is still worth showing the surveyor.
    const lodgeable = found.filter((file) => classifyPlanFile(file, family)?.role === 'sheet');
    if (declared && lodgeable.length === 0) result.expectedMissing.push(family);
    if (!declared && found.length > 0) result.unexpectedPresent.push({ family, files: found });
  }
  return result;
}

/**
 * General plans whose sheet count could not be read, so the letter's omission of a sheet
 * total can be explained to the surveyor rather than silently noticed.
 *
 * Must describe exactly the set the letter counts: folder alone is not enough, because
 * classifyPlanFile treats ANY non-summary .pdf sitting in output/general-plans as a plan
 * "sheet". An unreadable file that is not actually a general plan (a stray note, say) would
 * otherwise raise a false "sheet count could not be determined" warning even though the
 * letter's own General Plan row — gated by DOCUMENT_RULES's keyword too — never counted it.
 * Reusing that same keyword, rather than a second copy of the regex, keeps the two in lockstep.
 */
export function countUnknownSheetPlans(files: ManifestFile[]): number {
  const keyword = DOCUMENT_RULES['General Plan'].keyword;
  return (files || []).filter((file) => {
    if (!directlyIn(file, 'general-plans')) return false;
    if (!keyword.test(file.name)) return false;
    const classified = classifyPlanFile(file, 'general');
    return classified?.role === 'sheet' && classified.sheets === null;
  }).length;
}

/**
 * Assemble the pre-generation warnings for the lodgement letter.
 *
 * Lives here rather than in the two record-generating views so both show identical
 * wording from one tested source. Views join the result with a blank line and pass it
 * to a single confirm dialog.
 */
export function buildLodgementWarnings(
  missing: string[],
  verification: CompositionVerification,
  unknownSheetPlans: number = 0
): string[] {
  const warnings: string[] = [];

  if (missing.length) {
    warnings.push(
      `${missing.length} document(s) on the checklist will not be in the record:\n` +
      missing.map((m) => `  • ${m}`).join('\n')
    );
  }

  for (const family of verification.expectedMissing) {
    const what = family === 'diagram' ? 'Diagrams' : 'General Plans';
    warnings.push(`This record is configured to enclose ${what}, but none have been generated.`);
  }

  for (const extra of verification.unexpectedPresent) {
    const what = extra.family === 'diagram' ? 'diagram' : 'general plan';
    const listed = extra.files
      .map((file) => {
        // mtime cannot decide staleness -- showing the date lets the surveyor decide.
        const when = file.mtimeMs
          ? formatDateDDMMYYYY(new Date(file.mtimeMs))
          : 'date unknown';
        return `  • ${file.name} (${when})`;
      })
      .join('\n');
    warnings.push(
      `The output folder holds ${extra.files.length} ${what} file(s) that this record ` +
      `is not configured to enclose — they will NOT be listed on the letter:\n${listed}`
    );
  }

  if (unknownSheetPlans > 0) {
    const what = unknownSheetPlans === 1 ? 'general plan' : 'general plans';
    warnings.push(
      `Sheet count could not be determined for ${unknownSheetPlans} ${what} — ` +
      `the letter omits the sheet total.`
    );
  }

  return warnings;
}
