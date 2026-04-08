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
  it('restores the three-screen flow and keeps summary state when returning from the report', async () => {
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

    await user.click(within(criteriaCard as HTMLElement).getByRole('radio', { name: 'Students' }))
    expect(
      within(criteriaCard as HTMLElement).getByRole('radio', { name: 'Students' }),
    ).toHaveAttribute('aria-checked', 'true')

    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))

    expect(await screen.findByRole('heading', { name: 'Evaluation Report' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Dept. Head' }))
    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Back to Evaluation Summary' }))

    const summaryCriteriaCard = (
      await screen.findByRole('heading', { name: 'Criteria Breakdown', level: 3 })
    ).closest('article')
    expect(summaryCriteriaCard).not.toBeNull()
    expect(
      within(summaryCriteriaCard as HTMLElement).getByRole('radio', { name: 'Students' }),
    ).toHaveAttribute('aria-checked', 'true')
  })
})
