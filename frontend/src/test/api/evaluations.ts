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

type PeriodStub = {
  id: number
  term_label: string
  assessment_period: 'prelim' | 'midterm' | 'final' | 'custom'
  state: 'scheduled' | 'active' | 'ended' | 'archived'
  start_at: string
  end_at: string
  evaluator_role: 'student' | 'department_head'
  template_name: string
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
    status: 'draft',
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
}

const defaultEvaluationState: EvaluationState = {
  templates: defaultTemplateDetails,
  periods: [
    {
      id: 11,
      term_label: 'AY 2025 - 2026',
      assessment_period: 'midterm',
      state: 'scheduled',
      start_at: new Date(Date.now() + 86400000).toISOString(),
      end_at: new Date(Date.now() + 86400000 * 7).toISOString(),
      evaluator_role: 'student',
      template_name: 'Student Faculty Evaluation',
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
        ...buildPagination(evaluationState.periods),
        requestId: 'mock-evaluations-periods',
      }),
    ),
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

function buildPagination<T>(collection: T[]): {
  data: T[]
  pagination: { page: number; page_size: number; total_items: number }
} {
  return {
    data: collection,
    pagination: {
      page: 1,
      page_size: collection.length || 1,
      total_items: collection.length,
    },
  }
}

export function resetEvaluationTestState(): void {
  evaluationState = JSON.parse(JSON.stringify(defaultEvaluationState))
}
