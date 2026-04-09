import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import DepartmentHeadAISuggestionsPage from '@/features/evaluations/department-head/DepartmentHeadAISuggestionsPage'

const departmentRecordsMock = vi.fn()
const facultyOptionsMock = vi.fn()
const generateMutationMock = vi.fn()

vi.mock('@/hooks/useEvaluationAnalysis', () => ({
  useDepartmentAnalysisRecords: () => departmentRecordsMock(),
}))

vi.mock('@/hooks/useDepartmentHeadAISuggestions', () => ({
  useDepartmentHeadAISuggestionFacultyOptions: () => facultyOptionsMock(),
  useGenerateDepartmentHeadAISuggestions: () => generateMutationMock(),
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

describe('DepartmentHeadAISuggestionsPage', () => {
  const mutateAsync = vi.fn()
  const reset = vi.fn()

  beforeEach(() => {
    mutateAsync.mockReset()
    reset.mockReset()

    departmentRecordsMock.mockReturnValue({
      data: {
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
    generateMutationMock.mockReturnValue({
      mutateAsync,
      reset,
      isPending: false,
      isError: false,
      error: null,
    })
  })

  it('renders the empty state with Self selected by default', () => {
    renderPage()

    expect(screen.getByText('Evaluation Analytics')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'AI Suggestions', level: 2 })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Self' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('No AI suggestions generated yet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Generate Insights' })).toBeDisabled()
    expect(screen.queryByRole('combobox', { name: 'Faculty' })).not.toBeInTheDocument()
  })

  it('shows the faculty selector only for Faculty scope', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderPage()

    await user.click(screen.getByRole('radio', { name: 'Faculty' }))

    expect(screen.getByRole('combobox', { name: 'Faculty' })).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Self' }))

    await waitFor(() => {
      expect(screen.queryByRole('combobox', { name: 'Faculty' })).not.toBeInTheDocument()
    })
  })

  it('keeps generate disabled until the required filters are selected', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderPage()

    const generateButton = screen.getByRole('button', { name: 'Generate Insights' })
    expect(generateButton).toBeDisabled()

    await user.click(screen.getByRole('combobox', { name: 'Academic Year' }))
    await user.click(screen.getByRole('option', { name: 'AY 2025 - 2026' }))
    await user.click(screen.getByRole('combobox', { name: 'Semester' }))
    await user.click(screen.getByRole('option', { name: '1st Semester' }))
    await user.click(screen.getByRole('combobox', { name: 'Period' }))
    await user.click(screen.getByRole('option', { name: 'Midterm' }))
    expect(generateButton).toBeEnabled()

    await user.click(screen.getByRole('radio', { name: 'Faculty' }))
    expect(generateButton).toBeDisabled()

    await user.click(screen.getByRole('combobox', { name: 'Faculty' }))
    await user.click(screen.getByRole('option', { name: 'Prof. Elena Cruz' }))
    expect(generateButton).toBeEnabled()
  })

  it('renders suggestion-only results after generation succeeds', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    mutateAsync.mockResolvedValue({
      scope: {
        mode: 'self',
        faculty_id: 9,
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
      suggestion_result: {
        summary: 'Summary text',
        key_takeaway: 'Key takeaway',
        confidence_percentage: 84,
        strengths: [
          { title: 'Instructional clarity', description: 'A' },
          { title: 'Prepared delivery', description: 'B' },
          { title: 'Subject command', description: 'C' },
        ],
        growth_areas: [
          { title: 'Interactive participation', description: 'A' },
          { title: 'Feedback visibility', description: 'B' },
          { title: 'Applied examples', description: 'C' },
        ],
        suggestions: [
          { title: 'Add checkpoints', description: 'A' },
          { title: 'Use feedback routines', description: 'B' },
          { title: 'Increase examples', description: 'C' },
        ],
      },
    })

    renderPage()

    await user.click(screen.getByRole('combobox', { name: 'Academic Year' }))
    await user.click(screen.getByRole('option', { name: 'AY 2025 - 2026' }))
    await user.click(screen.getByRole('combobox', { name: 'Semester' }))
    await user.click(screen.getByRole('option', { name: '1st Semester' }))
    await user.click(screen.getByRole('combobox', { name: 'Period' }))
    await user.click(screen.getByRole('option', { name: 'Midterm' }))
    await user.click(screen.getByRole('button', { name: 'Generate Insights' }))

    expect(
      await screen.findByRole('heading', { name: 'AI Evaluation Summary', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Strengths', level: 3 })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Growth Areas', level: 3 })).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Actionable Suggestions', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Student kept line/i)).not.toBeInTheDocument()
  })
})
