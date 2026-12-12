import { describe, it, expect } from 'vitest'
import { srFileStem } from '../srNumber'

describe('srFileStem', () => {
  it('turns the S.R. number into one file-name part', () => {
    expect(srFileStem('236/2026', 'Report')).toBe('236-2026')
    expect(srFileStem('.... / 2026', 'Report')).toBe('....-2026')
    expect(srFileStem('', 'Report')).toBe('Report')
    expect(srFileStem(undefined, 'Project')).toBe('Project')
  })
})
