import type { HttpHandler } from 'msw'
import { http, HttpResponse } from 'msw'

import type {
  EvaluationDraftResponseInput,
  EvaluationExecutionRole,
  EvaluationExecutionOverviewResult,
  EvaluationHistoryDetail,
  EvaluationHistoryListItem,
  EvaluationOverviewPeriod,
  EvaluationPendingDetail,
  EvaluationPendingListItem,
  EvaluationSubmitResult,
  EvaluationSubmitRequest,
  EvaluationSubmissionItemRead,
  EvaluationTemplateSnapshot,
} from '@/api/evaluations/execution'
import { getTestApiBase } from '@/test/api'

const API_BASE_URL = `${getTestApiBase()}/api/v1`

type MockTask = {
  item: EvaluationPendingListItem
  detail: Omit<EvaluationPendingDetail, keyof EvaluationPendingListItem>
}

type MockHistoryRecord = {
  listItem: EvaluationHistoryListItem
  detail: Omit<EvaluationHistoryDetail, keyof EvaluationHistoryListItem>
}

type ExecutionState = {
  overviewByRole: Record<EvaluationExecutionRole, EvaluationExecutionOverviewResult>
  pendingByRole: Record<EvaluationExecutionRole, MockTask[]>
  historyByRole: Record<EvaluationExecutionRole, MockHistoryRecord[]>
  nextSubmissionId: number
}

const studentTemplate: EvaluationTemplateSnapshot = {
  template_id: 1001,
  template_version_id: 2001,
  template_name: 'Student Faculty Evaluation',
  intended_evaluator: 'student',
  likert_scale: '5_point',
  questions: [
    {
      id: 11,
      criterion_id: 1,
      criterion_title: 'Instruction Clarity',
      type: 'likert',
      prompt: 'Explains lessons clearly.',
      placeholder: null,
      is_required: true,
      order_index: 0,
    },
    {
      id: 12,
      criterion_id: 1,
      criterion_title: 'Instruction Clarity',
      type: 'likert',
      prompt: 'Connects concepts to real examples.',
      placeholder: null,
      is_required: true,
      order_index: 1,
    },
    {
      id: 13,
      criterion_id: null,
      criterion_title: null,
      type: 'open_ended',
      prompt: 'What helped or hindered your learning the most?',
      placeholder: 'Share a specific example.',
      is_required: true,
      order_index: 2,
    },
  ],
}

const departmentHeadTemplate: EvaluationTemplateSnapshot = {
  template_id: 1002,
  template_version_id: 2002,
  template_name: 'Department Head Faculty Evaluation',
  intended_evaluator: 'department_head',
  likert_scale: '4_point',
  questions: [
    {
      id: 21,
      criterion_id: 2,
      criterion_title: 'Leadership',
      type: 'likert',
      prompt: 'Provides clear academic direction.',
      placeholder: null,
      is_required: true,
      order_index: 0,
    },
    {
      id: 22,
      criterion_id: 2,
      criterion_title: 'Leadership',
      type: 'likert',
      prompt: 'Supports faculty development goals.',
      placeholder: null,
      is_required: true,
      order_index: 1,
    },
    {
      id: 23,
      criterion_id: null,
      criterion_title: null,
      type: 'open_ended',
      prompt: 'Which department-level actions should continue next term?',
      placeholder: 'Highlight the most effective practices.',
      is_required: true,
      order_index: 2,
    },
  ],
}

function buildSubmissionItems(
  template: EvaluationTemplateSnapshot,
  responses: EvaluationDraftResponseInput[],
): EvaluationSubmissionItemRead[] {
  return template.questions
    .filter((question) => responses.some((response) => response.question_id === question.id))
    .map((question) => {
      const response = responses.find((item) => item.question_id === question.id)
      return {
        question_id: question.id,
        question_prompt: question.prompt,
        criterion_title: question.criterion_title ?? null,
        response_type: question.type,
        likert_value: response?.likert_value ?? null,
        text_value: response?.text_value ?? null,
      }
    })
}

