import { adoptedStatus } from '../../../../app-shared/adoptedStatus.js'

// An adopted beacon or station is found in the adopting survey, never placed (SR 237's SCENIC, P/WS in SR 236).
describe('adoptedStatus', () => {
  it('turns placed into found and keeps the kind', () => {
    expect(adoptedStatus('P/WS')).toBe('F/WS')
    expect(adoptedStatus('P')).toBe('F')
    expect(adoptedStatus('p/ws')).toBe('F/ws')
  })
  it('makes a status with no provenance found', () => {
    expect(adoptedStatus('WS')).toBe('F/WS')
    expect(adoptedStatus('')).toBe('F')
    expect(adoptedStatus(null)).toBe('F')
  })
  it('leaves a found status alone', () => {
    expect(adoptedStatus('F')).toBe('F')
    expect(adoptedStatus('F/WS')).toBe('F/WS')
  })
})
