import type { HttpHandler } from 'msw'
import { http, HttpResponse } from 'msw'

import type {
  AISuggestionSavedRunDetail,
  AISuggestionSavedRunListResponse,
  DepartmentHeadAISuggestionFacultyOptionsResponse,
  DepartmentHeadAISuggestionsGenerateResponse,
  FacultyAISuggestionsGenerateResponse,
} from '@/api/evaluations/ai-suggestions'
import type {
  DepartmentDashboardResponse,
  DepartmentOverviewResponse,
  DepartmentRecordsResponse,
  DepartmentSummaryResponse,
  DepartmentTemplateDetailResponse,
  FacultyDashboardResponse,
  FacultyOverviewResponse,
  FacultyRecordsResponse,
  FacultySummaryResponse,
  FacultyTemplateDetailResponse,
  AnalysisResultEvaluatorSource,
  UniversityDashboardResponse,
  UniversityOverviewResponse,
  UniversityRecordsResponse,
  UniversitySummaryResponse,
  UniversityTemplateDetailResponse,
} from '@/api/evaluations/analysis'
import type {
  FacultyDirectoryDetailResponse,
  FacultyDirectoryListItem,
  FacultyDirectoryListResponse,
  FacultyDirectoryResolvedReportContext,
} from '@/api/evaluations/faculty-directory'
import type { ReportSummaryPreviewResponse } from '@/api/evaluations/reports'
import { getTestApiBase } from '@/test/api'

const API_BASE_URL = `${getTestApiBase()}/api/v1`
const MANILA_TIME_ZONE = 'Asia/Manila'
const MOCK_ASSIGNMENT_SERVER_NOW = '2026-03-24T08:00:00+08:00'
const MOCK_ASSIGNMENT_MIN_START_LEAD_HOURS = 2
const MOCK_ASSIGNMENT_ACTION_LOCK_MINUTES = 30
const MOCK_ASSIGNMENT_DEFAULT_START_TIME = '06:00'
const MOCK_ASSIGNMENT_DEFAULT_END_TIME = '23:59'
const MOCK_ASSIGNMENT_MIN_END_OFFSET_DAYS = 3
const MOCK_ASSIGNMENT_MAX_WINDOW_DAYS = 365
const ARCHIVE_ASSIGNMENT_CONFIRMATION_PHRASE = 'Archive Assignment'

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

function roundToMinute(value: Date): Date {
  const next = new Date(value)
  next.setSeconds(0, 0)
  return next
}

function getManilaDateParts(value: Date): {
  year: string
  month: string
  day: string
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: MANILA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value)

  const year = parts.find((part) => part.type === 'year')?.value
  const month = parts.find((part) => part.type === 'month')?.value
  const day = parts.find((part) => part.type === 'day')?.value
  if (!year || !month || !day) {
    throw new Error('Unable to resolve Manila date parts.')
  }
  return { year, month, day }
}

function addCalendarDays(
  value: {
    year: string
    month: string
    day: string
  },
  days: number,
): {
  year: string
  month: string
  day: string
} {
  const next = new Date(Date.UTC(Number(value.year), Number(value.month) - 1, Number(value.day)))
  next.setUTCDate(next.getUTCDate() + days)
  return {
    year: String(next.getUTCFullYear()),
    month: String(next.getUTCMonth() + 1).padStart(2, '0'),
    day: String(next.getUTCDate()).padStart(2, '0'),
  }
}

function buildMinimumMockAssignmentEnd(startAtIso: string): {
  date: Date
  iso: string
} {
  const startAt = new Date(startAtIso)
  const startDate = getManilaDateParts(startAt)
  const minimumEndDate = addCalendarDays(startDate, MOCK_ASSIGNMENT_MIN_END_OFFSET_DAYS)
  const iso = `${minimumEndDate.year}-${minimumEndDate.month}-${minimumEndDate.day}T${MOCK_ASSIGNMENT_DEFAULT_END_TIME}:00+08:00`
  return {
    date: new Date(iso),
    iso,
  }
}

function buildAssignmentValidationError(
  startAtIso: string,
  endAtIso: string,
  options?: {
    enforceLiveStartRules?: boolean
  },
): {
  error: {
    code: string
    message: string
    meta?: Record<string, unknown>
  }
} | null {
  const startAt = new Date(startAtIso)
  const endAt = new Date(endAtIso)

  if (startAt.getTime() >= endAt.getTime()) {
    return {
      error: {
        code: 'ASSIGNMENT_WINDOW_INVALID',
        message: 'The assignment end time must be later than the start time.',
      },
    }
  }

  if (endAt.getTime() - startAt.getTime() > MOCK_ASSIGNMENT_MAX_WINDOW_DAYS * 24 * 60 * 60 * 1000) {
    return {
      error: {
        code: 'ASSIGNMENT_WINDOW_TOO_LONG',
        message: `Assignments cannot stay open for more than ${MOCK_ASSIGNMENT_MAX_WINDOW_DAYS} days.`,
      },
    }
  }

  const currentTime = roundToMinute(new Date(MOCK_ASSIGNMENT_SERVER_NOW))
  if (options?.enforceLiveStartRules !== false) {
    if (startAt.getTime() < currentTime.getTime()) {
      return {
        error: {
          code: 'ASSIGNMENT_START_IN_PAST',
          message: 'Assignments cannot start in the past.',
        },
      }
    }

    const minimumStartAt = new Date(
      currentTime.getTime() + MOCK_ASSIGNMENT_MIN_START_LEAD_HOURS * 60 * 60 * 1000,
    )
    if (startAt.getTime() < minimumStartAt.getTime()) {
      return {
        error: {
          code: 'ASSIGNMENT_START_TOO_SOON',
          message: `Assignments must start at least ${MOCK_ASSIGNMENT_MIN_START_LEAD_HOURS} hours from now.`,
        },
      }
    }
  }

  const minimumEnd = buildMinimumMockAssignmentEnd(startAtIso)
  if (endAt.getTime() < minimumEnd.date.getTime()) {
    return {
      error: {
        code: 'ASSIGNMENT_END_TOO_SOON',
        message: `Assignments must end no earlier than ${MOCK_ASSIGNMENT_MIN_END_OFFSET_DAYS} days after the start date at ${MOCK_ASSIGNMENT_DEFAULT_END_TIME} PST.`,
        meta: { minimum_end_at: minimumEnd.iso },
      },
    }
  }

  return null
}

function buildPlannerOccupancy() {
  const occupiedPeriods = evaluationState.periods.filter((period) => period.state !== 'archived')
  return {
    occupied_slots: occupiedPeriods.map((period) => {
      const schoolYear = schoolYearState.find((year) => year.id === period.school_year_id)
      return {
        school_year_id: period.school_year_id,
        school_year_label: period.school_year_label,
        year_start: schoolYear?.year_start ?? Number(period.school_year_label.slice(3, 7)),
        year_end: schoolYear?.year_end ?? Number(period.school_year_label.slice(-4)),
        term_id: period.term_id,
        semester: period.semester,
        assessment_period: period.assessment_period,
        period_id: period.id,
      }
    }),
    occupied_windows: occupiedPeriods.map((period) => {
      const schoolYear = schoolYearState.find((year) => year.id === period.school_year_id)
      return {
        school_year_id: period.school_year_id,
        school_year_label: period.school_year_label,
        year_start: schoolYear?.year_start ?? Number(period.school_year_label.slice(3, 7)),
        year_end: schoolYear?.year_end ?? Number(period.school_year_label.slice(-4)),
        term_id: period.term_id,
        semester: period.semester,
        assessment_period: period.assessment_period,
        period_id: period.id,
        start_at: period.start_at,
        end_at: period.end_at,
      }
    }),
  }
}

type TermState = {
  id: number
  semester: '1st Semester' | '2nd Semester' | 'Summer'
  label: string
}

const TERM_SEMESTER_OPTIONS: TermState['semester'][] = ['1st Semester', '2nd Semester', 'Summer']
const ASSIGNMENT_SEMESTER_SORT_ORDER: Record<TermState['semester'], number> = {
  Summer: 0,
  '2nd Semester': 1,
  '1st Semester': 2,
}
const ASSIGNMENT_ASSESSMENT_SORT_ORDER = {
  final: 0,
  midterm: 1,
} as const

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
    owned_by_tenant: true,
    source: 'tenant',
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
    owned_by_tenant: true,
    source: 'tenant',
    terms: [
      { id: 4, semester: '1st Semester', label: '1st Semester' },
      { id: 5, semester: '2nd Semester', label: '2nd Semester' },
      { id: 6, semester: 'Summer', label: 'Summer' },
    ],
  },
  {
    id: 3,
    year_start: 2027,
    year_end: 2028,
    label: 'AY 2027 - 2028',
    is_active: true,
    version: 1,
    owned_by_tenant: true,
    source: 'tenant',
    terms: [
      { id: 7, semester: '1st Semester', label: '1st Semester' },
      { id: 8, semester: '2nd Semester', label: '2nd Semester' },
      { id: 9, semester: 'Summer', label: 'Summer' },
    ],
  },
]

let schoolYearState: SchoolYearState[] = JSON.parse(JSON.stringify(defaultSchoolYears))

function cloneDefaultSchoolYears(): SchoolYearState[] {
  return JSON.parse(JSON.stringify(defaultSchoolYears))
}

function resetAcademicReferenceState(): void {
  schoolYearState = cloneDefaultSchoolYears()
}

function createDefaultFacultyAnalysisSummary(): FacultySummaryResponse {
  return {
    scope: {
      scope: 'faculty',
      faculty_id: 45,
      faculty_name: 'Prof. Clara Dizon',
      department_id: 12,
      department_name: 'College of Computer Studies',
    },
    period: {
      period_id: 300,
      run_id: 901,
      period_label: 'AY 2025-2026 • 2nd Semester • Final',
      school_year_label: 'AY 2025-2026',
      semester: '2nd Semester',
      assessment_period: 'final',
      run_status: 'completed',
    },
    evaluator_source: {
      selected: 'combined',
      available: ['combined', 'student', 'department_head'],
    },
    incomplete_result_warning: {
      has_warning: false,
      run_status: null,
    },
    empty_state: {
      is_empty: false,
      reason: null,
    },
    summary: {
      overall_score: 0.842,
      quantitative_score_normalized: 0.86,
      qualitative_score: 0.81,
      score_composition: 'composite',
      dominant_sentiment: 'positive',
      low_confidence_response_count: 2,
      partial_fallback: false,
    },
    collections: {
      criterion_scores: [
        { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.56 },
        { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.21 },
      ],
      sentiment_distribution: [
        { label: 'positive', count: 20, percentage: 71.4 },
        { label: 'neutral', count: 6, percentage: 21.4 },
        { label: 'negative', count: 2, percentage: 7.1 },
      ],
      keyword_summary: [
        { normalized_keyphrase: 'clear explanations', frequency: 8, sentiment_label: 'positive' },
        { normalized_keyphrase: 'timely feedback', frequency: 5, sentiment_label: 'positive' },
      ],
    },
  }
}

function createDefaultFacultyAnalysisRecords(): FacultyRecordsResponse {
  const records = [
    {
      period: {
        period_id: 300,
        run_id: 901,
        period_label: 'AY 2025-2026 • 2nd Semester • Finals',
        school_year_label: 'AY 2025-2026',
        semester: '2nd Semester',
        assessment_period: 'final',
        assessment_period_label: 'Finals',
        run_status: 'completed',
      },
      student_overall_score: 0.832,
      department_head_overall_score: 0.864,
      overall_score: 0.842,
    },
    {
      period: {
        period_id: 299,
        run_id: 900,
        period_label: 'AY 2025-2026 • 1st Semester • Midterm',
        school_year_label: 'AY 2025-2026',
        semester: '1st Semester',
        assessment_period: 'midterm',
        assessment_period_label: 'Midterm',
        run_status: 'completed_partial',
      },
      student_overall_score: 0.796,
      department_head_overall_score: 0.808,
      overall_score: 0.801,
    },
  ]
  return {
    scope: createDefaultFacultyAnalysisSummary().scope,
    empty_state: {
      is_empty: false,
      reason: null,
    },
    filters: {
      school_year_labels: ['AY 2025-2026'],
      semesters: ['2nd Semester', '1st Semester'],
      assessment_periods: ['final', 'midterm'],
    },
    pagination: {
      page: 1,
      page_size: 5,
      total_items: records.length,
      total_pages: 1,
    },
    records,
  }
}

function createDefaultDepartmentAnalysisSummary(): DepartmentSummaryResponse {
  return {
    scope: {
      scope: 'department',
      department_id: 12,
      department_name: 'College of Computer Studies',
    },
    period: createDefaultFacultyAnalysisSummary().period,
    evaluator_source: createDefaultFacultyAnalysisSummary().evaluator_source,
    incomplete_result_warning: {
      has_warning: false,
      run_status: null,
    },
    empty_state: {
      is_empty: false,
      reason: null,
    },
    summary: {
      overall_score: 0.802,
      faculty_evaluated_count: 3,
      faculty_total_count: 5,
      dominant_sentiment: 'positive',
      score_composition: 'composite',
    },
    collections: {
      criterion_scores: [
        { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.32 },
        { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.11 },
      ],
      faculty_results_preview: [
        {
          faculty_id: 45,
          faculty_name: 'Prof. Clara Dizon',
          overall_score: 0.842,
          quantitative_score_normalized: 0.86,
          qualitative_score: 0.81,
          dominant_sentiment: 'positive',
          score_composition: 'composite',
          low_confidence_response_count: 2,
          partial_fallback: false,
        },
      ],
    },
  }
}

function createDefaultDepartmentAnalysisRecords(): DepartmentRecordsResponse {
  const records = createDefaultFacultyAnalysisRecords().records.map((record) => ({
    period: record.period,
    overall_score: record.overall_score,
  }))
  return {
    scope: createDefaultDepartmentAnalysisSummary().scope,
    empty_state: {
      is_empty: false,
      reason: null,
    },
    filters: createDefaultFacultyAnalysisRecords().filters,
    pagination: {
      page: 1,
      page_size: 5,
      total_items: records.length,
      total_pages: 1,
    },
    records,
  }
}

function createDefaultUniversityAnalysisSummary(): UniversitySummaryResponse {
  return {
    scope: {
      scope: 'university',
      university_id: 9,
    },
    period: createDefaultFacultyAnalysisSummary().period,
    evaluator_source: createDefaultFacultyAnalysisSummary().evaluator_source,
    incomplete_result_warning: {
      has_warning: false,
      run_status: null,
    },
    empty_state: {
      is_empty: false,
      reason: null,
    },
    summary: {
      overall_score: 0.789,
      departments_evaluated_count: 4,
      departments_total_count: 6,
      total_faculty_evaluated: 21,
      dominant_sentiment: 'positive',
      score_composition: 'composite',
    },
    collections: {
      criterion_scores: [
        { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.18 },
        { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.03 },
      ],
      department_results_preview: [
        {
          department_id: 12,
          department_name: 'College of Computer Studies',
          overall_score: 0.802,
          faculty_evaluated_count: 3,
          faculty_total_count: 5,
          dominant_sentiment: 'positive',
          score_composition: 'composite',
        },
        {
          department_id: 18,
          department_name: 'College of Nursing',
          overall_score: 0.776,
          faculty_evaluated_count: 5,
          faculty_total_count: 6,
          dominant_sentiment: 'neutral',
          score_composition: 'composite',
        },
      ],
    },
  }
}

