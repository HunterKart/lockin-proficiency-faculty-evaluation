import type { HttpHandler } from 'msw'
import { http, HttpResponse } from 'msw'

import { getTestApiBase } from '@/test/api'

const API_BASE_URL = `${getTestApiBase()}/api/v1`

type TemplateStatus = 'draft' | 'active' | 'assigned' | 'archived'

type TemplateCriterionStub = {
  id: number
  title: string
  description: string | null
  weight_pct: number
  order_index: number
}

type TemplateQuestionStub = {
  id: number
  criterion_id: number | null
  type: 'likert' | 'open_ended'
  prompt: string
  placeholder: string | null
  is_required: boolean
  order_index: number
}

type TemplateDetailStub = {
  id: number
  code: string
  name: string
  status: TemplateStatus
  intended_evaluator: 'student' | 'department_head' | 'shared'
  likert_scale: '4_point' | '5_point' | '7_point'
  version: number
  created_at: string
  updated_at: string
  criteria: TemplateCriterionStub[]
  questions: TemplateQuestionStub[]
}

type TemplateUpsertPayload = {
  name: string
  intended_evaluator: 'student' | 'department_head' | 'shared'
  likert_scale: '4_point' | '5_point' | '7_point'
  criteria: Array<{
    id?: number | null
    title: string
    description?: string | null
    weight_pct: number
    order_index: number
  }>
  questions: Array<{
    id?: number | null
    criterion_id: number | null
    type: 'likert' | 'open_ended'
    prompt: string
    placeholder?: string | null
    is_required: boolean
    order_index: number
  }>
}

type PeriodAssignmentStub = {
  role: 'student' | 'department_head'
  template_id: number
  template_name: string
  intended_evaluator: 'student' | 'department_head'
  state: 'scheduled' | 'active' | 'released'
  warnings?: string[]
}

type PeriodStub = {
  id: number
  term_id: number
  term_label: string
  assessment_period: 'prelim' | 'midterm' | 'final' | 'custom'
  state: 'scheduled' | 'active' | 'ended' | 'archived'
  start_at: string
  end_at: string
  template_assignments: PeriodAssignmentStub[]
  summary_snapshot?: {
    term_label: string
    assessment_period: string
    start_at: string
    end_at: string
    assignments: PeriodAssignmentStub[]
  }
}

type PendingTaskStub = {
  id: number
  template_name: string
  faculty_name: string
  subject_name: string | null
  status: 'pending' | 'started'
  due_at: string
}

type HistoryStub = {
  id: number
  faculty_name: string
  subject_name: string | null
  term_label: string
  assessment_period: string
  submitted_at: string
  overall_score: number
}