function buildStudentPendingTask(): MockTask {
  const item: EvaluationPendingListItem = {
    evaluation_id: 501,
    role: 'student',
    status: 'pending',
    faculty: {
      id: 41,
      display_name: 'Prof. Elena Rivera',
      department_id: 7,
      department_name: 'College of Computer Studies',
    },
    period: {
      id: 61,
      term_id: 4,
      semester: '1st Semester',
      school_year_label: 'AY 2025 - 2026',
      modality_id: 2,
      modality_label: 'Face-to-Face',
      assessment_period: 'midterm',
      start_at: '2026-03-20T08:00:00+08:00',
      end_at: '2026-04-20T17:00:00+08:00',
      due_at: '2026-04-20T17:00:00+08:00',
    },
    subject: {
      id: 81,
      subject_name_abbreviated: 'IT-CPSTONE40',
      subject_full_name: 'Capstone Project 4.0',
    },
    subject_offering: {
      id: 91,
      edp_code: '44760',
      subject_type: 'lecture',
      start_time: '08:00:00',
      end_time: '09:30:00',
      days: 'Mon,Wed',
      room: 'RM-302',
    },
    progress_pct: 0,
    draft_saved_at: null,
  }

  return {
    item,
    detail: {
      template: studentTemplate,
      draft: null,
      can_submit: true,
    },
  }
}

function buildDepartmentHeadPendingTask(): MockTask {
  const item: EvaluationPendingListItem = {
    evaluation_id: 601,
    role: 'department_head',
    status: 'pending',
    faculty: {
      id: 42,
      display_name: 'Dr. Mateo Santos',
      department_id: 7,
      department_name: 'College of Computer Studies',
    },
    period: {
      id: 62,
      term_id: 4,
      semester: '1st Semester',
      school_year_label: 'AY 2025 - 2026',
      modality_id: 2,
      modality_label: 'Face-to-Face',
      assessment_period: 'midterm',
      start_at: '2026-03-20T08:00:00+08:00',
      end_at: '2026-04-20T17:00:00+08:00',
      due_at: '2026-04-20T17:00:00+08:00',
    },
    subject: null,
    subject_offering: null,
    progress_pct: 0,
    draft_saved_at: null,
  }

  return {
    item,
    detail: {
      template: departmentHeadTemplate,
      draft: null,
      can_submit: true,
    },
  }
}

function buildStudentHistoryRecord(): MockHistoryRecord {
  const responses: EvaluationDraftResponseInput[] = [
    { question_id: 11, likert_value: 5 },
    { question_id: 12, likert_value: 4 },
    {
      question_id: 13,
      text_value:
        'The instructor used practical examples and timely coaching that made the difficult concepts much easier to apply in class.',
    },
  ]
  const listItem: EvaluationHistoryListItem = {
    submission_id: 701,
    evaluation_id: 401,
    role: 'student',
    faculty: {
      id: 51,
      display_name: 'Prof. Alicia Gomez',
      department_id: 7,
      department_name: 'College of Computer Studies',
    },
    period: {
      id: 63,
      term_id: 2,
      semester: '2nd Semester',
      school_year_label: 'AY 2024 - 2025',
      modality_id: 2,
      modality_label: 'Face-to-Face',
      assessment_period: 'final',
      start_at: '2025-02-10T08:00:00+08:00',
      end_at: '2025-03-10T17:00:00+08:00',
      due_at: '2025-03-10T17:00:00+08:00',
    },
    subject: {
      id: 82,
      subject_name_abbreviated: 'IT-ELECT3',
      subject_full_name: 'Information Technology Elective 3',
    },
    subject_offering: {
      id: 92,
      edp_code: '44736',
      subject_type: 'lecture',
      start_time: '10:00:00',
      end_time: '11:30:00',
      days: 'Tue,Thu',
      room: 'LAB-201',
    },
    submitted_at: '2025-03-01T10:15:00+08:00',
  }

  return {
    listItem,
    detail: {
      template: studentTemplate,
      items_detail: buildSubmissionItems(studentTemplate, responses),
    },
  }
}

