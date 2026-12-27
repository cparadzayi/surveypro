import { describe, test, expect } from '@jest/globals'
import { generateWorkingPlan } from '../working-plan.js'
import { masunungureSpec } from './fixtures/masunungureSpec.js'

/** TEXT entities on the TITLE layer: [text, height]. */
function titleTexts(dxf) {
  const L = dxf.split('\n').map((l) => l.trim())
  const out = []
  for (let i = 0; i < L.length - 1; i++) {
    if (L[i] !== '0' || L[i + 1] !== 'TEXT') continue
    const d = {}
    for (let j = i + 2; j < L.length - 1 && L[j] !== '0'; j += 2) d[L[j]] ??= L[j + 1]
    if (d['8'] === 'TITLE') out.push([d['1'], +d['40']])
  }
  return out
}

// The lines naming the land are one statement, set at one size: a long line set smaller to fit between the border
// and the approval box takes the others down with it (Masunungure, Dec 2026).
describe('working plan title', () => {
  const title = ['WORKING PLAN OF', 'LOTS 1-4 OF SUBDIVISION C', 'OF PORTION OF LOT 4 OF PORTION OF THE UMSUNGWE BLOCK', 'GWELO DISTRICT']
  test('every line naming the land is the same size; the heading is larger', () => {
    const t = titleTexts(generateWorkingPlan({ ...masunungureSpec, title }).dxf)
    const byText = new Map(t)
    const land = title.slice(1).map((s) => byText.get(s))
    expect(land.every((h) => h > 0)).toBe(true)
    expect(new Set(land.map((h) => h.toFixed(4))).size).toBe(1)
    expect(byText.get('WORKING PLAN OF')).toBeGreaterThan(land[0])
  })
})