const defaultTemplateDetails: TemplateDetailStub[] = [
  {
    id: 1,
    code: 'STU-001',
    name: 'Student Faculty Evaluation',
    status: 'active',
    intended_evaluator: 'student',
    likert_scale: '5_point',
    version: 1,
    created_at: new Date(Date.now() - 86400000 * 10).toISOString(),
    updated_at: new Date().toISOString(),
    criteria: [
      { id: 11, title: 'Instruction Clarity', description: null, weight_pct: 34, order_index: 0 },
      { id: 12, title: 'Engagement', description: null, weight_pct: 33, order_index: 1 },
      { id: 13, title: 'Support', description: null, weight_pct: 33, order_index: 2 },
    ],
    questions: [
      {
        id: 101,
        criterion_id: 11,
        type: 'likert',
        prompt: 'Explains objectives clearly',
        placeholder: null,
        is_required: true,
        order_index: 0,
      },
      {
        id: 102,
        criterion_id: 11,
        type: 'likert',
        prompt: 'Provides structured lessons',
        placeholder: null,
        is_required: true,
        order_index: 1,
      },
      {
        id: 103,
        criterion_id: 11,
        type: 'likert',
        prompt: 'Offers helpful examples',
        placeholder: null,
        is_required: true,
        order_index: 2,
      },
      {
        id: 104,
        criterion_id: 12,
        type: 'likert',
        prompt: 'Keeps sessions engaging',
        placeholder: null,
        is_required: true,
        order_index: 3,
      },
      {
        id: 105,
        criterion_id: 12,
        type: 'likert',
        prompt: 'Encourages participation',
        placeholder: null,
        is_required: true,
        order_index: 4,
      },
      {
        id: 106,
        criterion_id: 12,
        type: 'likert',
        prompt: 'Provides timely feedback',
        placeholder: null,
        is_required: true,
        order_index: 5,
      },
      {
        id: 107,
        criterion_id: 13,
        type: 'likert',
        prompt: 'Holds helpful consultations',
        placeholder: null,
        is_required: true,
        order_index: 6,
      },
      {
        id: 108,
        criterion_id: 13,
        type: 'likert',
        prompt: 'Shares supplemental resources',
        placeholder: null,
        is_required: true,
        order_index: 7,
      },
      {
        id: 109,
        criterion_id: 13,
        type: 'likert',
        prompt: 'Provides compassionate guidance',
        placeholder: null,
        is_required: true,
        order_index: 8,
      },
      {
        id: 110,
        criterion_id: null,
        type: 'open_ended',
        prompt: 'What helped or hindered your learning the most?',
        placeholder: 'Share a specific example.',
        is_required: false,
        order_index: 9,
      },
    ],
  },
  {
    id: 2,
    code: 'DH-001',
    name: 'Department Head Evaluation',
    status: 'active',
    intended_evaluator: 'department_head',
    likert_scale: '4_point',
    version: 1,
    created_at: new Date(Date.now() - 86400000 * 5).toISOString(),
    updated_at: new Date().toISOString(),
    criteria: [
      { id: 21, title: 'Leadership', description: null, weight_pct: 40, order_index: 0 },
      { id: 22, title: 'Communication', description: null, weight_pct: 30, order_index: 1 },
      { id: 23, title: 'Support', description: null, weight_pct: 30, order_index: 2 },
    ],
    questions: [
      {
        id: 201,
        criterion_id: 21,
        type: 'likert',
        prompt: 'Aligns goals with the dean',
        placeholder: null,
        is_required: true,
        order_index: 0,
      },
      {
        id: 202,
        criterion_id: 21,
        type: 'likert',
        prompt: 'Provides decisive guidance',
        placeholder: null,
        is_required: true,
        order_index: 1,
      },
      {
        id: 203,
        criterion_id: 21,
        type: 'likert',
        prompt: 'Fosters innovation',
        placeholder: null,
        is_required: true,
        order_index: 2,
      },
      {
        id: 204,
        criterion_id: 22,
        type: 'likert',
        prompt: 'Communicates deadlines promptly',
        placeholder: null,
        is_required: true,
        order_index: 3,
      },
      {
        id: 205,
        criterion_id: 22,
        type: 'likert',
        prompt: 'Keeps faculty informed',
        placeholder: null,
        is_required: true,
        order_index: 4,
      },
      {
        id: 206,
        criterion_id: 22,
        type: 'likert',
        prompt: 'Holds productive meetings',
        placeholder: null,
        is_required: true,
        order_index: 5,
      },
      {
        id: 207,
        criterion_id: 23,
        type: 'likert',
        prompt: 'Provides mentoring time',
        placeholder: null,
        is_required: true,
        order_index: 6,
      },
      {
        id: 208,
        criterion_id: 23,
        type: 'likert',
        prompt: 'Celebrates team wins',
        placeholder: null,
        is_required: true,
        order_index: 7,
      },
      {
        id: 209,
        criterion_id: 23,
        type: 'likert',
        prompt: 'Guides onboarding',
        placeholder: null,
        is_required: true,
        order_index: 8,
      },
      {
        id: 210,
        criterion_id: null,
        type: 'open_ended',
        prompt: 'How can department leadership improve?',
        placeholder: 'Mention initiatives to prioritize.',
        is_required: false,
        order_index: 9,
      },
    ],
  },
]

type EvaluationState = {
  templates: TemplateDetailStub[]
  periods: PeriodStub[]
  pendingTasks: PendingTaskStub[]
  history: HistoryStub[]
  nextTemplateId: number
  nextCriterionId: number
  nextQuestionId: number
  nextPeriodId: number
}

