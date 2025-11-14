import type { HttpHandler } from 'msw'
import { http, HttpResponse } from 'msw'

import { getTestApiBase } from '@/test/api'

const API_BASE_URL = `${getTestApiBase()}/api/v1`

type TemplateStub = {
  id: number
  code: string
  name: string
  status: 'draft' | 'active' | 'assigned' | 'archived'
  intended_evaluator: 'student' | 'department_head' | 'shared'
  likert_scale: '4_point' | '5_point' | '7_point'
  updated_at: string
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

const defaultEvaluationState = {
  templates: [
    {
      id: 1,
      code: 'STU-001',
      name: 'Student Faculty Evaluation',
      status: 'active',
      intended_evaluator: 'student',
      likert_scale: '5_point',
      updated_at: new Date().toISOString(),
    },
    {
      id: 2,
      code: 'DH-001',
      name: 'Department Head Evaluation',
      status: 'draft',
      intended_evaluator: 'department_head',
      likert_scale: '4_point',
      updated_at: new Date().toISOString(),
    },
  ] as TemplateStub[],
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
  ] as PeriodStub[],
  pendingTasks: [
    {
      id: 51,
      template_name: 'Student Faculty Evaluation',
      faculty_name: 'Prof. dela Cruz',
      subject_name: 'Physics 101',
      status: 'pending',
      due_at: new Date(Date.now() + 86400000 * 2).toISOString(),
    },
  ] as PendingTaskStub[],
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
  ] as HistoryStub[],
}

let evaluationState: typeof defaultEvaluationState = JSON.parse(
  JSON.stringify(defaultEvaluationState),
)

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

export function getEvaluationHandlers(): HttpHandler[] {
  return [
    http.get(`${API_BASE_URL}/evaluations/templates`, () =>
      HttpResponse.json({
        ...buildPagination(evaluationState.templates),
        requestId: 'mock-evaluations-templates',
      }),
    ),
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

export function resetEvaluationTestState(): void {
  evaluationState = JSON.parse(JSON.stringify(defaultEvaluationState))
}