function createDefaultUniversityAnalysisRecords(): UniversityRecordsResponse {
  const records = createDefaultFacultyAnalysisRecords().records.map((record) => ({
    period: record.period,
    overall_score: record.overall_score,
  }))
  return {
    scope: createDefaultUniversityAnalysisSummary().scope,
    empty_state: {
      is_empty: false,
      reason: null,
    },
    filters: createDefaultFacultyAnalysisRecords().filters,
    pagination: {
      page: 1,
      page_size: 5,
      total_items: records.length,
      total_pages: 1,
    },
    records,
  }
}

function createDefaultStudentTextResponse(
  overrides: Partial<
    FacultyOverviewResponse['collections']['student_feedback']['positive'][number]
  > = {},
) {
  return {
    analysis_response_id: 701,
    evaluator_role: 'student' as const,
    text: 'Student kept line 1\nStudent kept line 2',
    sentiment_label: 'positive' as const,
    qualitative_score: 0.91,
    analysis_source: 'primary' as const,
    low_confidence: false,
    truncated: false,
    skipped: false,
    skip_reason: null,
    authored_by_current_user: false,
    keyphrases: [
      {
        keyphrase_text: 'clear explanations',
        normalized_keyphrase: 'clear explanations',
        sentiment_label: 'positive' as const,
      },
    ],
    ...overrides,
  }
}

function createDefaultDepartmentHeadTextResponse(
  overrides: Partial<
    FacultyOverviewResponse['collections']['department_head_remarks'][number]
  > = {},
) {
  return {
    analysis_response_id: 801,
    evaluator_role: 'department_head' as const,
    text: 'Department kept line 1\nDepartment kept line 2',
    sentiment_label: 'neutral' as const,
    qualitative_score: 0.63,
    analysis_source: 'primary' as const,
    low_confidence: false,
    truncated: false,
    skipped: false,
    skip_reason: null,
    authored_by_current_user: false,
    keyphrases: [
      {
        keyphrase_text: 'needs faster feedback',
        normalized_keyphrase: 'needs faster feedback',
        sentiment_label: 'neutral' as const,
      },
    ],
    ...overrides,
  }
}

function createDefaultFacultyAnalysisOverview(): FacultyOverviewResponse {
  return {
    scope: createDefaultFacultyAnalysisSummary().scope,
    period: createDefaultFacultyAnalysisSummary().period,
    incomplete_result_warning: {
      has_warning: false,
      run_status: null,
    },
    empty_state: {
      is_empty: false,
      reason: null,
    },
    summary: {
      academic_term_label: 'AY 2025-2026 • 2nd Semester • Finals',
      respondents_count: 28,
      overall_score: 0.842,
    },
    collections: {
      comparison_chart: {
        title: 'Your Score vs Department Average',
        items: [
          { label: 'Your Score', overall_score: 0.842, highlighted: true },
          { label: 'Department Average', overall_score: 0.816, highlighted: false },
        ],
        is_single_member_scope: false,
      },
      criteria_breakdown: {
        template_mode: 'separate',
        combined_sections: [
          {
            label: 'Student Evaluation',
            evaluator_source: 'student',
            criteria: [
              { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.51 },
              { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.33 },
            ],
          },
          {
            label: 'Department Head Evaluation',
            evaluator_source: 'department_head',
            criteria: [
              { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.68 },
              { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.49 },
            ],
          },
        ],
        student_sections: [
          {
            label: 'Student Evaluation',
            evaluator_source: 'student',
            criteria: [
              { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.51 },
              { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.33 },
            ],
          },
        ],
        department_head_sections: [
          {
            label: 'Department Head Evaluation',
            evaluator_source: 'department_head',
            criteria: [
              { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.68 },
              { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.49 },
            ],
          },
        ],
      },
      student_feedback: {
        positive: [createDefaultStudentTextResponse()],
        neutral: [
          createDefaultStudentTextResponse({
            analysis_response_id: 702,
            text: 'Student neutral line 1\nStudent neutral line 2',
            sentiment_label: 'neutral',
            qualitative_score: 0.58,
          }),
        ],
        negative: [
          createDefaultStudentTextResponse({
            analysis_response_id: 703,
            text: 'Student concern line 1\nStudent concern line 2',
            sentiment_label: 'negative',
            qualitative_score: 0.32,
          }),
        ],
      },
      department_head_remarks: [createDefaultDepartmentHeadTextResponse()],
      feedback: {
        positive: [],
        neutral: [],
        negative: [],
      },
    },
    available_departments: [],
    self_available: null,
  }
}

function createDefaultDepartmentAnalysisOverview(): DepartmentOverviewResponse {
  return {
    scope: createDefaultDepartmentAnalysisSummary().scope,
    period: createDefaultFacultyAnalysisSummary().period,
    incomplete_result_warning: {
      has_warning: false,
      run_status: null,
    },
    empty_state: {
      is_empty: false,
      reason: null,
    },
    summary: {
      academic_term_label: 'AY 2025-2026 • 2nd Semester • Finals',
      respondents_count: 124,
      overall_score: 0.802,
    },
    collections: {
      comparison_chart: {
        title: 'Department vs University Average',
        items: [
          { label: 'Department', overall_score: 0.802, highlighted: true },
          { label: 'University Average', overall_score: 0.789, highlighted: false },
        ],
        is_single_member_scope: false,
      },
      criteria_breakdown: {
        template_mode: 'separate',
        combined_sections: [
          {
            label: 'Student Evaluation',
            evaluator_source: 'student',
            criteria: [
              { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.32 },
              { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.18 },
            ],
          },
          {
            label: 'Department Head Evaluation',
            evaluator_source: 'department_head',
            criteria: [
              { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.11 },
              { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.04 },
            ],
          },
        ],
        student_sections: [
          {
            label: 'Student Evaluation',
            evaluator_source: 'student',
            criteria: [
              { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.32 },
              { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.18 },
            ],
          },
        ],
        department_head_sections: [
          {
            label: 'Department Head Evaluation',
            evaluator_source: 'department_head',
            criteria: [
              { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.11 },
              { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.04 },
            ],
          },
        ],
      },
      student_feedback: {
        positive: [createDefaultStudentTextResponse()],
        neutral: [],
        negative: [
          createDefaultStudentTextResponse({
            analysis_response_id: 704,
            text: 'Department concern line 1\nDepartment concern line 2',
            sentiment_label: 'negative',
            qualitative_score: 0.35,
          }),
        ],
      },
      department_head_remarks: [createDefaultDepartmentHeadTextResponse()],
      feedback: {
        positive: [],
        neutral: [],
        negative: [],
      },
    },
    available_departments: [],
    self_available: true,
  }
}

function createDefaultUniversityAnalysisOverview(): UniversityOverviewResponse {
  return {
    scope: createDefaultUniversityAnalysisSummary().scope,
    period: createDefaultFacultyAnalysisSummary().period,
    incomplete_result_warning: {
      has_warning: false,
      run_status: null,
    },
    empty_state: {
      is_empty: false,
      reason: null,
    },
    summary: {
      academic_term_label: 'AY 2025-2026 • 2nd Semester • Finals',
      respondents_count: 421,
      overall_score: 0.789,
    },
    collections: {
      comparison_chart: {
        title: 'Department Scores',
        items: [
          { label: 'College of Computer Studies', overall_score: 0.802, highlighted: false },
          { label: 'College of Nursing', overall_score: 0.776, highlighted: false },
        ],
        is_single_member_scope: false,
      },
      criteria_breakdown: {
        template_mode: 'shared',
        combined_sections: [
          {
            label: 'Combined',
            evaluator_source: 'combined',
            criteria: [
              { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.18 },
              { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.03 },
            ],
          },
        ],
        student_sections: [
          {
            label: 'Students',
            evaluator_source: 'student',
            criteria: [
              { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.22 },
              { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.08 },
            ],
          },
        ],
        department_head_sections: [
          {
            label: 'Department Head',
            evaluator_source: 'department_head',
            criteria: [
              { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.04 },
              { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 3.97 },
            ],
          },
        ],
      },
      student_feedback: {
        positive: [],
        neutral: [],
        negative: [],
      },
      department_head_remarks: [],
      feedback: {
        positive: [
          createDefaultStudentTextResponse(),
          createDefaultDepartmentHeadTextResponse({
            analysis_response_id: 802,
            text: 'University dept-head line 1\nUniversity dept-head line 2',
            sentiment_label: 'positive',
          }),
        ],
        neutral: [
          createDefaultStudentTextResponse({
            analysis_response_id: 705,
            text: 'University neutral line 1\nUniversity neutral line 2',
            sentiment_label: 'neutral',
          }),
        ],
        negative: [],
      },
    },
    available_departments: [
      { department_id: 12, department_name: 'College of Computer Studies' },
      { department_id: 18, department_name: 'College of Nursing' },
    ],
    self_available: null,
  }
}

export function createDefaultFacultyAnalysisTemplateDetail(): FacultyTemplateDetailResponse {
  return {
    scope: createDefaultFacultyAnalysisSummary().scope,
    period: createDefaultFacultyAnalysisSummary().period,
    evaluator_source: {
      selected: 'combined',
      available: ['combined', 'student', 'department_head'],
    },
    incomplete_result_warning: {
      has_warning: false,
      run_status: null,
    },
    empty_state: {
      is_empty: false,
      reason: null,
    },
    summary: {
      template_mode: 'separate',
      respondents_count: 28,
      numerical_weight: 0.6,
      qualitative_weight: 0.4,
      overall_numerical_score: 0.842,
      overall_numerical_score_context: 'overall',
      qualitative_score: 0.81,
      qualitative_score_context: 'overall',
      dominant_sentiment: 'positive',
      sentiment_distribution: [
        { label: 'positive', count: 20, percentage: 71.4 },
        { label: 'neutral', count: 6, percentage: 21.4 },
        { label: 'negative', count: 2, percentage: 7.1 },
      ],
      overall_evaluation_score: 0.842,
      overall_evaluation_score_context: 'overall',
    },
    collections: {
      sections: [
        {
          label: 'Student Evaluation',
          evaluator_source: 'student',
          template_id: 1,
          template_name: 'Student Faculty Evaluation',
          scale_max: 5,
          context_label: 'overall',
          criteria: [
            {
              criterion_id: 1,
              title: 'Teaching effectiveness',
              description: 'Explains concepts clearly and keeps the class engaged.',
              weight_pct: 40,
              average_score: 4.51,
              questions: [
                {
                  template_question_id: 101,
                  prompt: 'Explains concepts clearly.',
                  question_type: 'likert',
                  average_score: 4.54,
                  response_count: 28,
                },
                {
                  template_question_id: 102,
                  prompt: 'Uses activities that support understanding.',
                  question_type: 'likert',
                  average_score: 4.48,
                  response_count: 28,
                },
              ],
            },
          ],
          open_ended_questions: [
            {
              template_question_id: 201,
              prompt: 'What helped your learning the most?',
              average_qualitative_score: 0.93,
              responses: [createDefaultStudentTextResponse()],
            },
          ],
        },
        {
          label: 'Department Head Evaluation',
          evaluator_source: 'department_head',
          template_id: 2,
          template_name: 'Department Head Evaluation',
          scale_max: 7,
          context_label: 'overall',
          criteria: [
            {
              criterion_id: 2,
              title: 'Professional practice',
              description: 'Demonstrates instructional leadership and course stewardship.',
              weight_pct: 60,
              average_score: 4.62,
              questions: [
                {
                  template_question_id: 202,
                  prompt: 'Sets expectations clearly.',
                  question_type: 'likert',
                  average_score: 4.62,
                  response_count: 1,
                },
              ],
            },
          ],
          open_ended_questions: [
            {
              template_question_id: 2021,
              prompt: 'What should this faculty member improve next?',
              average_qualitative_score: 0.78,
              responses: [createDefaultDepartmentHeadTextResponse()],
            },
          ],
        },
      ],
    },
    available_departments: [],
    self_available: null,
    subject_options: [
      { subject_id: 77, subject_code: 'CS-401', subject_name: 'Distributed Systems' },
      { subject_id: 78, subject_code: 'CS-450', subject_name: 'Software Architecture' },
    ],
    selected_subject_id: null,
  }
}

function createDefaultDepartmentAnalysisTemplateDetail(): DepartmentTemplateDetailResponse {
  return {
    scope: createDefaultDepartmentAnalysisSummary().scope,
    period: createDefaultFacultyAnalysisSummary().period,
    evaluator_source: {
      selected: 'combined',
      available: ['combined', 'student', 'department_head'],
    },
    incomplete_result_warning: {
      has_warning: false,
      run_status: null,
    },
    empty_state: {
      is_empty: false,
      reason: null,
    },
    summary: {
      template_mode: 'separate',
      respondents_count: 124,
      numerical_weight: 0.6,
      qualitative_weight: 0.4,
      overall_numerical_score: 0.802,
      overall_numerical_score_context: 'overall',
      qualitative_score: 0.76,
      qualitative_score_context: 'overall',
      dominant_sentiment: 'positive',
      sentiment_distribution: [
        { label: 'positive', count: 88, percentage: 70.9 },
        { label: 'neutral', count: 26, percentage: 21.0 },
        { label: 'negative', count: 10, percentage: 8.1 },
      ],
      overall_evaluation_score: 0.802,
      overall_evaluation_score_context: 'overall',
    },
    collections: {
      sections: [
        {
          label: 'Student Evaluation',
          evaluator_source: 'student',
          template_id: 1,
          template_name: 'Student Faculty Evaluation',
          scale_max: 5,
          context_label: 'overall',
          criteria: [
            {
              criterion_id: 1,
              title: 'Teaching effectiveness',
              description: 'Department-level student responses.',
              weight_pct: 40,
              average_score: 4.32,
              questions: [
                {
                  template_question_id: 301,
                  prompt: 'Explains concepts clearly.',
                  question_type: 'likert',
                  average_score: 4.33,
                  response_count: 124,
                },
              ],
            },
          ],
          open_ended_questions: [
            {
              template_question_id: 401,
              prompt: 'What should faculty keep doing?',
              average_qualitative_score: 0.88,
              responses: [createDefaultStudentTextResponse()],
            },
          ],
        },
        {
          label: 'Department Head Evaluation',
          evaluator_source: 'department_head',
          template_id: 2,
          template_name: 'Department Head Evaluation',
          scale_max: 7,
          context_label: 'overall',
          criteria: [
            {
              criterion_id: 2,
              title: 'Instructional leadership',
              description: 'Department-head criteria for the department aggregate.',
              weight_pct: 60,
              average_score: 4.04,
              questions: [
                {
                  template_question_id: 302,
                  prompt: 'Supports academic standards.',
                  question_type: 'likert',
                  average_score: 4.04,
                  response_count: 3,
                },
              ],
            },
          ],
          open_ended_questions: [
            {
              template_question_id: 402,
              prompt: 'Department leadership note',
              average_qualitative_score: 0.74,
              responses: [createDefaultDepartmentHeadTextResponse()],
            },
          ],
        },
      ],
    },
    available_departments: [],
    self_available: true,
    subject_options: [
      { subject_id: 77, subject_code: 'CS-401', subject_name: 'Distributed Systems' },
      { subject_id: 78, subject_code: 'CS-450', subject_name: 'Software Architecture' },
    ],
    selected_subject_id: null,
  }
}

