import { http, HttpResponse } from 'msw'
import type {
  AnalysisRunActionResponse,
  DepartmentDashboardResponse,
  AnalysisRunDetail,
  AnalysisRunPage,
  DepartmentDetailResponse,
  DepartmentRecordsResponse,
  DepartmentSummaryResponse,
  FacultyDashboardResponse,
  FacultyDetailResponse,
  FacultyRecordsResponse,
  FacultySummaryResponse,
  UniversityDashboardResponse,
  UniversityDetailResponse,
  UniversityRecordsResponse,
  UniversitySummaryResponse,
} from '@/api/evaluations/analysis'
import { getTestApiBase } from '@/test/api'
import { server } from '@/test/msw/server'
import { renderWithQueryClient } from '@/test/utils'

export const API_BASE_URL = getTestApiBase()

export function createFacultySummaryResponse(
  overrides: Partial<FacultySummaryResponse> = {},
): FacultySummaryResponse {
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
    ...overrides,
  }
}

export function createFacultyDetailResponse(
  overrides: Partial<FacultyDetailResponse> = {},
): FacultyDetailResponse {
  return {
    ...createFacultySummaryResponse(),
    collections: {
      subject_results: [
        {
          subject_id: 77,
          subject_code: 'CS-401',
          subject_name: 'Distributed Systems',
          overall_score: 0.84,
          quantitative_score_normalized: 0.86,
          score_composition: 'composite',
        },
        {
          subject_id: 78,
          subject_code: 'CS-450',
          subject_name: 'Software Architecture',
          overall_score: 0.82,
          quantitative_score_normalized: 0.84,
          score_composition: 'composite',
        },
      ],
      qualitative_responses: [
        {
          analysis_response_id: 501,
          evaluator_role: 'student',
          sentiment_label: 'positive',
          qualitative_score: 0.9,
          analysis_source: 'primary',
          low_confidence: false,
          truncated: false,
          skipped: false,
          skip_reason: null,
          keyphrases: [
            {
              keyphrase_text: 'clear explanations',
              normalized_keyphrase: 'clear explanations',
              sentiment_label: 'positive',
            },
          ],
        },
        {
          analysis_response_id: 502,
          evaluator_role: 'department_head',
          sentiment_label: 'neutral',
          qualitative_score: 0.55,
          analysis_source: 'primary_fallback',
          low_confidence: true,
          truncated: false,
          skipped: false,
          skip_reason: null,
          keyphrases: [],
        },
      ],
    },
    ...overrides,
  }
}

export function createDepartmentSummaryResponse(
  overrides: Partial<DepartmentSummaryResponse> = {},
): DepartmentSummaryResponse {
  return {
    scope: {
      scope: 'department',
      department_id: 12,
      department_name: 'College of Computer Studies',
    },
    period: createFacultySummaryResponse().period,
    evaluator_source: createFacultySummaryResponse().evaluator_source,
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
    ...overrides,
  }
}

export function createDepartmentDetailResponse(
  overrides: Partial<DepartmentDetailResponse> = {},
): DepartmentDetailResponse {
  return {
    ...createDepartmentSummaryResponse(),
    collections: {
      faculty_results: [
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
        {
          faculty_id: 46,
          faculty_name: 'Dr. Noel Cabral',
          overall_score: 0.774,
          quantitative_score_normalized: 0.79,
          qualitative_score: 0.73,
          dominant_sentiment: 'neutral',
          score_composition: 'composite',
          low_confidence_response_count: 1,
          partial_fallback: false,
        },
      ],
    },
    ...overrides,
  }
}

export function createUniversitySummaryResponse(
  overrides: Partial<UniversitySummaryResponse> = {},
): UniversitySummaryResponse {
  return {
    scope: {
      scope: 'university',
      university_id: 9,
    },
    period: createFacultySummaryResponse().period,
    evaluator_source: createFacultySummaryResponse().evaluator_source,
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
    ...overrides,
  }
}

export function createUniversityDetailResponse(
  overrides: Partial<UniversityDetailResponse> = {},
): UniversityDetailResponse {
  return {
    ...createUniversitySummaryResponse(),
    collections: {
      department_results: createUniversitySummaryResponse().collections.department_results_preview,
    },
    ...overrides,
  }
}

