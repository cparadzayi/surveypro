import { describe, test, expect } from '@jest/globals'
import { resolveStatementDesignation, statementDesignation } from '../designation.js'

describe('resolveStatementDesignation', () => {
  test('uses the subject designation when it is already a full name', () => {
    expect(resolveStatementDesignation('STAND 405 BRACKENHURST TOWNSHIP', '405', 'STANDS 403-405 BRACKENHURST TOWNSHIP'))
      .toBe('STAND 405 BRACKENHURST TOWNSHIP')
  })

  test('builds "STAND <n> <locality>" from the project designation for a bare stand', () => {
    expect(resolveStatementDesignation('405', '405', 'STANDS 403-405 BRACKENHURST TOWNSHIP'))
      .toBe('STAND 405 BRACKENHURST TOWNSHIP')
    expect(resolveStatementDesignation(null, '405', 'STANDS 403-405 BRACKENHURST TOWNSHIP'))
      .toBe('STAND 405 BRACKENHURST TOWNSHIP')
  })

  test('handles a singular project designation', () => {
    expect(resolveStatementDesignation('405', '405', 'STAND 405 BRACKENHURST TOWNSHIP'))
      .toBe('STAND 405 BRACKENHURST TOWNSHIP')
  })

  test('falls back to "STAND <n>" when the project designation has no stand prefix', () => {
    expect(resolveStatementDesignation('405', '405', 'Some Farm 12')).toBe('STAND 405')
  })

  test('takes the township from a "<Township> of <Parent>" project', () => {
    const project = 'Brackenhurst Township of Stand 87 Brackenhurst Township'
    expect(resolveStatementDesignation('403', '403', project)).toBe('STAND 403 Brackenhurst Township')
    // with the parent clause attached by the statement, as the diagram prints it
    expect(statementDesignation(resolveStatementDesignation('403', '403', project), 'Stand 87 Brackenhurst Township'))
      .toBe('STAND 403 Brackenhurst Township OF STAND 87 BRACKENHURST TOWNSHIP')
  })

  test('takes a bare township project as the locality too', () => {
    expect(resolveStatementDesignation('405', '405', 'Brackenhurst Township')).toBe('STAND 405 Brackenhurst Township')
  })

  test('a lot names the township it lies in, then the parent (Hertfordshire 525)', () => {
    const project = 'Hertfordshire of Fife Scott Block'
    expect(resolveStatementDesignation('LOT B', 'LOT B', project)).toBe('LOT B of Hertfordshire')
    expect(statementDesignation(resolveStatementDesignation('LOT B', 'LOT B', project), 'Fife Scott Block'))
      .toBe('LOT B of Hertfordshire OF FIFE SCOTT BLOCK')
    // a name that already says the township is left alone
    expect(resolveStatementDesignation('Lot B of Hertfordshire', 'LOT B', project)).toBe('Lot B of Hertfordshire')
  })

  test('a remainder names the township, then the parent (Hertfordshire 525)', () => {
    const project = 'Hertfordshire of Fife Scott Block'
    expect(statementDesignation(resolveStatementDesignation('REMAINDER', null, project, 'Fife Scott Block'), 'Fife Scott Block'))
      .toBe('REMAINDER of Hertfordshire OF FIFE SCOTT BLOCK')
  })

  test('a remainder of a parent that already names the township is the remainder of the parent (Brackenhurst)', () => {
    const project = 'Brackenhurst Township of Stand 87 Brackenhurst Township'
    const parent = 'Stand 87 Brackenhurst Township'
    expect(statementDesignation(resolveStatementDesignation('REMAINDER', null, project, parent), parent))
      .toBe('REMAINDER OF STAND 87 BRACKENHURST TOWNSHIP')
  })

  test('a lettered stand without its township gets it in the stand form', () => {
    expect(resolveStatementDesignation('STAND 405', '405', 'STANDS 403-405 BRACKENHURST TOWNSHIP'))
      .toBe('STAND 405 BRACKENHURST TOWNSHIP')
  })

  test('falls back to the project designation when there is no stand', () => {
    expect(resolveStatementDesignation(null, null, 'STANDS 403-405 BRACKENHURST TOWNSHIP'))
      .toBe('STANDS 403-405 BRACKENHURST TOWNSHIP')
  })
})

describe('statementDesignation', () => {
  test('appends the parent without duplicating a parent clause already in the designation', () => {
    expect(statementDesignation(
      'STAND 271 MAGLAS TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A',
      'Shabani Mine Surface Rights A',
    )).toBe('STAND 271 MAGLAS TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A')
  })

  test('appends the parent when the designation has no parent clause', () => {
    expect(statementDesignation('STAND 405 BRACKENHURST TOWNSHIP', 'Shabani Mine Surface Rights A'))
      .toBe('STAND 405 BRACKENHURST TOWNSHIP OF SHABANI MINE SURFACE RIGHTS A')
  })

  test('returns the designation untouched when there is no parent property', () => {
    expect(statementDesignation('STAND 405 BRACKENHURST TOWNSHIP', '')).toBe('STAND 405 BRACKENHURST TOWNSHIP')
    expect(statementDesignation('STAND 405 BRACKENHURST TOWNSHIP', undefined)).toBe('STAND 405 BRACKENHURST TOWNSHIP')
  })
})