function createDefaultUniversityAnalysisTemplateDetail(): UniversityTemplateDetailResponse {
  return {
    scope: createDefaultUniversityAnalysisSummary().scope,
    period: createDefaultFacultyAnalysisSummary().period,
    evaluator_source: {
      selected: 'combined',
      available: ['combined', 'student', 'department_head'],
    },
    incomplete_result_warning: {
      has_warning: false,
      run_status: null,
    },
    empty_state: {
      is_empty: false,
      reason: null,
    },
    summary: {
      template_mode: 'shared',
      respondents_count: 421,
      numerical_weight: 0.6,
      qualitative_weight: 0.4,
      overall_numerical_score: 0.789,
      overall_numerical_score_context: 'overall',
      qualitative_score: 0.75,
      qualitative_score_context: 'overall',
      dominant_sentiment: 'positive',
      sentiment_distribution: [
        { label: 'positive', count: 300, percentage: 71.2 },
        { label: 'neutral', count: 82, percentage: 19.5 },
        { label: 'negative', count: 39, percentage: 9.3 },
      ],
      overall_evaluation_score: 0.789,
      overall_evaluation_score_context: 'overall',
    },
    collections: {
      sections: [
        {
          label: 'Combined',
          evaluator_source: 'combined',
          template_id: 1,
          template_name: 'Student Faculty Evaluation',
          scale_max: 5,
          context_label: 'overall',
          criteria: [
            {
              criterion_id: 1,
              title: 'Teaching effectiveness',
              description: 'Institution-wide shared-template aggregate.',
              weight_pct: 40,
              average_score: 4.18,
              questions: [
                {
                  template_question_id: 501,
                  prompt: 'Explains concepts clearly.',
                  question_type: 'likert',
                  average_score: 4.18,
                  response_count: 421,
                },
              ],
            },
          ],
          open_ended_questions: [
            {
              template_question_id: 601,
              prompt: 'What stood out this term?',
              average_qualitative_score: 0.85,
              responses: [
                createDefaultStudentTextResponse(),
                createDefaultDepartmentHeadTextResponse({
                  analysis_response_id: 803,
                  text: 'Institution remark line 1\nInstitution remark line 2',
                  sentiment_label: 'positive',
                }),
              ],
            },
          ],
        },
      ],
    },
    available_departments: [
      { department_id: 12, department_name: 'College of Computer Studies' },
      { department_id: 18, department_name: 'College of Nursing' },
    ],
    self_available: null,
    subject_options: [],
    selected_subject_id: null,
  }
}

export function createDefaultReportSummaryPreviewResponse(
  scope: 'self' | 'department' | 'university' = 'university',
): ReportSummaryPreviewResponse {
  const templateDetail =
    scope === 'self'
      ? createDefaultFacultyAnalysisTemplateDetail()
      : scope === 'department'
        ? createDefaultDepartmentAnalysisTemplateDetail()
        : createDefaultUniversityAnalysisTemplateDetail()
  const identity =
    scope === 'self'
      ? {
          label: 'Faculty Name',
          value: templateDetail.scope.faculty_name,
          subtext: templateDetail.scope.department_name,
        }
      : scope === 'department'
        ? {
            label: 'Department',
            value: templateDetail.scope.department_name,
            subtext: null,
          }
        : {
            label: 'Coverage',
            value: 'University-wide Summary',
            subtext: null,
          }

  return {
    university_name: 'Dashboard Manual QA University',
    report_title: 'Faculty Evaluation Summary Report',
    identity,
    legend: [
      { label: 'Excellence', range: '4.20 - 5.00', tone: 'primary' },
      { label: 'Very Satisfactory', range: '3.40 - 4.19', tone: 'emerald' },
      { label: 'Satisfactory', range: '2.60 - 3.39', tone: 'sky' },
      { label: 'Not Bad', range: '1.80 - 2.59', tone: 'amber' },
      { label: 'Need Improvement', range: '1.00 - 1.79', tone: 'rose' },
    ],
    periods: [
      {
        period_id: templateDetail.period.period_id ?? 300,
        title: '2025 - 2026 · 2nd Semester · Final',
        template_detail: {
          period: templateDetail.period,
          evaluator_source: templateDetail.evaluator_source,
          incomplete_result_warning: templateDetail.incomplete_result_warning,
          empty_state: templateDetail.empty_state,
          summary: templateDetail.summary,
          collections: templateDetail.collections,
          selected_subject_id: templateDetail.selected_subject_id,
        },
      },
    ],
  }
}

function createDefaultFacultyDashboard(): FacultyDashboardResponse {
  const trendPoints = [...createDefaultFacultyAnalysisRecords().records]
    .reverse()
    .map((record, index, records) => ({
      period: record.period,
      overall_score: record.overall_score,
      delta_from_previous_term_pp:
        index === 0
          ? null
          : Number(
              (
                ((record.overall_score ?? 0) - (records[index - 1].overall_score ?? 0)) *
                100
              ).toFixed(1),
            ),
      comparison_state: index === 0 ? ('first_recorded' as const) : ('comparable' as const),
    }))

  return {
    scope: createDefaultFacultyAnalysisSummary().scope,
    period: createDefaultFacultyAnalysisSummary().period,
    incomplete_result_warning: {
      has_warning: false,
      run_status: null,
    },
    empty_state: {
      is_empty: false,
      reason: null,
    },
    summary: {
      overall_score: 0.842,
      response_count: 28,
      previous_term_overall_score: 0.794,
      has_previous_term: true,
    },
    collections: {
      trend_points: trendPoints,
      sentiment_distribution: [
        { label: 'positive', count: 20, percentage: 71.4 },
        { label: 'neutral', count: 6, percentage: 21.4 },
        { label: 'negative', count: 2, percentage: 7.1 },
      ],
      criterion_scores: [
        { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.56 },
        { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.41 },
        { criterion_id: 3, criterion_title: 'Feedback timeliness', average_score: 4.12 },
      ],
      strengths: [
        { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.56 },
        { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.41 },
        { criterion_id: 4, criterion_title: 'Course organization', average_score: 4.37 },
      ],
      concerns: [
        { criterion_id: 3, criterion_title: 'Feedback timeliness', average_score: 4.12 },
        { criterion_id: 5, criterion_title: 'Accessibility', average_score: 4.16 },
        { criterion_id: 6, criterion_title: 'Instructional pacing', average_score: 4.18 },
      ],
      keyword_summary: [
        { normalized_keyphrase: 'clear explanations', frequency: 18, sentiment_label: 'positive' },
        { normalized_keyphrase: 'timely feedback', frequency: 12, sentiment_label: 'positive' },
        { normalized_keyphrase: 'structured lessons', frequency: 10, sentiment_label: 'neutral' },
        { normalized_keyphrase: 'pacing', frequency: 8, sentiment_label: 'negative' },
      ],
      comparison_chart: {
        title: 'Your Score vs Department Average',
        items: [
          { label: 'Your Score', overall_score: 0.842, highlighted: true },
          { label: 'Department Average', overall_score: 0.816, highlighted: false },
        ],
        is_single_member_scope: false,
      },
    },
    available_departments: [],
    self_available: null,
  }
}

function createDefaultDepartmentDashboard(): DepartmentDashboardResponse {
  const trendPoints = [...createDefaultDepartmentAnalysisRecords().records]
    .reverse()
    .map((record, index, records) => ({
      period: record.period,
      overall_score: record.overall_score,
      delta_from_previous_term_pp:
        index === 0
          ? null
          : Number(
              (
                ((record.overall_score ?? 0) - (records[index - 1].overall_score ?? 0)) *
                100
              ).toFixed(1),
            ),
      comparison_state: index === 0 ? ('first_recorded' as const) : ('comparable' as const),
    }))

  return {
    scope: createDefaultDepartmentAnalysisSummary().scope,
    period: createDefaultFacultyAnalysisSummary().period,
    incomplete_result_warning: {
      has_warning: false,
      run_status: null,
    },
    empty_state: {
      is_empty: false,
      reason: null,
    },
    summary: {
      overall_score: 0.802,
      response_count: 124,
      previous_term_overall_score: 0.768,
      has_previous_term: true,
    },
    collections: {
      trend_points: trendPoints,
      sentiment_distribution: [
        { label: 'positive', count: 88, percentage: 70.9 },
        { label: 'neutral', count: 26, percentage: 21.0 },
        { label: 'negative', count: 10, percentage: 8.1 },
      ],
      criterion_scores: [
        { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.32 },
        { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.18 },
        { criterion_id: 3, criterion_title: 'Feedback timeliness', average_score: 3.96 },
      ],
      strengths: [
        { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.32 },
        { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.18 },
        { criterion_id: 4, criterion_title: 'Supportive advising', average_score: 4.14 },
      ],
      concerns: [
        { criterion_id: 3, criterion_title: 'Feedback timeliness', average_score: 3.96 },
        { criterion_id: 5, criterion_title: 'Workload pacing', average_score: 4.02 },
        { criterion_id: 6, criterion_title: 'Accessibility', average_score: 4.04 },
      ],
      keyword_summary: [
        { normalized_keyphrase: 'supportive faculty', frequency: 22, sentiment_label: 'positive' },
        { normalized_keyphrase: 'clear rubrics', frequency: 16, sentiment_label: 'positive' },
        { normalized_keyphrase: 'structured classes', frequency: 13, sentiment_label: 'neutral' },
        { normalized_keyphrase: 'feedback delay', frequency: 11, sentiment_label: 'negative' },
      ],
      comparison_chart: {
        title: 'Department vs University Average',
        items: [
          { label: 'College of Computer Studies', overall_score: 0.802, highlighted: true },
          { label: 'University Average', overall_score: 0.789, highlighted: false },
        ],
        is_single_member_scope: false,
      },
    },
    available_departments: [],
    self_available: true,
  }
}

function createDefaultUniversityDashboard(): UniversityDashboardResponse {
  const trendPoints = [...createDefaultUniversityAnalysisRecords().records]
    .reverse()
    .map((record, index, records) => ({
      period: record.period,
      overall_score: record.overall_score,
      delta_from_previous_term_pp:
        index === 0
          ? null
          : Number(
              (
                ((record.overall_score ?? 0) - (records[index - 1].overall_score ?? 0)) *
                100
              ).toFixed(1),
            ),
      comparison_state: index === 0 ? ('first_recorded' as const) : ('comparable' as const),
    }))

  return {
    scope: createDefaultUniversityAnalysisSummary().scope,
    period: createDefaultFacultyAnalysisSummary().period,
    incomplete_result_warning: {
      has_warning: false,
      run_status: null,
    },
    empty_state: {
      is_empty: false,
      reason: null,
    },
    summary: {
      overall_score: 0.789,
      response_count: 421,
      previous_term_overall_score: 0.761,
      has_previous_term: true,
    },
    collections: {
      trend_points: trendPoints,
      sentiment_distribution: [
        { label: 'positive', count: 300, percentage: 71.2 },
        { label: 'neutral', count: 82, percentage: 19.5 },
        { label: 'negative', count: 39, percentage: 9.3 },
      ],
      criterion_scores: [
        { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.18 },
        { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.03 },
        { criterion_id: 3, criterion_title: 'Feedback timeliness', average_score: 3.94 },
      ],
      strengths: [
        { criterion_id: 1, criterion_title: 'Teaching effectiveness', average_score: 4.18 },
        { criterion_id: 2, criterion_title: 'Assessment clarity', average_score: 4.03 },
        { criterion_id: 4, criterion_title: 'Course organization', average_score: 4.01 },
      ],
      concerns: [
        { criterion_id: 3, criterion_title: 'Feedback timeliness', average_score: 3.94 },
        { criterion_id: 5, criterion_title: 'Accessibility', average_score: 3.97 },
        { criterion_id: 6, criterion_title: 'Workload pacing', average_score: 3.99 },
      ],
      keyword_summary: [
        {
          normalized_keyphrase: 'supportive environment',
          frequency: 30,
          sentiment_label: 'positive',
        },
        { normalized_keyphrase: 'organized classes', frequency: 24, sentiment_label: 'positive' },
        {
          normalized_keyphrase: 'structured coursework',
          frequency: 20,
          sentiment_label: 'neutral',
        },
        { normalized_keyphrase: 'late feedback', frequency: 16, sentiment_label: 'negative' },
      ],
      comparison_chart: {
        title: 'Department Scores',
        items: [
          { label: 'College of Computer Studies', overall_score: 0.802, highlighted: false },
          { label: 'College of Nursing', overall_score: 0.776, highlighted: false },
        ],
        is_single_member_scope: false,
      },
    },
    available_departments: [
      { department_id: 12, department_name: 'College of Computer Studies' },
      { department_id: 18, department_name: 'College of Nursing' },
    ],
    self_available: null,
  }
}

function getCurrentManilaSchoolYearReference(): number {
  return Number(
    new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', year: 'numeric' }).format(
      new Date(),
    ),
  )
}

function isPastSchoolYear(year: Pick<SchoolYearState, 'year_end'>): boolean {
  return year.year_end < getCurrentManilaSchoolYearReference()
}

function isOperationalSchoolYear(year: SchoolYearState): boolean {
  return year.is_active && !isPastSchoolYear(year)
}

function schoolYearHasLinkedAssignments(year: Pick<SchoolYearState, 'id'>): boolean {
  return evaluationState.periods.some((period) => period.school_year_id === year.id)
}

function buildSchoolYearActionState(year: SchoolYearState): {
  can_retire: boolean
  retire_lock_message: string | null
} {
  const operational = isOperationalSchoolYear(year)
  const hasLinkedAssignments = schoolYearHasLinkedAssignments(year)
  return {
    can_retire: operational && !hasLinkedAssignments,
    retire_lock_message:
      operational && hasLinkedAssignments
        ? 'This school year already has linked evaluation data and cannot be retired.'
        : null,
  }
}

function sortTermSemesters(terms: TermState['semester'][]): TermState['semester'][] {
  return [...terms].sort(
    (left, right) => TERM_SEMESTER_OPTIONS.indexOf(left) - TERM_SEMESTER_OPTIONS.indexOf(right),
  )
}

function isLockedSchoolYearTerm(
  year: Pick<SchoolYearState, 'year_start'>,
  semester: TermState['semester'],
): boolean {
  return year.year_start === 2025 && semester === '1st Semester'
}

function buildSchoolYearTermsEditState(year: SchoolYearState) {
  return {
    schoolYearId: year.id,
    label: year.label,
    version: year.version,
    termOptions: TERM_SEMESTER_OPTIONS.map((semester) => {
      const selected = year.terms.some((term) => term.semester === semester)
      const locked = selected && isLockedSchoolYearTerm(year, semester)
      return {
        semester,
        label: semester,
        selected,
        locked,
        lockedReason: locked ? 'This term already has linked records and cannot be removed.' : null,
      }
    }),
  }
}

function buildAcademicTermsResponse(): { data: SchoolYearState[] } {
  const activeYears = schoolYearState
    .filter((year) => isOperationalSchoolYear(year))
    .sort((left, right) => right.year_start - left.year_start)
  return {
    data: activeYears.map((year) => ({
      ...year,
      ...buildSchoolYearActionState(year),
    })),
  }
}

