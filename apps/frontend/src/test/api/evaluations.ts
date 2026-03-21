import type { HttpHandler } from 'msw'
import { http, HttpResponse } from 'msw'

import { getTestApiBase } from '@/test/api'

const API_BASE_URL = `${getTestApiBase()}/api/v1`

const COUNT_WORDS: Record<number, string> = {
  0: 'Zero',
  1: 'One',
  2: 'Two',
  3: 'Three',
  4: 'Four',
  5: 'Five',
  6: 'Six',
  7: 'Seven',
  8: 'Eight',
  9: 'Nine',
  10: 'Ten',
  11: 'Eleven',
  12: 'Twelve',
  13: 'Thirteen',
  14: 'Fourteen',
  15: 'Fifteen',
  16: 'Sixteen',
  17: 'Seventeen',
  18: 'Eighteen',
  19: 'Nineteen',
}

const TENS_WORDS: Record<number, string> = {
  20: 'Twenty',
  30: 'Thirty',
  40: 'Forty',
  50: 'Fifty',
}

function countToWords(count: number): string {
  if (count < 20) {
    return COUNT_WORDS[count]
  }
  const tensValue = Math.floor(count / 10) * 10
  const remainder = count % 10
  const tensWord = TENS_WORDS[tensValue]
  if (!tensWord) {
    return COUNT_WORDS[count] ?? 'Zero'
  }
  if (remainder === 0) {
    return tensWord
  }
  return `${tensWord}-${COUNT_WORDS[remainder]}`
}

function buildArchivePhrase(count: number): string {
  return `Archive-Confirm-${countToWords(count)}-Templates`
}

type TermState = {
  id: number
  semester: '1st Semester' | '2nd Semester' | 'Summer'
  label: string
}

type SchoolYearState = {
  id: number
  year_start: number
  year_end: number
  label: string
  is_active: boolean
  version: number
  owned_by_tenant: boolean
  source: 'system' | 'tenant'
  terms: TermState[]
}

const defaultSchoolYears: SchoolYearState[] = [
  {
    id: 1,
    year_start: 2024,
    year_end: 2025,
    label: 'AY 2024 - 2025',
    is_active: true,
    version: 1,
    owned_by_tenant: false,
    source: 'system',
    terms: [
      { id: 1, semester: '1st Semester', label: '1st Semester' },
      { id: 2, semester: '2nd Semester', label: '2nd Semester' },
      { id: 3, semester: 'Summer', label: 'Summer' },
    ],
  },
  {
    id: 2,
    year_start: 2025,
    year_end: 2026,
    label: 'AY 2025 - 2026',
    is_active: true,
    version: 1,
    owned_by_tenant: false,
    source: 'system',
    terms: [
      { id: 4, semester: '1st Semester', label: '1st Semester' },
      { id: 5, semester: '2nd Semester', label: '2nd Semester' },
      { id: 6, semester: 'Summer', label: 'Summer' },
    ],
  },
]

let schoolYearState: SchoolYearState[] = JSON.parse(JSON.stringify(defaultSchoolYears))
let nextSchoolYearId = 100
let nextSchoolTermId = 7

function cloneDefaultSchoolYears(): SchoolYearState[] {
  return JSON.parse(JSON.stringify(defaultSchoolYears))
}

function resetAcademicReferenceState(): void {
  schoolYearState = cloneDefaultSchoolYears()
  nextSchoolYearId = 100
  nextSchoolTermId = 7
}

function buildAcademicTermsResponse(): { data: SchoolYearState[] } {
  const activeYears = schoolYearState.filter((year) => year.is_active)
  return { data: activeYears }
}

function createTenantSchoolYear(yearStart: number, isActive: boolean): SchoolYearState {
  const label = `AY ${yearStart} - ${yearStart + 1}`
  const newYear: SchoolYearState = {
    id: nextSchoolYearId++,
    year_start: yearStart,
    year_end: yearStart + 1,
    label,
    is_active: isActive,
    version: 1,
    owned_by_tenant: true,
    source: 'tenant',
    terms: [
      { id: nextSchoolTermId++, semester: '1st Semester', label: '1st Semester' },
      { id: nextSchoolTermId++, semester: '2nd Semester', label: '2nd Semester' },
      { id: nextSchoolTermId++, semester: 'Summer', label: 'Summer' },
    ],
  }
  schoolYearState.unshift(newYear)
  return newYear
}

const academicModalities = [
  { id: 1, name: 'Online', label: 'Online' },
  { id: 2, name: 'Face-to-Face', label: 'Face-to-Face' },
  { id: 3, name: 'Hybrid', label: 'Hybrid' },
]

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
  intent?: 'activate' | 'save_draft'
}