function buildDepartmentHeadHistoryRecord(): MockHistoryRecord {
  const responses: EvaluationDraftResponseInput[] = [
    { question_id: 21, likert_value: 4 },
    { question_id: 22, likert_value: 4 },
    {
      question_id: 23,
      text_value:
        'The regular faculty mentoring checkpoints and shared planning sessions should continue because they kept the department aligned throughout the term.',
    },
  ]
  const listItem: EvaluationHistoryListItem = {
    submission_id: 801,
    evaluation_id: 402,
    role: 'department_head',
    faculty: {
      id: 52,
      display_name: 'Dr. Sofia Lim',
      department_id: 7,
      department_name: 'College of Computer Studies',
    },
    period: {
      id: 64,
      term_id: 2,
      semester: '2nd Semester',
      school_year_label: 'AY 2024 - 2025',
      modality_id: 2,
      modality_label: 'Face-to-Face',
      assessment_period: 'final',
      start_at: '2025-02-10T08:00:00+08:00',
      end_at: '2025-03-10T17:00:00+08:00',
      due_at: '2025-03-10T17:00:00+08:00',
    },
    subject: null,
    subject_offering: null,
    submitted_at: '2025-03-04T09:30:00+08:00',
  }

  return {
    listItem,
    detail: {
      template: departmentHeadTemplate,
      items_detail: buildSubmissionItems(departmentHeadTemplate, responses),
    },
  }
}

function overviewPeriodFromPendingTask(task: MockTask): EvaluationOverviewPeriod {
  return {
    period_id: task.item.period.id,
    school_year_label: task.item.period.school_year_label ?? null,
    semester: task.item.period.semester,
    assessment_period: task.item.period.assessment_period,
    modality_label: task.item.period.modality_label ?? null,
    template_mode: 'separate',
    start_at: task.item.period.start_at,
    end_at: task.item.period.end_at,
    state: 'active',
  }
}

function buildUpcomingPeriods(
  role: EvaluationExecutionRole,
  basePeriodId: number,
): EvaluationOverviewPeriod[] {
  const roleOffset = role === 'student' ? 0 : 100
  return [
    {
      period_id: basePeriodId + roleOffset + 1,
      school_year_label: 'AY 2026 - 2027',
      semester: '1st Semester',
      assessment_period: 'midterm',
      modality_label: 'Face-to-Face',
      template_mode: 'separate',
      start_at: '2026-05-10T08:00:00+08:00',
      end_at: '2026-05-20T17:00:00+08:00',
      state: 'scheduled',
    },
    {
      period_id: basePeriodId + roleOffset + 2,
      school_year_label: 'AY 2026 - 2027',
      semester: '1st Semester',
      assessment_period: 'final',
      modality_label: 'Face-to-Face',
      template_mode: 'separate',
      start_at: '2026-06-15T08:00:00+08:00',
      end_at: '2026-06-25T17:00:00+08:00',
      state: 'scheduled',
    },
    {
      period_id: basePeriodId + roleOffset + 3,
      school_year_label: 'AY 2026 - 2027',
      semester: '2nd Semester',
      assessment_period: 'midterm',
      modality_label: 'Online',
      template_mode: 'shared',
      start_at: '2026-08-05T08:00:00+08:00',
      end_at: '2026-08-15T17:00:00+08:00',
      state: 'scheduled',
    },
  ]
}

function buildDefaultOverviewState(): Record<
  EvaluationExecutionRole,
  EvaluationExecutionOverviewResult
