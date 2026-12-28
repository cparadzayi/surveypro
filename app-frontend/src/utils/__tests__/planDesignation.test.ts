import { describe, it, expect } from 'vitest';
import {
  formatStandRanges, extractTownship, buildPlanDesignation,
  normalizeDesignation, designationPhrase, surveyOfTitle, townshipPhrase, fullDesignationPhrase,
  composeSurveySource, composeDesignation, composeReportSurveyOf,
} from '../planDesignation';

describe('formatStandRanges', () => {
  it('compresses consecutive runs and keeps gaps as separate ranges', () => {
    const stands = ['207','208','209','340','341'];
    expect(formatStandRanges(stands)).toBe('207 - 209, 340 - 341');
  });
  it('renders a single stand without a dash', () => {
    expect(formatStandRanges(['12'])).toBe('12');
  });
  it('sorts numerics ascending and appends non-numeric names', () => {
    expect(formatStandRanges(['3','1','2','ALPHA'])).toBe('1 - 3, ALPHA');
  });
  it('returns empty string for no input', () => {
    expect(formatStandRanges([])).toBe('');
  });
});

describe('extractTownship', () => {
  it('strips a leading Stands N-M prefix', () => {
    expect(extractTownship('Stands 207-270 Maglas Township')).toBe('Maglas Township');
  });
  it('strips a trailing " of ..." clause', () => {
    expect(extractTownship('Stands 1-3 Maglas Township of Lot 3 of Subdivision B')).toBe('Maglas Township');
  });
  it('returns empty string for empty input', () => {
    expect(extractTownship('')).toBe('');
  });
});

describe('townshipPhrase', () => {
  it('strips only the stand ranges, keeping the full township phrase', () => {
    expect(townshipPhrase('STANDS 271-339, 346-349 MAGLAS TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A'))
      .toBe('MAGLAS TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A');
  });
  it('handles a single stand', () => {
    expect(townshipPhrase('Stands 1620 Maglas Township')).toBe('Maglas Township');
  });
  it('returns the input unchanged when there is no stands prefix', () => {
    expect(townshipPhrase('MAGLAS TOWNSHIP OF SHABANI MINE')).toBe('MAGLAS TOWNSHIP OF SHABANI MINE');
  });
  it('returns empty string for empty input', () => {
    expect(townshipPhrase('')).toBe('');
  });
});

describe('buildPlanDesignation', () => {
  it('builds the full uppercased plan wording', () => {
    const stands = ['207','208','209','270','340','341','342','343','344','345'];
    // note: 210..269 omitted for brevity; ranges reflect the given list
    expect(buildPlanDesignation(['207','208','209'], 'Stands 207-209 Maglas Township'))
      .toBe('STANDS 207 - 209 MAGLAS TOWNSHIP');
  });
  it('omits township when it cannot be extracted', () => {
    expect(buildPlanDesignation(['5','6'], '')).toBe('STANDS 5 - 6');
  });
  it('keeps the parent-property clause so the letter states the full designation', () => {
    expect(buildPlanDesignation(
      ['271','272','288','289','290'],
      'Stands 271-290 Maglas Township of Shabani Mine Surface Rights A',
    )).toBe('STANDS 271 - 272, 288 - 290 MAGLAS TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A');
  });
  it('returns empty string when there is nothing to describe', () => {
    expect(buildPlanDesignation([], '')).toBe('');
  });
});

describe('normalizeDesignation', () => {
  it('trims and collapses stray whitespace', () => {
    expect(normalizeDesignation('  Stands   207 - 270  Maglas  Township  '))
      .toBe('Stands 207 - 270 Maglas Township');
  });
  it('returns empty string for empty input', () => {
    expect(normalizeDesignation('')).toBe('');
    expect(normalizeDesignation('   ')).toBe('');
  });
});

