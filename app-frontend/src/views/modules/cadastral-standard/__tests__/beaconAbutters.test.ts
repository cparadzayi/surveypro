import { describe, it, expect } from 'vitest'
import { parseBeaconAbutters } from '../workingPlanSpec'

// Examiners (Scenic 1, SR 236/2026): name the properties south of DB, round SLE and round OF2 on the working plan.
describe('parseBeaconAbutters', () => {
  it('reads one beacon per line, names split on ";", an optional compass point first', () => {
    expect(parseBeaconAbutters('DB: S Sebanga Park Township\r\nSLE: 1345; 973; se Road; E Shurugwi Township\n\nnot a line\nOF2:  ')).toEqual({
      DB: [{ label: 'Sebanga Park Township', toward: 'S' }],
      SLE: [{ label: '1345' }, { label: '973' }, { label: 'Road', toward: 'SE' }, { label: 'Shurugwi Township', toward: 'E' }],
    })
  })
  it('a name that merely starts with a compass letter is not a direction', () => {
    expect(parseBeaconAbutters('OF2: Stands 79-102 (SR 70/94); North Road')).toEqual({
      OF2: [{ label: 'Stands 79-102 (SR 70/94)' }, { label: 'North Road' }],
    })
  })
  it('a beacon named twice gathers both lines; nothing typed gives nothing', () => {
    expect(parseBeaconAbutters('DB: A\nDB: W B')).toEqual({ DB: [{ label: 'A' }, { label: 'B', toward: 'W' }] })
    expect(parseBeaconAbutters('')).toEqual({})
    expect(parseBeaconAbutters(undefined)).toEqual({})
  })
})
