import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import FacultyAISuggestionsPage from '@/features/evaluations/faculty/FacultyAISuggestionsPage'

const navigateMock = vi.fn()
const routerStateMock = vi.fn()
const facultyRecordsMock = vi.fn()
const facultyTemplateDetailMock = vi.fn()
const facultyRunsListMock = vi.fn()
const facultyRunDetailMock = vi.fn()
const generateMutationMock = vi.fn()
const generateMutateAsyncMock = vi.fn()
const runMutationsMock = vi.fn()
const facultyReadinessMock = vi.fn()

vi.mock('@tanstack/react-router', async () => {
  const actual =
    await vi.importActual<typeof import('@tanstack/react-router')>('@tanstack/react-router')
  return {
    ...actual,
    useRouter: () => ({ navigate: navigateMock }),
    useRouterState: (input?: { select?: (state: { location: unknown }) => unknown }) => {
      const state = { location: routerStateMock() }
      return input?.select ? input.select(state) : state
    },
  }
})

vi.mock('@/hooks/useEvaluationAnalysis', () => ({
  useFacultyAnalysisRecords: () => facultyRecordsMock(),
  facultyAnalysisTemplateDetailQueryOptions: () => ({
    queryKey: ['faculty', 'template-detail'],
    queryFn: async () => facultyTemplateDetailMock(),
  }),
}))

vi.mock('@/hooks/useFacultyAISuggestions', () => ({
  useGenerateFacultyAISuggestions: () => generateMutationMock(),
  useFacultyAISuggestionRunMutations: () => runMutationsMock(),
  useFacultyAISuggestionReadiness: (...args: unknown[]) => facultyReadinessMock(...args),
  facultyAISuggestionRunsQueryOptions: () => ({
    queryKey: ['faculty', 'ai-runs'],
    queryFn: async () => facultyRunsListMock(),
  }),
  facultyAISuggestionRunDetailQueryOptions: () => ({
    queryKey: ['faculty', 'ai-run-detail'],
    queryFn: async () => facultyRunDetailMock(),
  }),
}))

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <FacultyAISuggestionsPage />
    </QueryClientProvider>,
  )
}

async function selectFieldOption(label: string, option: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' })
  fireEvent.click(await screen.findByRole('option', { name: option }))
}

