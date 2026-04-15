import { http, HttpResponse } from 'msw'
import type {
  AnalysisOpenEndedResponseItem,
  AnalysisOpenEndedResponsesPage,
  AnalysisRunActionResponse,
  DepartmentDashboardResponse,
  AnalysisRunDetail,
  AnalysisRunPage,
  DepartmentDetailResponse,
  DepartmentOverviewResponse,
  DepartmentRecordsResponse,
  DepartmentSummaryResponse,
  DepartmentTemplateDetailResponse,
  FacultyDashboardResponse,
  FacultyDetailResponse,
  FacultyOverviewResponse,
  FacultyRecordsResponse,
  FacultySummaryResponse,
  FacultyTemplateDetailResponse,
  UniversityDashboardResponse,
  UniversityDetailResponse,
  UniversityOverviewResponse,
  UniversityRecordsResponse,
  UniversitySummaryResponse,
  UniversityTemplateDetailResponse,
} from '@/api/evaluations/analysis'
import { getTestApiBase } from '@/test/api'
import { server } from '@/test/msw/server'
import { renderWithQueryClient } from '@/test/utils'

export const API_BASE_URL = getTestApiBase()

function createSentimentCounts(
  responses: Array<{ sentiment_label: 'positive' | 'neutral' | 'negative' | null }>,
) {
  return {
    positive: responses.filter((response) => response.sentiment_label === 'positive').length,
    neutral: responses.filter((response) => response.sentiment_label === 'neutral').length,
    negative: responses.filter((response) => response.sentiment_label === 'negative').length,
  }
}

function buildOpenEndedResponsesPageForRequest(
  page: AnalysisOpenEndedResponsesPage,
  request: Request,
): AnalysisOpenEndedResponsesPage {
  const url = new URL(request.url)
  const templateQuestionId = Number(url.searchParams.get('template_question_id') ?? '')
  const sentiment = url.searchParams.get('sentiment')
  const requestedPage = Number(url.searchParams.get('page') ?? '1')
  const requestedPageSize = Number(url.searchParams.get('page_size') ?? '5')

  const filteredItems = page.items.filter((item) => {
    if (Number.isFinite(templateQuestionId) && templateQuestionId > 0) {
      if (item.template_question_id !== templateQuestionId) {
        return false
      }
    }
    if (sentiment && item.sentiment_label !== sentiment) {
      return false
    }
    return true
  })

  const safePage = Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1
  const safePageSize =
    Number.isFinite(requestedPageSize) && requestedPageSize > 0 ? requestedPageSize : 5
  const start = (safePage - 1) * safePageSize

  return {
    items: filteredItems.slice(start, start + safePageSize),
    pagination: {
      page: safePage,
      page_size: safePageSize,
      total_items: filteredItems.length,
      total_pages: filteredItems.length === 0 ? 0 : Math.ceil(filteredItems.length / safePageSize),
    },
  }
}

function createStudentTextResponse(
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

function createDepartmentHeadTextResponse(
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
      timeframe_id: 300,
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
  const records: FacultyRecordsResponse['records'] = [
    {
      period: {
        timeframe_id: 300,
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
        timeframe_id: 299,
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
        timeframe_id: 298,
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
  ]
  return {
    scope: createFacultySummaryResponse().scope,
    empty_state: {
      is_empty: false,
      reason: null,
    },
    filters: {
      school_year_labels: ['AY 2025-2026', 'AY 2024-2025'],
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
    ...overrides,
  }
}

export function createDepartmentRecordsResponse(
  overrides: Partial<DepartmentRecordsResponse> = {},
): DepartmentRecordsResponse {
  const records = createFacultyRecordsResponse().records.map((record) => ({
    period: record.period,
    overall_score: record.overall_score,
  }))
  return {
    scope: createDepartmentSummaryResponse().scope,
    empty_state: {
      is_empty: false,
      reason: null,
    },
    filters: createFacultyRecordsResponse().filters,
    pagination: {
      page: 1,
      page_size: 5,
      total_items: records.length,
      total_pages: 1,
    },
    records,
    ...overrides,
  }
}

export function createUniversityRecordsResponse(
  overrides: Partial<UniversityRecordsResponse> = {},
): UniversityRecordsResponse {
  const records = createFacultyRecordsResponse().records.map((record) => ({
    period: record.period,
    overall_score: record.overall_score,
  }))
  return {
    scope: createUniversitySummaryResponse().scope,
    empty_state: {
      is_empty: false,
      reason: null,
    },
    filters: createFacultyRecordsResponse().filters,
    pagination: {
      page: 1,
      page_size: 5,
      total_items: records.length,
      total_pages: 1,
    },
    records,
    ...overrides,
  }
}

export function createFacultyOverviewResponse(
  overrides: Partial<FacultyOverviewResponse> = {},
): FacultyOverviewResponse {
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
        positive: [createStudentTextResponse()],
        neutral: [
          createStudentTextResponse({
            analysis_response_id: 702,
            text: 'Student neutral line 1\nStudent neutral line 2',
            sentiment_label: 'neutral',
            qualitative_score: 0.58,
          }),
        ],
        negative: [
          createStudentTextResponse({
            analysis_response_id: 703,
            text: 'Student concern line 1\nStudent concern line 2',
            sentiment_label: 'negative',
            qualitative_score: 0.32,
          }),
        ],
      },
      department_head_remarks: [createDepartmentHeadTextResponse()],
      feedback: {
        positive: [],
        neutral: [],
        negative: [],
      },
    },
    available_departments: [],
    self_available: null,
    ...overrides,
  }
}

export function createDepartmentOverviewResponse(
  overrides: Partial<DepartmentOverviewResponse> = {},
): DepartmentOverviewResponse {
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
        positive: [createStudentTextResponse()],
        neutral: [],
        negative: [
          createStudentTextResponse({
            analysis_response_id: 704,
            text: 'Department concern line 1\nDepartment concern line 2',
            sentiment_label: 'negative',
            qualitative_score: 0.35,
          }),
        ],
      },
      department_head_remarks: [createDepartmentHeadTextResponse()],
      feedback: {
        positive: [],
        neutral: [],
        negative: [],
      },
    },
    available_departments: [],
    self_available: true,
    ...overrides,
  }
}