export function createFacultyRecordsResponse(
  overrides: Partial<FacultyRecordsResponse> = {},
): FacultyRecordsResponse {
  return {
    scope: createFacultySummaryResponse().scope,
    empty_state: {
      is_empty: false,
      reason: null,
    },
    records: [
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
      {
        period: {
          period_id: 298,
          run_id: 899,
          period_label: 'AY 2024-2025 • 2nd Semester • Finals',
          school_year_label: 'AY 2024-2025',
          semester: '2nd Semester',
          assessment_period: 'final',
          assessment_period_label: 'Finals',
          run_status: 'completed',
        },
        student_overall_score: 0.784,
        department_head_overall_score: 0.812,
        overall_score: 0.794,
      },
    ],
    ...overrides,
  }
}

export function createDepartmentRecordsResponse(
  overrides: Partial<DepartmentRecordsResponse> = {},
): DepartmentRecordsResponse {
  return {
    scope: createDepartmentSummaryResponse().scope,
    empty_state: {
      is_empty: false,
      reason: null,
    },
    records: createFacultyRecordsResponse().records.map((record) => ({
      period: record.period,
      overall_score: record.overall_score,
    })),
    ...overrides,
  }
}

export function createUniversityRecordsResponse(
  overrides: Partial<UniversityRecordsResponse> = {},
): UniversityRecordsResponse {
  return {
    scope: createUniversitySummaryResponse().scope,
    empty_state: {
      is_empty: false,
      reason: null,
    },
    records: createFacultyRecordsResponse().records.map((record) => ({
      period: record.period,
      overall_score: record.overall_score,
    })),
    ...overrides,
  }
}

export function createFacultyDashboardResponse(
  overrides: Partial<FacultyDashboardResponse> = {},
): FacultyDashboardResponse {
  const trendPoints = [...createFacultyRecordsResponse().records]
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
    scope: createFacultySummaryResponse().scope,
    period: createFacultySummaryResponse().period,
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
    ...overrides,
  }
}

export function createDepartmentDashboardResponse(
  overrides: Partial<DepartmentDashboardResponse> = {},
): DepartmentDashboardResponse {
  const trendPoints = [...createDepartmentRecordsResponse().records]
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
    scope: createDepartmentSummaryResponse().scope,
    period: createFacultySummaryResponse().period,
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
    ...overrides,
  }
}

export function createUniversityDashboardResponse(
  overrides: Partial<UniversityDashboardResponse> = {},
): UniversityDashboardResponse {
  const trendPoints = [...createUniversityRecordsResponse().records]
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
    scope: createUniversitySummaryResponse().scope,
    period: createFacultySummaryResponse().period,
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
    ...overrides,
  }
}

export function createAnalysisRunsResponse(
  overrides: Partial<AnalysisRunPage> = {},
): AnalysisRunPage {
  return {
    data: [
      {
        id: 901,
        period_id: 300,
        period_label: 'AY 2025-2026 • 2nd Semester • Final',
        school_year_label: 'AY 2025-2026',
        semester: '2nd Semester',
        assessment_period: 'final',
        status: 'failed',
        triggered_at: '2026-04-06T08:00:00Z',
        completed_at: '2026-04-06T08:05:00Z',
        form_config_type: 'shared',
        score_composition: 'composite',
        can_rerun: true,
        requires_explicit_escalation: false,
      },
      {
        id: 902,
        period_id: 301,
        period_label: 'AY 2025-2026 • 1st Semester • Midterm',
        school_year_label: 'AY 2025-2026',
        semester: '1st Semester',
        assessment_period: 'midterm',
        status: 'completed',
        triggered_at: '2026-03-01T08:00:00Z',
        completed_at: '2026-03-01T08:04:00Z',
        form_config_type: 'shared',
        score_composition: 'composite',
        can_rerun: false,
        requires_explicit_escalation: false,
      },
      {
        id: 903,
        period_id: 302,
        period_label: 'AY 2025-2026 • Summer • Final',
        school_year_label: 'AY 2025-2026',
        semester: 'Summer',
        assessment_period: 'final',
        status: 'completed_partial',
        triggered_at: '2026-04-01T09:00:00Z',
        completed_at: '2026-04-01T09:07:00Z',
        form_config_type: 'separate',
        score_composition: 'composite',
        can_rerun: false,
        requires_explicit_escalation: true,
      },
    ],
    pagination: {
      page: 1,
      page_size: 5,
      total_items: 3,
      total_pages: 1,
    },
    ...overrides,
  }
}

