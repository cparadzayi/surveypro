import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { clearPaper } from '../signaturePrepare';

describe('clearPaper', () => {
  it('makes paper transparent and keeps the ink', () => {
    const d = [255, 255, 255, 255, 20, 20, 80, 255, 230, 231, 240, 255, 200, 200, 200, 255];
    expect(clearPaper(d)).toBe(2);
    expect([d[3], d[7], d[11], d[15]]).toEqual([0, 255, 0, 255]);
  });
});

/** The signature signs receipts only: no plan, diagram or certificate code may reach for it. */
describe('signature scope (frontend)', () => {
  const SRC = path.resolve(__dirname, '../..');
  const ALLOWED = new Set(['services/signature.ts', 'utils/signaturePrepare.ts', 'views/modules/settings/PaymentsView.vue']);
  const walk = (dir: string, out: string[] = []): string[] => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== '__tests__') walk(p, out); } else if (/\.(ts|vue|js)$/.test(e.name)) out.push(p);
    }
    return out;
  };
  it('is used only by the receipts screen', () => {
    const offenders = walk(SRC)
      .map((f) => path.relative(SRC, f).split(path.sep).join('/'))
      .filter((rel) => !ALLOWED.has(rel) && /surveyors\/me\/signature|services\/signature|signaturePrepare/.test(fs.readFileSync(path.join(SRC, rel), 'utf8')));
    expect(offenders).toEqual([]);
  });
});
