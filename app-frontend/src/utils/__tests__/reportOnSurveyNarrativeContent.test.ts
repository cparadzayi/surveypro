import { describe, it, expect } from 'vitest';
import { generateNarrativeReportOnSurveyPDF, reportAssistant, reportSurveyOfLine } from '../reportOnSurveyNarrativeGenerator';
import type { ReportOnSurveyData } from '@/types/cadastral';

const reportData = {
  srNumber: 'SR 1/2026',
  purpose: { type: 'private-land', reference: 'Permit 42' },
  surveyBasis: {
    trigStations: true,
    trigStationNames: [
      '176/P (Kenyani)', '170/P (Mnyami)', '50/T (Thornhill)', '49/T (Christmas Gift)',
    ],
    townSurveyMarks: false, officialControlPoints: false,
    previousSurvey: false, localSystem: false,
  },
  beacons: [],
  curvilinearBoundaries: { applicable: false },
  unusualOccurrences: 'Survey was straightforward.',
} as any as ReportOnSurveyData;

/**
 * The narrative generator builds jsPDF without compression (see
 * reportOnSurveyNarrativeGenerator.ts), so drawn text is present as `(...) Tj`
 * operators in the output bytes. Decoding as latin1 (a 1:1 byte<->codepoint
 * mapping) lets us search for distinctive tokens directly. Words are only ever
 * split on spaces by `splitTextToSize`, so a space-free token survives intact.
 */
async function rawPdfText(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return Buffer.from(bytes).toString('latin1');
}