export function createAnalysisRunDetail(
  overrides: Partial<AnalysisRunDetail> = {},
): AnalysisRunDetail {
  return {
    ...createAnalysisRunsResponse().data[0],
    no_responses: false,
    has_incomplete_results_warning: false,
    batch_summary: {
      total: 4,
      pending: 0,
      in_progress: 0,
      completed: 2,
      skipped: 1,
      failed: 1,
    },
    fallback_summary: {
      response_gemini_count: 1,
      response_primary_fallback_count: 1,
      keyphrase_gemini_count: 0,
      keyphrase_primary_fallback_count: 0,
      total_fallback_count: 2,
    },
    error_count: 1,
    error_summary: [{ code: 'ANALYSIS_BATCH_TRANSIENT_FAILURE', message: 'Batch 3 timed out.' }],
    ...overrides,
  }
}

export function installAnalysisResultsHandlers({
  facultyRecords = createFacultyRecordsResponse(),
  facultyDashboard = createFacultyDashboardResponse(),
  facultySummary = createFacultySummaryResponse(),
  facultyDetail = createFacultyDetailResponse(),
  departmentRecords = createDepartmentRecordsResponse(),
  departmentDashboard = createDepartmentDashboardResponse(),
  departmentSummary = createDepartmentSummaryResponse(),
  departmentDetail = createDepartmentDetailResponse(),
  universityRecords = createUniversityRecordsResponse(),
  universityDashboard = createUniversityDashboardResponse(),
  universitySummary = createUniversitySummaryResponse(),
  universityDetail = createUniversityDetailResponse(),
  onFacultyRecordsRequest,
  onFacultyDashboardRequest,
  onFacultySummaryRequest,
  onFacultyDetailRequest,
  onDepartmentRecordsRequest,
  onDepartmentDashboardRequest,
  onDepartmentSummaryRequest,
  onDepartmentDetailRequest,
  onUniversityRecordsRequest,
  onUniversityDashboardRequest,
  onUniversitySummaryRequest,
  onUniversityDetailRequest,
}: {
  facultyRecords?: FacultyRecordsResponse
  facultyDashboard?: FacultyDashboardResponse
  facultySummary?: FacultySummaryResponse
  facultyDetail?: FacultyDetailResponse
  departmentRecords?: DepartmentRecordsResponse
  departmentDashboard?: DepartmentDashboardResponse
  departmentSummary?: DepartmentSummaryResponse
  departmentDetail?: DepartmentDetailResponse
  universityRecords?: UniversityRecordsResponse
  universityDashboard?: UniversityDashboardResponse
  universitySummary?: UniversitySummaryResponse
  universityDetail?: UniversityDetailResponse
  onFacultyRecordsRequest?: (request: Request) => void
  onFacultyDashboardRequest?: (request: Request) => void
  onFacultySummaryRequest?: (request: Request) => void
  onFacultyDetailRequest?: (request: Request) => void
  onDepartmentRecordsRequest?: (request: Request) => void
  onDepartmentDashboardRequest?: (request: Request) => void
  onDepartmentSummaryRequest?: (request: Request) => void
  onDepartmentDetailRequest?: (request: Request) => void
  onUniversityRecordsRequest?: (request: Request) => void
  onUniversityDashboardRequest?: (request: Request) => void
  onUniversitySummaryRequest?: (request: Request) => void
  onUniversityDetailRequest?: (request: Request) => void
} = {}) {
  server.use(
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/faculty/records`,
      ({ request }) => {
        onFacultyRecordsRequest?.(request)
        return HttpResponse.json(facultyRecords)
      },
    ),
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/faculty/dashboard`,
      ({ request }) => {
        onFacultyDashboardRequest?.(request)
        return HttpResponse.json(facultyDashboard)
      },
    ),
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/faculty/summary`,
      ({ request }) => {
        onFacultySummaryRequest?.(request)
        return HttpResponse.json(facultySummary)
      },
    ),
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/faculty/detail`,
      ({ request }) => {
        onFacultyDetailRequest?.(request)
        return HttpResponse.json(facultyDetail)
      },
    ),
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/department/records`,
      ({ request }) => {
        onDepartmentRecordsRequest?.(request)
        return HttpResponse.json(departmentRecords)
      },
    ),
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/department/dashboard`,
      ({ request }) => {
        onDepartmentDashboardRequest?.(request)
        return HttpResponse.json(departmentDashboard)
      },
    ),
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/department/summary`,
      ({ request }) => {
        onDepartmentSummaryRequest?.(request)
        return HttpResponse.json(departmentSummary)
      },
    ),
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/department/detail`,
      ({ request }) => {
        onDepartmentDetailRequest?.(request)
        return HttpResponse.json(departmentDetail)
      },
    ),
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/university/records`,
      ({ request }) => {
        onUniversityRecordsRequest?.(request)
        return HttpResponse.json(universityRecords)
      },
    ),
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/university/dashboard`,
      ({ request }) => {
        onUniversityDashboardRequest?.(request)
        return HttpResponse.json(universityDashboard)
      },
    ),
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/university/summary`,
      ({ request }) => {
        onUniversitySummaryRequest?.(request)
        return HttpResponse.json(universitySummary)
      },
    ),
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/university/detail`,
      ({ request }) => {
        onUniversityDetailRequest?.(request)
        return HttpResponse.json(universityDetail)
      },
    ),
  )
}