function buildSchoolYearManagerResponse(options?: {
  status?: 'active' | 'inactive' | 'all'
  q?: string | null
  page?: number
  pageSize?: number
}) {
  const status = options?.status ?? 'all'
  const search = options?.q?.trim().toLowerCase() ?? ''
  const page = Math.max(1, options?.page ?? 1)
  const pageSize = Math.max(1, options?.pageSize ?? 5)

  const filtered = schoolYearState
    .filter((year) => {
      const operational = isOperationalSchoolYear(year)
      if (status === 'active') {
        return operational
      }
      if (status === 'inactive') {
        return !operational
      }
      return true
    })
    .filter((year) => {
      if (!search) {
        return true
      }
      return [year.label, String(year.year_start), String(year.year_end)].some((value) =>
        value.toLowerCase().includes(search),
      )
    })
    .sort((left, right) => {
      const activeRank =
        Number(isOperationalSchoolYear(right)) - Number(isOperationalSchoolYear(left))
      if (activeRank !== 0) {
        return activeRank
      }
      return right.year_start - left.year_start
    })

  const totalItems = filtered.length
  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / pageSize)
  const start = (page - 1) * pageSize
  const data = filtered.slice(start, start + pageSize).map((year) => ({
    ...year,
    is_active: isOperationalSchoolYear(year),
    ...buildSchoolYearActionState(year),
  }))

  return {
    data,
    pagination: {
      page,
      pageSize,
      totalItems,
      totalPages,
    },
  }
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
  can_edit?: boolean
  can_archive?: boolean
  edit_lock_message?: string | null
  archive_lock_message?: string | null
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
  label?: string
  actor_name: string
  happened_at: string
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
  created_at?: string
  updated_at?: string
  template_setup: TemplateSetupStub
  template_assignments: PeriodAssignmentStub[]
  can_edit?: boolean
  can_archive?: boolean
  can_restore?: boolean
  audit_events?: AssignmentAuditEventStub[]
  restore_guard?: {
    has_tasks: boolean
    has_submissions: boolean
  }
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
  title: string
  badgeLabel: string
  badgeTone: string
  actionLabel: string | null
  actionPath: string | null
  actionSearch: Record<string, string> | null
}

function parseStubTermLabel(termLabel: string): {
  schoolYearLabel: string
  semester: string
} {
  const [schoolYearLabel, semester] = termLabel.split('·').map((part) => part.trim())
  return {
    schoolYearLabel: schoolYearLabel || 'AY 2025 - 2026',
    semester: semester || '1st Semester',
  }
}

function serializeLegacyPendingTask(task: PendingTaskStub) {
  const period = defaultEvaluationState.periods[0]
  return {
    evaluation_id: task.id,
    role: 'student',
    status: task.status,
    faculty: {
      id: 1000 + task.id,
      display_name: task.faculty_name,
      department_id: 1,
      department_name: 'College of Computer Studies',
    },
    period: {
      id: period.id,
      term_id: period.term_id,
      semester: period.semester,
      school_year_label: period.school_year_label,
      modality_id: period.modality_id,
      modality_label: period.modality_label,
      assessment_period: period.assessment_period,
      start_at: period.start_at,
      end_at: period.end_at,
      due_at: task.due_at,
    },
    subject: task.subject_name
      ? {
          id: 2000 + task.id,
          subject_name_abbreviated: task.subject_name,
          subject_full_name: task.subject_name,
        }
      : null,
    subject_offering: {
      id: 3000 + task.id,
      edp_code: `EDP-${task.id}`,
      subject_type: 'lecture',
      start_time: null,
      end_time: null,
      days: null,
      room: null,
    },
    progress_pct: task.status === 'started' ? 50 : 0,
    draft_saved_at: null,
  }
}

function serializeLegacyHistoryItem(item: HistoryStub) {
  const { schoolYearLabel, semester } = parseStubTermLabel(item.term_label)
  return {
    submission_id: item.id,
    evaluation_id: 4000 + item.id,
    role: 'student',
    faculty: {
      id: 5000 + item.id,
      display_name: item.faculty_name,
      department_id: 1,
      department_name: 'College of Computer Studies',
    },
    period: {
      id: 6000 + item.id,
      term_id: 4,
      semester,
      school_year_label: schoolYearLabel,
      modality_id: 2,
      modality_label: 'Face-to-Face',
      assessment_period: item.assessment_period === 'midterm' ? 'midterm' : 'final',
      start_at: item.submitted_at,
      end_at: item.submitted_at,
      due_at: item.submitted_at,
    },
    subject: item.subject_name
      ? {
          id: 7000 + item.id,
          subject_name_abbreviated: item.subject_name,
          subject_full_name: item.subject_name,
        }
      : null,
    subject_offering: {
      id: 8000 + item.id,
      edp_code: `EDP-${item.id}`,
      subject_type: 'lecture',
      start_time: null,
      end_time: null,
      days: null,
      room: null,
    },
    submitted_at: item.submitted_at,
  }
}

function buildLegacyPendingListResponse() {
  const items = evaluationState.pendingTasks.map(serializeLegacyPendingTask)
  const pagination = buildPagination(items)
  return {
    items: pagination.data,
    pagination: pagination.pagination,
    requestId: 'mock-evaluations-pending',
  }
}

function buildLegacyHistoryListResponse() {
  const items = evaluationState.history.map(serializeLegacyHistoryItem)
  const pagination = buildPagination(items)
  return {
    items: pagination.data,
    pagination: pagination.pagination,
    filters: {
      school_year_labels: Array.from(
        new Set(items.map((entry) => entry.period.school_year_label).filter(Boolean)),
      ),
      semesters: Array.from(new Set(items.map((entry) => entry.period.semester).filter(Boolean))),
      assessment_periods: Array.from(
        new Set(items.map((entry) => entry.period.assessment_period).filter(Boolean)),
      ),
    },
    requestId: 'mock-evaluations-history',
  }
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
      created_at: new Date(Date.now() - 86400000 * 2).toISOString(),
      updated_at: new Date(Date.now() - 86400000).toISOString(),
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
          label: 'Assignment created',
          actor_name: 'Ava Admin',
          happened_at: new Date(Date.now() - 86400000).toISOString(),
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
      title: 'Evaluation assignment scheduled',
      badgeLabel: 'Scheduled',
      badgeTone: 'info',
      actionLabel: 'Open',
      actionPath: '/student/dashboard',
      actionSearch: { view: 'home' },
    },
    {
      id: 802,
      actionType: 'EVALUATION_ASSIGNMENT_STARTING_SOON',
      content: 'Your assigned evaluation starts in 3 days.',
      status: 'read',
      createdAt: new Date(Date.now() - 86400000).toISOString(),
      title: 'Evaluation assignment starts soon',
      badgeLabel: 'Starts Soon',
      badgeTone: 'warning',
      actionLabel: 'Open',
      actionPath: '/student/dashboard',
      actionSearch: { view: 'home' },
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
  const scheduledPeriodIds = new Set<number>()
  const activePeriodIds = new Set<number>()

  for (const period of evaluationState.periods) {
    const isLinked = period.template_assignments.some(
      (assignment) => assignment.template_id === detail.id,
    )
    if (!isLinked) {
      continue
    }
    if (period.state === 'scheduled') {
      scheduledPeriodIds.add(period.id)
    }
    if (period.state === 'active') {
      activePeriodIds.add(period.id)
    }
  }

  const actionState = getTemplateActionState(detail)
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
      active: activePeriodIds.size,
      scheduled: scheduledPeriodIds.size,
    },
    can_edit: actionState.can_edit,
    can_archive: actionState.can_archive,
    edit_lock_message: actionState.edit_lock_message,
    archive_lock_message: actionState.archive_lock_message,
  }
}

