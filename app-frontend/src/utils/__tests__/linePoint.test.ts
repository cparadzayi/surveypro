/**
 * A point on line (LP) is observed but is not a final beacon (surveyor's rule, Dec 2026: Hertfordshire 6B): no red line
 * in the Calculations, not in the Co-ordinate List, not on the working plan. The other two halves of the rule are in
 * calculationsCombinedTable.test.ts and workingPlanSpec.test.ts.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { isLinePoint, observedStatus, parseBeaconStatus } from '../beaconStatus';
import { CoordinateListGenerator } from '../coordinate-list';

beforeEach(() => setActivePinia(createPinia()));

describe('a point on line', () => {
  it('is read from LP, alone or paired, and leaves every other status as it was', () => {
    expect(['LP', 'P/LP', 'lp/f'].every(isLinePoint)).toBe(true);
    expect(['P', 'F', 'FN', 'WS/P', 'C', '-', '', null, undefined].some(isLinePoint)).toBe(false);
    expect(parseBeaconStatus('P/LP')).toMatchObject({ kind: null, provenance: 'P', linePoint: true });
  });

  it('is printed in the field book as it was observed', () => {
    expect(observedStatus('P/LP')).toBe('P');
    expect(observedStatus('LP')).toBe('');
    expect(observedStatus('WS/P')).toBe('WS/P');
    expect(observedStatus(undefined)).toBe('');
  });

  it('is not in the Co-ordinate List', async () => {
    const at = (pointId: string, status: string) => ({
      pointId, y: -85112.43, x: 2143046.53, status, description: 'PEG', surveyDate: '', fieldBookPage: 'E2', calculationsPage: 103,
      adjustment: { isDuplicate: false, observationCount: 1, method: 'single' },
    });
    const { pdf } = await new CoordinateListGenerator().generateCoordinateListPDF(
      [at('H25', 'P'), at('6B', 'P/LP')] as any,
      { name: '', licenseNumber: '', firm: '', address: '', surveyDate: '', projectTitle: '', centralMeridian: 29 } as any,
    );
    const text = pdf.output();
    expect(text).toContain('(H25) Tj');
    expect(text).not.toContain('(6B) Tj');
  });
});
