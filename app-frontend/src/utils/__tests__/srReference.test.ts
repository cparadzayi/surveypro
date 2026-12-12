/** One abbreviation for a survey record number in every record document: "S.R." (Dec 2026). */
import { describe, it, expect } from 'vitest'
import { srReference } from '../srNumber'
import { srReference as fromNarrative } from '../beaconAcceptanceNarrative'

describe('srReference', () => {
  it('writes a survey record number as S.R., whatever prefix it was typed with', () => {
    for (const typed of ['237/2026', 'SR 237/2026', 'SR237/2026', 'S.R. 237/2026', 'S.R. No. 237/2026', 's.r. no 237/2026']) {
      expect(srReference(typed)).toBe('S.R. 237/2026')
    }
    expect(srReference('10367, 70/94')).toBe('S.R. 10367, S.R. 70/94')
  })
  it('leaves a reference that is not a survey record number as it is', () => {
    expect(srReference('This Survey')).toBe('This Survey')
    expect(srReference('GP 1234')).toBe('GP 1234')
  })
  it('is the same rule the found-beacons narrative uses', () => {
    expect(fromNarrative).toBe(srReference)
  })
})