function getTemplateActionState(detail: TemplateDetailStub) {
  if (detail.status === 'archived') {
    return {
      can_edit: false,
      can_archive: false,
      edit_lock_message: 'Edit unavailable while this template is archived. Restore it first.',
      archive_lock_message: 'Archive unavailable because this template is already archived.',
    }
  }

  const linkedPeriods = evaluationState.periods.filter(
    (period) =>
      (period.state === 'scheduled' || period.state === 'active') &&
      period.template_assignments.some((assignment) => assignment.template_id === detail.id),
  )
  if (linkedPeriods.length === 0) {
    return {
      can_edit: true,
      can_archive: true,
      edit_lock_message: null,
      archive_lock_message: null,
    }
  }
  if (linkedPeriods.some((period) => period.state === 'active')) {
    return {
      can_edit: false,
      can_archive: false,
      edit_lock_message: 'Edit unavailable while a linked assignment is active.',
      archive_lock_message: 'Archive unavailable while this template is in use.',
    }
  }

  const referenceTime = roundToMinute(new Date(MOCK_ASSIGNMENT_SERVER_NOW))
  const hasLockedScheduledPeriod = linkedPeriods.some(
    (period) =>
      new Date(period.start_at).getTime() <=
      referenceTime.getTime() + MOCK_ASSIGNMENT_ACTION_LOCK_MINUTES * 60 * 1000,
  )
  if (hasLockedScheduledPeriod) {
    return {
      can_edit: true,
      can_archive: false,
      edit_lock_message: null,
      archive_lock_message: 'Archive unavailable while this template is in use.',
    }
  }

  return {
    can_edit: true,
    can_archive: false,
    edit_lock_message: null,
    archive_lock_message: 'Archive unavailable while this template is in use.',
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

function buildAssignmentTemplateAvailability() {
  const eligibleTemplates = evaluationState.templates.filter(
    (template) => template.status === 'active' || template.status === 'assigned',
  )
  const sharedCount = eligibleTemplates.filter(
    (template) => template.intended_evaluator === 'shared',
  ).length
  const studentCount = eligibleTemplates.filter(
    (template) => template.intended_evaluator === 'student',
  ).length
  const departmentHeadCount = eligibleTemplates.filter(
    (template) => template.intended_evaluator === 'department_head',
  ).length

  return {
    has_any_eligible_templates: eligibleTemplates.length > 0,
    has_shared_templates: sharedCount > 0,
    has_separate_templates: studentCount > 0 && departmentHeadCount > 0,
    shared_count: sharedCount,
    student_count: studentCount,
    department_head_count: departmentHeadCount,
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
    can_edit: true,
    can_archive: true,
    edit_lock_message: null,
    archive_lock_message: null,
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

function getNextAssignmentAuditId(): number {
  return (
    Math.max(
      900,
      ...evaluationState.periods.flatMap((period) =>
        (period.audit_events ?? []).map((event) => event.id),
      ),
    ) + 1
  )
}

function buildAuditLabel(action: string): string {
  switch (action) {
    case 'EVALUATION_ASSIGNMENT_CREATED':
      return 'Assignment created'
    case 'EVALUATION_ASSIGNMENT_UPDATED':
      return 'Assignment updated'
    case 'EVALUATION_ASSIGNMENT_ARCHIVED':
      return 'Assignment archived'
    case 'EVALUATION_ASSIGNMENT_RESTORED':
      return 'Assignment restored'
    default:
      return action.replaceAll('_', ' ').toLowerCase()
  }
}

function appendPeriodAuditEvent(
  period: PeriodStub,
  action: AssignmentAuditEventStub['action'],
  details: Record<string, unknown> | null,
): void {
  const event: AssignmentAuditEventStub = {
    id: getNextAssignmentAuditId(),
    action,
    label: buildAuditLabel(action),
    actor_name: 'Ava Admin',
    happened_at: new Date().toISOString(),
    details,
  }
  period.audit_events = [event, ...(period.audit_events ?? [])]
}

function isPeriodPreStart(period: PeriodStub): boolean {
  return new Date(period.start_at).getTime() > Date.now()
}

function isPeriodBeforeActionLock(period: PeriodStub): boolean {
  return (
    new Date(period.start_at).getTime() - MOCK_ASSIGNMENT_ACTION_LOCK_MINUTES * 60 * 1000 >
    Date.now()
  )
}

function syncPeriodActionFlags(period: PeriodStub): void {
  const isPreStart = isPeriodPreStart(period)
  const isBeforeActionLock = isPeriodBeforeActionLock(period)
  period.can_edit = period.state === 'scheduled' && isBeforeActionLock
  period.can_archive = period.state === 'scheduled' && isBeforeActionLock
  period.can_restore =
    period.state === 'archived' &&
    isPreStart &&
    !period.restore_guard?.has_tasks &&
    !period.restore_guard?.has_submissions
}

function createPeriodDetailsSnapshot(period: PeriodStub): Record<string, unknown> {
  return {
    state: period.state,
    school_year_id: period.school_year_id,
    term_id: period.term_id,
    modality_id: period.modality_id,
    assessment_period: period.assessment_period,
    start_at: period.start_at,
    end_at: period.end_at,
    notification_enabled: period.notification_enabled,
    template_setup: period.template_setup,
  }
}

function changedPeriodFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): string[] {
  return [
    'state',
    'school_year_id',
    'term_id',
    'modality_id',
    'assessment_period',
    'start_at',
    'end_at',
    'notification_enabled',
    'template_setup',
  ].filter((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]))
}

type AssignmentSchedulePayload = {
  school_year_id?: number
  term_id: number
  modality_id: number
  assessment_period: PeriodStub['assessment_period']
  start_at: string
  end_at: string
}

function resolvePayloadSchoolYearId(payload: AssignmentSchedulePayload): number {
  return payload.school_year_id ?? resolveSchoolYearIdForTerm(payload.term_id) ?? 1
}

function resolvePayloadSemester(payload: AssignmentSchedulePayload): PeriodStub['semester'] | null {
  return resolveTermRecord(payload.term_id)?.term.semester ?? null
}

function hasReservedSchoolYearSlot(
  payload: AssignmentSchedulePayload,
  options?: { excludePeriodId?: number },
): boolean {
  const schoolYearId = resolvePayloadSchoolYearId(payload)
  const semester = resolvePayloadSemester(payload)
  if (semester == null) {
    return false
  }
  return evaluationState.periods.some((period) => {
    if (options?.excludePeriodId != null && period.id === options.excludePeriodId) {
      return false
    }
    if (period.state === 'archived') {
      return false
    }
    if (period.school_year_id !== schoolYearId) {
      return false
    }
    if (period.semester !== semester) {
      return false
    }
    return period.assessment_period === payload.assessment_period
  })
}

function hasWindowConflict(
  payload: AssignmentSchedulePayload,
  options?: { excludePeriodId?: number },
): boolean {
  const nextStart = new Date(payload.start_at)
  const nextEnd = new Date(payload.end_at)
  return evaluationState.periods.some((period) => {
    if (options?.excludePeriodId != null && period.id === options.excludePeriodId) {
      return false
    }
    if (period.state === 'archived') {
      return false
    }
    const currentStart = new Date(period.start_at)
    const currentEnd = new Date(period.end_at)
    return nextStart < currentEnd && nextEnd > currentStart
  })
}

type FacultyDirectoryMockFaculty = {
  faculty_user_id: number
  faculty_id: string
  full_name: string
  department_name: string
  university_name: string
  latest_evaluation_score: number
}

const FACULTY_DIRECTORY_FACULTY: FacultyDirectoryMockFaculty[] = [
  {
    faculty_user_id: 11,
    faculty_id: 'UCLM-FAC-001',
    full_name: 'Dr. Alexander Y. Bucol',
    department_name: 'College of Computer Studies',
    university_name: 'University of Cebu Lapu-Lapu and Mandaue',
    latest_evaluation_score: 0.842,
  },
  {
    faculty_user_id: 14,
    faculty_id: 'UCLM-FAC-004',
    full_name: 'Engr. Virginia Verdun',
    department_name: 'College of Computer Studies',
    university_name: 'University of Cebu Lapu-Lapu and Mandaue',
    latest_evaluation_score: 0.817,
  },
  {
    faculty_user_id: 19,
    faculty_id: 'UCLM-FAC-009',
    full_name: 'Prof. Analou Cag-Ong',
    department_name: 'College of Computer Studies',
    university_name: 'University of Cebu Lapu-Lapu and Mandaue',
    latest_evaluation_score: 0.806,
  },
  {
    faculty_user_id: 24,
    faculty_id: 'UCLM-FAC-011',
    full_name: 'Ariana Morales',
    department_name: 'Education and Communication',
    university_name: 'University of Cebu Lapu-Lapu and Mandaue',
    latest_evaluation_score: 0.714,
  },
]

const FACULTY_DIRECTORY_SUBJECTS = [
  { subject_id: 77, subject_code: 'CS-401', subject_name: 'Distributed Systems' },
  { subject_id: 78, subject_code: 'CS-450', subject_name: 'Software Architecture' },
]

function cloneFacultyTemplateDetail(): FacultyTemplateDetailResponse {
  return JSON.parse(
    JSON.stringify(createDefaultFacultyAnalysisTemplateDetail()),
  ) as FacultyTemplateDetailResponse
}

function resolveFacultyDirectoryDetailSource(value: string | null): AnalysisResultEvaluatorSource {
  if (value === 'student') {
    return 'student'
  }
  if (value === 'department_head') {
    return 'department_head'
  }
  return 'combined'
}

function createFacultyDirectoryListItem(
  faculty: FacultyDirectoryMockFaculty,
): FacultyDirectoryListItem {
  return {
    faculty_user_id: faculty.faculty_user_id,
    faculty_id: faculty.faculty_id,
    full_name: faculty.full_name,
    department: faculty.department_name,
    latest_evaluation_score: faculty.latest_evaluation_score,
    latest_evaluation_period: {
      period_id: 301,
      academic_year_id: 2,
      semester_id: 5,
      academic_year_label: '2025 - 2026',
      semester_label: '2nd Semester',
      assessment_period: 'final',
      assessment_period_label: 'Final',
    },
  }
}

function createFacultyDirectoryListResponse(
  search: string,
  departmentId: number | null,
  page: number,
  pageSize: number,
): FacultyDirectoryListResponse {
  const tokens = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const available_departments = Array.from(
    new Map(
      FACULTY_DIRECTORY_FACULTY.map((faculty, index) => [
        faculty.department_name,
        {
          department_id: index + 1,
          department_name: faculty.department_name,
        },
      ]),
    ).values(),
  ).sort((left, right) => left.department_name.localeCompare(right.department_name))
  const departmentNameById = new Map(
    available_departments.map((department) => [
      department.department_id,
      department.department_name,
    ]),
  )
  const selectedDepartmentName = departmentId != null ? departmentNameById.get(departmentId) : null
  const filtered = FACULTY_DIRECTORY_FACULTY.map(createFacultyDirectoryListItem).filter((item) => {
    if (selectedDepartmentName && item.department !== selectedDepartmentName) {
      return false
    }
    if (tokens.length === 0) {
      return true
    }
    const haystack = `${item.faculty_id} ${item.full_name} ${item.department ?? ''}`.toLowerCase()
    return tokens.every((token) => haystack.includes(token))
  })
  const total_items = filtered.length
  const total_pages = total_items === 0 ? 0 : Math.ceil(total_items / pageSize)
  const currentPage = total_pages === 0 ? 1 : Math.min(Math.max(page, 1), total_pages)
  const startIndex = (currentPage - 1) * pageSize

  return {
    items: filtered.slice(startIndex, startIndex + pageSize),
    available_departments,
    pagination: {
      page: currentPage,
      page_size: pageSize,
      total_items,
      total_pages,
    },
  }
}

function createFacultyDirectoryDetailResponse(
  facultyUserId: number,
  evaluationSource: AnalysisResultEvaluatorSource,
  subjectId: number | null,
): FacultyDirectoryDetailResponse | null {
  const faculty = FACULTY_DIRECTORY_FACULTY.find((item) => item.faculty_user_id === facultyUserId)
  if (!faculty) {
    return null
  }

  const report = cloneFacultyTemplateDetail()
  report.evaluator_source.selected = evaluationSource
  report.subject_options = FACULTY_DIRECTORY_SUBJECTS

  if (evaluationSource === 'student') {
    report.collections.sections = report.collections.sections.filter(
      (section) => section.evaluator_source === 'student',
    )
    report.summary.respondents_count = 27
    report.summary.overall_evaluation_score = 0.874
    report.summary.overall_numerical_score = 0.874
    report.summary.qualitative_score = 0.91
    report.selected_subject_id = subjectId ?? 77
  } else if (evaluationSource === 'department_head') {
    report.collections.sections = report.collections.sections.filter(
      (section) => section.evaluator_source === 'department_head',
    )
    report.summary.respondents_count = 1
    report.summary.overall_evaluation_score = 0.781
    report.summary.overall_numerical_score = 0.781
    report.summary.qualitative_score = 0.78
    report.selected_subject_id = null
  } else {
    report.summary.respondents_count = 28
    report.summary.overall_evaluation_score = faculty.latest_evaluation_score
    report.summary.overall_numerical_score = faculty.latest_evaluation_score
    report.summary.qualitative_score = 0.81
    report.selected_subject_id = subjectId
  }

  return {
    faculty_info: {
      faculty_user_id: faculty.faculty_user_id,
      faculty_id: faculty.faculty_id,
      full_name: faculty.full_name,
      department_name: faculty.department_name,
      university_name: faculty.university_name,
    },
    filter_options: {
      academic_years: [{ id: 2, label: '2025 - 2026' }],
      semesters: [{ id: 5, academic_year_id: 2, label: '2nd Semester' }],
      periods: [
        {
          period_id: 301,
          academic_year_id: 2,
          semester_id: 5,
          academic_year_label: '2025 - 2026',
          semester_label: '2nd Semester',
          assessment_period: 'final',
          assessment_period_label: 'Final',
        },
      ],
      evaluation_sources: ['combined', 'student', 'department_head'],
      subjects: FACULTY_DIRECTORY_SUBJECTS,
    },
    default_values: {
      academic_year_id: 2,
      semester_id: 5,
      period_id: 301,
      evaluation_source: evaluationSource,
      subject_id: report.selected_subject_id,
    },
    respondent_count: report.summary.respondents_count,
    rating_legend: [
      { label: 'Excellent', range: '4.20 - 5.00' },
      { label: 'Very Satisfactory', range: '3.40 - 4.19' },
      { label: 'Satisfactory', range: '2.60 - 3.39' },
      { label: 'Not Bad', range: '1.80 - 2.59' },
      { label: 'Need Improvement', range: '1.00 - 1.79' },
    ],
    report,
  }
}

function createFacultyDirectoryResolvedContext(
  token: string,
): FacultyDirectoryResolvedReportContext | null {
  if (token === 'test-token') {
    return {
      report_type: 'summary',
      scope: 'self',
      academic_year: '2025-2026',
      semester: 'second-semester',
      period: 'final',
      evaluation_source: 'combined',
      subject: 'CS-401',
      department_name: 'College of Computer Studies',
      faculty_user_id: 11,
      faculty_id: 'UCLM-FAC-001',
      faculty_name: 'Dr. Alexander Y. Bucol',
      origin: 'faculty_directory',
    }
  }

  if (token.startsWith('faculty-directory-')) {
    const facultyId = Number(token.replace('faculty-directory-', '').replace('-report', ''))
    const faculty = FACULTY_DIRECTORY_FACULTY.find((item) => item.faculty_user_id === facultyId)
    if (!faculty) {
      return null
    }
    return {
      report_type: 'summary',
      scope: 'self',
      academic_year: '2025-2026',
      semester: 'second-semester',
      period: 'final',
      evaluation_source: 'combined',
      subject: null,
      department_name: faculty.department_name,
      faculty_user_id: faculty.faculty_user_id,
      faculty_id: faculty.faculty_id,
      faculty_name: faculty.full_name,
      origin: 'faculty_directory',
    }
  }

  return null
}

function createDefaultDepartmentHeadAISuggestionFacultyOptions(): DepartmentHeadAISuggestionFacultyOptionsResponse {
  return {
    items: [
      { faculty_id: 201, faculty_name: 'Prof. Elena Cruz' },
      { faculty_id: 202, faculty_name: 'Prof. Marco Santos' },
    ],
  }
}

function createDefaultDepartmentHeadAISuggestionsResponse(): DepartmentHeadAISuggestionsGenerateResponse {
  return {
    scope: {
      mode: 'self',
      faculty_id: 2,
      faculty_name: 'Eduardo Perez',
    },
    period: {
      period_id: 81,
      run_id: 301,
      period_label: 'Midterm',
      school_year_label: 'AY 2025 - 2026',
      semester: '1st Semester',
      assessment_period: 'midterm',
      run_status: 'completed',
    },
    respondent_count: 24,
    filter_context_label: 'Self · AY 2025 - 2026 · 1st Semester · midterm',
    evaluator_source: {
      selected: 'combined',
      available: ['combined', 'student', 'department_head'],
    },
    empty_state: {
      is_empty: false,
      reason: null,
    },
    saved_suggestion: {
      id: 9201,
      generated_at: '2026-03-24T08:15:00+08:00',
    },
    suggestion_result: {
      summary:
        'Students consistently describe clear explanations and dependable classroom structure. The strongest improvement opportunity is creating more active participation moments and tighter feedback loops during the term.',
      key_takeaway:
        'Preserve your clarity while adding more structured interaction and faster formative feedback touchpoints.',
      confidence_percentage: 84,
      strengths: [
        {
          title: 'Instructional clarity',
          description: 'Lessons are consistently described as understandable and well organized.',
        },
        {
          title: 'Prepared delivery',
          description:
            'Feedback points to reliable pacing and clear lesson goals at the start of class.',
        },
        {
          title: 'Subject command',
          description: 'Comments indicate strong confidence in explaining complex concepts.',
        },
      ],
      growth_areas: [
        {
          title: 'Interactive participation',
          description:
            'Students want more opportunities to ask, discuss, and respond during class.',
        },
        {
          title: 'Feedback visibility',
          description:
            'Comment themes suggest students need clearer, more frequent progress feedback.',
        },
        {
          title: 'Applied examples',
          description:
            'Some comments ask for more real-world or step-by-step examples in harder topics.',
        },
      ],
      suggestions: [
        {
          title: 'Add short discussion checkpoints',
          description:
            'Pause after dense segments for a quick question or pair discussion before moving on.',
        },
        {
          title: 'Use visible feedback routines',
          description:
            'Set a repeatable pattern for return times and short comments on student work.',
        },
        {
          title: 'Increase worked examples',
          description:
            'Model one full example before independent practice when concepts become abstract.',
        },
      ],
    },
  }
}

function createDefaultFacultyAISuggestionsResponse(): FacultyAISuggestionsGenerateResponse {
  return {
    scope: {
      mode: 'self',
      faculty_id: 2,
      faculty_name: 'Eduardo Perez',
    },
    period: {
      period_id: 81,
      run_id: 301,
      period_label: 'Midterm',
      school_year_label: 'AY 2025 - 2026',
      semester: '1st Semester',
      assessment_period: 'midterm',
      run_status: 'completed',
    },
    selected_subject: {
      subject_id: 77,
      subject_code: 'CS101',
      subject_name: 'Programming 1',
    },
    respondent_count: 18,
    filter_context_label: 'AY 2025 - 2026 · 1st Semester · midterm · CS101',
    evaluator_source: {
      selected: 'combined',
      available: ['combined', 'student', 'department_head'],
    },
    empty_state: {
      is_empty: false,
      reason: null,
    },
    saved_suggestion: {
      id: 9101,
      generated_at: '2026-03-24T08:10:00+08:00',
    },
    suggestion_result: {
      summary:
        'Students consistently describe clear explanations and dependable classroom structure. The strongest improvement opportunity is creating more active participation moments and tighter feedback loops during the term.',
      key_takeaway:
        'Preserve your clarity while adding more structured interaction and faster formative feedback touchpoints.',
      confidence_percentage: 84,
      strengths: [
        { title: 'Strength 1', description: 'Description 1' },
        { title: 'Strength 2', description: 'Description 2' },
        { title: 'Strength 3', description: 'Description 3' },
      ],
      growth_areas: [
        { title: 'Growth 1', description: 'Description 1' },
        { title: 'Growth 2', description: 'Description 2' },
        { title: 'Growth 3', description: 'Description 3' },
      ],
      suggestions: [
        { title: 'Suggestion 1', description: 'Description 1' },
        { title: 'Suggestion 2', description: 'Description 2' },
        { title: 'Suggestion 3', description: 'Description 3' },
      ],
    },
  }
}

function createDefaultFacultyAISuggestionRunDetail(): AISuggestionSavedRunDetail {
  const response = createDefaultFacultyAISuggestionsResponse()
  return {
    id: 9101,
    status: 'active',
    generated_at: '2026-03-24T08:10:00+08:00',
    archived_at: null,
    model_name: 'gemini-2.5-flash-lite',
    scope: response.scope,
    period: response.period,
    selected_subject: response.selected_subject,
    respondent_count: response.respondent_count,
    filter_context_label: response.filter_context_label,
    evaluator_source: response.evaluator_source,
    empty_state: response.empty_state,
    suggestion_result: response.suggestion_result!,
    can_archive: true,
    can_delete: false,
  }
}

function createDefaultDepartmentHeadAISuggestionRunDetail(): AISuggestionSavedRunDetail {
  const response = createDefaultDepartmentHeadAISuggestionsResponse()
  return {
    id: 9201,
    status: 'active',
    generated_at: '2026-03-24T08:15:00+08:00',
    archived_at: null,
    model_name: 'gemini-2.5-flash-lite',
    scope: response.scope,
    period: response.period,
    selected_subject: null,
    respondent_count: response.respondent_count,
    filter_context_label: response.filter_context_label,
    evaluator_source: response.evaluator_source,
    empty_state: response.empty_state,
    suggestion_result: response.suggestion_result!,
    can_archive: true,
    can_delete: false,
  }
}

function createDefaultFacultyAISuggestionRuns(): AISuggestionSavedRunListResponse {
  const detail = createDefaultFacultyAISuggestionRunDetail()
  return {
    data: [
      {
        id: detail.id,
        status: detail.status,
        generated_at: detail.generated_at,
        archived_at: detail.archived_at,
        scope: detail.scope,
        period: detail.period,
        selected_subject: detail.selected_subject,
        respondent_count: detail.respondent_count,
        filter_context_label: detail.filter_context_label,
        evaluator_source: detail.evaluator_source,
        summary: detail.suggestion_result.summary,
        confidence_percentage: detail.suggestion_result.confidence_percentage,
        can_archive: detail.can_archive,
        can_delete: detail.can_delete,
      },
    ],
    pagination: {
      page: 1,
      page_size: 5,
      total_items: 1,
      total_pages: 1,
    },
    filters: {
      status: 'all',
      scope: null,
    },
  }
}

function createDefaultDepartmentHeadAISuggestionRuns(): AISuggestionSavedRunListResponse {
  const detail = createDefaultDepartmentHeadAISuggestionRunDetail()
  return {
    data: [
      {
        id: detail.id,
        status: detail.status,
        generated_at: detail.generated_at,
        archived_at: detail.archived_at,
        scope: detail.scope,
        period: detail.period,
        selected_subject: detail.selected_subject,
        respondent_count: detail.respondent_count,
        filter_context_label: detail.filter_context_label,
        evaluator_source: detail.evaluator_source,
        summary: detail.suggestion_result.summary,
        confidence_percentage: detail.suggestion_result.confidence_percentage,
        can_archive: detail.can_archive,
        can_delete: detail.can_delete,
      },
    ],
    pagination: {
      page: 1,
      page_size: 5,
      total_items: 1,
      total_pages: 1,
    },
    filters: {
      status: 'all',
      scope: 'all',
    },
  }
}

function createMockReportTimeframes() {
  return {
    academic_years: [
      {
        value: '2025-2026',
        label: '2025 - 2026',
        available: true,
        disabled_reason: null,
      },
      {
        value: '2024-2025',
        label: '2024 - 2025',
        available: true,
        disabled_reason: null,
      },
    ],
    semesters: {
      '2025-2026': [
        {
          value: 'first-semester',
          label: '1st Semester',
          available: true,
          disabled_reason: null,
        },
        {
          value: 'second-semester',
          label: '2nd Semester',
          available: true,
          disabled_reason: null,
        },
        {
          value: 'summer',
          label: 'Summer',
          available: false,
          disabled_reason: 'No completed evaluation data is available.',
        },
      ],
      '2024-2025': [
        {
          value: 'first-semester',
          label: '1st Semester',
          available: true,
          disabled_reason: null,
        },
        {
          value: 'second-semester',
          label: '2nd Semester',
          available: true,
          disabled_reason: null,
        },
        {
          value: 'summer',
          label: 'Summer',
          available: false,
          disabled_reason: 'No completed evaluation data is available.',
        },
      ],
    },
    periods: {
      '2025-2026': {
        'first-semester': [
          {
            value: 'midterm',
            label: 'Midterm',
            available: true,
            disabled_reason: null,
          },
          {
            value: 'final',
            label: 'Final',
            available: true,
            disabled_reason: null,
          },
        ],
        'second-semester': [
          {
            value: 'midterm',
            label: 'Midterm',
            available: true,
            disabled_reason: null,
          },
          {
            value: 'final',
            label: 'Final',
            available: true,
            disabled_reason: null,
          },
        ],
        summer: [
          {
            value: 'midterm',
            label: 'Midterm',
            available: false,
            disabled_reason: 'No completed midterm evaluation data is available.',
          },
          {
            value: 'final',
            label: 'Final',
            available: false,
            disabled_reason: 'No completed final evaluation data is available.',
          },
        ],
      },
      '2024-2025': {
        'first-semester': [
          {
            value: 'midterm',
            label: 'Midterm',
            available: true,
            disabled_reason: null,
          },
          {
            value: 'final',
            label: 'Final',
            available: true,
            disabled_reason: null,
          },
        ],
        'second-semester': [
          {
            value: 'midterm',
            label: 'Midterm',
            available: true,
            disabled_reason: null,
          },
          {
            value: 'final',
            label: 'Final',
            available: true,
            disabled_reason: null,
          },
        ],
        summer: [
          {
            value: 'midterm',
            label: 'Midterm',
            available: false,
            disabled_reason: 'No completed midterm evaluation data is available.',
          },
          {
            value: 'final',
            label: 'Final',
            available: false,
            disabled_reason: 'No completed final evaluation data is available.',
          },
        ],
      },
    },
  }
}

function createMockReportDepartments() {
  return {
    departments: [
      {
        value: '12',
        label: 'College of Computer Studies',
        available: true,
        disabled_reason: null,
      },
      {
        value: '18',
        label: 'College of Business and Accountancy',
        available: true,
        disabled_reason: null,
      },
      {
        value: '29',
        label: 'Maritime',
        available: false,
        disabled_reason: 'No completed evaluation data is available for this department.',
      },
    ],
  }
}

function createMockReportSubjects() {
  return {
    subjects: [
      {
        value: 'CS-401',
        label: 'CS-401 · Distributed Systems',
        code: 'CS-401',
        name: 'Distributed Systems',
      },
      {
        value: 'CS-450',
        label: 'CS-450 · Software Architecture',
        code: 'CS-450',
        name: 'Software Architecture',
      },
    ],
  }
}

export function getEvaluationHandlers(): HttpHandler[] {
  return [
    http.get(/\/api\/v1\/faculty-directory\/?$/, ({ request }) => {
      const url = new URL(request.url)
      const search = url.searchParams.get('search') ?? ''
      const departmentId = Number(url.searchParams.get('department_id') ?? '')
      const page = Number(url.searchParams.get('page') ?? '1')
      const pageSize = Number(url.searchParams.get('page_size') ?? '5')

      return HttpResponse.json(
        createFacultyDirectoryListResponse(
          search,
          Number.isFinite(departmentId) ? departmentId : null,
          Number.isFinite(page) ? page : 1,
          Number.isFinite(pageSize) ? pageSize : 5,
        ),
        { status: 200 },
      )
    }),
    http.get(/\/api\/v1\/faculty-directory\/report-context\/?$/, ({ request }) => {
      const url = new URL(request.url)
      const token = url.searchParams.get('token') ?? ''
      const payload = createFacultyDirectoryResolvedContext(token)
      if (!payload) {
        return HttpResponse.json(
          {
            error: {
              code: 'INVALID_REPORT_CONTEXT_TOKEN',
              message: 'The faculty-directory report context is invalid or expired.',
            },
          },
          { status: 404 },
        )
      }
      return HttpResponse.json(payload, { status: 200 })
    }),
    http.get(/\/api\/v1\/faculty-directory\/[^/]+\/?$/, ({ request }) => {
      const url = new URL(request.url)
      const facultyId = Number(url.pathname.split('/').filter(Boolean).at(-1))
      const evaluationSource = resolveFacultyDirectoryDetailSource(
        url.searchParams.get('evaluation_source'),
      )
      const subjectIdParam = url.searchParams.get('subject_id')
      const subjectId = subjectIdParam && subjectIdParam.length > 0 ? Number(subjectIdParam) : null
      const payload = createFacultyDirectoryDetailResponse(
        facultyId,
        evaluationSource,
        Number.isFinite(subjectId ?? NaN) ? subjectId : null,
      )
      if (!payload) {
        return HttpResponse.json(
          {
            error: {
              code: 'FACULTY_DIRECTORY_NOT_FOUND',
              message: 'The selected faculty member is not available in your faculty directory.',
            },
          },
          { status: 404 },
        )
      }
      return HttpResponse.json(payload, { status: 200 })
    }),
    http.post(/\/api\/v1\/faculty-directory\/[^/]+\/generate-report-context\/?$/, ({ request }) => {
      const url = new URL(request.url)
      const segments = url.pathname.split('/').filter(Boolean)
      const facultyId = Number(segments.at(-2))
      return HttpResponse.json(
        {
          report_context_token: `faculty-directory-${facultyId}-report`,
          redirect_url_to_reports_center_step_3: `?view=reports_center&report_context_token=faculty-directory-${facultyId}-report`,
        },
        { status: 200 },
      )
    }),
    http.get(`${API_BASE_URL}/reports/available-timeframes`, () =>
      HttpResponse.json(createMockReportTimeframes(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/reports/available-sources`, ({ request }) => {
      const url = new URL(request.url)
      const scope = url.searchParams.get('scope')
      const departmentId = url.searchParams.get('department_id')
      if (scope === 'department' && departmentId === '29') {
        return HttpResponse.json(
          {
            combined: false,
            students: false,
            department_head: false,
          },
          { status: 200 },
        )
      }
      return HttpResponse.json(
        {
          combined: true,
          students: true,
          department_head: true,
        },
        { status: 200 },
      )
    }),
    http.get(`${API_BASE_URL}/reports/available-subjects`, ({ request }) => {
      const url = new URL(request.url)
      const source = url.searchParams.get('source')
      if (source === 'department_head') {
        return HttpResponse.json({ subjects: [] }, { status: 200 })
      }
      return HttpResponse.json(createMockReportSubjects(), { status: 200 })
    }),
    http.get(`${API_BASE_URL}/reports/available-departments`, () =>
      HttpResponse.json(createMockReportDepartments(), { status: 200 }),
    ),
    http.post(`${API_BASE_URL}/reports/summary-preview`, async ({ request }) => {
      const payload = (await request.json()) as {
        scope?: 'self' | 'department' | 'university'
        faculty_user_id?: number
      }
      const response = createDefaultReportSummaryPreviewResponse(payload.scope ?? 'university')
      if (payload.scope === 'self' && payload.faculty_user_id === 11) {
        response.identity = {
          label: 'Faculty Name',
          value: 'Dr. Alexander Y. Bucol',
          subtext: 'College of Computer Studies',
        }
      }
      return HttpResponse.json(response, { status: 200 })
    }),
    http.post(`${API_BASE_URL}/reports/generate`, async ({ request }) => {
      const payload = (await request.json()) as {
        report_type: 'summary' | 'data_export'
        scope: string
        academic_year: string
      }
      const bytes = new TextEncoder().encode(
        payload.report_type === 'summary' ? 'Mock summary report payload' : 'Mock workbook payload',
      )
      const filename =
        payload.report_type === 'summary'
          ? `faculty-evaluation-summary-${payload.academic_year}.pdf`
          : `faculty-evaluation-data-export-${payload.academic_year}.xlsx`
      return HttpResponse.arrayBuffer(bytes.buffer, {
        status: 200,
        headers: {
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Content-Type':
            payload.report_type === 'summary'
              ? 'application/pdf'
              : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
      })
    }),
    http.get(`${API_BASE_URL}/evaluations/analysis/results/faculty/records`, () =>
      HttpResponse.json(createDefaultFacultyAnalysisRecords(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/analysis/results/faculty/dashboard`, () =>
      HttpResponse.json(createDefaultFacultyDashboard(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/analysis/results/faculty/summary`, () =>
      HttpResponse.json(createDefaultFacultyAnalysisSummary(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/analysis/results/faculty/overview`, () =>
      HttpResponse.json(createDefaultFacultyAnalysisOverview(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/analysis/results/faculty/template-detail`, () =>
      HttpResponse.json(createDefaultFacultyAnalysisTemplateDetail(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/ai-suggestions/faculty/runs`, () =>
      HttpResponse.json(createDefaultFacultyAISuggestionRuns(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/ai-suggestions/faculty/runs/9101`, () =>
      HttpResponse.json(createDefaultFacultyAISuggestionRunDetail(), { status: 200 }),
    ),
    http.post(`${API_BASE_URL}/evaluations/ai-suggestions/faculty/runs/9101/archive`, () =>
      HttpResponse.json(
        {
          ...createDefaultFacultyAISuggestionRunDetail(),
          status: 'archived',
          archived_at: '2026-03-24T09:00:00+08:00',
          can_archive: false,
          can_delete: true,
        },
        { status: 200 },
      ),
    ),
    http.delete(
      `${API_BASE_URL}/evaluations/ai-suggestions/faculty/runs/9101`,
      () => new HttpResponse(null, { status: 204 }),
    ),
    http.get(
      `${API_BASE_URL}/evaluations/ai-suggestions/faculty/runs/9101/export/pdf`,
      () =>
        new HttpResponse(new Blob(['faculty-pdf'], { type: 'application/pdf' }), {
          status: 200,
          headers: {
            'Content-Type': 'application/pdf',
            'Content-Disposition': 'attachment; filename="ai-suggestions-faculty-9101.pdf"',
          },
        }),
    ),
    http.post(`${API_BASE_URL}/evaluations/ai-suggestions/faculty/generate`, () =>
      HttpResponse.json(createDefaultFacultyAISuggestionsResponse(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/analysis/results/department/records`, () =>
      HttpResponse.json(createDefaultDepartmentAnalysisRecords(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/ai-suggestions/department-head/faculty-options`, () =>
      HttpResponse.json(createDefaultDepartmentHeadAISuggestionFacultyOptions(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/ai-suggestions/department-head/runs`, () =>
      HttpResponse.json(createDefaultDepartmentHeadAISuggestionRuns(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/ai-suggestions/department-head/runs/9201`, () =>
      HttpResponse.json(createDefaultDepartmentHeadAISuggestionRunDetail(), { status: 200 }),
    ),
    http.post(`${API_BASE_URL}/evaluations/ai-suggestions/department-head/runs/9201/archive`, () =>
      HttpResponse.json(
        {
          ...createDefaultDepartmentHeadAISuggestionRunDetail(),
          status: 'archived',
          archived_at: '2026-03-24T09:05:00+08:00',
          can_archive: false,
          can_delete: true,
        },
        { status: 200 },
      ),
    ),
    http.delete(
      `${API_BASE_URL}/evaluations/ai-suggestions/department-head/runs/9201`,
      () => new HttpResponse(null, { status: 204 }),
    ),
    http.get(
      `${API_BASE_URL}/evaluations/ai-suggestions/department-head/runs/9201/export/pdf`,
      () =>
        new HttpResponse(new Blob(['department-pdf'], { type: 'application/pdf' }), {
          status: 200,
          headers: {
            'Content-Type': 'application/pdf',
            'Content-Disposition': 'attachment; filename="ai-suggestions-department-head-9201.pdf"',
          },
        }),
    ),
    http.post(`${API_BASE_URL}/evaluations/ai-suggestions/department-head/generate`, () =>
      HttpResponse.json(createDefaultDepartmentHeadAISuggestionsResponse(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/analysis/results/department/dashboard`, () =>
      HttpResponse.json(createDefaultDepartmentDashboard(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/analysis/results/department/summary`, () =>
      HttpResponse.json(createDefaultDepartmentAnalysisSummary(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/analysis/results/department/overview`, () =>
      HttpResponse.json(createDefaultDepartmentAnalysisOverview(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/analysis/results/department/template-detail`, () =>
      HttpResponse.json(createDefaultDepartmentAnalysisTemplateDetail(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/analysis/results/university/records`, () =>
      HttpResponse.json(createDefaultUniversityAnalysisRecords(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/analysis/results/university/dashboard`, () =>
      HttpResponse.json(createDefaultUniversityDashboard(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/analysis/results/university/summary`, () =>
      HttpResponse.json(createDefaultUniversityAnalysisSummary(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/analysis/results/university/overview`, () =>
      HttpResponse.json(createDefaultUniversityAnalysisOverview(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/analysis/results/university/template-detail`, () =>
      HttpResponse.json(createDefaultUniversityAnalysisTemplateDetail(), { status: 200 }),
    ),
    http.get(`${API_BASE_URL}/evaluations/periods/meta`, () =>
      HttpResponse.json(
        {
          server_now: MOCK_ASSIGNMENT_SERVER_NOW,
          min_window_days: 3,
          max_window_days: MOCK_ASSIGNMENT_MAX_WINDOW_DAYS,
          allowed_assessment_periods: ['midterm', 'final'],
          min_start_lead_hours: MOCK_ASSIGNMENT_MIN_START_LEAD_HOURS,
          action_lock_minutes: MOCK_ASSIGNMENT_ACTION_LOCK_MINUTES,
          default_start_time: MOCK_ASSIGNMENT_DEFAULT_START_TIME,
          default_end_time: MOCK_ASSIGNMENT_DEFAULT_END_TIME,
          min_end_offset_days: MOCK_ASSIGNMENT_MIN_END_OFFSET_DAYS,
          default_notification_enabled: true,
          planner_occupancy: buildPlannerOccupancy(),
          template_availability: buildAssignmentTemplateAvailability(),
        },
        { status: 200 },
      ),
    ),
    http.post(`${API_BASE_URL}/evaluations/periods/validate`, async ({ request }) => {
      const payload = (await request.json()) as {
        start_at: string
        end_at: string
        term_id: number
        modality_id: number
        assessment_period: PeriodStub['assessment_period']
      }
      const validationError = buildAssignmentValidationError(payload.start_at, payload.end_at, {
        enforceLiveStartRules: false,
      })
      if (validationError) {
        return HttpResponse.json(validationError, { status: 422 })
      }

      const exactSlotOccupied = hasReservedSchoolYearSlot(payload)
      if (exactSlotOccupied) {
        return HttpResponse.json(
          {
            error: {
              code: 'ASSIGNMENT_SLOT_OCCUPIED',
              message: 'This semester and assessment period already has a scheduled assignment.',
            },
          },
          { status: 409 },
        )
      }
      const hasOverlap = hasWindowConflict(payload)
      if (hasOverlap) {
        return HttpResponse.json(
          {
            error: {
              code: 'ASSIGNMENT_WINDOW_OVERLAP',
              message: 'This schedule overlaps another assignment.',
            },
          },
          { status: 409 },
        )
      }

      return new HttpResponse(null, { status: 204 })
    }),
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
      return HttpResponse.json({ ...detail, ...getTemplateActionState(detail) }, { status: 200 })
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
      if (existing.status === 'assigned' && payload.intent === 'save_draft') {
        return HttpResponse.json(
          {
            error: {
              code: 'TEMPLATE_LOCKED',
              message: 'Save as draft unavailable while this template is assigned.',
            },
          },
          { status: 409 },
        )
      }
      if (
        existing.status === 'assigned' &&
        payload.intended_evaluator !== existing.intended_evaluator
      ) {
        return HttpResponse.json(
          {
            error: {
              code: 'TEMPLATE_LOCKED',
              message: "Audience can't be changed after this template is assigned.",
            },
          },
          { status: 409 },
        )
      }
      if (existing.status === 'assigned' && payload.likert_scale !== existing.likert_scale) {
        return HttpResponse.json(
          {
            error: {
              code: 'TEMPLATE_LOCKED',
              message: "Likert scale can't be changed after this template is assigned.",
            },
          },
          { status: 409 },
        )
      }
      const updated = createDetailFromPayload(payload, templateId, existing.version + 1)
      updated.code = existing.code
      updated.status = existing.status === 'assigned' ? 'assigned' : updated.status
      evaluationState.templates = evaluationState.templates.map((template) =>
        template.id === templateId ? updated : template,
      )
      return HttpResponse.json({ ...updated, ...getTemplateActionState(updated) }, { status: 200 })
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
      const selectedTemplates = evaluationState.templates.filter((template) =>
        payload.template_ids.includes(template.id),
      )
      if (selectedTemplates.length !== payload.template_ids.length) {
        return HttpResponse.json(
          { error: { code: 'TEMPLATE_NOT_FOUND', message: 'Template not found.' } },
          { status: 404 },
        )
      }
      const blockedTemplate = selectedTemplates.find(
        (template) => !getTemplateActionState(template).can_archive,
      )
      if (blockedTemplate) {
        return HttpResponse.json(
          {
            error: {
              code: 'TEMPLATE_LOCKED',
              message:
                getTemplateActionState(blockedTemplate).archive_lock_message ??
                'Archive unavailable while this template is in use.',
            },
          },
          { status: 409 },
        )
      }
      const archivedIds: number[] = []
      evaluationState.templates = evaluationState.templates.map((template) => {
        if (!payload.template_ids.includes(template.id)) {
          return template
        }
        archivedIds.push(template.id)
        return { ...template, status: 'archived', updated_at: new Date().toISOString() }
      })
      return HttpResponse.json({ archived: archivedIds, failed: [] }, { status: 200 })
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
        const actionState = getTemplateActionState(detail)
        if (!actionState.can_archive) {
          return HttpResponse.json(
            {
              error: {
                code: 'TEMPLATE_LOCKED',
                message:
                  actionState.archive_lock_message ??
                  'Archive unavailable while this template is in use.',
              },
            },
            { status: 409 },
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

      const filtered = evaluationState.periods.filter((period) => {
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

      const ordered = [...filtered].sort(comparePeriodsByAcademicOrder)
      return HttpResponse.json({
        ...buildPagination(ordered.map(serializePeriodSummary), {
          page,
          pageSize,
        }),
        summary: buildPeriodListSummary(evaluationState.periods),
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
      if (payload.confirmation_phrase !== 'SCHEDULE') {
        return HttpResponse.json(
          {
            error: {
              code: 'ASSIGNMENT_CONFIRMATION_INVALID',
              message: 'The confirmation phrase did not match.',
            },
          },
          { status: 422 },
        )
      }
      if (payload.template_setup == null) {
        return HttpResponse.json(
          {
            detail: [
              {
                type: 'missing',
                loc: ['body', 'template_setup'],
                msg: 'Field required',
              },
            ],
          },
          { status: 422 },
        )
      }
      const validationError = buildAssignmentValidationError(payload.start_at, payload.end_at)
      if (validationError) {
        return HttpResponse.json(validationError, { status: 422 })
      }
      const exactSlotOccupied = hasReservedSchoolYearSlot(payload)
      if (exactSlotOccupied) {
        return HttpResponse.json(
          {
            error: {
              code: 'ASSIGNMENT_SLOT_OCCUPIED',
              message: 'This semester and assessment period already has a scheduled assignment.',
            },
          },
          { status: 409 },
        )
      }
      const hasOverlap = hasWindowConflict(payload)
      if (hasOverlap) {
        return HttpResponse.json(
          {
            error: {
              code: 'ASSIGNMENT_WINDOW_OVERLAP',
              message: 'This schedule overlaps another assignment.',
            },
          },
          { status: 409 },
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
        const template = evaluationState.templates.find(
          (item) => item.id === assignment.template_id,
        )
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
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        template_setup: templateSetup,
        template_assignments: serializedAssignments,
        can_edit: true,
        can_archive: true,
        can_restore: false,
        audit_events: [
          {
            id: evaluationState.nextNotificationId++,
            action: 'EVALUATION_ASSIGNMENT_CREATED',
            label: 'Assignment created',
            actor_name: 'Ava Admin',
            happened_at: new Date().toISOString(),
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
      evaluationState.periods = [...evaluationState.periods, newPeriod].sort(
        comparePeriodsByAcademicOrder,
      )
      return HttpResponse.json(serializePeriodDetail(newPeriod), { status: 201 })
    }),
    http.get(`${API_BASE_URL}/evaluations/periods/:periodId`, ({ params }) => {
      const periodId = Number(params.periodId)
      const period = evaluationState.periods.find((item) => item.id === periodId)
      if (!period) {
        return HttpResponse.json(
          { error: { code: 'PERIOD_NOT_FOUND', message: 'Missing' } },
          { status: 404 },
        )
      }

      syncPeriodActionFlags(period)
      return HttpResponse.json(serializePeriodDetail(period), { status: 200 })
    }),
    http.put(`${API_BASE_URL}/evaluations/periods/:periodId`, async ({ params, request }) => {
      const periodId = Number(params.periodId)
      const payload = (await request.json()) as {
        version?: number
        school_year_id?: number
        term_id: number
        modality_id: number
        assessment_period: PeriodStub['assessment_period']
        start_at: string
        end_at: string
        notification_enabled?: boolean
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
      const period = evaluationState.periods.find((item) => item.id === periodId)
      if (!period) {
        return HttpResponse.json(
          {
            error: {
              code: 'ASSIGNMENT_NOT_FOUND',
              message: 'The selected assignment could not be found.',
            },
            requestId: 'mock-period-missing',
          },
          { status: 404 },
        )
      }

      if (payload.version !== period.version) {
        return HttpResponse.json(
          {
            error: {
              code: 'ASSIGNMENT_VERSION_CONFLICT',
              message: 'This assignment was changed by another admin. Refresh and try again.',
              meta: { current_version: period.version },
            },
            requestId: 'mock-period-stale',
          },
          { status: 409 },
        )
      }

      syncPeriodActionFlags(period)
      if (!period.can_edit) {
        return HttpResponse.json(
          {
            error: {
              code: 'ASSIGNMENT_UPDATE_BLOCKED',
              message:
                'Only scheduled assignments that are more than 30 minutes away from start can be edited.',
            },
            requestId: 'mock-period-update-blocked',
          },
          { status: 409 },
        )
      }

      if (payload.template_setup == null) {
        return HttpResponse.json(
          {
            detail: [
              {
                type: 'missing',
                loc: ['body', 'template_setup'],
                msg: 'Field required',
              },
            ],
          },
          { status: 422 },
        )
      }

      const validationError = buildAssignmentValidationError(payload.start_at, payload.end_at)
      if (validationError) {
        return HttpResponse.json(validationError, { status: 422 })
      }

      const exactSlotOccupied = hasReservedSchoolYearSlot(payload, { excludePeriodId: periodId })
      if (exactSlotOccupied) {
        return HttpResponse.json(
          {
            error: {
              code: 'ASSIGNMENT_SLOT_OCCUPIED',
              message: 'This semester and assessment period already has a scheduled assignment.',
            },
            requestId: 'mock-period-slot-occupied',
          },
          { status: 409 },
        )
      }
      const hasOverlap = hasWindowConflict(payload, { excludePeriodId: periodId })
      if (hasOverlap) {
        return HttpResponse.json(
          {
            error: {
              code: 'ASSIGNMENT_WINDOW_OVERLAP',
              message: 'This schedule overlaps another assignment.',
            },
            requestId: 'mock-period-overlap',
          },
          { status: 409 },
        )
      }

      const before = createPeriodDetailsSnapshot(period)
      const schoolYearId =
        payload.school_year_id ??
        resolveSchoolYearIdForTerm(payload.term_id) ??
        period.school_year_id
      const schoolYearLabel =
        schoolYearState.find((item) => item.id === schoolYearId)?.label ?? `AY ${schoolYearId}`
      const termRecord = resolveTermRecord(payload.term_id)
      const templateAssignments = buildAssignmentsFromTemplateSetup(payload.template_setup)
      const serializedAssignments = templateAssignments.map((assignment) => {
        const template = evaluationState.templates.find(
          (item) => item.id === assignment.template_id,
        )
        return {
          role: assignment.role,
          template_id: assignment.template_id,
          template_name: template?.name ?? `Template ${assignment.template_id}`,
          intended_evaluator: template?.intended_evaluator ?? assignment.role,
          state: 'scheduled' as const,
        }
      })
      period.school_year_id = schoolYearId
      period.school_year_label = schoolYearLabel
      period.term_id = payload.term_id
      period.semester = termRecord?.semester ?? period.semester
      period.term_label = resolveTermLabel(payload.term_id)
      period.modality_id = payload.modality_id
      period.modality_label = resolveModalityLabel(payload.modality_id)
      period.assessment_period = payload.assessment_period
      period.start_at = payload.start_at
      period.end_at = payload.end_at
      period.notification_enabled = payload.notification_enabled ?? period.notification_enabled
      period.version += 1
      period.updated_at = new Date().toISOString()
      period.template_assignments = serializedAssignments
      period.template_setup = buildTemplateSetupFromAssignments(serializedAssignments)
      syncPeriodActionFlags(period)
      const after = createPeriodDetailsSnapshot(period)
      appendPeriodAuditEvent(period, 'EVALUATION_ASSIGNMENT_UPDATED', {
        before,
        after,
        changed_fields: changedPeriodFields(before, after),
      })
      return HttpResponse.json(serializePeriodDetail(period), { status: 200 })
    }),
    http.post(
      `${API_BASE_URL}/evaluations/periods/:periodId/archive`,
      async ({ params, request }) => {
        const periodId = Number(params.periodId)
        const payload = (await request.json()) as {
          version?: number
          confirmation_phrase?: string
        }
        const period = evaluationState.periods.find((item) => item.id === periodId)
        if (!period) {
          return HttpResponse.json(
            {
              error: {
                code: 'ASSIGNMENT_NOT_FOUND',
                message: 'The selected assignment could not be found.',
              },
              requestId: 'mock-period-missing',
            },
            { status: 404 },
          )
        }
        if (payload.version !== period.version) {
          return HttpResponse.json(
            {
              error: {
                code: 'ASSIGNMENT_VERSION_CONFLICT',
                message: 'This assignment was changed by another admin. Refresh and try again.',
                meta: { current_version: period.version },
              },
              requestId: 'mock-period-stale',
            },
            { status: 409 },
          )
        }
        if (payload.confirmation_phrase !== ARCHIVE_ASSIGNMENT_CONFIRMATION_PHRASE) {
          return HttpResponse.json(
            {
              error: {
                code: 'ASSIGNMENT_ARCHIVE_CONFIRMATION_INVALID',
                message: 'The archive confirmation phrase did not match.',
              },
              requestId: 'mock-period-archive-confirmation-invalid',
            },
            { status: 422 },
          )
        }

        syncPeriodActionFlags(period)
        if (!period.can_archive) {
          return HttpResponse.json(
            {
              error: {
                code: 'ASSIGNMENT_ARCHIVE_BLOCKED',
                message:
                  'Only scheduled assignments that are more than 30 minutes away from start can be archived.',
              },
              requestId: 'mock-period-archive-blocked',
            },
            { status: 409 },
          )
        }

        const before = createPeriodDetailsSnapshot(period)
        period.state = 'archived'
        period.version += 1
        period.updated_at = new Date().toISOString()
        syncPeriodActionFlags(period)
        const after = createPeriodDetailsSnapshot(period)
        appendPeriodAuditEvent(period, 'EVALUATION_ASSIGNMENT_ARCHIVED', {
          before,
          after,
          changed_fields: changedPeriodFields(before, after),
        })
        return HttpResponse.json(serializePeriodDetail(period), { status: 200 })
      },
    ),
    http.post(
      `${API_BASE_URL}/evaluations/periods/:periodId/restore`,
      async ({ params, request }) => {
        const periodId = Number(params.periodId)
        const payload = (await request.json()) as { version?: number }
        const period = evaluationState.periods.find((item) => item.id === periodId)
        if (!period) {
          return HttpResponse.json(
            {
              error: {
                code: 'ASSIGNMENT_NOT_FOUND',
                message: 'The selected assignment could not be found.',
              },
              requestId: 'mock-period-missing',
            },
            { status: 404 },
          )
        }
        if (payload.version !== period.version) {
          return HttpResponse.json(
            {
              error: {
                code: 'ASSIGNMENT_VERSION_CONFLICT',
                message: 'This assignment was changed by another admin. Refresh and try again.',
                meta: { current_version: period.version },
              },
              requestId: 'mock-period-stale',
            },
            { status: 409 },
          )
        }

        if (period.state !== 'archived' || !isPeriodPreStart(period)) {
          return HttpResponse.json(
            {
              error: {
                code: 'ASSIGNMENT_RESTORE_STATE_INVALID',
                message: 'Only archived pre-start assignments can be restored.',
              },
              requestId: 'mock-period-restore-invalid',
            },
            { status: 409 },
          )
        }
        if (period.restore_guard?.has_tasks || period.restore_guard?.has_submissions) {
          return HttpResponse.json(
            {
              error: {
                code: 'ASSIGNMENT_RESTORE_BLOCKED',
                message:
                  'Archived assignments cannot be restored after downstream tasks or submissions exist.',
                meta: {
                  has_tasks: Boolean(period.restore_guard.has_tasks),
                  has_submissions: Boolean(period.restore_guard.has_submissions),
                },
              },
              requestId: 'mock-period-restore-blocked',
            },
            { status: 409 },
          )
        }

        const before = createPeriodDetailsSnapshot(period)
        period.state = 'scheduled'
        period.version += 1
        period.updated_at = new Date().toISOString()
        syncPeriodActionFlags(period)
        const after = createPeriodDetailsSnapshot(period)
        appendPeriodAuditEvent(period, 'EVALUATION_ASSIGNMENT_RESTORED', {
          before,
          after,
          changed_fields: changedPeriodFields(before, after),
        })
        return HttpResponse.json(serializePeriodDetail(period), { status: 200 })
      },
    ),
    http.get(`${API_BASE_URL}/evaluations/templates/:templateId/usage`, ({ params }) => {
      const templateId = Number(params.templateId)
      const periods = evaluationState.periods
        .filter((period) =>
          period.template_assignments.some((assignment) => assignment.template_id === templateId),
        )
        .map((period) => ({
          period_id: period.id,
          school_year_label: period.school_year_label,
          semester: period.semester,
          modality_label: period.modality_label,
          assessment_period: period.assessment_period,
          state: period.state,
          start_at: period.start_at,
          end_at: period.end_at,
          template_mode: period.template_setup.mode,
          affected_roles: period.template_assignments
            .filter((assignment) => assignment.template_id === templateId)
            .map((assignment) => assignment.role),
          pinned_template_version_id:
            period.template_setup.mode === 'shared'
              ? period.template_setup.shared_template.template_version_id
              : period.template_setup.student_template.template_id === templateId
                ? period.template_setup.student_template.template_version_id
                : period.template_setup.department_head_template.template_version_id,
          pinned_template_version_number:
            period.template_setup.mode === 'shared'
              ? period.template_setup.shared_template.template_version_number
              : period.template_setup.student_template.template_id === templateId
                ? period.template_setup.student_template.template_version_number
                : period.template_setup.department_head_template.template_version_number,
        }))
      return HttpResponse.json({
        template_id: templateId,
        active_count: periods.filter((item) => item.state === 'active').length,
        scheduled_count: periods.filter((item) => item.state === 'scheduled').length,
        periods,
        filter_context: {
          template_id: templateId,
        },
      })
    }),
    http.get(`${API_BASE_URL}/me/evaluations/pending`, () =>
      HttpResponse.json(buildLegacyPendingListResponse()),
    ),
    http.get(`${API_BASE_URL}/me/evaluations/history`, () =>
      HttpResponse.json(buildLegacyHistoryListResponse()),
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
    http.post(`${API_BASE_URL}/notifications/acknowledge-all`, () => {
      evaluationState.notifications.forEach((notification) => {
        if (notification.status === 'unread') {
          notification.status = 'read'
        }
      })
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
      const status = (url.searchParams.get('status') ?? 'all') as 'active' | 'inactive' | 'all'
      const q = url.searchParams.get('q')
      const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1)
      const pageSize = Math.max(1, Number(url.searchParams.get('pageSize') ?? '5') || 5)
      return HttpResponse.json(buildSchoolYearManagerResponse({ status, q, page, pageSize }), {
        status: 200,
      })
    }),
    http.get(`${API_BASE_URL}/academic/school-years/validate-create`, ({ request }) => {
      const url = new URL(request.url)
      const yearStart = Number(url.searchParams.get('yearStart'))
      const yearEnd = yearStart + 1
      const exists = schoolYearState.some(
        (year) => year.year_start === yearStart && year.year_end === yearEnd,
      )

      return HttpResponse.json(
        {
          year_start: yearStart,
          year_end: yearEnd,
          can_create: !exists,
          message: exists ? 'This school year already exists for your university.' : null,
        },
        { status: 200 },
      )
    }),
    http.get(`${API_BASE_URL}/academic/school-years/:schoolYearId/terms`, ({ params }) => {
      const schoolYearId = Number(params.schoolYearId)
      const schoolYear = schoolYearState.find((year) => year.id === schoolYearId)

      if (!schoolYear) {
        return HttpResponse.json(
          {
            error: { code: 'SCHOOL_YEAR_NOT_FOUND', message: 'School year not found.' },
            requestId: 'mock-school-year-missing',
          },
          { status: 404 },
        )
      }

      return HttpResponse.json(buildSchoolYearTermsEditState(schoolYear), { status: 200 })
    }),
    http.post(`${API_BASE_URL}/academic/school-years`, async ({ request }) => {
      const payload = (await request.json()) as {
        year_start?: number
        terms?: TermState['semester'][]
      }
      const yearStart = Number(payload.year_start)
      const yearEnd = yearStart + 1
      const requestedTerms = Array.isArray(payload.terms)
        ? sortTermSemesters(
            payload.terms.filter((term): term is TermState['semester'] =>
              TERM_SEMESTER_OPTIONS.includes(term),
            ),
          )
        : []

      if (
        schoolYearState.some((year) => year.year_start === yearStart && year.year_end === yearEnd)
      ) {
        return HttpResponse.json(
          {
            error: {
              code: 'SCHOOL_YEAR_DUPLICATE',
              message: 'This school year already exists for your university.',
            },
            requestId: 'mock-school-year-duplicate',
          },
          { status: 409 },
        )
      }

      if (requestedTerms.length === 0 || new Set(requestedTerms).size !== requestedTerms.length) {
        return HttpResponse.json(
          {
            detail: [
              {
                loc: ['body', 'terms'],
                msg: 'Select at least one available term.',
                type: 'value_error',
              },
            ],
          },
          { status: 422 },
        )
      }

      const nextSchoolYearId = Math.max(...schoolYearState.map((year) => year.id)) + 1
      const nextTermId =
        Math.max(...schoolYearState.flatMap((year) => year.terms.map((term) => term.id))) + 1
      const terms: TermState[] = requestedTerms.map((semester, index) => ({
        id: nextTermId + index,
        semester,
        label: semester,
      }))
      const record: SchoolYearState = {
        id: nextSchoolYearId,
        year_start: yearStart,
        year_end: yearEnd,
        label: `AY ${yearStart} - ${yearEnd}`,
        is_active: yearEnd >= getCurrentManilaSchoolYearReference(),
        version: 1,
        owned_by_tenant: true,
        source: 'tenant',
        terms,
      }
      schoolYearState = [record, ...schoolYearState]
      return HttpResponse.json(
        {
          ...record,
          is_active: isOperationalSchoolYear(record),
          ...buildSchoolYearActionState(record),
        },
        { status: 201 },
      )
    }),
    http.patch(
      `${API_BASE_URL}/academic/school-years/:schoolYearId`,
      async ({ params, request }) => {
        const schoolYearId = Number(params.schoolYearId)
        const payload = (await request.json()) as { version?: number; is_active?: boolean }
        const index = schoolYearState.findIndex((year) => year.id === schoolYearId)

        if (index === -1) {
          return HttpResponse.json(
            {
              error: { code: 'SCHOOL_YEAR_NOT_FOUND', message: 'School year not found.' },
              requestId: 'mock-school-year-missing',
            },
            { status: 404 },
          )
        }

        const existing = schoolYearState[index]
        if (payload.version !== existing.version) {
          return HttpResponse.json(
            {
              error: {
                code: 'SCHOOL_YEAR_VERSION_CONFLICT',
                message: 'This school year was changed by another admin. Refresh and try again.',
              },
              requestId: 'mock-school-year-stale',
            },
            { status: 409 },
          )
        }

        if (payload.is_active && isPastSchoolYear(existing)) {
          return HttpResponse.json(
            {
              error: {
                code: 'SCHOOL_YEAR_NOT_ELIGIBLE',
                message: 'Past school years must remain inactive.',
              },
              requestId: 'mock-school-year-past',
            },
            { status: 409 },
          )
        }

        if (
          payload.is_active === false &&
          evaluationState.periods.some((period) => period.school_year_id === existing.id)
        ) {
          return HttpResponse.json(
            {
              error: {
                code: 'SCHOOL_YEAR_IN_USE',
                message:
                  'This school year already has linked evaluation data and cannot be retired.',
              },
              requestId: 'mock-school-year-in-use',
            },
            { status: 409 },
          )
        }

        const updated: SchoolYearState = {
          ...existing,
          is_active: Boolean(payload.is_active),
          version: existing.version + 1,
        }
        schoolYearState.splice(index, 1, updated)
        return HttpResponse.json(
          {
            ...updated,
            is_active: isOperationalSchoolYear(updated),
            ...buildSchoolYearActionState(updated),
          },
          { status: 200 },
        )
      },
    ),
    http.patch(
      `${API_BASE_URL}/academic/school-years/:schoolYearId/terms`,
      async ({ params, request }) => {
        const schoolYearId = Number(params.schoolYearId)
        const payload = (await request.json()) as {
          version?: number
          terms?: TermState['semester'][]
        }
        const index = schoolYearState.findIndex((year) => year.id === schoolYearId)

        if (index === -1) {
          return HttpResponse.json(
            {
              error: { code: 'SCHOOL_YEAR_NOT_FOUND', message: 'School year not found.' },
              requestId: 'mock-school-year-missing',
            },
            { status: 404 },
          )
        }

        const existing = schoolYearState[index]
        if (payload.version !== existing.version) {
          return HttpResponse.json(
            {
              error: {
                code: 'SCHOOL_YEAR_VERSION_CONFLICT',
                message: 'This school year was changed by another admin. Refresh and try again.',
              },
              requestId: 'mock-school-year-stale',
            },
            { status: 409 },
          )
        }

        const requestedTerms = Array.isArray(payload.terms)
          ? sortTermSemesters(
              payload.terms.filter((term): term is TermState['semester'] =>
                TERM_SEMESTER_OPTIONS.includes(term),
              ),
            )
          : []

        if (requestedTerms.length === 0 || new Set(requestedTerms).size !== requestedTerms.length) {
          return HttpResponse.json(
            {
              detail: [
                {
                  loc: ['body', 'terms'],
                  msg: 'Select at least one available term.',
                  type: 'value_error',
                },
              ],
            },
            { status: 422 },
          )
        }

        const selectedLockedTerms = existing.terms
          .filter((term) => isLockedSchoolYearTerm(existing, term.semester))
          .map((term) => term.semester)
        const removedLockedTerms = selectedLockedTerms.filter(
          (term) => !requestedTerms.includes(term),
        )
        if (removedLockedTerms.length > 0) {
          return HttpResponse.json(
            {
              error: {
                code: 'SCHOOL_YEAR_TERM_IN_USE',
                message: `${removedLockedTerms.join(', ')} already have linked records and cannot be removed.`,
              },
              requestId: 'mock-school-year-term-in-use',
            },
            { status: 409 },
          )
        }

        const nextTermId =
          Math.max(...schoolYearState.flatMap((year) => year.terms.map((term) => term.id))) + 1
        let nextGeneratedTermId = nextTermId
        const nextTerms = requestedTerms.map((semester) => {
          const existingTerm = existing.terms.find((term) => term.semester === semester)
          if (existingTerm) {
            return existingTerm
          }
          const nextTerm: TermState = {
            id: nextGeneratedTermId,
            semester,
            label: semester,
          }
          nextGeneratedTermId += 1
          return nextTerm
        })
        const updated: SchoolYearState = {
          ...existing,
          terms: nextTerms,
          version: existing.version + 1,
        }
        schoolYearState.splice(index, 1, updated)
        return HttpResponse.json(
          {
            ...updated,
            is_active: isOperationalSchoolYear(updated),
            ...buildSchoolYearActionState(updated),
          },
          { status: 200 },
        )
      },
    ),
  ]
}

function serializePeriodSummary(period: PeriodStub) {
  syncPeriodActionFlags(period)
  const templateSetup =
    period.template_setup ?? buildTemplateSetupFromAssignments(period.template_assignments)
  return {
    id: period.id,
    school_year_id: period.school_year_id,
    school_year_label: period.school_year_label,
    term_id: period.term_id,
    semester: period.semester,
    modality_id: period.modality_id,
    modality_label: period.modality_label,
    assessment_period: period.assessment_period,
    state: period.state,
    notification_enabled: period.notification_enabled,
    version: period.version,
    start_at: period.start_at,
    end_at: period.end_at,
    template_setup: templateSetup,
  }
}

function serializePeriodDetail(period: PeriodStub) {
  const summary = serializePeriodSummary(period)
  return {
    ...summary,
    created_at: period.created_at ?? period.start_at,
    updated_at: period.updated_at ?? period.created_at ?? period.start_at,
    can_edit: period.can_edit ?? true,
    can_archive: period.can_archive ?? true,
    can_restore: period.can_restore ?? false,
    audit_events: (period.audit_events ?? []).map((event) => ({
      ...event,
      label: event.label ?? buildAuditLabel(event.action),
    })),
  }
}

function buildPeriodListSummary(periods: PeriodStub[]) {
  return {
    total: periods.length,
    scheduled: periods.filter((period) => period.state === 'scheduled').length,
    active: periods.filter((period) => period.state === 'active').length,
    ended: periods.filter((period) => period.state === 'ended').length,
    archived: periods.filter((period) => period.state === 'archived').length,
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

function resolveSchoolYearRecord(yearId: number): SchoolYearState | null {
  return schoolYearState.find((year) => year.id === yearId) ?? null
}

function comparePeriodsByAcademicOrder(left: PeriodStub, right: PeriodStub): number {
  const leftYear = resolveSchoolYearRecord(left.school_year_id)
  const rightYear = resolveSchoolYearRecord(right.school_year_id)
  const yearStartCompare = (rightYear?.year_start ?? 0) - (leftYear?.year_start ?? 0)
  if (yearStartCompare !== 0) {
    return yearStartCompare
  }
  const yearEndCompare = (rightYear?.year_end ?? 0) - (leftYear?.year_end ?? 0)
  if (yearEndCompare !== 0) {
    return yearEndCompare
  }
  const semesterCompare =
    ASSIGNMENT_SEMESTER_SORT_ORDER[left.semester] - ASSIGNMENT_SEMESTER_SORT_ORDER[right.semester]
  if (semesterCompare !== 0) {
    return semesterCompare
  }
  const assessmentCompare =
    ASSIGNMENT_ASSESSMENT_SORT_ORDER[left.assessment_period] -
    ASSIGNMENT_ASSESSMENT_SORT_ORDER[right.assessment_period]
  if (assessmentCompare !== 0) {
    return assessmentCompare
  }
  const startCompare = new Date(right.start_at).getTime() - new Date(left.start_at).getTime()
  if (startCompare !== 0) {
    return startCompare
  }
  return right.id - left.id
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