describe('designationPhrase', () => {
  it('rebuilds from the stand ranges when the sheet stands are known, in caps', () => {
    expect(designationPhrase('Stands 207-270 Maglas Township', ['207','208','209']))
      .toBe('STANDS 207 - 209 MAGLAS TOWNSHIP');
  });
  it('drops a trailing " of ..." clause when rebuilding', () => {
    expect(designationPhrase('Stands 207-270 Maglas Township of Lot 3 of Subdivision B', ['207','208','209']))
      .toBe('STANDS 207 - 209 MAGLAS TOWNSHIP');
  });
  it('omits township when it cannot be extracted', () => {
    expect(designationPhrase('', ['5','6'])).toBe('STANDS 5 - 6');
  });
  it('uses the authored surveyOf when no stands are given', () => {
    expect(designationPhrase('Stands 207 - 270 Maglas Township of Lot 3', [])).toBe('STANDS 207 - 270 MAGLAS TOWNSHIP OF LOT 3');
    expect(designationPhrase('Stands 207-270 Maglas Township')).toBe('STANDS 207-270 MAGLAS TOWNSHIP');
  });
  it('returns empty string for empty input', () => {
    expect(designationPhrase('', [])).toBe('');
  });
});

describe('fullDesignationPhrase', () => {
  it('rebuilds from the stand ranges keeping the " of ..." clause, in caps', () => {
    expect(fullDesignationPhrase('Stands 207-270 Maglas Township of Shabani Mine Surface Rights A', ['207','208','209']))
      .toBe('STANDS 207 - 209 MAGLAS TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A');
  });
  it('states the full designation the way the cover letter does', () => {
    expect(fullDesignationPhrase('STANDS 271-339, 346-349 MAGLAS TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A', ['271','272','288','289','290']))
      .toBe('STANDS 271 - 272, 288 - 290 MAGLAS TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A');
  });
  it('omits township when it cannot be extracted', () => {
    expect(fullDesignationPhrase('', ['5','6'])).toBe('STANDS 5 - 6');
  });
  it('uses the authored surveyOf when no stands are given', () => {
    expect(fullDesignationPhrase('Stands 207 - 270 Maglas Township of Lot 3', [])).toBe('STANDS 207 - 270 MAGLAS TOWNSHIP OF LOT 3');
  });
  it('returns empty string for empty input', () => {
    expect(fullDesignationPhrase('', [])).toBe('');
  });
});

describe('surveyOfTitle', () => {
  it('builds the certificate title in caps form', () => {
    expect(surveyOfTitle('Stands 207-270 Maglas Township', ['207','208','209']))
      .toBe('SURVEY OF STANDS 207 - 209 MAGLAS TOWNSHIP');
  });
  it('keeps the full township name including the " of ..." clause', () => {
    expect(surveyOfTitle('STANDS 271-339, 346-349 MAGLAS TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A', ['271','272','273']))
      .toBe('SURVEY OF STANDS 271 - 273 MAGLAS TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A');
  });
  it('falls back to the township when there is no surveyOf', () => {
    expect(surveyOfTitle('', ['1620'])).toBe('SURVEY OF STAND 1620');
  });
  it('returns empty string when there is nothing to describe', () => {
    expect(surveyOfTitle('', [])).toBe('');
  });
});

describe('composeSurveySource', () => {
  it('composes "Township of Parent" from the structured fields', () => {
    expect(composeSurveySource('Brackenhurst Township', 'Stand 87 Brackenhurst Township'))
      .toBe('Brackenhurst Township of Stand 87 Brackenhurst Township');
  });
  it('yields just the township when there is no parent (whole-township survey)', () => {
    expect(composeSurveySource('Brackenhurst Township', '')).toBe('Brackenhurst Township');
    expect(composeSurveySource('Brackenhurst Township')).toBe('Brackenhurst Township');
  });
  it('collapses stray whitespace from both fields', () => {
    expect(composeSurveySource('  Brackenhurst   Township ', '  Stand  87  Brackenhurst  Township '))
      .toBe('Brackenhurst Township of Stand 87 Brackenhurst Township');
  });
  it('names land outside a township by its parent alone', () => {
    // A farm subdivision has no township: requiring one made the surveyor repeat the farm's name, and every
    // document printed "Testvale of Lot 7 of Testvale".
    expect(composeSurveySource('', 'Lot 7 of Testvale')).toBe('Lot 7 of Testvale');
    expect(composeDesignation(['Lot 1', 'Lot 2'], '', 'Lot 7 of Testvale')).toBe('LOTS 1-2 OF LOT 7 OF TESTVALE');
  });

  it('returns empty string when neither a township nor a parent is provided', () => {
    expect(composeSurveySource('', '')).toBe('');
  });
});