describe('FacultyAISuggestionsPage', () => {
  beforeEach(() => {
    navigateMock.mockReset()
    generateMutateAsyncMock.mockReset()
    facultyReadinessMock.mockReset()
    routerStateMock.mockReturnValue({
      pathname: '/faculty/dashboard',
      search: { view: 'ai_suggestions' },
    })
    facultyRecordsMock.mockReturnValue({
      data: {
        filters: {
          school_year_labels: ['AY 2025-2026', 'AY 2024-2025'],
          semesters: ['1st Semester', '2nd Semester'],
          assessment_periods: ['midterm', 'final'],
        },
        records: [
          {
            period: {
              period_id: 12,
              period_label: 'Midterm',
              school_year_label: 'AY 2025-2026',
              semester: '1st Semester',
              assessment_period: 'midterm',
              assessment_period_label: 'Midterm',
              run_id: 7,
              run_status: 'completed',
            },
            student_overall_score: 90,
            department_head_overall_score: 89,
            overall_score: 90,
          },
        ],
      },
      isPending: false,
      isError: false,
      error: null,
    })
    facultyTemplateDetailMock.mockResolvedValue({
      evaluator_source: {
        available: ['combined', 'student', 'department_head'],
      },
      subject_options: [
        {
          subject_id: 77,
          subject_code: 'CS101',
          subject_name: 'Programming 1',
        },
      ],
    })
    facultyRunsListMock.mockResolvedValue({
      data: [
        {
          id: 9101,
          status: 'active',
          generated_at: '2026-03-24T08:10:00+08:00',
          archived_at: null,
          scope: { mode: 'self', faculty_id: 20, faculty_name: 'Faye Faculty' },
          period: {
            period_id: 12,
            period_label: 'Midterm',
            school_year_label: 'AY 2025-2026',
            semester: '1st Semester',
            assessment_period: 'midterm',
            run_id: 7,
            run_status: 'completed',
          },
          selected_subject: {
            subject_id: 77,
            subject_code: 'CS101',
            subject_name: 'Programming 1',
          },
          respondent_count: 28,
          filter_context_label: 'AY 2025-2026 · 1st Semester · midterm · CS101',
          evaluator_source: {
            selected: 'combined',
            available: ['combined', 'student', 'department_head'],
          },
          summary: 'Summary text',
          confidence_percentage: 84,
          can_archive: true,
          can_delete: false,
        },
      ],
      pagination: { page: 1, page_size: 5, total_items: 1, total_pages: 1 },
      filters: { status: 'all', scope: null },
    })
    facultyRunDetailMock.mockResolvedValue({
      id: 9101,
      status: 'active',
      generated_at: '2026-03-24T08:10:00+08:00',
      archived_at: null,
      model_name: 'gemini-2.5-flash-lite',
      scope: { mode: 'self', faculty_id: 20, faculty_name: 'Faye Faculty' },
      period: {
        period_id: 12,
        period_label: 'Midterm',
        school_year_label: 'AY 2025-2026',
        semester: '1st Semester',
        assessment_period: 'midterm',
        run_id: 7,
        run_status: 'completed',
      },
      selected_subject: {
        subject_id: 77,
        subject_code: 'CS101',
        subject_name: 'Programming 1',
      },
      respondent_count: 28,
      filter_context_label: 'AY 2025-2026 · 1st Semester · midterm · CS101',
      evaluator_source: {
        selected: 'combined',
        available: ['combined', 'student', 'department_head'],
      },
      empty_state: { is_empty: false, reason: null },
      suggestion_result: {
        summary: 'Summary text',
        key_takeaway: 'Key takeaway',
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
      can_archive: true,
      can_delete: false,
    })
    generateMutationMock.mockReturnValue({
      isPending: false,
      isError: false,
      error: null,
      mutateAsync: generateMutateAsyncMock.mockResolvedValue({
        saved_suggestion: { id: 9101, generated_at: '2026-03-24T08:10:00+08:00' },
      }),
      reset: vi.fn(),
    })
    runMutationsMock.mockReturnValue({
      archiveRun: vi.fn(),
      deleteRun: vi.fn(),
      exportRunPdf: vi.fn(),
      isArchiving: false,
      isDeleting: false,
      isExporting: false,
    })
    facultyReadinessMock.mockReturnValue({
      data: {
        scope: { mode: 'self', faculty_id: 20, faculty_name: 'Faye Faculty' },
        period: {
          period_id: 12,
          period_label: 'Midterm',
          school_year_label: 'AY 2025-2026',
          semester: '1st Semester',
          assessment_period: 'midterm',
          run_id: 7,
          run_status: 'completed',
        },
        selected_subject: null,
        respondent_count: 28,
        filter_context_label: 'AY 2025-2026 · 1st Semester · midterm · Overall',
        evaluator_source: {
          selected: 'combined',
          available: ['combined', 'student', 'department_head'],
        },
        empty_state: { is_empty: false, reason: null },
      },
      isPending: false,
      isFetching: false,
      isError: false,
      error: null,
    })
  })

  it('renders the saved runs list by default', async () => {
    renderPage()

    expect(
      await screen.findByRole('heading', { name: 'AI Suggestions', level: 2 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Generate Suggestions' })).toBeInTheDocument()
    expect(
      await screen.findByText('AY 2025 - 2026 · 1st Semester · Midterm · CS101'),
    ).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Academic Term' })).toBeInTheDocument()
    expect(screen.queryByText('Summary text')).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /view saved ai suggestion 9101/i }),
    ).toBeInTheDocument()
  })

  it('hides pagination when there are no saved runs', async () => {
    facultyRunsListMock.mockResolvedValue({
      data: [],
      pagination: { page: 1, page_size: 5, total_items: 0, total_pages: 0 },
      filters: { status: 'all', scope: null },
    })

    renderPage()

    expect(await screen.findByText('No saved AI suggestions yet')).toBeInTheDocument()
    expect(screen.queryByText('Rows per page')).not.toBeInTheDocument()
  })

  it('keeps the list-level Generate Suggestions action disabled when no analyzed periods are available', async () => {
    facultyRecordsMock.mockReturnValue({
      data: {
        empty_state: { is_empty: true, reason: 'no_completed_run' },
        records: [],
      },
      isPending: false,
      isError: false,
      error: null,
    })
    facultyRunsListMock.mockResolvedValue({
      data: [],
      pagination: { page: 1, page_size: 5, total_items: 0, total_pages: 0 },
      filters: { status: 'all', scope: null },
    })

    renderPage()

    expect(await screen.findByRole('button', { name: 'Generate Suggestions' })).toBeDisabled()
    expect(
      screen.getByText(
        'Generate Suggestions unlocks after a completed evaluation analysis period is available.',
      ),
    ).toBeInTheDocument()
  })

  it('renders the generate mode controls when requested via search params', async () => {
    routerStateMock.mockReturnValue({
      pathname: '/faculty/dashboard',
      search: { view: 'ai_suggestions', aiSuggestionsMode: 'generate' },
    })

    renderPage()

    expect(await screen.findByRole('radio', { name: 'Current Period' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByRole('button', { name: 'Generate Suggestions' })).toBeEnabled()
  })

  it('keeps generation disabled when current selection has no usable analysis data', async () => {
    facultyReadinessMock.mockReturnValue({
      data: {
        scope: { mode: 'self', faculty_id: 20, faculty_name: 'Faye Faculty' },
        period: {
          period_id: 12,
          period_label: 'Midterm',
          school_year_label: 'AY 2025-2026',
          semester: '1st Semester',
          assessment_period: 'midterm',
          run_id: 7,
          run_status: 'completed',
        },
        selected_subject: null,
        respondent_count: 0,
        filter_context_label: 'AY 2025-2026 · 1st Semester · midterm · Overall',
        evaluator_source: {
          selected: 'combined',
          available: ['combined', 'student', 'department_head'],
        },
        empty_state: { is_empty: true, reason: 'no_scope_results' },
      },
      isPending: false,
      isFetching: false,
      isError: false,
      error: null,
    })
    routerStateMock.mockReturnValue({
      pathname: '/faculty/dashboard',
      search: { view: 'ai_suggestions', aiSuggestionsMode: 'generate' },
    })

    renderPage()

    expect(await screen.findByRole('button', { name: 'Generate Suggestions' })).toBeDisabled()
  })

  it('does not loop-reset in list mode when the mutation object identity changes', async () => {
    const resetSpy = vi.fn()
    generateMutationMock.mockImplementation(() => ({
      isPending: false,
      isError: false,
      error: null,
      mutateAsync: vi.fn().mockResolvedValue({
        saved_suggestion: { id: 9101, generated_at: '2026-03-24T08:10:00+08:00' },
      }),
      reset: resetSpy,
    }))

    renderPage()

    expect(
      await screen.findByRole('heading', { name: 'AI Suggestions', level: 2 }),
    ).toBeInTheDocument()
    expect(resetSpy).toHaveBeenCalledTimes(1)
  })

  it('uses exact selector payloads for current-period generation', async () => {
    const user = userEvent.setup()
    routerStateMock.mockReturnValue({
      pathname: '/faculty/dashboard',
      search: { view: 'ai_suggestions', aiSuggestionsMode: 'generate' },
    })

    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Generate Suggestions' }))

    expect(generateMutateAsyncMock).toHaveBeenCalledWith(
      expect.objectContaining({
        period_id: 12,
        timeframe_id: undefined,
      }),
    )
    expect(generateMutateAsyncMock.mock.calls[0]?.[0]).not.toHaveProperty('school_year_label')
    expect(navigateMock).toHaveBeenCalled()
  })

  it('uses rollup payloads for custom-filter generation with academic year only', async () => {
    const user = userEvent.setup()
    routerStateMock.mockReturnValue({
      pathname: '/faculty/dashboard',
      search: { view: 'ai_suggestions', aiSuggestionsMode: 'generate' },
    })

    renderPage()
    await user.click(await screen.findByRole('radio', { name: 'Custom Filters' }))
    await selectFieldOption('Academic Year', 'AY 2025-2026')
    await user.click(screen.getByRole('button', { name: 'Generate Suggestions' }))

    expect(generateMutateAsyncMock).toHaveBeenCalledWith(
      expect.objectContaining({
        school_year_label: 'AY 2025-2026',
        semester: undefined,
        assessment_period: undefined,
      }),
    )
    expect(generateMutateAsyncMock.mock.calls[0]?.[0]).not.toHaveProperty('period_id')
    expect(generateMutateAsyncMock.mock.calls[0]?.[0]).not.toHaveProperty('timeframe_id')
  })

  it('uses rollup payloads for custom-filter generation with academic year and semester', async () => {
    const user = userEvent.setup()
    routerStateMock.mockReturnValue({
      pathname: '/faculty/dashboard',
      search: { view: 'ai_suggestions', aiSuggestionsMode: 'generate' },
    })

    renderPage()
    await user.click(await screen.findByRole('radio', { name: 'Custom Filters' }))
    await selectFieldOption('Academic Year', 'AY 2025-2026')
    await selectFieldOption('Semester', '1st Semester')
    await user.click(screen.getByRole('button', { name: 'Generate Suggestions' }))

    expect(generateMutateAsyncMock).toHaveBeenCalledWith(
      expect.objectContaining({
        school_year_label: 'AY 2025-2026',
        semester: '1st Semester',
        assessment_period: undefined,
      }),
    )
  })

  it('uses canonical records filters for custom-filter options', async () => {
    routerStateMock.mockReturnValue({
      pathname: '/faculty/dashboard',
      search: { view: 'ai_suggestions', aiSuggestionsMode: 'generate' },
    })

    renderPage()
    await userEvent.setup().click(await screen.findByRole('radio', { name: 'Custom Filters' }))
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Academic Year' }), { key: 'ArrowDown' })
    expect(await screen.findByRole('option', { name: 'AY 2024-2025' })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('option', { name: 'AY 2025-2026' }))

    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Semester' }), { key: 'ArrowDown' })
    expect(await screen.findByRole('option', { name: '2nd Semester' })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('option', { name: '1st Semester' }))

    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Period' }), { key: 'ArrowDown' })
    expect(await screen.findByRole('option', { name: 'Finals' })).toBeInTheDocument()
  })

  it('renders the saved detail view when aiSuggestionId is present', async () => {
    routerStateMock.mockReturnValue({
      pathname: '/faculty/dashboard',
      search: { view: 'ai_suggestions', aiSuggestionsMode: 'detail', aiSuggestionId: '9101' },
    })

    renderPage()

    expect(
      await screen.findByRole('heading', { name: 'AI Evaluation Summary', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByText('Generated by Gemini')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'AI Confidence Meter', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByText('28 respondents')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Strengths', level: 3 })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Growth Areas', level: 3 })).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Actionable Suggestions', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByText('Suggestion 1')).toBeInTheDocument()
    expect(
      within(screen.getByRole('list', { name: 'Actionable suggestions' })).getByText('1'),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Back to saved runs' })).toHaveLength(1)
  })

  it('renders rollup saved runs without filler placeholders', async () => {
    facultyRunsListMock.mockResolvedValue({
      data: [
        {
          id: 9202,
          status: 'active',
          generated_at: '2026-03-24T08:10:00+08:00',
          archived_at: null,
          scope: { mode: 'self', faculty_id: 20, faculty_name: 'Faye Faculty' },
          period: {
            period_id: null,
            timeframe_id: null,
            period_label: 'AY 2025-2026 · 1st Semester',
            school_year_label: 'AY 2025-2026',
            semester: '1st Semester',
            assessment_period: null,
            run_id: null,
            run_status: 'completed',
            selection_kind: 'rollup',
            matched_run_count: 2,
            detail_available: false,
            rollup_notice_code: 'detail_unavailable',
            rollup_notice_message:
              'Detailed breakdown is unavailable because multiple form versions were used.',
          },
          selected_subject: null,
          respondent_count: 28,
          filter_context_label: 'AY 2025-2026 · 1st Semester · Overall',
          evaluator_source: {
            selected: 'combined',
            available: ['combined', 'student', 'department_head'],
          },
          summary: 'Summary text',
          confidence_percentage: 84,
          can_archive: true,
          can_delete: false,
        },
      ],
      pagination: { page: 1, page_size: 5, total_items: 1, total_pages: 1 },
      filters: { status: 'all', scope: null },
    })
    facultyRunDetailMock.mockResolvedValue({
      id: 9202,
      status: 'active',
      generated_at: '2026-03-24T08:10:00+08:00',
      archived_at: null,
      model_name: 'gemini-2.5-flash-lite',
      scope: { mode: 'self', faculty_id: 20, faculty_name: 'Faye Faculty' },
      period: {
        period_id: null,
        timeframe_id: null,
        period_label: 'AY 2025-2026 · 1st Semester',
        school_year_label: 'AY 2025-2026',
        semester: '1st Semester',
        assessment_period: null,
        run_id: null,
        run_status: 'completed',
        selection_kind: 'rollup',
        matched_run_count: 2,
        detail_available: false,
        rollup_notice_code: 'detail_unavailable',
        rollup_notice_message:
          'Detailed breakdown is unavailable because multiple form versions were used.',
      },
      selected_subject: null,
      respondent_count: 28,
      filter_context_label: 'AY 2025-2026 · 1st Semester · Overall',
      evaluator_source: {
        selected: 'combined',
        available: ['combined', 'student', 'department_head'],
      },
      empty_state: { is_empty: false, reason: null },
      suggestion_result: {
        summary: 'Summary text',
        key_takeaway: 'Key takeaway',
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
      can_archive: true,
      can_delete: false,
    })

    renderPage()

    expect(await screen.findByText('AY 2025 - 2026 · 1st Semester · Overall')).toBeInTheDocument()
    expect(screen.queryByText(/· —/)).not.toBeInTheDocument()
  })

  it('renders rollup saved-detail notices', async () => {
    facultyRunDetailMock.mockResolvedValue({
      id: 9202,
      status: 'active',
      generated_at: '2026-03-24T08:10:00+08:00',
      archived_at: null,
      model_name: 'gemini-2.5-flash-lite',
      scope: { mode: 'self', faculty_id: 20, faculty_name: 'Faye Faculty' },
      period: {
        period_id: null,
        timeframe_id: null,
        period_label: 'AY 2025-2026 · 1st Semester',
        school_year_label: 'AY 2025-2026',
        semester: '1st Semester',
        assessment_period: null,
        run_id: null,
        run_status: 'completed',
        selection_kind: 'rollup',
        matched_run_count: 2,
        detail_available: false,
        rollup_notice_code: 'detail_unavailable',
        rollup_notice_message:
          'Detailed breakdown is unavailable because multiple form versions were used.',
      },
      selected_subject: null,
      respondent_count: 28,
      filter_context_label: 'AY 2025-2026 · 1st Semester · Overall',
      evaluator_source: {
        selected: 'combined',
        available: ['combined', 'student', 'department_head'],
      },
      empty_state: { is_empty: false, reason: null },
      suggestion_result: {
        summary: 'Summary text',
        key_takeaway: 'Key takeaway',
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
      can_archive: true,
      can_delete: false,
    })
    routerStateMock.mockReturnValue({
      pathname: '/faculty/dashboard',
      search: { view: 'ai_suggestions', aiSuggestionsMode: 'detail', aiSuggestionId: '9202' },
    })

    renderPage()

    expect(await screen.findByText('Selection Notice')).toBeInTheDocument()
    expect(
      screen.getByText(
        'Detailed breakdown is unavailable because multiple form versions were used.',
      ),
    ).toBeInTheDocument()
  })
})
