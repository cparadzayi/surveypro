/**
 * A survey observed on another survey's calibration of the same site reuses it (SR 237 on SR 236's), and the
 * calibration says where it came from wherever it prints.
 */
import { describe, it, expect } from 'vitest'
import jsPDF from 'jspdf'
import { shareCalibration, sharedCalibrationNote, type SiteCalibration } from '../siteCalibration'
import { renderCalibrationContent } from '../calibration-pdf'

const cal: SiteCalibration = {
  reportName: 'Scenic', projectIdentifier: 'SR236', horizontal: null, vertical: null, hasVertical: false,
  summary: { maxHorizontalResidual: 0.003, maxHorizontalResidualPointSerial: null, rmsHorizontal: 0.002, maxVerticalInclination: null },
  pairs: [{ pointId: '333/S', globalPointId: 'sebanga', usage: 'HorizontalOnly', globalLatitudeDegrees: -19.6, globalLongitudeDegrees: 29.9,
    globalHeight: 1553, controlNorthing: 2173320.04, controlEasting: -103842.75, controlElevation: 1547.3, calculatedNorthing: 2173320.04,
    calculatedEasting: -103842.75, calculatedElevation: 1547.3, horizontalResidual: 0.001, verticalResidual: null }],
}

describe('a calibration shared by two surveys of one site', () => {
  it('is copied with its source, leaving the original untouched', () => {
    const copy = shareCalibration(cal, { projectId: 3, projectName: 'scenic 1', srNumber: '236/2026' })
    expect(copy.sharedFrom).toEqual({ projectId: 3, projectName: 'scenic 1', srNumber: '236/2026' })
    expect(copy.pairs).toEqual(cal.pairs)
    expect(copy.pairs).not.toBe(cal.pairs)
    expect(cal.sharedFrom).toBeUndefined()
  })
  it('keeps the survey it was first observed for when carried on again', () => {
    const once = shareCalibration(cal, { projectId: 3, projectName: 'scenic 1', srNumber: '236/2026' })
    expect(shareCalibration(once, { projectId: 15, projectName: 'scenic 1 - SR237', srNumber: '237/2026' }).sharedFrom?.projectId).toBe(3)
  })
  it('says where it came from, and nothing for a calibration loaded from its own file', () => {
    expect(sharedCalibrationNote(shareCalibration(cal, { projectId: 3, projectName: 'scenic 1', srNumber: '236/2026' })))
      .toBe('Site calibration of S.R. 236/2026 (scenic 1), used for this survey on the same site.')
    expect(sharedCalibrationNote(cal)).toBe('')
  })
  it('prints the note at the head of the calibration (field book and report)', () => {
    const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
    renderCalibrationContent(pdf, shareCalibration(cal, { projectId: 3, projectName: 'scenic 1', srNumber: '236/2026' }), { left: 20, right: 190, maxY: 270, startY: 40 })
    const raw = pdf.output()
    expect(raw).toContain('236/2026')
    expect(raw).toContain('used for this survey on the same site')
  })
})
