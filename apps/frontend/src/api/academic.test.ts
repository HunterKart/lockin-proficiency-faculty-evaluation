import { afterEach, describe, expect, it, vi } from 'vitest'

import type { AxiosResponse } from 'axios'

import { apiClient } from '@/api/client'
import {
  activateSchoolYear,
  listSchoolYears,
  retireSchoolYear,
  type SchoolYearRecord,
} from '@/api/academic'

describe('academic client', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('sends search and pagination through the school-year list contract', async () => {
    const record: SchoolYearRecord = {
      id: 101,
      year_start: 2027,
      year_end: 2028,
      label: 'AY 2027 - 2028',
      is_active: true,
      version: 1,
      owned_by_tenant: true,
      source: 'tenant',
      terms: [
        { id: 301, semester: '1st Semester', label: '1st Semester' },
        { id: 302, semester: '2nd Semester', label: '2nd Semester' },
      ],
    }
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: {
        data: [record],
        pagination: {
          page: 1,
          pageSize: 25,
          totalItems: 1,
          totalPages: 1,
        },
      },
    } as AxiosResponse)

    const result = await listSchoolYears({
      status: 'all',
      q: '2027',
      page: 1,
      pageSize: 25,
    })

    expect(result.data).toEqual([record])
    expect(getSpy).toHaveBeenCalledWith('/api/v1/academic/school-years', {
      params: {
        status: 'all',
        q: '2027',
        page: '1',
        pageSize: '25',
      },
    })
  })

  it('sends versioned payloads when activating a school year', async () => {
    const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValue({
      data: { id: 101, version: 2 },
    } as AxiosResponse)

    await activateSchoolYear({ id: 101, version: 1 })

    expect(patchSpy).toHaveBeenCalledWith('/api/v1/academic/school-years/101', {
      version: 1,
      is_active: true,
    })
  })

  it('sends versioned payloads when retiring a school year', async () => {
    const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValue({
      data: { id: 101, version: 2 },
    } as AxiosResponse)

    await retireSchoolYear({ id: 101, version: 1 })

    expect(patchSpy).toHaveBeenCalledWith('/api/v1/academic/school-years/101', {
      version: 1,
      is_active: false,
    })
  })
})
