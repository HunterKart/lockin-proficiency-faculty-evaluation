import { afterEach, describe, expect, it, vi } from 'vitest'

import type { AxiosResponse } from 'axios'

import { apiClient } from '@/api/client'
import {
  getEvaluationPeriodMeta,
  listEvaluationPeriods,
  validateEvaluationPeriod,
  type EvaluationPeriodMeta,
  type EvaluationPeriodSummary,
  type ValidateEvaluationPeriodPayload,
} from '@/api/evaluations/periods'

describe('evaluation periods client', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('reads the Phase 1 assignment meta fields from the backend contract', async () => {
    const meta: EvaluationPeriodMeta = {
      server_now: '2026-03-24T08:00:00+08:00',
      min_window_days: 3,
      max_window_days: 365,
      allowed_assessment_periods: ['midterm', 'final'],
      min_start_lead_hours: 2,
      default_start_time: '06:00',
      default_end_time: '23:59',
      min_end_offset_days: 3,
      default_notification_enabled: true,
      template_availability: {
        has_any_eligible_templates: true,
        has_shared_templates: true,
        has_separate_templates: true,
        shared_count: 1,
        student_count: 1,
        department_head_count: 1,
      },
    }
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: meta,
    } as AxiosResponse<EvaluationPeriodMeta>)

    const result = await getEvaluationPeriodMeta()

    expect(result).toEqual(meta)
    expect(getSpy).toHaveBeenCalledWith('/api/v1/evaluations/periods/meta')
  })

  it('calls the pre-review validation endpoint without a confirmation phrase', async () => {
    const payload: ValidateEvaluationPeriodPayload = {
      school_year_id: 2,
      term_id: 4,
      modality_id: 2,
      assessment_period: 'midterm',
      start_at: '2026-06-15T01:00:00.000Z',
      end_at: '2026-06-18T01:00:00.000Z',
      notification_enabled: true,
      template_setup: {
        mode: 'shared',
        shared_template_id: 8,
      },
    }
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({} as AxiosResponse)

    await validateEvaluationPeriod(payload)

    expect(postSpy).toHaveBeenCalledWith('/api/v1/evaluations/periods/validate', payload)
  })

  it('preserves the live Phase 1 assignment summary shape and list query params', async () => {
    const period: EvaluationPeriodSummary = {
      id: 11,
      school_year_id: 2,
      school_year_label: 'AY 2025 - 2026',
      term_id: 4,
      semester: '1st Semester',
      modality_id: 2,
      modality_label: 'Face-to-Face',
      assessment_period: 'midterm',
      state: 'scheduled',
      notification_enabled: true,
      version: 1,
      start_at: '2026-08-10T08:00:00+08:00',
      end_at: '2026-08-20T17:00:00+08:00',
      template_setup: {
        mode: 'separate',
        student_template: {
          template_id: 11,
          template_name: 'Student Faculty Evaluation',
          intended_evaluator: 'student',
          template_version_id: 1101,
          template_version_number: 1,
        },
        department_head_template: {
          template_id: 12,
          template_name: 'Department Head Evaluation',
          intended_evaluator: 'department_head',
          template_version_id: 1201,
          template_version_number: 1,
        },
      },
    }
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: {
        data: [period],
        pagination: {
          page: 2,
          page_size: 25,
          total_items: 1,
          total_pages: 1,
        },
      },
    } as AxiosResponse)

    const result = await listEvaluationPeriods({
      state: 'scheduled',
      role: 'student',
      school_year_id: 2,
      term_id: 4,
      q: 'midterm',
      page: 2,
      page_size: 25,
    })

    expect(result.data[0]).toEqual(period)
    expect(getSpy).toHaveBeenCalledWith('/api/v1/evaluations/periods', {
      params: {
        state: 'scheduled',
        role: 'student',
        school_year_id: '2',
        term_id: '4',
        q: 'midterm',
        page: '2',
        page_size: '25',
      },
    })
  })
})
