import type { MetricConversion } from '../../metricConversion'

/** The two old surveys of Lot 4 of the Umsungwe Block, in Cape feet, as their plans print them. SW is FY and SE is AX. */
export const umsungwe = (): MetricConversion => ({ lists: [
  { source: 'General Plan of Subdivisions E to L', unit: 'foot', points: [
    ['A1', 52277.34, 47692.25], ['A4', 51509.67, 48162.01], ['A5', 51253.78, 48318.6], ['A9', 51665.59, 47268.96], ['A10', 51921.48, 47112.37],
    ['A11', 51890.1, 47061.23], ['AX', 51609.63, 48898.48], ['FY', 52633.19, 48272.13],
  ].map(([name, y, x]) => ({ name: name as string, y: +y, x: +x })) },
  { source: '3411', unit: 'foot', points: [['SW', 0, 0], ['SE', 1018.21, -635.36], ['PG6', 763.7, -476.54], ['PG7', 509.19, -317.72]]
    .map(([name, y, x]) => ({ name: name as string, y: +y, x: +x })), common: [{ here: 'SW', there: 'FY' }, { here: 'SE', there: 'AX' }] },
] })
export const BEACONS = ['A10', 'A11', 'A1', 'A5', 'A4', 'A9', 'PG7', 'PG6']
