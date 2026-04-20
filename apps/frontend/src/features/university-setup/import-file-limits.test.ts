import { describe, expect, it } from 'vitest'

import {
  getUniversitySetupImportHelperText,
  validateUniversitySetupImportFile,
} from '@/features/university-setup/import-file-limits'

describe('university setup import file limits', () => {
  it('accepts historical csv or xlsx files up to 50 MB', () => {
    expect(
      validateUniversitySetupImportFile('historical-evaluations', {
        name: 'history.xlsx',
        size: 50 * 1024 * 1024,
      }),
    ).toEqual({ ok: true })
    expect(
      validateUniversitySetupImportFile('historical-evaluations', {
        name: 'history.csv',
        size: 50 * 1024 * 1024,
      }),
    ).toEqual({ ok: true })
  })

  it('rejects historical files above 50 MB', () => {
    expect(
      validateUniversitySetupImportFile('historical-evaluations', {
        name: 'history.xlsx',
        size: 50 * 1024 * 1024 + 1,
      }),
    ).toEqual({
      ok: false,
      error: 'Upload a CSV or XLSX historical evaluation file up to 50 MB.',
    })
  })

  it('rejects standard imports above 25 MB', () => {
    expect(
      validateUniversitySetupImportFile('users', {
        name: 'users.csv',
        size: 25 * 1024 * 1024 + 1,
      }),
    ).toEqual({
      ok: false,
      error: 'Upload a CSV file up to 25 MB that matches the users import template.',
    })
  })

  it('exposes the updated helper copy for standard and historical imports', () => {
    expect(getUniversitySetupImportHelperText('historical-evaluations')).toBe(
      'CSV or XLSX files only (Max. 50MB)',
    )
    expect(getUniversitySetupImportHelperText('users')).toBe('CSV files only (Max. 25MB)')
  })
})
