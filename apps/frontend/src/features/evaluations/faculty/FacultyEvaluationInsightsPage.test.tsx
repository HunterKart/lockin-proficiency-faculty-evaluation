import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import FacultyEvaluationInsightsPage from '@/features/evaluations/faculty/FacultyEvaluationInsightsPage'
import {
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
    expect(screen.getByText('Respondents')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Evaluation Source' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rating Scale Legend' })).toBeInTheDocument()
    expect(screen.getByText('Overall Quantitative Score (60%)')).toBeInTheDocument()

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
})