describe('composeDesignation', () => {
  it('builds the full designation with the parent clause', () => {
    expect(composeDesignation(['403','404','405'], 'Brackenhurst Township', 'Stand 87 Brackenhurst Township'))
      .toBe('STANDS 403 - 405 BRACKENHURST TOWNSHIP OF STAND 87 BRACKENHURST TOWNSHIP');
  });
  it('omits the parent clause for whole-township surveys', () => {
    expect(composeDesignation(['403','404'], 'Maglas Township', ''))
      .toBe('STANDS 403 - 404 MAGLAS TOWNSHIP');
  });
  it('returns empty string when nothing is provided', () => {
    expect(composeDesignation([], '', '')).toBe('');
  });
});

describe('composeReportSurveyOf', () => {
  it('composes the practitioner-report survey-of line from stands + township + parent', () => {
    expect(composeReportSurveyOf({
      standNames: ['403', '404', '405'],
      township: 'Brackenhurst Township',
      parentProperty: 'Stand 87 Brackenhurst Township',
    })).toBe('Stand 403-405 Brackenhurst Township of Stand 87 Brackenhurst Township');
  });
  it('says "Stands" only for several disjoint ranges', () => {
    expect(composeReportSurveyOf({
      standNames: ['403', '404', '405', '408'],
      township: 'Maglas Township',
      parentProperty: 'Shabani Mine Surface Rights A',
    })).toBe('Stands 403-405, 408 Maglas Township of Shabani Mine Surface Rights A');
  });
  it('omits the parent clause for a whole-township survey', () => {
    expect(composeReportSurveyOf({ standNames: ['12'], township: 'Maglas Township' }))
      .toBe('Stand 12 Maglas Township');
  });
  it('appends "being the remainder" (never "being the whole")', () => {
    expect(composeReportSurveyOf({
      standNames: ['403', '404', '405'],
      township: 'Brackenhurst Township',
      parentProperty: 'Stand 87 Brackenhurst Township',
      wholePortion: 'the remainder',
    })).toBe('Stand 403-405 Brackenhurst Township of Stand 87 Brackenhurst Township, being the remainder');
    expect(composeReportSurveyOf({
      standNames: ['403'],
      township: 'Brackenhurst Township',
      wholePortion: 'the whole',
    })).toBe('Stand 403 Brackenhurst Township');
  });
  it('states stands alone when no township is known', () => {
    expect(composeReportSurveyOf({ standNames: ['5', '6', '7'] })).toBe('Stand 5-7');
  });
  it('falls back to the authored designation when nothing structured is given', () => {
    expect(composeReportSurveyOf({ fallbackSurveyOf: 'Stands 1 - 2 Test Township' }))
      .toBe('Stands 1 - 2 Test Township');
    expect(composeReportSurveyOf({ fallbackSurveyOf: '  Stands 1 - 2 Test Township  ' }))
      .toBe('Stands 1 - 2 Test Township');
  });
  it('deduplicates stand names fed in twice', () => {
    expect(composeReportSurveyOf({
      standNames: ['403', '404', '405', '404'],
      township: 'Brackenhurst Township',
    })).toBe('Stand 403-405 Brackenhurst Township');
  });
});

describe('standWord', () => {
  it('is singular for one stand and plural for a range or a list (SR 237: STAND 973)', () => {
    expect(designationPhrase('Shurugwi Township', ['973'])).toBe('STAND 973 SHURUGWI TOWNSHIP')
    expect(designationPhrase('Shurugwi Township', ['973', '974'])).toBe('STANDS 973 - 974 SHURUGWI TOWNSHIP')
    expect(designationPhrase('Shurugwi Township', ['973', '980'])).toBe('STANDS 973, 980 SHURUGWI TOWNSHIP')
  })
})