export function createUniversityOverviewResponse(
  overrides: Partial<UniversityOverviewResponse> = {},
): UniversityOverviewResponse {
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
          createStudentTextResponse(),
          createDepartmentHeadTextResponse({
            analysis_response_id: 802,
            text: 'University dept-head line 1\nUniversity dept-head line 2',
            sentiment_label: 'positive',
          }),
        ],
        neutral: [
          createStudentTextResponse({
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
    ...overrides,
  }
}

export function createFacultyTemplateDetailResponse(
  overrides: Partial<FacultyTemplateDetailResponse> = {},
): FacultyTemplateDetailResponse {
  const studentResponses = [createStudentTextResponse()]
  const departmentResponses = [createDepartmentHeadTextResponse()]
  return {
    scope: createFacultySummaryResponse().scope,
    period: createFacultySummaryResponse().period,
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
              response_count: studentResponses.length,
              sentiment_counts: createSentimentCounts(studentResponses),
              responses: studentResponses,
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
              response_count: departmentResponses.length,
              sentiment_counts: createSentimentCounts(departmentResponses),
              responses: departmentResponses,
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
    ...overrides,
  }
}

export function createDepartmentTemplateDetailResponse(
  overrides: Partial<DepartmentTemplateDetailResponse> = {},
): DepartmentTemplateDetailResponse {
  const studentResponses = [createStudentTextResponse()]
  const departmentResponses = [createDepartmentHeadTextResponse()]
  return {
    scope: createDepartmentSummaryResponse().scope,
    period: createFacultySummaryResponse().period,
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
              response_count: studentResponses.length,
              sentiment_counts: createSentimentCounts(studentResponses),
              responses: studentResponses,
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
              response_count: departmentResponses.length,
              sentiment_counts: createSentimentCounts(departmentResponses),
              responses: departmentResponses,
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
    ...overrides,
  }
}

export function createUniversityTemplateDetailResponse(
  overrides: Partial<UniversityTemplateDetailResponse> = {},
): UniversityTemplateDetailResponse {
  const combinedResponses = [
    createStudentTextResponse(),
    createDepartmentHeadTextResponse({
      analysis_response_id: 803,
      text: 'Institution remark line 1\nInstitution remark line 2',
      sentiment_label: 'positive',
    }),
  ]
  return {
    scope: createUniversitySummaryResponse().scope,
    period: createFacultySummaryResponse().period,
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
              response_count: combinedResponses.length,
              sentiment_counts: createSentimentCounts(combinedResponses),
              responses: combinedResponses,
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
    ...overrides,
  }
}

export function createFacultyOpenEndedResponsesPage(
  overrides: Partial<AnalysisOpenEndedResponsesPage> = {},
): AnalysisOpenEndedResponsesPage {
  const items: AnalysisOpenEndedResponseItem[] = [
    {
      ...createStudentTextResponse(),
      template_question_id: 201,
      prompt: 'What helped your learning the most?',
      section_label: 'Student Evaluation',
    },
    {
      ...createDepartmentHeadTextResponse(),
      template_question_id: 2021,
      prompt: 'What should this faculty member improve next?',
      section_label: 'Department Head Evaluation',
    },
  ]
  return {
    items,
    pagination: {
      page: 1,
      page_size: 5,
      total_items: items.length,
      total_pages: 1,
    },
    ...overrides,
  }
}

export function createDepartmentOpenEndedResponsesPage(
  overrides: Partial<AnalysisOpenEndedResponsesPage> = {},
): AnalysisOpenEndedResponsesPage {
  const items: AnalysisOpenEndedResponseItem[] = [
    {
      ...createStudentTextResponse(),
      template_question_id: 401,
      prompt: 'What should faculty keep doing?',
      section_label: 'Student Evaluation',
    },
    {
      ...createDepartmentHeadTextResponse(),
      template_question_id: 402,
      prompt: 'Department leadership note',
      section_label: 'Department Head Evaluation',
    },
  ]
  return {
    items,
    pagination: {
      page: 1,
      page_size: 5,
      total_items: items.length,
      total_pages: 1,
    },
    ...overrides,
  }
}

export function createUniversityOpenEndedResponsesPage(
  overrides: Partial<AnalysisOpenEndedResponsesPage> = {},
): AnalysisOpenEndedResponsesPage {
  const items: AnalysisOpenEndedResponseItem[] = [
    {
      ...createStudentTextResponse(),
      template_question_id: 601,
      prompt: 'What stood out this term?',
      section_label: 'Combined',
    },
    {
      ...createDepartmentHeadTextResponse({
        analysis_response_id: 803,
        text: 'Institution remark line 1\nInstitution remark line 2',
        sentiment_label: 'positive',
      }),
      template_question_id: 601,
      prompt: 'What stood out this term?',
      section_label: 'Combined',
    },
  ]
  return {
    items,
    pagination: {
      page: 1,
      page_size: 5,
      total_items: items.length,
      total_pages: 1,
    },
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
        submission_count: 18,
        qualitative_response_count: 11,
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
        submission_count: 42,
        qualitative_response_count: 27,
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
        submission_count: 12,
        qualitative_response_count: 7,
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
    filters: {
      school_year_labels: ['AY 2025-2026'],
      semesters: ['2nd Semester', '1st Semester', 'Summer'],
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
    issues: [
      {
        severity: 'medium',
        title: 'Part of the run timed out and was skipped',
        summary:
          'One batch exceeded its processing window or hit a temporary worker problem. The rest of the run may still be usable.',
        recommended_action:
          'Retry the run. If the same batch keeps failing, contact technical support with the run details.',
        affected_batch: 2,
        technical_code: 'ANALYSIS_BATCH_TRANSIENT_FAILURE',
        technical_details: {
          code: 'ANALYSIS_BATCH_TRANSIENT_FAILURE',
          message: 'Batch 3 timed out.',
        },
      },
    ],
    ...overrides,
  }
}

export function installAnalysisResultsHandlers({
  facultyRecords = createFacultyRecordsResponse(),
  facultyDashboard = createFacultyDashboardResponse(),
  facultySummary = createFacultySummaryResponse(),
  facultyDetail = createFacultyDetailResponse(),
  facultyOverview = createFacultyOverviewResponse(),
  facultyTemplateDetail = createFacultyTemplateDetailResponse(),
  facultyOpenEndedResponses = createFacultyOpenEndedResponsesPage(),
  departmentRecords = createDepartmentRecordsResponse(),
  departmentDashboard = createDepartmentDashboardResponse(),
  departmentSummary = createDepartmentSummaryResponse(),
  departmentDetail = createDepartmentDetailResponse(),
  departmentOverview = createDepartmentOverviewResponse(),
  departmentTemplateDetail = createDepartmentTemplateDetailResponse(),
  departmentOpenEndedResponses = createDepartmentOpenEndedResponsesPage(),
  universityRecords = createUniversityRecordsResponse(),
  universityDashboard = createUniversityDashboardResponse(),
  universitySummary = createUniversitySummaryResponse(),
  universityDetail = createUniversityDetailResponse(),
  universityOverview = createUniversityOverviewResponse(),
  universityTemplateDetail = createUniversityTemplateDetailResponse(),
  universityOpenEndedResponses = createUniversityOpenEndedResponsesPage(),
  onFacultyRecordsRequest,
  onFacultyDashboardRequest,
  onFacultySummaryRequest,
  onFacultyDetailRequest,
  onFacultyOverviewRequest,
  onFacultyTemplateDetailRequest,
  onFacultyOpenEndedResponsesRequest,
  onDepartmentRecordsRequest,
  onDepartmentDashboardRequest,
  onDepartmentSummaryRequest,
  onDepartmentDetailRequest,
  onDepartmentOverviewRequest,
  onDepartmentTemplateDetailRequest,
  onDepartmentOpenEndedResponsesRequest,
  onUniversityRecordsRequest,
  onUniversityDashboardRequest,
  onUniversitySummaryRequest,
  onUniversityDetailRequest,
  onUniversityOverviewRequest,
  onUniversityTemplateDetailRequest,
  onUniversityOpenEndedResponsesRequest,
}: {
  facultyRecords?: FacultyRecordsResponse
  facultyDashboard?: FacultyDashboardResponse
  facultySummary?: FacultySummaryResponse
  facultyDetail?: FacultyDetailResponse
  facultyOverview?: FacultyOverviewResponse
  facultyTemplateDetail?: FacultyTemplateDetailResponse
  facultyOpenEndedResponses?: AnalysisOpenEndedResponsesPage
  departmentRecords?: DepartmentRecordsResponse
  departmentDashboard?: DepartmentDashboardResponse
  departmentSummary?: DepartmentSummaryResponse
  departmentDetail?: DepartmentDetailResponse
  departmentOverview?: DepartmentOverviewResponse
  departmentTemplateDetail?: DepartmentTemplateDetailResponse
  departmentOpenEndedResponses?: AnalysisOpenEndedResponsesPage
  universityRecords?: UniversityRecordsResponse
  universityDashboard?: UniversityDashboardResponse
  universitySummary?: UniversitySummaryResponse
  universityDetail?: UniversityDetailResponse
  universityOverview?: UniversityOverviewResponse
  universityTemplateDetail?: UniversityTemplateDetailResponse
  universityOpenEndedResponses?: AnalysisOpenEndedResponsesPage
  onFacultyRecordsRequest?: (request: Request) => void
  onFacultyDashboardRequest?: (request: Request) => void
  onFacultySummaryRequest?: (request: Request) => void
  onFacultyDetailRequest?: (request: Request) => void
  onFacultyOverviewRequest?: (request: Request) => void
  onFacultyTemplateDetailRequest?: (request: Request) => void
  onFacultyOpenEndedResponsesRequest?: (request: Request) => void
  onDepartmentRecordsRequest?: (request: Request) => void
  onDepartmentDashboardRequest?: (request: Request) => void
  onDepartmentSummaryRequest?: (request: Request) => void
  onDepartmentDetailRequest?: (request: Request) => void
  onDepartmentOverviewRequest?: (request: Request) => void
  onDepartmentTemplateDetailRequest?: (request: Request) => void
  onDepartmentOpenEndedResponsesRequest?: (request: Request) => void
  onUniversityRecordsRequest?: (request: Request) => void
  onUniversityDashboardRequest?: (request: Request) => void
  onUniversitySummaryRequest?: (request: Request) => void
  onUniversityDetailRequest?: (request: Request) => void
  onUniversityOverviewRequest?: (request: Request) => void
  onUniversityTemplateDetailRequest?: (request: Request) => void
  onUniversityOpenEndedResponsesRequest?: (request: Request) => void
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
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/faculty/overview`,
      ({ request }) => {
        onFacultyOverviewRequest?.(request)
        return HttpResponse.json(facultyOverview)
      },
    ),
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/faculty/template-detail`,
      ({ request }) => {
        onFacultyTemplateDetailRequest?.(request)
        return HttpResponse.json(facultyTemplateDetail)
      },
    ),
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/faculty/open-ended-responses`,
      ({ request }) => {
        onFacultyOpenEndedResponsesRequest?.(request)
        return HttpResponse.json(
          buildOpenEndedResponsesPageForRequest(facultyOpenEndedResponses, request),
        )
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
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/department/overview`,
      ({ request }) => {
        onDepartmentOverviewRequest?.(request)
        return HttpResponse.json(departmentOverview)
      },
    ),
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/department/template-detail`,
      ({ request }) => {
        onDepartmentTemplateDetailRequest?.(request)
        return HttpResponse.json(departmentTemplateDetail)
      },
    ),
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/department/open-ended-responses`,
      ({ request }) => {
        onDepartmentOpenEndedResponsesRequest?.(request)
        return HttpResponse.json(
          buildOpenEndedResponsesPageForRequest(departmentOpenEndedResponses, request),
        )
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
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/university/overview`,
      ({ request }) => {
        onUniversityOverviewRequest?.(request)
        return HttpResponse.json(universityOverview)
      },
    ),
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/university/template-detail`,
      ({ request }) => {
        onUniversityTemplateDetailRequest?.(request)
        return HttpResponse.json(universityTemplateDetail)
      },
    ),
    http.get(
      `${API_BASE_URL}/api/v1/evaluations/analysis/results/university/open-ended-responses`,
      ({ request }) => {
        onUniversityOpenEndedResponsesRequest?.(request)
        return HttpResponse.json(
          buildOpenEndedResponsesPageForRequest(universityOpenEndedResponses, request),
        )
      },
    ),
  )
}

