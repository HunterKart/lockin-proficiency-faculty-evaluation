import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import DepartmentHeadAISuggestionsPage from '@/features/evaluations/department-head/DepartmentHeadAISuggestionsPage'

const navigateMock = vi.fn()
const routerStateMock = vi.fn()
const departmentRecordsMock = vi.fn()
const facultyOptionsMock = vi.fn()
const departmentRunsListMock = vi.fn()
const departmentRunDetailMock = vi.fn()
const generateMutationMock = vi.fn()
const generateMutateAsyncMock = vi.fn()
const runMutationsMock = vi.fn()
const departmentReadinessMock = vi.fn()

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
  useDepartmentAnalysisRecords: () => departmentRecordsMock(),
}))

vi.mock('@/hooks/useDepartmentHeadAISuggestions', () => ({
  useDepartmentHeadAISuggestionFacultyOptions: () => facultyOptionsMock(),
  useGenerateDepartmentHeadAISuggestions: () => generateMutationMock(),
  useDepartmentHeadAISuggestionRunMutations: () => runMutationsMock(),
  useDepartmentHeadAISuggestionReadiness: (...args: unknown[]) => departmentReadinessMock(...args),
  departmentHeadAISuggestionRunsQueryOptions: () => ({
    queryKey: ['department-head', 'ai-runs'],
    queryFn: async () => departmentRunsListMock(),
  }),
  departmentHeadAISuggestionRunDetailQueryOptions: () => ({
    queryKey: ['department-head', 'ai-run-detail'],
    queryFn: async () => departmentRunDetailMock(),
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
      <DepartmentHeadAISuggestionsPage />
    </QueryClientProvider>,
  )
}

async function selectFieldOption(label: string, option: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' })
  fireEvent.click(await screen.findByRole('option', { name: option }))
}

describe('DepartmentHeadAISuggestionsPage', () => {
  beforeEach(() => {
    navigateMock.mockReset()
    generateMutateAsyncMock.mockReset()
    departmentReadinessMock.mockReset()
    routerStateMock.mockReturnValue({
      pathname: '/department-head/dashboard',
      search: { view: 'ai_suggestions' },
    })
    departmentRecordsMock.mockReturnValue({
      data: {
        filters: {
          school_year_labels: ['AY 2025 - 2026', 'AY 2024 - 2025'],
          semesters: ['1st Semester', '2nd Semester'],
          assessment_periods: ['midterm', 'final'],
        },
        records: [
          {
            period: {
              period_id: 81,
              run_id: 301,
              period_label: 'Midterm',
              school_year_label: 'AY 2025 - 2026',
              semester: '1st Semester',
              assessment_period: 'midterm',
              assessment_period_label: 'Midterm',
              run_status: 'completed',
            },
            overall_score: 0.84,
          },
        ],
      },
    })
    facultyOptionsMock.mockReturnValue({
      data: {
        items: [
          { faculty_id: 201, faculty_name: 'Prof. Elena Cruz' },
          { faculty_id: 202, faculty_name: 'Prof. Marco Santos' },
        ],
      },
      isLoading: false,
    })
    departmentRunsListMock.mockResolvedValue({
      data: [
        {
          id: 9201,
          status: 'active',
          generated_at: '2026-03-24T08:15:00+08:00',
          archived_at: null,
          scope: { mode: 'self', faculty_id: 9, faculty_name: 'Eduardo Perez' },
          period: {
            period_id: 81,
            run_id: 301,
            period_label: 'Midterm',
            school_year_label: 'AY 2025 - 2026',
            semester: '1st Semester',
            assessment_period: 'midterm',
            run_status: 'completed',
          },
          selected_subject: null,
          respondent_count: 24,
          filter_context_label: 'Self · AY 2025 - 2026 · 1st Semester · midterm',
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
      filters: { status: 'all', scope: 'all' },
    })
    departmentRunDetailMock.mockResolvedValue({
      id: 9201,
      status: 'active',
      generated_at: '2026-03-24T08:15:00+08:00',
      archived_at: null,
      model_name: 'gemini-2.5-flash-lite',
      scope: { mode: 'self', faculty_id: 9, faculty_name: 'Eduardo Perez' },
      period: {
        period_id: 81,
        run_id: 301,
        period_label: 'Midterm',
        school_year_label: 'AY 2025 - 2026',
        semester: '1st Semester',
        assessment_period: 'midterm',
        run_status: 'completed',
      },
      selected_subject: null,
      respondent_count: 24,
      filter_context_label: 'Self · AY 2025 - 2026 · 1st Semester · midterm',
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
      mutateAsync: generateMutateAsyncMock.mockResolvedValue({
        saved_suggestion: { id: 9201, generated_at: '2026-03-24T08:15:00+08:00' },
      }),
      reset: vi.fn(),
      isPending: false,
      isError: false,
      error: null,
    })
    runMutationsMock.mockReturnValue({
      archiveRun: vi.fn(),
      deleteRun: vi.fn(),
      exportRunPdf: vi.fn(),
      isArchiving: false,
      isDeleting: false,
      isExporting: false,
    })
    departmentReadinessMock.mockReturnValue({
      data: {
        scope: { mode: 'self', faculty_id: 9, faculty_name: 'Eduardo Perez' },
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
      await screen.findByText('AY 2025 - 2026 · 1st Semester · Midterm · Overall'),
    ).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Academic Term' })).toBeInTheDocument()
    expect(screen.queryByText('Summary text')).not.toBeInTheDocument()
  })

  it('hides pagination when there are no saved runs', async () => {
    departmentRunsListMock.mockResolvedValue({
      data: [],
      pagination: { page: 1, page_size: 5, total_items: 0, total_pages: 0 },
      filters: { status: 'all', scope: 'all' },
    })

    renderPage()

    expect(await screen.findByText('No saved AI suggestions yet')).toBeInTheDocument()
    expect(screen.queryByText('Rows per page')).not.toBeInTheDocument()
  })

  it('keeps the list-level Generate Suggestions action disabled when no analyzed periods are available', async () => {
    departmentRecordsMock.mockReturnValue({
      data: {
        empty_state: { is_empty: true, reason: 'no_completed_run' },
        records: [],
      },
      isPending: false,
      isError: false,
      error: null,
    })
    departmentRunsListMock.mockResolvedValue({
      data: [],
      pagination: { page: 1, page_size: 5, total_items: 0, total_pages: 0 },
      filters: { status: 'all', scope: 'all' },
    })

    renderPage()

    expect(await screen.findByRole('button', { name: 'Generate Suggestions' })).toBeDisabled()
    expect(
      screen.getByText(
        'Generate Suggestions unlocks after a completed department evaluation period is available.',
      ),
    ).toBeInTheDocument()
  })

  it('renders the generate mode controls and keeps faculty selector disabled for self scope', async () => {
    routerStateMock.mockReturnValue({
      pathname: '/department-head/dashboard',
      search: { view: 'ai_suggestions', aiSuggestionsMode: 'generate' },
    })

    renderPage()

    expect(await screen.findByRole('radio', { name: 'Self' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByRole('button', { name: 'Generate Suggestions' })).toBeDisabled()
  })

  it('keeps generation disabled when selected filters have no usable analysis data', async () => {
    departmentReadinessMock.mockReturnValue({
      data: {
        scope: { mode: 'self', faculty_id: 9, faculty_name: 'Eduardo Perez' },
        period: {
          period_id: 81,
          run_id: 301,
          period_label: 'Midterm',
          school_year_label: 'AY 2025 - 2026',
          semester: '1st Semester',
          assessment_period: 'midterm',
          run_status: 'completed',
        },
        respondent_count: 0,
        filter_context_label: 'Self · AY 2025 - 2026 · 1st Semester · midterm',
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
      pathname: '/department-head/dashboard',
      search: { view: 'ai_suggestions', aiSuggestionsMode: 'generate' },
    })

    renderPage()
    await selectFieldOption('Academic Year', 'AY 2025 - 2026')
    await selectFieldOption('Semester', '1st Semester')
    expect(screen.getByRole('button', { name: 'Generate Suggestions' })).toBeDisabled()
  })

  it('does not loop-reset in list mode when the mutation object identity changes', async () => {
    const resetSpy = vi.fn()
    generateMutationMock.mockImplementation(() => ({
      mutateAsync: vi.fn().mockResolvedValue({
        saved_suggestion: { id: 9201, generated_at: '2026-03-24T08:15:00+08:00' },
      }),
      reset: resetSpy,
      isPending: false,
      isError: false,
      error: null,
    }))

    renderPage()

    expect(
      await screen.findByRole('heading', { name: 'AI Suggestions', level: 2 }),
    ).toBeInTheDocument()
    expect(resetSpy).toHaveBeenCalledTimes(1)
  })

  it('uses rollup payloads for academic-year-only generation', async () => {
    const user = userEvent.setup()
    routerStateMock.mockReturnValue({
      pathname: '/department-head/dashboard',
      search: { view: 'ai_suggestions', aiSuggestionsMode: 'generate' },
    })

    renderPage()
    await selectFieldOption('Academic Year', 'AY 2025 - 2026')
    await user.click(screen.getByRole('button', { name: 'Generate Suggestions' }))

    expect(generateMutateAsyncMock).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: 'self',
        school_year_label: 'AY 2025 - 2026',
        semester: undefined,
        assessment_period: undefined,
      }),
    )
    expect(generateMutateAsyncMock.mock.calls[0]?.[0]).not.toHaveProperty('period_id')
    expect(generateMutateAsyncMock.mock.calls[0]?.[0]).not.toHaveProperty('timeframe_id')
    expect(navigateMock).toHaveBeenCalled()
  })

  it('uses rollup payloads for academic year and semester generation', async () => {
    const user = userEvent.setup()
    routerStateMock.mockReturnValue({
      pathname: '/department-head/dashboard',
      search: { view: 'ai_suggestions', aiSuggestionsMode: 'generate' },
    })

    renderPage()
    await selectFieldOption('Academic Year', 'AY 2025 - 2026')
    await selectFieldOption('Semester', '1st Semester')
    await user.click(screen.getByRole('button', { name: 'Generate Suggestions' }))

    expect(generateMutateAsyncMock).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: 'self',
        school_year_label: 'AY 2025 - 2026',
        semester: '1st Semester',
        assessment_period: undefined,
      }),
    )
  })

  it('requires faculty selection only in faculty scope', async () => {
    const user = userEvent.setup()
    routerStateMock.mockReturnValue({
      pathname: '/department-head/dashboard',
      search: { view: 'ai_suggestions', aiSuggestionsMode: 'generate' },
    })

    renderPage()
    await selectFieldOption('Academic Year', 'AY 2025 - 2026')
    await user.click(screen.getByRole('radio', { name: 'Faculty' }))

    expect(screen.getByRole('button', { name: 'Generate Suggestions' })).toBeDisabled()

    await selectFieldOption('Faculty', 'Prof. Elena Cruz')

    expect(screen.getByRole('button', { name: 'Generate Suggestions' })).toBeEnabled()
  })

  it('uses canonical records filters for generate options', async () => {
    routerStateMock.mockReturnValue({
      pathname: '/department-head/dashboard',
      search: { view: 'ai_suggestions', aiSuggestionsMode: 'generate' },
    })

    renderPage()
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Academic Year' }), {
      key: 'ArrowDown',
    })
    expect(await screen.findByRole('option', { name: 'AY 2024 - 2025' })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('option', { name: 'AY 2025 - 2026' }))

    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Semester' }), { key: 'ArrowDown' })
    expect(await screen.findByRole('option', { name: '2nd Semester' })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('option', { name: '1st Semester' }))

    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Period' }), { key: 'ArrowDown' })
    expect(await screen.findByRole('option', { name: 'Finals' })).toBeInTheDocument()
  })

  it('renders the saved detail view when aiSuggestionId is present', async () => {
    routerStateMock.mockReturnValue({
      pathname: '/department-head/dashboard',
      search: { view: 'ai_suggestions', aiSuggestionsMode: 'detail', aiSuggestionId: '9201' },
    })

    renderPage()

    expect(
      await screen.findByRole('heading', { name: 'AI Evaluation Summary', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByText('Generated by Gemini')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'AI Confidence Meter', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByText('24 respondents')).toBeInTheDocument()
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

  it('renders rollup saved-detail notices', async () => {
    departmentRunDetailMock.mockResolvedValue({
      id: 9202,
      status: 'active',
      generated_at: '2026-03-24T08:15:00+08:00',
      archived_at: null,
      model_name: 'gemini-2.5-flash-lite',
      scope: { mode: 'self', faculty_id: 9, faculty_name: 'Eduardo Perez' },
      period: {
        period_id: null,
        timeframe_id: null,
        period_label: 'AY 2025 - 2026',
        school_year_label: 'AY 2025 - 2026',
        semester: null,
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
      respondent_count: 24,
      filter_context_label: 'Self · AY 2025 - 2026',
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
      pathname: '/department-head/dashboard',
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