describe('report on survey narrative content', () => {
  it('names the land in capitals and closes with ", <DISTRICT> DISTRICT", with no "being a portion" clause (SR 236)', () => {
    expect(reportSurveyOfLine({
      standNames: ['1343', '1344', '1345', '1694'], township: 'Sebanga Park Township', parentProperty: 'Sebanga Park of Sebanga Poort',
      wholePortion: 'a portion', surveyOf: '', district: 'SELUKWE',
    })).toBe('STANDS 1343-1345, 1694 SEBANGA PARK TOWNSHIP OF SEBANGA PARK OF SEBANGA POORT, SELUKWE DISTRICT');
  });

  // The field book cover names the Land Surveyor and "Assisted by"; the report names the same people.
  const withAssistant = (assistant: string) => generateNarrativeReportOnSurveyPDF(reportData, {
    surveyorName: 'Charles Paradzayi', licenseNumber: '293', firm: 'C Paradzayi Land Surveyors', address: 'Gweru',
    surveyDate: '2026-09-30', surveyOf: 'STAND 973 SHURUGWI TOWNSHIP', district: 'Selukwe', assistant,
  });
  it('names the field book cover\'s assistant under the Land Surveyor', async () => {
    const raw = await rawPdfText((await withAssistant('R.T. Mapamula')).pdf);
    expect(raw).toContain('(Assisted by) Tj');
    expect(raw).toContain('R.T. Mapamula');
    expect(raw.indexOf('(Assisted by) Tj')).toBeGreaterThan(raw.indexOf('(Land Surveyor) Tj'));
    expect(raw.indexOf('(Assisted by) Tj')).toBeLessThan(raw.indexOf('(Date of Survey) Tj'));
  });
  it('prints the surveyor\'s own Placed beacons statement in place of the composed one, and the composed one when blank', async () => {
    const print = async (placedBeaconsStatement?: string) => rawPdfText((await generateNarrativeReportOnSurveyPDF(
      { ...reportData, placedBeaconsStatement }, {
        surveyorName: 'Charles Paradzayi', licenseNumber: '293', firm: '', address: '',
        surveyDate: '2026-11-21', surveyOf: 'LOT B', district: 'Gwelo',
      })).pdf);
    const own = await print('Beacon H26 is still to be placed.');
    expect(own).toContain('H26');
    expect(own).not.toContain('approved');
    for (const blank of [undefined, '   ']) expect(await print(blank)).toContain('approved');
  });
  it('prints no Assisted by line when no assistant was recorded', async () => {
    for (const none of ['', 'N/A', 'None']) {
      expect(await rawPdfText((await withAssistant(none)).pdf)).not.toContain('(Assisted by) Tj');
    }
    expect(reportAssistant(' R.T. Mapamula ')).toBe('R.T. Mapamula');
    expect(reportAssistant('n/a')).toBe('');
  });

  it('composes the "Survey of" line from stands + township + parent', async () => {
    const { pdf } = await generateNarrativeReportOnSurveyPDF(reportData, {
      surveyorName: 'C. Paradzayi',
      licenseNumber: 'PLS 1',
      firm: 'SurveyPro',
      address: 'Gweru',
      surveyDate: '2026-07-01',
      surveyOf: 'STANDS 403-405 BRACKENHURST TOWNSHIP OF STAND 87 BRACKENHURST TOWNSHIP',
      district: 'Gwelo',
      assistant: 'N/A',
      township: 'Brackenhurst Township',
      parentProperty: 'Stand 87 Brackenhurst Township',
      standNames: ['403', '404', '405'],
    });

    const raw = await rawPdfText(pdf);
    expect(raw).toContain('403-405');
    // The template: the land in capitals after the stand numbers, the district closing the line.
    expect(raw).toContain('BRACKENHURST');
    expect(raw).toContain('GWELO DISTRICT');
  });

  it('labels the district and prints the survey date as month and year', async () => {
    const { pdf } = await generateNarrativeReportOnSurveyPDF(reportData, {
      surveyorName: 'C. Paradzayi',
      licenseNumber: 'PLS 1',
      firm: 'SurveyPro',
      address: 'Gweru',
      surveyDate: '2026-07-30',
      surveyOf: 'Stand 403-405 Brackenhurst Township of Stand 87 Brackenhurst Township',
      district: 'Gwelo',
      assistant: 'N/A',
      township: 'Brackenhurst Township',
      parentProperty: 'Stand 87 Brackenhurst Township',
      standNames: ['403', '404', '405'],
    });

    const raw = await rawPdfText(pdf);
    // Issue 2: the district reads "District : Gwelo", not a bare "Gwelo".
    expect(raw).toContain('DISTRICT');
    expect(raw).toContain('GWELO');
    // Issue 3: "July 2026" (the month-and-year, as the field book cover states
    // it) replaces the ISO day "2026-07-30".
    expect(raw).toContain('July 2026');
    expect(raw).not.toContain('2026-07-30');
  });

  it('falls back to the authored surveyOf when no structured parts are given', async () => {
    const { pdf } = await generateNarrativeReportOnSurveyPDF(reportData, {
      surveyorName: 'C. Paradzayi',
      licenseNumber: 'PLS 1',
      firm: 'SurveyPro',
      address: 'Gweru',
      surveyDate: '2026-07-01',
      surveyOf: 'Stands 1 - 2 Test Township',
      district: 'Gwelo',
      assistant: 'N/A',
    });

    const raw = await rawPdfText(pdf);
    expect(raw).toContain('STANDS 1 - 2 TEST TOWNSHIP');
  });

  it('states the trig basis in the sample wording with the equipment clause appended', async () => {
    const { pdf } = await generateNarrativeReportOnSurveyPDF(reportData, {
      surveyorName: 'C. Paradzayi',
      licenseNumber: 'PLS 1',
      firm: 'SurveyPro',
      address: 'Gweru',
      surveyDate: '2026-07-01',
      surveyOf: 'Stands 1 - 2 Test Township',
      district: 'Gwelo',
      assistant: 'N/A',
      instrumentDescription: 'Trimble R8 GNSS',
      instrumentBaseSerial: 'SN-4401',
      instrumentRoverSerial: 'SN-8812',
    });

    const raw = await rawPdfText(pdf);
    expect(raw).toContain('Trigonometrical beacons');
    expect(raw).toContain('176/P');
    // jsPDF escapes parentheses in content streams (\( \)), so match the alias
    // itself rather than the bracketed form. The long basis sentence wraps onto
    // several lines, so single space-free tokens only.
    expect(raw).toContain('Kenyani');
    expect(raw).toContain('Trimble');
    expect(raw).toContain('GNSS');
    expect(raw).toContain('SN-4401');
    expect(raw).toContain('SN-8812');
    expect(raw).not.toContain('Trig system through the use of Trigs');
  });

  it('omits the equipment clause when no instrument was captured', async () => {
    const { pdf } = await generateNarrativeReportOnSurveyPDF(reportData, {
      surveyorName: 'C. Paradzayi',
      licenseNumber: 'PLS 1',
      firm: 'SurveyPro',
      address: 'Gweru',
      surveyDate: '2026-07-01',
      surveyOf: 'Stands 1 - 2 Test Township',
      district: 'Gwelo',
      assistant: 'N/A',
    });

    const raw = await rawPdfText(pdf);
    expect(raw).toContain('Trigonometrical');
    expect(raw).not.toContain('equipment');
  });
});
// Examiners' note (Scenic 1, SR 236/2026): "Add Lo system to Report on Survey".
describe('the Survey based on line states the Lo system', () => {
  const base = {
    surveyorName: 'C. Paradzayi', licenseNumber: 'PLS 1', firm: 'SurveyPro', address: 'Gweru',
    surveyDate: '2026-09-30', surveyOf: 'STAND 1694', district: 'Selukwe', assistant: 'N/A',
  };
  it('prints "Lo 29°, through Trigonometrical beacons" for a Lo 29 survey', async () => {
    const { pdf } = await generateNarrativeReportOnSurveyPDF(reportData, { ...base, loZone: 29 });
    const raw = await rawPdfText(pdf);
    expect(raw).toMatch(/Lo 29\xb0, through Trigonometrical beacons/);
  });
  it('states nothing when the zone is unknown, and never for a local-system survey', async () => {
    const none = await rawPdfText((await generateNarrativeReportOnSurveyPDF(reportData, { ...base })).pdf);
    expect(none).not.toMatch(/Lo \d+\xb0/);
    const local = { ...reportData, surveyBasis: { trigStations: false, townSurveyMarks: false, officialControlPoints: false,
      previousSurvey: false, localSystem: true, localSystemDetails: { baseMeasurementComparison: 'Base compared with tape', trueNorthMethod: 'Sun observation' } } } as any;
    const raw = await rawPdfText((await generateNarrativeReportOnSurveyPDF(local, { ...base, loZone: 29 })).pdf);
    expect(raw).not.toMatch(/Lo 29\xb0/);
  });
});