type PeriodAssignmentStub = {
  role: 'student' | 'department_head'
  template_id: number
  template_name: string
  intended_evaluator: 'student' | 'department_head' | 'shared'
  state: 'scheduled' | 'active' | 'released'
  warnings?: string[]
}

type AssignmentTemplateSummaryStub = {
  template_id: number
  template_name: string
  intended_evaluator: 'student' | 'department_head' | 'shared'
  template_version_id: number
  template_version_number: number
}

type SharedTemplateSetupStub = {
  mode: 'shared'
  shared_template: AssignmentTemplateSummaryStub
}

type SeparateTemplateSetupStub = {
  mode: 'separate'
  student_template: AssignmentTemplateSummaryStub
  department_head_template: AssignmentTemplateSummaryStub
}

type TemplateSetupStub = SharedTemplateSetupStub | SeparateTemplateSetupStub

type AssignmentAuditEventStub = {
  id: number
  action: string
  actor_name: string
  occurred_at: string
  details: Record<string, unknown> | null
}

type PeriodStub = {
  id: number
  school_year_id: number
  school_year_label: string
  term_id: number
  semester: '1st Semester' | '2nd Semester' | 'Summer'
  term_label: string
  modality_id: number
  modality_label: string
  assessment_period: 'midterm' | 'final'
  state: 'scheduled' | 'active' | 'ended' | 'archived'
  notification_enabled: boolean
  version: number
  start_at: string
  end_at: string
  template_setup: TemplateSetupStub
  template_assignments: PeriodAssignmentStub[]
  can_edit?: boolean
  can_archive?: boolean
  can_restore?: boolean
  audit_events?: AssignmentAuditEventStub[]
  summary_snapshot?: {
    school_year_label?: string
    semester?: string
    term_label: string
    modality_label: string
    assessment_period: string
    start_at: string
    end_at: string
    notification_enabled?: boolean
    template_setup?: TemplateSetupStub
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

type NotificationItemStub = {
  id: number
  actionType: string
  content: string
  status: 'unread' | 'read' | 'archived'
  createdAt: string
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
  {
    id: 3,
    code: 'ARC-001',
    name: 'Archived Evaluation',
    status: 'archived',
    intended_evaluator: 'student',
    likert_scale: '5_point',
    version: 1,
    created_at: new Date(Date.now() - 86400000 * 20).toISOString(),
    updated_at: new Date(Date.now() - 86400000 * 5).toISOString(),
    criteria: [{ id: 31, title: 'General', description: null, weight_pct: 100, order_index: 0 }],
    questions: [
      {
        id: 301,
        criterion_id: 31,
        type: 'likert',
        prompt: 'Provides timely updates',
        placeholder: null,
        is_required: true,
        order_index: 0,
      },
      {
        id: 302,
        criterion_id: 31,
        type: 'likert',
        prompt: 'Shares useful resources',
        placeholder: null,
        is_required: true,
        order_index: 1,
      },
      {
        id: 303,
        criterion_id: null,
        type: 'open_ended',
        prompt: 'Share suggestions for this course',
        placeholder: 'Optional comments',
        is_required: false,
        order_index: 2,
      },
    ],
  },
]

type EvaluationState = {
  templates: TemplateDetailStub[]
  periods: PeriodStub[]
  pendingTasks: PendingTaskStub[]
  history: HistoryStub[]
  notifications: NotificationItemStub[]
  nextTemplateId: number
  nextCriterionId: number
  nextQuestionId: number
  nextPeriodId: number
  nextNotificationId: number
}

const defaultEvaluationState: EvaluationState = {
  templates: defaultTemplateDetails,
  periods: [
    {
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
      start_at: new Date(Date.now() + 86400000).toISOString(),
      end_at: new Date(Date.now() + 86400000 * 7).toISOString(),
      template_setup: {
        mode: 'separate',
        student_template: {
          template_id: 1,
          template_name: 'Student Faculty Evaluation',
          intended_evaluator: 'student',
          template_version_id: 1001,
          template_version_number: 1,
        },
        department_head_template: {
          template_id: 2,
          template_name: 'Department Head Evaluation',
          intended_evaluator: 'department_head',
          template_version_id: 1002,
          template_version_number: 1,
        },
      },
      template_assignments: [
        {
          role: 'student',
          template_id: 1,
          template_name: 'Student Faculty Evaluation',
          intended_evaluator: 'student',
          state: 'scheduled',
        },
        {
          role: 'department_head',
          template_id: 2,
          template_name: 'Department Head Evaluation',
          intended_evaluator: 'department_head',
          state: 'scheduled',
        },
      ],
      can_edit: true,
      can_archive: true,
      can_restore: false,
      audit_events: [
        {
          id: 901,
          action: 'EVALUATION_ASSIGNMENT_CREATED',
          actor_name: 'Ava Admin',
          occurred_at: new Date(Date.now() - 86400000).toISOString(),
          details: {
            notification_enabled: true,
          },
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
      term_label: 'AY 2024 - 2025 · 2nd Semester',
      assessment_period: 'final',
      submitted_at: new Date(Date.now() - 86400000 * 90).toISOString(),
      overall_score: 4.45,
    },
  ],
  notifications: [
    {
      id: 801,
      actionType: 'EVALUATION_ASSIGNMENT_SCHEDULED',
      content: 'A new midterm evaluation assignment has been scheduled.',
      status: 'unread',
      createdAt: new Date(Date.now() - 3600000).toISOString(),
    },
    {
      id: 802,
      actionType: 'EVALUATION_ASSIGNMENT_REMINDER',
      content: 'Your assigned evaluation starts in 3 days.',
      status: 'read',
      createdAt: new Date(Date.now() - 86400000).toISOString(),
    },
  ],
  nextTemplateId: 4,
  nextCriterionId: 1000,
  nextQuestionId: 2000,
  nextPeriodId: 100,
  nextNotificationId: 900,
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

function buildTemplateLifecycleSummary(templates: TemplateDetailStub[]) {
  return {
    total: templates.length,
    draft: templates.filter((template) => template.status === 'draft').length,
    active: templates.filter((template) => template.status === 'active').length,
    assigned: templates.filter((template) => template.status === 'assigned').length,
    archived: templates.filter((template) => template.status === 'archived').length,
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

function buildAssignmentTemplateSummary(templateId: number): AssignmentTemplateSummaryStub {
  const template = evaluationState.templates.find((item) => item.id === templateId)
  return {
    template_id: templateId,
    template_name: template?.name ?? `Template ${templateId}`,
    intended_evaluator: template?.intended_evaluator ?? 'shared',
    template_version_id: templateId * 1000 + (template?.version ?? 1),
    template_version_number: template?.version ?? 1,
  }
}

function buildTemplateSetupFromAssignments(assignments: PeriodAssignmentStub[]): TemplateSetupStub {
  const studentAssignment = assignments.find((assignment) => assignment.role === 'student')
  const departmentHeadAssignment = assignments.find(
    (assignment) => assignment.role === 'department_head',
  )
  if (
    studentAssignment &&
    departmentHeadAssignment &&
    studentAssignment.template_id !== departmentHeadAssignment.template_id
  ) {
    return {
      mode: 'separate',
      student_template: buildAssignmentTemplateSummary(studentAssignment.template_id),
      department_head_template: buildAssignmentTemplateSummary(
        departmentHeadAssignment.template_id,
      ),
    }
  }

  const sharedTemplateId =
    studentAssignment?.template_id ?? departmentHeadAssignment?.template_id ?? 1
  return {
    mode: 'shared',
    shared_template: buildAssignmentTemplateSummary(sharedTemplateId),
  }
}

function buildNotificationListResponse() {
  return {
    unreadCount: evaluationState.notifications.filter(
      (notification) => notification.status === 'unread',
    ).length,
    items: evaluationState.notifications,
  }
}

export function getEvaluationHandlers(): HttpHandler[] {
  return [
    http.get(`${API_BASE_URL}/evaluations/periods/meta`, () =>
      HttpResponse.json(
        {
          min_window_days: 3,
          max_window_days: 45,
          max_start_lead_days: 365,
          allowed_assessment_periods: ['midterm', 'final'],
          default_notification_enabled: true,
        },
        { status: 200 },
      ),
    ),
    http.get(`${API_BASE_URL}/evaluations/templates/import/example`, ({ request }) => {
      const url = new URL(request.url)
      const format = (url.searchParams.get('fmt') ?? 'xlsx').toLowerCase()
      const buffer = new TextEncoder().encode('example-template')
      return HttpResponse.arrayBuffer(buffer.buffer, {
        status: 200,
        headers: {
          'Content-Disposition': `attachment; filename="evaluation-template-example.${format}"`,
        },
      })
    }),
    http.post(`${API_BASE_URL}/evaluations/templates/import/analyze`, async ({ request }) => {
      const formData = await request.formData()
      const suggestedName = (formData.get('template_name') as string | null) ?? null
      const encoder = new TextEncoder()
      const body = new ReadableStream({
        start(controller) {
          const progress = {
            type: 'progress',
            step: 'parse',
            percent: 42,
            message: 'Parsing the file contents',
          }
          const result = {
            type: 'result',
            data: {
              criteria: [
                {
                  id: -1,
                  title: 'Imported Criterion',
                  description: null,
                  weight_pct: 100,
                  order_index: 0,
                },
              ],
              questions: [
                {
                  id: -11,
                  criterion_id: -1,
                  type: 'likert',
                  prompt: 'Imported rating question',
                  placeholder: null,
                  is_required: true,
                  order_index: 0,
                },
              ],
              warnings: ['Weights normalized to 100%.'],
              suggested_name: suggestedName || 'Imported Template',
              detected_intended_evaluator: 'student',
              detected_likert_scale: '5_point',
            },
          }
          controller.enqueue(encoder.encode(`${JSON.stringify(progress)}\n`))
          controller.enqueue(encoder.encode(`${JSON.stringify(result)}\n`))
          controller.close()
        },
      })
      return new HttpResponse(body, {
        status: 200,
        headers: {
          'Content-Type': 'application/x-ndjson',
        },
      })
    }),
    http.post(`${API_BASE_URL}/evaluations/templates/import/preview`, async ({ request }) => {
      const formData = await request.formData()
      const suggestedName = (formData.get('template_name') as string | null) ?? null
      return HttpResponse.json({
        data: {
          criteria: [
            {
              id: -1,
              title: 'Imported Criterion',
              description: null,
              weight_pct: 100,
              order_index: 0,
            },
          ],
          questions: [
            {
              id: -11,
              criterion_id: -1,
              type: 'likert',
              prompt: 'Imported rating question',
              placeholder: null,
              is_required: true,
              order_index: 0,
            },
          ],
          warnings: ['Weights normalized to 100%.'],
          suggested_name: suggestedName || 'Imported Template',
          detected_intended_evaluator: 'student',
          detected_likert_scale: '5_point',
        },
        requestId: 'mock-import-preview',
      })
    }),
    http.post(`${API_BASE_URL}/evaluations/templates/import/metadata`, async ({ request }) => {
      const formData = await request.formData()
      const filename = (formData.get('file') as File | null)?.name ?? 'template'
      return HttpResponse.json({
        data: {
          suggested_name: filename.replace(/\.[^.]+$/, ''),
          detected_intended_evaluator: 'student',
          detected_likert_scale: '5_point',
          warnings: [],
        },
      })
    }),
    http.post(`${API_BASE_URL}/evaluations/templates/import/confirm`, async ({ request }) => {
      const payload = (await request.json()) as TemplateUpsertPayload
      const templateId = evaluationState.nextTemplateId++
      const detail = createDetailFromPayload(payload, templateId)
      detail.status = payload.intent === 'activate' ? 'active' : 'draft'
      evaluationState.templates.unshift(detail)
      return HttpResponse.json(detail, { status: 201 })
    }),
    http.get(`${API_BASE_URL}/evaluations/templates/name-check`, ({ request }) => {
      const url = new URL(request.url)
      const name = (url.searchParams.get('name') ?? '').trim().toLowerCase()
      const excludeIdParam = url.searchParams.get('exclude_id')
      const excludeId = excludeIdParam ? Number(excludeIdParam) : null
      const hasConflict = evaluationState.templates.some((template) => {
        if (excludeId != null && template.id === excludeId) {
          return false
        }
        return template.name.toLowerCase() === name
      })
      return HttpResponse.json({ available: !hasConflict }, { status: 200 })
    }),
    http.get(`${API_BASE_URL}/evaluations/templates`, ({ request }) => {
      const url = new URL(request.url)
      const statusFilter = url.searchParams.get('status')
      const intendedEvaluatorFilter = url.searchParams.get('intended_evaluator')
      const searchFilter = url.searchParams.get('q')?.toLowerCase() ?? ''
      const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1)
      const pageSize = Math.max(1, Number(url.searchParams.get('page_size') ?? '25') || 25)
      const lifecycleSummary = buildTemplateLifecycleSummary(evaluationState.templates)
      let data = evaluationState.templates
      if (statusFilter && statusFilter !== 'all') {
        data = data.filter((template) => template.status === statusFilter)
      }
      if (intendedEvaluatorFilter && intendedEvaluatorFilter !== 'all') {
        data = data.filter((template) => template.intended_evaluator === intendedEvaluatorFilter)
      }
      if (searchFilter) {
        data = data.filter(
          (template) =>
            template.name.toLowerCase().includes(searchFilter) ||
            template.code.toLowerCase().includes(searchFilter),
        )
      }

      const totalItems = data.length
      const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))
      const safePage = Math.min(page, totalPages)
      const start = (safePage - 1) * pageSize
      const paged = data.slice(start, start + pageSize)
      return HttpResponse.json({
        data: paged.map(toSummary),
        pagination: {
          page: safePage,
          page_size: pageSize,
          total_items: totalItems,
          total_pages: totalPages,
        },
        summary: lifecycleSummary,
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
    http.post(`${API_BASE_URL}/evaluations/templates/export/batch`, async ({ request }) => {
      const payload = (await request.json()) as { template_ids: number[]; format: string }
      const buffer = new TextEncoder().encode(
        `batch-${payload.format}-${payload.template_ids.length}`,
      )
      return HttpResponse.arrayBuffer(buffer.buffer, {
        status: 200,
        headers: { 'Content-Disposition': 'attachment; filename="evaluation-templates.zip"' },
      })
    }),
    http.post(`${API_BASE_URL}/evaluations/templates/archive/batch/phrase`, async ({ request }) => {
      const payload = (await request.json()) as { template_ids: number[] }
      const phrase = buildArchivePhrase(payload.template_ids.length)
      return HttpResponse.json({ phrase }, { status: 200 })
    }),
    http.post(`${API_BASE_URL}/evaluations/templates/archive/batch`, async ({ request }) => {
      const payload = (await request.json()) as {
        template_ids: number[]
        confirmation_phrase: string
      }
      const expected = buildArchivePhrase(payload.template_ids.length)
      if (payload.confirmation_phrase !== expected) {
        return HttpResponse.json(
          { error: { code: 'TEMPLATE_ARCHIVE_CONFIRMATION_INVALID', message: 'Invalid phrase' } },
          { status: 400 },
        )
      }
      const archivedIds: number[] = []
      const failed: { id: number; reason: string }[] = []
      evaluationState.templates = evaluationState.templates.map((template) => {
        if (payload.template_ids.includes(template.id)) {
          if (template.status === 'assigned') {
            failed.push({ id: template.id, reason: 'Assigned templates cannot be archived.' })
            return template
          }
          archivedIds.push(template.id)
          return { ...template, status: 'archived', updated_at: new Date().toISOString() }
        }
        return template
      })
      return HttpResponse.json({ archived: archivedIds, failed }, { status: 200 })
    }),
    http.post(`${API_BASE_URL}/evaluations/templates/unarchive/batch`, async ({ request }) => {
      const payload = (await request.json()) as { template_ids: number[] }
      const unarchived: number[] = []
      const failed: { id: number; reason: string }[] = []
      evaluationState.templates = evaluationState.templates.map((template) => {
        if (!payload.template_ids.includes(template.id)) {
          return template
        }
        if (template.status !== 'archived') {
          failed.push({ id: template.id, reason: 'Template is not archived.' })
          return template
        }
        unarchived.push(template.id)
        return { ...template, status: 'draft', updated_at: new Date().toISOString() }
      })
      return HttpResponse.json({ unarchived, failed }, { status: 200 })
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
    http.get(`${API_BASE_URL}/evaluations/periods`, ({ request }) => {
      const url = new URL(request.url)
      const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1)
      const pageSize = Math.max(1, Number(url.searchParams.get('page_size') ?? '20') || 20)
      const state = url.searchParams.get('state')
      const role = url.searchParams.get('role')
      const schoolYearIdParam = url.searchParams.get('school_year_id')
      const schoolYearId = schoolYearIdParam == null ? null : Number(schoolYearIdParam)
      const termIdParam = url.searchParams.get('term_id')
      const termId = termIdParam == null ? null : Number(termIdParam)
      const modalityIdParam = url.searchParams.get('modality_id')
      const modalityId = modalityIdParam == null ? null : Number(modalityIdParam)
      const templateIdParam = url.searchParams.get('template_id')
      const templateId = templateIdParam == null ? null : Number(templateIdParam)
      const assessmentPeriod = url.searchParams.get('assessment_period')
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const assessmentLabels: Record<string, string> = {
        prelim: 'Prelims',
        midterm: 'Midterms',
        final: 'Finals',
        custom: 'Custom',
      }
      const stateLabels: Record<string, string> = {
        scheduled: 'Scheduled',
        active: 'Active',
        ended: 'Closed',
        archived: 'Archived',
      }

      const filtered = evaluationState.periods.map(serializePeriod).filter((period) => {
        if (state && state !== 'all' && period.state !== state) return false
        if (role && role !== 'all') {
          const hasRoleAssignment = period.template_assignments.some(
            (assignment) => assignment.role === role,
          )
          if (!hasRoleAssignment) {
            return false
          }
        }
        if (schoolYearId != null && Number.isFinite(schoolYearId)) {
          const periodSchoolYearId = resolveSchoolYearIdForTerm(period.term_id)
          if (periodSchoolYearId !== schoolYearId) {
            return false
          }
        }
        if (termId != null && Number.isFinite(termId) && period.term_id !== termId) {
          return false
        }
        if (
          modalityId != null &&
          Number.isFinite(modalityId) &&
          period.modality_id !== modalityId
        ) {
          return false
        }
        if (assessmentPeriod && period.assessment_period !== assessmentPeriod) {
          return false
        }
        if (templateId != null && Number.isFinite(templateId)) {
          const matchesTemplate = period.template_assignments.some(
            (assignment) => assignment.template_id === templateId,
          )
          if (!matchesTemplate) {
            return false
          }
        }
        if (!q) return true

        const searchValues = [
          period.school_year_label,
          period.semester,
          period.term_label,
          period.modality_label,
          period.assessment_period,
          assessmentLabels[period.assessment_period] ?? period.assessment_period,
          period.state,
          stateLabels[period.state] ?? period.state,
          ...period.template_assignments.map((assignment) => assignment.template_name ?? ''),
        ]
        return searchValues.some((value) => value.toLowerCase().includes(q))
      })

      return HttpResponse.json({
        ...buildPagination(filtered, {
          page,
          pageSize,
        }),
        requestId: 'mock-evaluations-periods',
      })
    }),
    http.post(`${API_BASE_URL}/evaluations/periods`, async ({ request }) => {
      const payload = (await request.json()) as {
        school_year_id?: number
        term_id: number
        modality_id: number
        assessment_period: PeriodStub['assessment_period']
        start_at: string
        end_at: string
        notification_enabled?: boolean
        confirmation_phrase?: string
        template_setup?:
          | {
              mode: 'shared'
              shared_template_id: number
            }
          | {
              mode: 'separate'
              student_template_id: number
              department_head_template_id: number
            }
      }
      if (payload.template_setup == null) {
        return HttpResponse.json(
          {
            error: {
              code: 'EVALUATION_ASSIGNMENT_INVALID_REQUEST',
              message: 'template_setup is required.',
            },
          },
          { status: 400 },
        )
      }
      const termLabel = resolveTermLabel(payload.term_id)
      const modalityLabel = resolveModalityLabel(payload.modality_id)
      const schoolYearId =
        payload.school_year_id ?? resolveSchoolYearIdForTerm(payload.term_id) ?? 1
      const schoolYearLabel =
        schoolYearState.find((item) => item.id === schoolYearId)?.label ?? `AY ${schoolYearId}`
      const termRecord = resolveTermRecord(payload.term_id)
      const templateAssignments = buildAssignmentsFromTemplateSetup(payload.template_setup)
      const serializedAssignments = templateAssignments.map((assignment) => {
        const template = evaluationState.templates.find((item) => item.id === assignment.template_id)
        return {
          role: assignment.role,
          template_id: assignment.template_id,
          template_name: template?.name ?? `Template ${assignment.template_id}`,
          intended_evaluator: template?.intended_evaluator ?? assignment.role,
          state: 'scheduled' as const,
        }
      })
      const templateSetup = buildTemplateSetupFromAssignments(serializedAssignments)
      const newPeriod: PeriodStub = {
        id: evaluationState.nextPeriodId++,
        school_year_id: schoolYearId,
        school_year_label: schoolYearLabel,
        term_id: payload.term_id,
        semester: termRecord?.semester ?? '1st Semester',
        term_label: termLabel,
        modality_id: payload.modality_id,
        modality_label: modalityLabel,
        assessment_period: payload.assessment_period,
        state: 'scheduled',
        notification_enabled: payload.notification_enabled ?? true,
        version: 1,
        start_at: payload.start_at,
        end_at: payload.end_at,
        template_setup: templateSetup,
        template_assignments: serializedAssignments,
        can_edit: true,
        can_archive: true,
        can_restore: false,
        audit_events: [
          {
            id: evaluationState.nextNotificationId++,
            action: 'EVALUATION_ASSIGNMENT_CREATED',
            actor_name: 'Ava Admin',
            occurred_at: new Date().toISOString(),
            details: {
              notification_enabled: payload.notification_enabled ?? true,
            },
          },
        ],
        summary_snapshot: undefined,
      }
      newPeriod.summary_snapshot = {
        school_year_label: newPeriod.school_year_label,
        semester: newPeriod.semester,
        term_label: newPeriod.term_label,
        modality_label: newPeriod.modality_label,
        assessment_period: newPeriod.assessment_period,
        start_at: newPeriod.start_at,
        end_at: newPeriod.end_at,
        notification_enabled: newPeriod.notification_enabled,
        template_setup: newPeriod.template_setup,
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
      if (typeof payload.term_id === 'number') {
        period.term_id = payload.term_id
        period.term_label = resolveTermLabel(payload.term_id)
      }
      if (typeof payload.modality_id === 'number') {
        period.modality_id = payload.modality_id
        period.modality_label = resolveModalityLabel(payload.modality_id)
      }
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
            modality_label: period.modality_label,
            modality_id: period.modality_id,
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
    http.get(`${API_BASE_URL}/notifications`, () =>
      HttpResponse.json(buildNotificationListResponse(), { status: 200 }),
    ),
    http.post(`${API_BASE_URL}/notifications/:notificationId/acknowledge`, ({ params }) => {
      const notificationId = Number(params.notificationId)
      const notification = evaluationState.notifications.find((item) => item.id === notificationId)
      if (!notification) {
        return HttpResponse.json(
          { error: { code: 'NOT_FOUND', message: 'Notification not found.' } },
          { status: 404 },
        )
      }
      notification.status = 'read'
      return HttpResponse.text('', { status: 204 })
    }),
  ]
}

export function getAcademicReferenceHandlers(): HttpHandler[] {
  return [
    http.get(`${API_BASE_URL}/academic/terms`, () =>
      HttpResponse.json(buildAcademicTermsResponse(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/academic/modalities`, () =>
      HttpResponse.json({ data: academicModalities }, { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/academic/school-years`, ({ request }) => {
      const url = new URL(request.url)
      const statusFilter = url.searchParams.get('status') ?? 'active'
      const searchQuery = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1)
      const pageSize = Math.max(1, Number(url.searchParams.get('pageSize') ?? '25') || 25)
      let data = [...schoolYearState]
      if (statusFilter === 'active') {
        data = data.filter((year) => year.is_active)
      } else if (statusFilter === 'inactive') {
        data = data.filter((year) => !year.is_active)
      }
      if (searchQuery) {
        data = data.filter(
          (year) =>
            year.label.toLowerCase().includes(searchQuery) ||
            String(year.year_start).includes(searchQuery) ||
            String(year.year_end).includes(searchQuery),
        )
      }
      const totalItems = data.length
      const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / pageSize)
      const start = (page - 1) * pageSize
      const paged = data.slice(start, start + pageSize)
      return HttpResponse.json(
        {
          data: paged,
          pagination: {
            page,
            pageSize,
            totalItems,
            totalPages,
          },
        },
        { status: 200 },
      )
    }),
    http.post(`${API_BASE_URL}/academic/school-years`, async ({ request }) => {
      const payload = (await request.json()) as { year_start: number; is_active?: boolean }
      const duplicate = schoolYearState.find(
        (year) => year.year_start === payload.year_start && year.owned_by_tenant,
      )
      if (duplicate) {
        return HttpResponse.json(
          {
            error: {
              code: 'SCHOOL_YEAR_DUPLICATE',
              message: 'A school year with the same range already exists.',
            },
          },
          { status: 409 },
        )
      }
      const currentYear = new Date().getFullYear()
      const isPast = payload.year_start <= currentYear - 2
      const requestedActive = payload.is_active ?? true
      const record = createTenantSchoolYear(payload.year_start, isPast ? false : requestedActive)
      return HttpResponse.json(record, { status: 201 })
    }),
    http.patch(
      `${API_BASE_URL}/academic/school-years/:schoolYearId`,
      async ({ params, request }) => {
        const payload = (await request.json()) as { is_active: boolean; version?: number }
        const yearId = Number(params.schoolYearId)
        const target = schoolYearState.find((year) => year.id === yearId)
        if (!target) {
          return HttpResponse.json(
            { error: { code: 'SCHOOL_YEAR_NOT_FOUND', message: 'School year not found.' } },
            { status: 404 },
          )
        }
        if (!target.owned_by_tenant) {
          return HttpResponse.json(
            { error: { code: 'SCHOOL_YEAR_FORBIDDEN', message: 'Not editable' } },
            { status: 403 },
          )
        }
        if (typeof payload.version !== 'number') {
          return HttpResponse.json(
            {
              error: {
                code: 'SCHOOL_YEAR_INVALID_PATCH',
                message: 'version is required.',
              },
            },
            { status: 400 },
          )
        }
        if (payload.version !== target.version) {
          return HttpResponse.json(
            {
              error: {
                code: 'SCHOOL_YEAR_VERSION_CONFLICT',
                message: 'This school year has changed. Refresh and try again.',
              },
            },
            { status: 409 },
          )
        }
        const currentYear = new Date().getFullYear()
        if (payload.is_active) {
          if (target.is_active) {
            return HttpResponse.json(
              {
                error: {
                  code: 'SCHOOL_YEAR_INVALID_PATCH',
                  message: 'No changes were requested.',
                },
              },
              { status: 400 },
            )
          }
          if (target.year_start <= currentYear - 2) {
            return HttpResponse.json(
              {
                error: {
                  code: 'SCHOOL_YEAR_PAST',
                  message: 'Past school years cannot be reactivated.',
                },
              },
              { status: 400 },
            )
          }
          target.is_active = true
        } else {
          if (!target.is_active) {
            return HttpResponse.json(
              {
                error: {
                  code: 'SCHOOL_YEAR_INACTIVE',
                  message: 'Inactive school years cannot be edited.',
                },
              },
              { status: 409 },
            )
          }
          target.is_active = false
        }
        target.version += 1
        return HttpResponse.json(target, { status: 200 })
      },
    ),
  ]
}

function serializePeriod(period: PeriodStub) {
  const templateSetup =
    period.template_setup ?? buildTemplateSetupFromAssignments(period.template_assignments)
  const snapshot = period.summary_snapshot ?? {
    school_year_label: period.school_year_label,
    semester: period.semester,
    term_label: period.term_label,
    modality_label: period.modality_label,
    assessment_period: period.assessment_period,
    start_at: period.start_at,
    end_at: period.end_at,
    notification_enabled: period.notification_enabled,
    template_setup: templateSetup,
    assignments: period.template_assignments,
  }
  return {
    ...period,
    template_setup: templateSetup,
    summary_snapshot: snapshot,
    evaluator_counts: { students: 0, department_heads: 0 },
    usage_metrics: { pending_tasks: 0, submitted: 0 },
  }
}

function buildPagination<T>(
  collection: T[],
  options?: { page?: number; pageSize?: number },
): {
  data: T[]
  pagination: { page: number; page_size: number; total_items: number; total_pages: number }
} {
  const page = Math.max(1, options?.page ?? 1)
  const pageSize = Math.max(1, options?.pageSize ?? Math.max(collection.length, 1))
  const totalItems = collection.length
  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / pageSize)
  const start = (page - 1) * pageSize
  const data = collection.slice(start, start + pageSize)

  return {
    data,
    pagination: {
      page,
      page_size: pageSize,
      total_items: totalItems,
      total_pages: totalPages,
    },
  }
}

function resolveTermLabel(termId: number): string {
  const term = resolveTermRecord(termId)
  if (term) {
    return `${term.year.label} · ${term.term.label}`
  }
  return `Term ${termId}`
}

function resolveTermRecord(termId: number): { year: SchoolYearState; term: TermState } | null {
  for (const year of schoolYearState) {
    const term = year.terms.find((item) => item.id === termId)
    if (term) {
      return { year, term }
    }
  }
  return null
}

function resolveSchoolYearIdForTerm(termId: number): number | null {
  return resolveTermRecord(termId)?.year.id ?? null
}

function resolveModalityLabel(modalityId: number): string {
  const modality = academicModalities.find((item) => item.id === modalityId)
  return modality?.label ?? 'Face-to-Face'
}

function buildAssignmentsFromTemplateSetup(
  templateSetup:
    | {
        mode: 'shared'
        shared_template_id: number
      }
    | {
        mode: 'separate'
        student_template_id: number
        department_head_template_id: number
      },
): Array<{ role: PeriodAssignmentStub['role']; template_id: number }> {
  if (templateSetup.mode === 'shared') {
    return [
      { role: 'student', template_id: templateSetup.shared_template_id },
      { role: 'department_head', template_id: templateSetup.shared_template_id },
    ]
  }
  return [
    { role: 'student', template_id: templateSetup.student_template_id },
    {
      role: 'department_head',
      template_id: templateSetup.department_head_template_id,
    },
  ]
}

export function resetEvaluationTestState(): void {
  evaluationState = JSON.parse(JSON.stringify(defaultEvaluationState))
  resetAcademicReferenceState()
}
