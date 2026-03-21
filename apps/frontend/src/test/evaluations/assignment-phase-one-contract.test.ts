import { describe, expect, it } from 'vitest'

import { apiClient } from '@/api/client'
import { listEvaluationPeriods } from '@/api/evaluations/periods'

describe('Evaluation Assignment Phase 1 contracts', () => {
  it('uses the OpenAPI nested template summary shape for separate-mode read responses', async () => {
    const result = await listEvaluationPeriods()
    const separatePeriod = result.data.find((period) => period.template_setup.mode === 'separate')

    expect(separatePeriod).toBeDefined()
    expect(separatePeriod?.template_assignments.map((assignment) => assignment.role)).toEqual([
      'student',
      'department_head',
    ])
    expect(separatePeriod?.template_setup).toMatchObject({
      mode: 'separate',
      student_template: {
        template_id: 1,
        template_name: 'Student Faculty Evaluation',
        template_version_id: 1001,
        template_version_number: 1,
      },
      department_head_template: {
        template_id: 2,
        template_name: 'Department Head Evaluation',
        template_version_id: 1002,
        template_version_number: 1,
      },
    })
    expect(separatePeriod?.summary_snapshot?.template_setup).toMatchObject({
      mode: 'separate',
      student_template: {
        template_id: 1,
        template_name: 'Student Faculty Evaluation',
      },
      department_head_template: {
        template_id: 2,
        template_name: 'Department Head Evaluation',
      },
    })
    expect(separatePeriod?.template_setup).not.toHaveProperty('student_template.id')
    expect(separatePeriod?.template_setup).not.toHaveProperty('student_template.name')
    expect(separatePeriod?.summary_snapshot?.template_setup).not.toHaveProperty(
      'student_template.id',
    )
  })

  it('rejects legacy period create payloads that omit template_setup', async () => {
    await expect(
      apiClient.post('/api/v1/evaluations/periods', {
        school_year_id: 2,
        term_id: 4,
        modality_id: 2,
        assessment_period: 'midterm',
        start_at: '2026-08-10T08:00:00+08:00',
        end_at: '2026-08-20T17:00:00+08:00',
        notification_enabled: true,
        confirmation_phrase: 'SCHEDULE',
        template_assignments: [{ role: 'student', template_id: 1 }],
      }),
    ).rejects.toMatchObject({
      response: {
        status: 400,
        data: {
          error: {
            code: 'EVALUATION_ASSIGNMENT_INVALID_REQUEST',
          },
        },
      },
    })
  })

  it('uses the OpenAPI nested template summary shape for shared-mode create responses', async () => {
    const response = await apiClient.post('/api/v1/evaluations/periods', {
      school_year_id: 2,
      term_id: 4,
      modality_id: 2,
      assessment_period: 'final',
      start_at: '2026-08-22T08:00:00+08:00',
      end_at: '2026-08-30T17:00:00+08:00',
      notification_enabled: true,
      confirmation_phrase: 'SCHEDULE',
      template_setup: {
        mode: 'shared',
        shared_template_id: 1,
      },
    })

    expect(response.status).toBe(201)
    expect(response.data.template_setup).toMatchObject({
      mode: 'shared',
      shared_template: {
        template_id: 1,
        template_name: 'Student Faculty Evaluation',
        template_version_id: 1001,
        template_version_number: 1,
      },
    })
    expect(response.data.summary_snapshot.template_setup).toMatchObject({
      mode: 'shared',
      shared_template: {
        template_id: 1,
        template_name: 'Student Faculty Evaluation',
      },
    })
    expect(response.data.template_setup).not.toHaveProperty('shared_template.id')
    expect(response.data.template_setup).not.toHaveProperty('shared_template.name')
    expect(response.data.summary_snapshot.template_setup).not.toHaveProperty('shared_template.id')
  })

  it('rejects school-year updates without version in the test harness', async () => {
    const created = await apiClient.post('/api/v1/academic/school-years', {
      year_start: 2027,
    })

    await expect(
      apiClient.patch(`/api/v1/academic/school-years/${created.data.id}`, {
        is_active: false,
      }),
    ).rejects.toMatchObject({
      response: {
        status: 400,
        data: {
          error: {
            code: 'SCHOOL_YEAR_INVALID_PATCH',
          },
        },
      },
    })
  })
})