> {
  const studentTask = buildStudentPendingTask()
  const departmentHeadTask = buildDepartmentHeadPendingTask()

  return {
    student: {
      role: 'student',
      active_periods: [overviewPeriodFromPendingTask(studentTask)],
      recently_ended_period: null,
      upcoming_periods: buildUpcomingPeriods('student', 900),
    },
    department_head: {
      role: 'department_head',
      active_periods: [overviewPeriodFromPendingTask(departmentHeadTask)],
      recently_ended_period: null,
      upcoming_periods: buildUpcomingPeriods('department_head', 1000),
    },
  }
}

function createDefaultExecutionState(): ExecutionState {
  return {
    overviewByRole: buildDefaultOverviewState(),
    pendingByRole: {
      student: [buildStudentPendingTask()],
      department_head: [buildDepartmentHeadPendingTask()],
    },
    historyByRole: {
      student: [buildStudentHistoryRecord()],
      department_head: [buildDepartmentHeadHistoryRecord()],
    },
    nextSubmissionId: 900,
  }
}

let executionState: ExecutionState = createDefaultExecutionState()

function paginate<T>(items: T[], page: number, pageSize: number) {
  const safePage = Math.max(1, page)
  const safePageSize = Math.max(1, pageSize)
  const totalItems = items.length
  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / safePageSize)
  const startIndex = (safePage - 1) * safePageSize
  return {
    items: items.slice(startIndex, startIndex + safePageSize),
    pagination: {
      page: safePage,
      page_size: safePageSize,
      total_items: totalItems,
      total_pages: totalPages,
    },
  }
}

function buildPendingListResult(
  items: EvaluationPendingListItem[],
  page: number,
  pageSize: number,
) {
  const paginated = paginate(items, page, pageSize)
  return {
    ...paginated,
    items: paginated.items,
    pagination: paginated.pagination,
  }
}

function buildHistoryListResult(
  items: EvaluationHistoryListItem[],
  page: number,
  pageSize: number,
) {
  const paginated = paginate(items, page, pageSize)
  return {
    ...paginated,
    items: paginated.items,
    pagination: paginated.pagination,
    filters: {
      school_year_labels: Array.from(
        new Set(items.map((item) => item.period.school_year_label).filter(Boolean)),
      ),
      semesters: Array.from(new Set(items.map((item) => item.period.semester).filter(Boolean))),
      assessment_periods: Array.from(
        new Set(items.map((item) => item.period.assessment_period).filter(Boolean)),
      ) as Array<'midterm' | 'final'>,
    },
  }
}

function getRoleFromRequest(url: URL): EvaluationExecutionRole {
  const role = url.searchParams.get('role')
  return role === 'department_head' ? 'department_head' : 'student'
}

function findPendingTask(
  evaluationId: number,
): { role: EvaluationExecutionRole; task: MockTask } | null {
  for (const role of ['student', 'department_head'] as const) {
    const task = executionState.pendingByRole[role].find(
      (item) => item.item.evaluation_id === evaluationId,
    )
    if (task) {
      return { role, task }
    }
  }
  return null
}

function findHistoryRecord(
  submissionId: number,
): { role: EvaluationExecutionRole; record: MockHistoryRecord } | null {
  for (const role of ['student', 'department_head'] as const) {
    const record = executionState.historyByRole[role].find(
      (item) => item.listItem.submission_id === submissionId,
    )
    if (record) {
      return { role, record }
    }
  }
  return null
}

function buildPendingDetail(task: MockTask): EvaluationPendingDetail {
  return {
    ...task.item,
    ...task.detail,
  }
}

function buildHistoryDetail(record: MockHistoryRecord): EvaluationHistoryDetail {
  return {
    ...record.listItem,
    ...record.detail,
  }
}

function errorResponse(status: number, code: string, message: string) {
  return HttpResponse.json(
    {
      error: { code, message },
      requestId: 'test-request-id',
    },
    { status },
  )
}