const defaultEvaluationState: EvaluationState = {
  templates: defaultTemplateDetails,
  periods: [
    {
      id: 11,
      term_id: 2025,
      term_label: 'AY 2025 - 2026',
      assessment_period: 'midterm',
      state: 'scheduled',
      start_at: new Date(Date.now() + 86400000).toISOString(),
      end_at: new Date(Date.now() + 86400000 * 7).toISOString(),
      template_assignments: [
        {
          role: 'student',
          template_id: 1,
          template_name: 'Student Faculty Evaluation',
          intended_evaluator: 'student',
          state: 'scheduled',
        },
      ],
    },
  ],
  pendingTasks: [
    {
      id: 51,
      template_name: 'Student Faculty Evaluation',
      faculty_name: 'Prof. dela Cruz',
      subject_name: 'Physics 101',
      status: 'pending',
      due_at: new Date(Date.now() + 86400000 * 2).toISOString(),
    },
  ],
  history: [
    {
      id: 301,
      faculty_name: 'Prof. dela Cruz',
      subject_name: 'Physics 101',
      term_label: 'AY 2024 - 2025',
      assessment_period: 'final',
      submitted_at: new Date(Date.now() - 86400000 * 90).toISOString(),
      overall_score: 4.45,
    },
  ],
  nextTemplateId: 3,
  nextCriterionId: 1000,
  nextQuestionId: 2000,
  nextPeriodId: 100,
}

let evaluationState: EvaluationState = JSON.parse(JSON.stringify(defaultEvaluationState))

function toSummary(detail: TemplateDetailStub) {
  return {
    id: detail.id,
    code: detail.code,
    name: detail.name,
    status: detail.status,
    intended_evaluator: detail.intended_evaluator,
    likert_scale: detail.likert_scale,
    version: detail.version,
    created_at: detail.created_at,
    updated_at: detail.updated_at,
    assigned_counts: {
      active: detail.status === 'active' ? 1 : 0,
      scheduled: detail.status === 'assigned' ? 1 : 0,
    },
  }
}

function createDetailFromPayload(
  payload: TemplateUpsertPayload,
  templateId: number,
  version = 1,
): TemplateDetailStub {
  const now = new Date().toISOString()
  return {
    id: templateId,
    code: `TPL-${templateId.toString().padStart(3, '0')}`,
    name: payload.name,
    status: payload.name.toLowerCase().includes('draft') ? 'draft' : 'active',
    intended_evaluator: payload.intended_evaluator,
    likert_scale: payload.likert_scale,
    version,
    created_at: now,
    updated_at: now,
    criteria: payload.criteria.map((criterion, index) => ({
      id: typeof criterion.id === 'number' ? criterion.id : evaluationState.nextCriterionId++,
      title: criterion.title,
      description: criterion.description ?? null,
      weight_pct: criterion.weight_pct,
      order_index: index,
    })),
    questions: payload.questions.map((question, index) => ({
      id: typeof question.id === 'number' ? question.id : evaluationState.nextQuestionId++,
      criterion_id: question.criterion_id,
      type: question.type,
      prompt: question.prompt,
      placeholder: question.placeholder ?? null,
      is_required: question.is_required,
      order_index: index,
    })),
  }
}

