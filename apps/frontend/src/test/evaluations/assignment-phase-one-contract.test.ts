import { describe, expect, it } from 'vitest'

import { apiClient } from '@/api/client'
import { listEvaluationPeriods } from '@/api/evaluations/periods'

describe('Evaluation Assignment Phase 1 contracts', () => {
  it('uses the live template_setup summary shape for separate-mode read responses', async () => {
    const result = await listEvaluationPeriods()
    const separatePeriod = result.data.find((period) => period.template_setup.mode === 'separate')

    expect(separatePeriod).toBeDefined()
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
    expect(separatePeriod?.notification_enabled).toBe(true)
    expect(separatePeriod).not.toHaveProperty('template_assignments')
    expect(separatePeriod).not.toHaveProperty('summary_snapshot')
    expect(separatePeriod?.template_setup).not.toHaveProperty('student_template.id')
    expect(separatePeriod?.template_setup).not.toHaveProperty('student_template.name')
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
        status: 422,
        data: {
          detail: expect.any(Array),
        },
      },
    })
  })

  it('uses the live template_setup detail shape for shared-mode create responses', async () => {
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
    expect(response.data.notification_enabled).toBe(true)
    expect(response.data.created_at).toEqual(expect.any(String))
    expect(response.data.updated_at).toEqual(expect.any(String))
    expect(response.data.audit_events).toEqual(expect.any(Array))
    expect(response.data).not.toHaveProperty('template_assignments')
    expect(response.data).not.toHaveProperty('summary_snapshot')
    expect(response.data.template_setup).not.toHaveProperty('shared_template.id')
    expect(response.data.template_setup).not.toHaveProperty('shared_template.name')
  })
})