function updateDraftState(
  task: MockTask,
  responses: EvaluationDraftResponseInput[],
  progressPct: number,
) {
  const draftSavedAt = new Date().toISOString()
  task.item.status = 'started'
  task.item.progress_pct = progressPct
  task.item.draft_saved_at = draftSavedAt
  task.detail.draft = {
    task_id: task.item.evaluation_id,
    responses,
    progress_pct: progressPct,
    started_at: task.detail.draft?.started_at ?? new Date().toISOString(),
    draft_saved_at: draftSavedAt,
  }
  return task.detail.draft
}

function submissionFromTask(
  role: EvaluationExecutionRole,
  task: MockTask,
  payload: EvaluationSubmitRequest,
): MockHistoryRecord {
  const submittedAt = new Date().toISOString()
  const template = task.detail.template
  const listItem: EvaluationHistoryListItem = {
    submission_id: executionState.nextSubmissionId++,
    evaluation_id: task.item.evaluation_id,
    role,
    faculty: task.item.faculty,
    period: task.item.period,
    subject: task.item.subject ?? null,
    subject_offering: task.item.subject_offering ?? null,
    submitted_at: submittedAt,
  }

  return {
    listItem,
    detail: {
      template,
      items_detail: buildSubmissionItems(template, payload.responses),
    },
  }
}

function buildAllowSubmitResult(
  evaluationId: number,
  submissionId: number,
  submittedAt: string,
): EvaluationSubmitResult {
  return {
    outcome: 'submitted',
    submission_id: submissionId,
    evaluation_id: evaluationId,
    submitted_at: submittedAt,
    status: 'submitted',
    validation: {
      version: 2,
      outcome: 'allow',
      total_score: 0,
      submission_flags: [],
      triggered_rules: [],
      question_issues: {},
      validated_at: submittedAt,
    },
  }
}

