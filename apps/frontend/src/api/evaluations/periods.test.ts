import { afterEach, describe, expect, it, vi } from 'vitest'

import type { AxiosResponse } from 'axios'

import { apiClient } from '@/api/client'
import {
  getEvaluationPeriodMeta,
  listEvaluationPeriods,
  type EvaluationPeriodMeta,
  type EvaluationPeriodSummary,
} from '@/api/evaluations/periods'

describe('evaluation periods client', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('reads the Phase 1 assignment meta fields from the backend contract', async () => {
    const meta: EvaluationPeriodMeta = {
      min_window_days: 3,
      max_window_days: 45,
      max_start_lead_days: 365,
      allowed_assessment_periods: ['midterm', 'final'],
      default_notification_enabled: true,
    }
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: meta,
    } as AxiosResponse<EvaluationPeriodMeta>)

    const result = await getEvaluationPeriodMeta()

    expect(result).toEqual(meta)
    expect(getSpy).toHaveBeenCalledWith('/api/v1/evaluations/periods/meta')
  })

  it('preserves the expanded Phase 1 assignment summary shape', async () => {
    const period: EvaluationPeriodSummary = {
      id: 11,
      school_year_id: 2,
      school_year_label: 'AY 2025 - 2026',
      term_id: 4,
      semester: '1st Semester',
      term_label: 'AY 2025 - 2026 · 1st Semester',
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
      template_assignments: [
        {
          role: 'student',
          template_id: 11,
          template_name: 'Student Faculty Evaluation',
          intended_evaluator: 'student',
          state: 'scheduled',
        },
        {
          role: 'department_head',
          template_id: 12,
          template_name: 'Department Head Evaluation',
          intended_evaluator: 'department_head',
          state: 'scheduled',
        },
      ],
      summary_snapshot: {
        school_year_label: 'AY 2025 - 2026',
        semester: '1st Semester',
        term_label: 'AY 2025 - 2026 · 1st Semester',
        modality_label: 'Face-to-Face',
        assessment_period: 'midterm',
        start_at: '2026-08-10T08:00:00+08:00',
        end_at: '2026-08-20T17:00:00+08:00',
        notification_enabled: true,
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
        assignments: [
          {
            role: 'student',
            template_id: 11,
            template_name: 'Student Faculty Evaluation',
            intended_evaluator: 'student',
            state: 'scheduled',
          },
          {
            role: 'department_head',
            template_id: 12,
            template_name: 'Department Head Evaluation',
            intended_evaluator: 'department_head',
            state: 'scheduled',
          },
        ],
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
