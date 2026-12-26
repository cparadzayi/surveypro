import { describe, it, expect } from 'vitest';
import { surveyMonthsText, surveyDateForPrint, undatedPointDate, formatSurveyMonthYear } from '../surveyDate';

describe('a survey whose field work ran over several months', () => {
  it('names the months', () => {
    expect(surveyMonthsText('2026-11-21', '2026-12-13')).toBe('November and December 2026');
    expect(surveyMonthsText('2026-10-01', '2026-12-13')).toBe('October to December 2026');
    expect(surveyMonthsText('2026-12-20', '2027-01-05')).toBe('December 2026 and January 2027');
    // A reopened project holds the start as words.
    expect(surveyMonthsText('November 2026', '2026-12-13')).toBe('November and December 2026');
  });
  it('is empty without a later month, so every other survey prints as before', () => {
    expect(surveyMonthsText('2026-11-21', '')).toBe('');
    expect(surveyMonthsText('2026-11-21', '2026-11-30')).toBe('');
    expect(surveyMonthsText('2026-11-21', '2026-10-30')).toBe('');
    expect(surveyDateForPrint({ surveyDate: '2026-11-21' })).toBe('2026-11-21');
  });
  it('is carried through the month-and-year wording of the field book and the report', () => {
    expect(formatSurveyMonthYear(surveyDateForPrint({ surveyDate: '2026-11-21', surveyDateEnd: '2026-12-13' })))
      .toBe('November and December 2026');
  });
});

describe('a point with no recorded date', () => {
  it('prints blank beside dated points, and the survey date only when none is dated', () => {
    expect(undatedPointDate([{ surveyDate: '07/12/2026' }, { surveyDate: '' }], '2026-11-21')).toBe('');
    expect(undatedPointDate([{ surveyDate: '' }, {}], '2026-11-21')).toBe('2026-11-21');
  });
});
