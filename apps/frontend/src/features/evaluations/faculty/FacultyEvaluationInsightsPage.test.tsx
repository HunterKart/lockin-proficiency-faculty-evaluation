import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import FacultyEvaluationInsightsPage from '@/features/evaluations/faculty/FacultyEvaluationInsightsPage'
import {
  createFacultyTemplateDetailResponse,
  installAnalysisResultsHandlers,
  renderWithQueryClient,
} from '@/test/evaluations/analysis-pages.helpers'
import { resetServerState, server } from '@/test/msw/server'

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' })
})

afterEach(() => {
  server.resetHandlers()
  resetServerState()
})

afterAll(() => {
  server.close()
})

describe('FacultyEvaluationInsightsPage', () => {
  it('uses the shared pagination footer without a duplicate range summary on the list view', async () => {
    installAnalysisResultsHandlers()

    renderWithQueryClient(<FacultyEvaluationInsightsPage />)

    expect(
      await screen.findByRole('heading', { name: 'Evaluation Results', level: 2 }),
    ).toBeInTheDocument()
    expect(await screen.findAllByRole('button', { name: /View details for/i })).not.toHaveLength(0)
    expect(
      await screen.findByText((content) => /^Page \d+ of \d+ \(\d+ total\)$/.test(content)),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Showing .* results/i)).not.toBeInTheDocument()
  })

  it('renders the revised three-screen flow without the old criteria switcher and restores the upper legend', async () => {
    installAnalysisResultsHandlers()

    const user = userEvent.setup()
    renderWithQueryClient(<FacultyEvaluationInsightsPage />)

    expect(
      await screen.findByRole('heading', { name: 'Evaluation Results', level: 2 }),
    ).toBeInTheDocument()

    await user.click((await screen.findAllByRole('button', { name: /View details for/i }))[0])

    const criteriaCard = (
      await screen.findByRole('heading', { name: 'Criteria Breakdown', level: 3 })
    ).closest('article')
    expect(criteriaCard).not.toBeNull()
    expect(within(criteriaCard as HTMLElement).queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(within(criteriaCard as HTMLElement).getByText('Student Evaluation')).toBeInTheDocument()
    expect(
      within(criteriaCard as HTMLElement).getByText('Department Head Evaluation'),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))

    expect(await screen.findByRole('heading', { name: 'Evaluation Report' })).toBeInTheDocument()
    expect(screen.getByText('Faculty')).toBeInTheDocument()
    expect(screen.getByText('College of Computer Studies')).toBeInTheDocument()
    expect(screen.getByText('Respondents')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Evaluation Source' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rating Scale Legend' })).toBeInTheDocument()
    expect(screen.getByText('Overall Quantitative Score (60%)')).toBeInTheDocument()
    expect(screen.getByText('I. Teaching effectiveness (40%)')).toBeInTheDocument()
    expect(screen.getByText('1. Explains concepts clearly.')).toBeInTheDocument()
    expect(screen.getByText('2. Uses activities that support understanding.')).toBeInTheDocument()
    expect(
      screen.queryByText('Explains concepts clearly and keeps the class engaged.'),
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Evaluation Source' }))
    await user.click(await screen.findByRole('option', { name: 'Dept. Head' }))
    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Back to Evaluation Summary' }))

    const summaryCriteriaCard = (
      await screen.findByRole('heading', { name: 'Criteria Breakdown', level: 3 })
    ).closest('article')
    expect(summaryCriteriaCard).not.toBeNull()
    expect(
      within(summaryCriteriaCard as HTMLElement).queryByRole('radiogroup'),
    ).not.toBeInTheDocument()
  })

  it('shows a bottom Generate Report action and forwards the current faculty report filters to Reports Center', async () => {
    installAnalysisResultsHandlers()

    const user = userEvent.setup()
    window.history.replaceState({}, '', '/faculty/dashboard?view=evaluation_result')

    renderWithQueryClient(<FacultyEvaluationInsightsPage />)

    await user.click((await screen.findAllByRole('button', { name: /View details for/i }))[0])
    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))

    await user.click(screen.getByRole('combobox', { name: 'Evaluation Source' }))
    await user.click(await screen.findByRole('option', { name: 'Students' }))
    await user.click(screen.getByRole('combobox', { name: 'Subject' }))
    await user.click(await screen.findByRole('option', { name: /CS-401/i }))
    await user.click(screen.getByRole('button', { name: 'Generate Report' }))

    await waitFor(() => {
      const params = new URLSearchParams(window.location.search)
      expect(params.get('view')).toBe('reports_center')
      expect(params.get('report_scope')).toBe('self')
      expect(params.get('report_academic_year')).toBe('2025-2026')
      expect(params.get('report_semester')).toBe('second-semester')
      expect(params.get('report_period')).toBe('final')
      expect(params.get('report_source')).toBe('students')
      expect(params.get('report_subject')).toBe('CS-401')
      expect(params.get('report_department_name')).toBe('College of Computer Studies')
      expect(params.get('report_faculty_name')).toBe('Prof. Clara Dizon')
      expect(params.get('report_origin')).toBe('evaluation_result')
    })
  })

  it('disables Generate Report when the selected template-detail report is empty', async () => {
    const emptyTemplateDetail = createFacultyTemplateDetailResponse()
    emptyTemplateDetail.empty_state = {
      is_empty: true,
      reason: 'no_results_for_filter',
    }
    emptyTemplateDetail.collections.sections = []
    emptyTemplateDetail.summary.respondents_count = 0
    installAnalysisResultsHandlers({
      facultyTemplateDetail: emptyTemplateDetail,
    })

    const user = userEvent.setup()
    renderWithQueryClient(<FacultyEvaluationInsightsPage />)

    await user.click((await screen.findAllByRole('button', { name: /View details for/i }))[0])
    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))

    expect(
      await screen.findByText('No template-based faculty report is available yet'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Generate Report' })).toBeDisabled()
  })
})