export function getEvaluationExecutionHandlers(): HttpHandler[] {
  return [
    http.get(`${API_BASE_URL}/me/evaluations/overview`, ({ request }) => {
      const url = new URL(request.url)
      const role = getRoleFromRequest(url)
      return HttpResponse.json(executionState.overviewByRole[role], { status: 200 })
    }),

    http.get(`${API_BASE_URL}/me/evaluations/pending`, ({ request }) => {
      const url = new URL(request.url)
      const role = getRoleFromRequest(url)
      const page = Number(url.searchParams.get('page') ?? '1')
      const pageSize = Number(url.searchParams.get('page_size') ?? '20')
      const query = url.searchParams.get('q')?.trim().toLowerCase() ?? ''
      const items = executionState.pendingByRole[role]
        .map((item) => item.item)
        .filter((item) => {
          if (!query) {
            return true
          }
          return [
            item.faculty.display_name,
            item.subject?.subject_name_abbreviated ?? '',
            item.subject?.subject_full_name ?? '',
            item.subject_offering?.edp_code ?? '',
            item.period.school_year_label ?? '',
            item.period.semester,
          ]
            .join(' ')
            .toLowerCase()
            .includes(query)
        })
      return HttpResponse.json(buildPendingListResult(items, page, pageSize), { status: 200 })
    }),

    http.get(`${API_BASE_URL}/me/evaluations/pending/:evaluationId`, ({ params }) => {
      const evaluationId = Number(params.evaluationId)
      const match = findPendingTask(evaluationId)
      if (!match) {
        return errorResponse(404, 'EVALUATION_NOT_FOUND', 'Evaluation task not found.')
      }
      return HttpResponse.json(buildPendingDetail(match.task), { status: 200 })
    }),

    http.put(
      `${API_BASE_URL}/me/evaluations/pending/:evaluationId/draft`,
      async ({ params, request }) => {
        const evaluationId = Number(params.evaluationId)
        const match = findPendingTask(evaluationId)
        if (!match) {
          return errorResponse(404, 'EVALUATION_NOT_FOUND', 'Evaluation task not found.')
        }
        const payload = (await request.json()) as {
          responses?: EvaluationDraftResponseInput[]
          progress_pct?: number
        }
        const responses = payload.responses ?? []
        const draft = updateDraftState(match.task, responses, payload.progress_pct ?? 0)
        return HttpResponse.json(draft, { status: 200 })
      },
    ),

    http.delete(`${API_BASE_URL}/me/evaluations/pending/:evaluationId/draft`, ({ params }) => {
      const evaluationId = Number(params.evaluationId)
      const match = findPendingTask(evaluationId)
      if (!match) {
        return errorResponse(404, 'EVALUATION_NOT_FOUND', 'Evaluation task not found.')
      }
      match.task.item.status = 'pending'
      match.task.item.progress_pct = 0
      match.task.item.draft_saved_at = null
      match.task.detail.draft = null
      return HttpResponse.json(
        {
          task_id: evaluationId,
          discarded: true,
        },
        { status: 200 },
      )
    }),

    http.post(
      `${API_BASE_URL}/me/evaluations/pending/:evaluationId/submission`,
      async ({ params, request }) => {
        const evaluationId = Number(params.evaluationId)
        const match = findPendingTask(evaluationId)
        if (!match) {
          return errorResponse(404, 'EVALUATION_NOT_FOUND', 'Evaluation task not found.')
        }
        const payload = (await request.json()) as EvaluationSubmitRequest
        const newRecord = submissionFromTask(match.role, match.task, payload)
        executionState.historyByRole[match.role].unshift(newRecord)
        executionState.pendingByRole[match.role] = executionState.pendingByRole[match.role].filter(
          (item) => item.item.evaluation_id !== evaluationId,
        )
        return HttpResponse.json(
          buildAllowSubmitResult(
            evaluationId,
            newRecord.listItem.submission_id,
            newRecord.listItem.submitted_at,
          ),
          { status: 201 },
        )
      },
    ),

    http.get(`${API_BASE_URL}/me/evaluations/history`, ({ request }) => {
      const url = new URL(request.url)
      const role = getRoleFromRequest(url)
      const page = Number(url.searchParams.get('page') ?? '1')
      const pageSize = Number(url.searchParams.get('page_size') ?? '20')
      const query = url.searchParams.get('q')?.trim().toLowerCase() ?? ''
      const schoolYearLabel = url.searchParams.get('school_year_label')?.trim() ?? ''
      const semester = url.searchParams.get('semester')?.trim() ?? ''
      const assessmentPeriod = url.searchParams.get('assessment_period')?.trim() ?? ''
      const items = executionState.historyByRole[role]
        .map((item) => item.listItem)
        .filter((item) => {
          if (schoolYearLabel && (item.period.school_year_label ?? '') !== schoolYearLabel) {
            return false
          }
          if (semester && item.period.semester !== semester) {
            return false
          }
          if (assessmentPeriod && item.period.assessment_period !== assessmentPeriod) {
            return false
          }
          if (!query) {
            return true
          }
          return [
            item.faculty.display_name,
            item.subject?.subject_name_abbreviated ?? '',
            item.subject?.subject_full_name ?? '',
            item.subject_offering?.edp_code ?? '',
            item.period.school_year_label ?? '',
            item.period.semester,
          ]
            .join(' ')
            .toLowerCase()
            .includes(query)
        })
      return HttpResponse.json(buildHistoryListResult(items, page, pageSize), { status: 200 })
    }),

    http.get(`${API_BASE_URL}/me/evaluations/history/:submissionId`, ({ params }) => {
      const submissionId = Number(params.submissionId)
      const match = findHistoryRecord(submissionId)
      if (!match) {
        return errorResponse(404, 'EVALUATION_NOT_FOUND', 'Evaluation submission not found.')
      }
      return HttpResponse.json(buildHistoryDetail(match.record), { status: 200 })
    }),
  ]
}

export function mutateEvaluationExecutionState(mutator: (state: ExecutionState) => void): void {
  mutator(executionState)
}

export function resetEvaluationExecutionState(): void {
  executionState = createDefaultExecutionState()
}