export function getEvaluationHandlers(): HttpHandler[] {
  return [
    http.get(`${API_BASE_URL}/evaluations/templates`, ({ request }) => {
      const url = new URL(request.url)
      const statusFilter = url.searchParams.get('status')
      const searchFilter = url.searchParams.get('q')?.toLowerCase() ?? ''
      let data = evaluationState.templates
      if (statusFilter && statusFilter !== 'all') {
        data = data.filter((template) => template.status === statusFilter)
      }
      if (searchFilter) {
        data = data.filter(
          (template) =>
            template.name.toLowerCase().includes(searchFilter) ||
            template.code.toLowerCase().includes(searchFilter),
        )
      }
      return HttpResponse.json({
        data: data.map(toSummary),
        pagination: {
          page: 1,
          page_size: data.length || 1,
          total_items: data.length,
          total_pages: 1,
        },
        requestId: 'mock-evaluations-templates',
      })
    }),
    http.get(`${API_BASE_URL}/evaluations/templates/:templateId`, ({ params }) => {
      const templateId = Number(params.templateId)
      const detail = evaluationState.templates.find((template) => template.id === templateId)
      if (!detail) {
        return HttpResponse.json(
          { error: { code: 'NOT_FOUND', message: 'Template missing' }, requestId: 'missing' },
          { status: 404 },
        )
      }
      return HttpResponse.json(detail, { status: 200 })
    }),
    http.post(`${API_BASE_URL}/evaluations/templates`, async ({ request }) => {
      const payload = (await request.json()) as TemplateUpsertPayload
      const templateId = evaluationState.nextTemplateId++
      const detail = createDetailFromPayload(payload, templateId)
      evaluationState.templates.unshift(detail)
      return HttpResponse.json(detail, { status: 201 })
    }),
    http.put(`${API_BASE_URL}/evaluations/templates/:templateId`, async ({ params, request }) => {
      const templateId = Number(params.templateId)
      const payload = (await request.json()) as TemplateUpsertPayload
      const existing = evaluationState.templates.find((template) => template.id === templateId)
      if (!existing) {
        return HttpResponse.json(
          { error: { code: 'NOT_FOUND', message: 'Template missing' }, requestId: 'missing' },
          { status: 404 },
        )
      }
      const updated = createDetailFromPayload(payload, templateId, existing.version + 1)
      updated.code = existing.code
      evaluationState.templates = evaluationState.templates.map((template) =>
        template.id === templateId ? updated : template,
      )
      return HttpResponse.json(updated, { status: 200 })
    }),
    http.delete(
      `${API_BASE_URL}/evaluations/templates/:templateId`,
      async ({ params, request }) => {
        const templateId = Number(params.templateId)
        const payload = (await request.json().catch(() => ({ confirmation_phrase: '' }))) as {
          confirmation_phrase?: string
        }
        const detail = evaluationState.templates.find((template) => template.id === templateId)
        if (!detail) {
          return HttpResponse.json(
            { error: { code: 'NOT_FOUND', message: 'Template missing' }, requestId: 'missing' },
            { status: 404 },
          )
        }
        const targetPhrase = `${detail.code}-Archive-Confirm`
        if ((payload.confirmation_phrase ?? '') !== targetPhrase) {
          return HttpResponse.json(
            {
              error: { code: 'TEMPLATE_ARCHIVE_CONFIRMATION_INVALID', message: 'Invalid phrase.' },
            },
            { status: 400 },
          )
        }
        detail.status = 'archived'
        detail.updated_at = new Date().toISOString()
        return HttpResponse.text('', { status: 204 })
      },
    ),
    http.post(`${API_BASE_URL}/evaluations/templates/:templateId/unarchive`, ({ params }) => {
      const templateId = Number(params.templateId)
      const detail = evaluationState.templates.find((template) => template.id === templateId)
      if (!detail) {
        return HttpResponse.json(
          { error: { code: 'NOT_FOUND', message: 'Template missing' }, requestId: 'missing' },
          { status: 404 },
        )
      }
      if (detail.status !== 'archived') {
        return HttpResponse.json(
          { error: { code: 'TEMPLATE_LOCKED', message: 'Template not archived.' } },
          { status: 409 },
        )
      }
      detail.status = 'draft'
      detail.updated_at = new Date().toISOString()
      return HttpResponse.text('', { status: 204 })
    }),
    http.get(`${API_BASE_URL}/evaluations/periods`, () =>
      HttpResponse.json({
        ...buildPagination(evaluationState.periods.map(serializePeriod)),
        requestId: 'mock-evaluations-periods',
      }),
    ),
    http.post(`${API_BASE_URL}/evaluations/periods`, async ({ request }) => {
      const payload = (await request.json()) as {
        term_id: number
        assessment_period: PeriodStub['assessment_period']
        start_at: string
        end_at: string
        template_assignments: Array<{ role: PeriodAssignmentStub['role']; template_id: number }>
      }
      const newPeriod: PeriodStub = {
        id: evaluationState.nextPeriodId++,
        term_id: payload.term_id,
        term_label: `Term ${payload.term_id}`,
        assessment_period: payload.assessment_period,
        state: 'scheduled',
        start_at: payload.start_at,
        end_at: payload.end_at,
        template_assignments: payload.template_assignments.map((assignment) => {
          const template = evaluationState.templates.find(
            (item) => item.id === assignment.template_id,
          )
          return {
            role: assignment.role,
            template_id: assignment.template_id,
            template_name: template?.name ?? `Template ${assignment.template_id}`,
            intended_evaluator: template?.intended_evaluator ?? assignment.role,
            state: 'scheduled',
          }
        }),
        summary_snapshot: undefined,
      }
      newPeriod.summary_snapshot = {
        term_label: newPeriod.term_label,
        assessment_period: newPeriod.assessment_period,
        start_at: newPeriod.start_at,
        end_at: newPeriod.end_at,
        assignments: newPeriod.template_assignments,
      }
      evaluationState.periods.unshift(newPeriod)
      return HttpResponse.json(serializePeriod(newPeriod), { status: 201 })
    }),
    http.patch(`${API_BASE_URL}/evaluations/periods/:periodId`, async ({ params, request }) => {
      const periodId = Number(params.periodId)
      const payload = (await request.json()) as Partial<PeriodStub>
      const period = evaluationState.periods.find((item) => item.id === periodId)
      if (!period) {
        return HttpResponse.json(
          { error: { code: 'PERIOD_NOT_FOUND', message: 'Missing' } },
          { status: 404 },
        )
      }
      if (payload.start_at) period.start_at = payload.start_at
      if (payload.end_at) period.end_at = payload.end_at
      return HttpResponse.json(serializePeriod(period))
    }),
    http.delete(`${API_BASE_URL}/evaluations/periods/:periodId`, ({ params }) => {
      const periodId = Number(params.periodId)
      evaluationState.periods = evaluationState.periods.filter((item) => item.id !== periodId)
      return HttpResponse.text('', { status: 204 })
    }),
    http.get(`${API_BASE_URL}/evaluations/templates/:templateId/usage`, ({ params }) => {
      const templateId = Number(params.templateId)
      const periods = evaluationState.periods.flatMap((period) =>
        period.template_assignments
          .filter((assignment) => assignment.template_id === templateId)
          .map((assignment) => ({
            period_id: period.id,
            term_label: period.term_label,
            assessment_period: period.assessment_period,
            state: period.state,
            evaluator_role: assignment.role,
            start_at: period.start_at,
            end_at: period.end_at,
          })),
      )
      return HttpResponse.json({
        template_id: templateId,
        active_count: periods.filter((item) => item.state === 'active').length,
        scheduled_count: periods.filter((item) => item.state === 'scheduled').length,
        periods,
      })
    }),
    http.get(`${API_BASE_URL}/me/evaluations/pending`, () =>
      HttpResponse.json({
        groups: [
          {
            faculty_name: evaluationState.pendingTasks[0]?.faculty_name ?? 'Unknown',
            subject_name: evaluationState.pendingTasks[0]?.subject_name ?? null,
            tasks: evaluationState.pendingTasks,
          },
        ],
        pending_count: evaluationState.pendingTasks.length,
        requestId: 'mock-evaluations-pending',
      }),
    ),
    http.get(`${API_BASE_URL}/me/evaluations/history`, () =>
      HttpResponse.json({
        ...buildPagination(evaluationState.history),
        requestId: 'mock-evaluations-history',
      }),
    ),
  ]
}

function serializePeriod(period: PeriodStub) {
  return {
    ...period,
    summary_snapshot: period.summary_snapshot ?? null,
    evaluator_counts: { students: 0, department_heads: 0 },
    usage_metrics: { pending_tasks: 0, submitted: 0 },
  }
}

function buildPagination<T>(collection: T[]): {
  data: T[]
  pagination: { page: number; page_size: number; total_items: number; total_pages: number }
} {
  return {
    data: collection,
    pagination: {
      page: 1,
      page_size: collection.length || 1,
      total_items: collection.length,
      total_pages: 1,
    },
  }
}

export function resetEvaluationTestState(): void {
  evaluationState = JSON.parse(JSON.stringify(defaultEvaluationState))
}
