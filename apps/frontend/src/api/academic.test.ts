import { afterEach, describe, expect, it, vi } from 'vitest'

import type { AxiosResponse } from 'axios'

import { apiClient } from '@/api/client'
import {
  createSchoolYear,
  getSchoolYearTermsEditState,
  listSchoolYears,
  updateSchoolYear,
  updateSchoolYearTerms,
  validateSchoolYearCreate,
  type SchoolYearCreateValidation,
  type SchoolYearRecord,
  type SchoolYearTermsEditState,
} from '@/api/academic'

describe('academic client', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('sends school-year manager list filters with academic pagination aliases', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: {
        data: [],
        pagination: {
          page: 2,
          pageSize: 10,
          totalItems: 0,
          totalPages: 0,
        },
      },
    } as AxiosResponse)

    await listSchoolYears({
      status: 'inactive',
      q: '2027',
      page: 2,
      pageSize: 10,
    })

    expect(getSpy).toHaveBeenCalledWith('/api/v1/academic/school-years', {
      params: {
        status: 'inactive',
        q: '2027',
        page: '2',
        pageSize: '10',
      },
    })
  })

  it('treats all school years as the default manager filter', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: {
        data: [],
        pagination: {
          page: 1,
          pageSize: 5,
          totalItems: 0,
          totalPages: 0,
        },
      },
    } as AxiosResponse)

    await listSchoolYears({ page: 1, pageSize: 5 })

    expect(getSpy).toHaveBeenCalledWith('/api/v1/academic/school-years', {
      params: {
        page: '1',
        pageSize: '5',
      },
    })
  })

  it('creates a school year from year_start and selected terms', async () => {
    const record: SchoolYearRecord = {
      id: 9,
      year_start: 2027,
      year_end: 2028,
      label: 'AY 2027 - 2028',
      is_active: true,
      can_retire: true,
      retire_lock_message: null,
      version: 1,
      owned_by_tenant: true,
      source: 'tenant',
      terms: [],
    }
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({
      data: record,
    } as AxiosResponse<SchoolYearRecord>)

    const result = await createSchoolYear({
      year_start: 2027,
      terms: ['1st Semester', '2nd Semester', 'Summer'],
    })

    expect(result).toEqual(record)
    expect(postSpy).toHaveBeenCalledWith('/api/v1/academic/school-years', {
      year_start: 2027,
      terms: ['1st Semester', '2nd Semester', 'Summer'],
    })
  })

  it('checks whether a school year can be created before submit', async () => {
    const validation: SchoolYearCreateValidation = {
      year_start: 2025,
      year_end: 2026,
      can_create: false,
      message: 'This school year already exists for your university.',
    }
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: validation,
    } as AxiosResponse<SchoolYearCreateValidation>)

    const result = await validateSchoolYearCreate(2025)

    expect(result).toEqual(validation)
    expect(getSpy).toHaveBeenCalledWith('/api/v1/academic/school-years/validate-create', {
      params: {
        yearStart: '2025',
      },
    })
  })

  it('loads the edit-state metadata for school-year terms', async () => {
    const editState: SchoolYearTermsEditState = {
      schoolYearId: 9,
      label: 'AY 2027 - 2028',
      version: 2,
      termOptions: [
        {
          semester: '1st Semester',
          label: '1st Semester',
          selected: true,
          locked: true,
          lockedReason: 'This term already has linked records and cannot be removed.',
        },
        {
          semester: '2nd Semester',
          label: '2nd Semester',
          selected: false,
          locked: false,
          lockedReason: null,
        },
      ],
    }
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: editState,
    } as AxiosResponse<SchoolYearTermsEditState>)

    const result = await getSchoolYearTermsEditState(9)

    expect(result).toEqual(editState)
    expect(getSpy).toHaveBeenCalledWith('/api/v1/academic/school-years/9/terms')
  })

  it('sends version-aware activate or retire payloads', async () => {
    const record: SchoolYearRecord = {
      id: 9,
      year_start: 2027,
      year_end: 2028,
      label: 'AY 2027 - 2028',
      is_active: false,
      can_retire: false,
      retire_lock_message: null,
      version: 2,
      owned_by_tenant: true,
      source: 'tenant',
      terms: [],
    }
    const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValue({
      data: record,
    } as AxiosResponse<SchoolYearRecord>)

    const result = await updateSchoolYear(9, { version: 1, is_active: false })

    expect(result).toEqual(record)
    expect(patchSpy).toHaveBeenCalledWith('/api/v1/academic/school-years/9', {
      version: 1,
      is_active: false,
    })
  })

  it('sends version-aware selected terms when editing a school year', async () => {
    const record: SchoolYearRecord = {
      id: 9,
      year_start: 2027,
      year_end: 2028,
      label: 'AY 2027 - 2028',
      is_active: true,
      can_retire: true,
      retire_lock_message: null,
      version: 3,
      owned_by_tenant: true,
      source: 'tenant',
      terms: [],
    }
    const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValue({
      data: record,
    } as AxiosResponse<SchoolYearRecord>)

    const result = await updateSchoolYearTerms(9, {
      version: 2,
      terms: ['1st Semester', '2nd Semester'],
    })

    expect(result).toEqual(record)
    expect(patchSpy).toHaveBeenCalledWith('/api/v1/academic/school-years/9/terms', {
      version: 2,
      terms: ['1st Semester', '2nd Semester'],
    })
  })
})