export function installAnalysisRunHandlers(options?: {
  runs?: AnalysisRunPage
  details?: Record<number, AnalysisRunDetail>
}) {
  const runState = {
    runs: options?.runs ?? createAnalysisRunsResponse(),
    details:
      options?.details ??
      Object.fromEntries(
        createAnalysisRunsResponse().data.map((run) => [
          run.id,
          createAnalysisRunDetail({
            ...run,
            has_incomplete_results_warning: run.status === 'completed_partial',
            error_summary:
              run.status === 'completed_partial'
                ? [{ code: 'ANALYSIS_BATCH_TRANSIENT_FAILURE', message: 'One batch was skipped.' }]
                : run.status === 'failed'
                  ? [{ code: 'ANALYSIS_RUN_FAILED', message: 'The orchestrator aborted.' }]
                  : [],
            error_count: run.status === 'completed' ? 0 : 1,
          }),
        ]),
      ),
  }

  server.use(
    http.get(`${API_BASE_URL}/api/v1/evaluations/analysis/runs`, () =>
      HttpResponse.json(runState.runs),
    ),
    http.get(`${API_BASE_URL}/api/v1/evaluations/analysis/runs/:runId`, ({ params }) => {
      const runId = Number(params.runId)
      const detail = runState.details[runId]
      if (!detail) {
        return HttpResponse.json(
          {
            error: { code: 'NOT_FOUND', message: 'Run missing.' },
            requestId: 'analysis-run-missing',
          },
          { status: 404 },
        )
      }
      return HttpResponse.json(detail)
    }),
    http.post(`${API_BASE_URL}/api/v1/evaluations/analysis/runs/:runId/rerun`, ({ params }) => {
      const runId = Number(params.runId)
      const detail = runState.details[runId]
      const nextDetail: AnalysisRunDetail = {
        ...detail,
        status: 'pending',
        can_rerun: false,
        requires_explicit_escalation: false,
      }
      runState.details[runId] = nextDetail
      runState.runs = {
        ...runState.runs,
        data: runState.runs.data.map((run) =>
          run.id === runId
            ? { ...run, status: 'pending', can_rerun: false, requires_explicit_escalation: false }
            : run,
        ),
      }
      const response: AnalysisRunActionResponse = { run: nextDetail }
      return HttpResponse.json(response, { status: 202 })
    }),
    http.post(
      `${API_BASE_URL}/api/v1/evaluations/analysis/runs/:runId/escalate-to-failed`,
      ({ params }) => {
        const runId = Number(params.runId)
        const detail = runState.details[runId]
        const nextDetail: AnalysisRunDetail = {
          ...detail,
          status: 'failed',
          can_rerun: true,
          requires_explicit_escalation: false,
          has_incomplete_results_warning: false,
        }
        runState.details[runId] = nextDetail
        runState.runs = {
          ...runState.runs,
          data: runState.runs.data.map((run) =>
            run.id === runId
              ? { ...run, status: 'failed', can_rerun: true, requires_explicit_escalation: false }
              : run,
          ),
        }
        const response: AnalysisRunActionResponse = { run: nextDetail }
        return HttpResponse.json(response)
      },
    ),
  )
}

export { renderWithQueryClient }