export function installAnalysisRunHandlers(options?: {
  runs?: AnalysisRunPage
  details?: Record<number, AnalysisRunDetail>
  onListRunsRequest?: (request: Request) => void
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
            issues:
              run.status === 'completed_partial'
                ? [
                    {
                      severity: 'medium',
                      title: 'Part of the run timed out and was skipped',
                      summary:
                        'One batch exceeded its processing window or hit a temporary worker problem. The rest of the run may still be usable.',
                      recommended_action:
                        'Retry the run. If the same batch keeps failing, contact technical support with the run details.',
                      affected_batch: 0,
                      technical_code: 'ANALYSIS_BATCH_TRANSIENT_FAILURE',
                      technical_details: {
                        code: 'ANALYSIS_BATCH_TRANSIENT_FAILURE',
                        message: 'One batch was skipped.',
                      },
                    },
                  ]
                : run.status === 'failed'
                  ? [
                      {
                        severity: 'high',
                        title: 'Analysis run needs attention',
                        summary: 'The orchestrator aborted.',
                        recommended_action: 'Review the run details and retry if needed.',
                        technical_code: 'ANALYSIS_RUN_FAILED',
                        technical_details: {
                          code: 'ANALYSIS_RUN_FAILED',
                          message: 'The orchestrator aborted.',
                        },
                      },
                    ]
                  : [],
            error_count: run.status === 'completed' ? 0 : 1,
          }),
        ]),
      ),
  }

  server.use(
    http.get(`${API_BASE_URL}/api/v1/evaluations/analysis/runs`, ({ request }) => {
      options?.onListRunsRequest?.(request)

      const url = new URL(request.url)
      const search = url.searchParams.get('search')?.trim().toLowerCase() ?? ''
      const schoolYear = url.searchParams.get('school_year_label')
      const semester = url.searchParams.get('semester')
      const assessmentPeriod = url.searchParams.get('assessment_period')
      const status = url.searchParams.get('status')
      const page = Number.parseInt(url.searchParams.get('page') ?? '1', 10) || 1
      const pageSize = Number.parseInt(url.searchParams.get('page_size') ?? '5', 10) || 5

      const filtered = runState.runs.data.filter((run) => {
        if (schoolYear && run.school_year_label !== schoolYear) {
          return false
        }
        if (semester && run.semester !== semester) {
          return false
        }
        if (assessmentPeriod && run.assessment_period !== assessmentPeriod) {
          return false
        }
        if (status && run.status !== status) {
          return false
        }
        if (!search) {
          return true
        }
        const haystack = [
          run.period_label,
          run.school_year_label,
          run.semester,
          run.assessment_period,
        ]
          .join(' ')
          .toLowerCase()
        return haystack.includes(search)
      })

      const paged = filtered.slice((page - 1) * pageSize, page * pageSize)
      return HttpResponse.json({
        data: paged,
        pagination: {
          page,
          page_size: pageSize,
          total_items: filtered.length,
          total_pages: Math.max(1, Math.ceil(filtered.length / pageSize)),
        },
        filters: runState.runs.filters,
      })
    }),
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
        completed_at: null,
        can_rerun: false,
        requires_explicit_escalation: false,
        has_incomplete_results_warning: false,
        batch_summary: {
          total: 0,
          pending: 0,
          in_progress: 0,
          completed: 0,
          skipped: 0,
          failed: 0,
        },
        fallback_summary: {
          response_gemini_count: 0,
          response_primary_fallback_count: 0,
          keyphrase_gemini_count: 0,
          keyphrase_primary_fallback_count: 0,
          total_fallback_count: 0,
        },
        error_count: 0,
        error_summary: [],
        issues: [],
      }
      runState.details[runId] = nextDetail
      runState.runs = {
        ...runState.runs,
        data: runState.runs.data.map((run) =>
          run.id === runId
            ? {
                ...run,
                status: 'pending',
                completed_at: null,
                can_rerun: false,
                requires_explicit_escalation: false,
              }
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
