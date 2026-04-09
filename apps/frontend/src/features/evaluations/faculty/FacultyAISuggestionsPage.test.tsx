import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import FacultyAISuggestionsPage from '@/features/evaluations/faculty/FacultyAISuggestionsPage'

const facultyRecordsMock = vi.fn()
const facultyTemplateDetailMock = vi.fn()
const generateMutationMock = vi.fn()

vi.mock('@/hooks/useEvaluationAnalysis', () => ({
  useFacultyAnalysisRecords: () => facultyRecordsMock(),
  useFacultyAnalysisTemplateDetail: (params: unknown) => facultyTemplateDetailMock(params),
  facultyAnalysisTemplateDetailQueryOptions: () => ({
    queryKey: ['faculty', 'template-detail'],
    queryFn: async () => facultyTemplateDetailMock(),
  }),
}))

vi.mock('@/hooks/useFacultyAISuggestions', () => ({
  useGenerateFacultyAISuggestions: () => generateMutationMock(),
}))

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <FacultyAISuggestionsPage />
    </QueryClientProvider>,
  )
}

describe('FacultyAISuggestionsPage', () => {
  beforeEach(() => {
    facultyRecordsMock.mockReturnValue({
      data: {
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
    facultyTemplateDetailMock.mockReturnValue({
      data: {
        subject_options: [
          {
            subject_id: 77,
            subject_code: 'CS101',
            subject_name: 'Programming 1',
          },
        ],
      },
    })
    generateMutationMock.mockReturnValue({
      isPending: false,
      isError: false,
      error: null,
      mutateAsync: vi.fn(),
      reset: vi.fn(),
    })
  })

  it('renders the empty state with Current Period selected by default', () => {
    renderPage()

    expect(screen.getByRole('heading', { name: 'AI Suggestions', level: 2 })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Current Period' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByText('No AI suggestions generated yet')).toBeInTheDocument()
    expect(screen.getByText('AY 2025 - 2026')).toBeInTheDocument()
    expect(screen.getByText('1st Semester')).toBeInTheDocument()
    expect(screen.getByText('Midterm')).toBeInTheDocument()
  })

  it('shows period filters only for Specific Period mode', async () => {
    const user = userEvent.setup()

    renderPage()
    await user.click(screen.getByRole('radio', { name: 'Specific Period' }))

    expect(screen.getByRole('combobox', { name: 'Academic Year' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Semester' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Period' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Evaluation Source' })).toBeInTheDocument()
  })

  it('keeps generate disabled until a specific period is selected', async () => {
    const user = userEvent.setup()

    renderPage()
    await user.click(screen.getByRole('radio', { name: 'Specific Period' }))

    expect(screen.getByRole('button', { name: 'Generate Suggestions' })).toBeDisabled()
  })

  it('renders suggestion-only results after generation succeeds', async () => {
    const user = userEvent.setup()
    const mutateAsync = vi.fn().mockResolvedValue({
      scope: { mode: 'self', faculty_id: 20, faculty_name: 'Faye Faculty' },
      period: {
        period_id: 12,
        period_label: 'Midterm',
        school_year_label: 'AY 2025-2026',
        semester: '1st Semester',
        assessment_period: 'midterm',
      },
      selected_subject: {
        subject_id: 77,
        subject_code: 'CS101',
        subject_name: 'Programming 1',
      },
      respondent_count: 28,
      filter_context_label: 'AY 2025-2026 · 1st Semester · Midterm · CS101',
      evaluator_source: {
        selected: 'combined',
        available: ['combined', 'student', 'department_head'],
      },
      empty_state: { is_empty: false, reason: null },
      suggestion_result: {
        summary: 'Summary',
        key_takeaway: 'Takeaway',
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
    })
    generateMutationMock.mockReturnValue({
      isPending: false,
      isError: false,
      error: null,
      mutateAsync,
      reset: vi.fn(),
    })

    renderPage()
    await user.click(screen.getByRole('button', { name: 'Generate Suggestions' }))

    expect(await screen.findByText('Summary')).toBeInTheDocument()
    expect(screen.getByText('Takeaway')).toBeInTheDocument()
    expect(screen.getByText('AI Confidence Meter')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Actionable Suggestions', level: 3 })).toBeInTheDocument()
  })
})
