import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import DepartmentHeadEvaluationInsightsPage from '@/features/evaluations/department-head/DepartmentHeadEvaluationInsightsPage'
import {
  createDepartmentOverviewResponse,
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

describe('DepartmentHeadEvaluationInsightsPage', () => {
  it('disables self scope when the backend marks it unavailable', async () => {
    installAnalysisResultsHandlers({
      departmentOverview: createDepartmentOverviewResponse({
        self_available: false,
      }),
    })

    const user = userEvent.setup()
    renderWithQueryClient(<DepartmentHeadEvaluationInsightsPage />)

    await user.click((await screen.findAllByRole('button', { name: /View details for/i }))[0])

    const scopeGroup = await screen.findByRole('radiogroup', { name: 'Evaluation Scope' })
    expect(within(scopeGroup).getByRole('radio', { name: 'Self' })).toBeDisabled()
  })

  it('shows subject filtering only for self report views that support subjects', async () => {
    installAnalysisResultsHandlers()

    const user = userEvent.setup()
    renderWithQueryClient(<DepartmentHeadEvaluationInsightsPage />)

    await user.click((await screen.findAllByRole('button', { name: /View details for/i }))[0])
    await user.click(screen.getByRole('radio', { name: 'Self' }))
    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))

    expect(await screen.findByRole('combobox', { name: 'Subject' })).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Dept. Head' }))
    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Department' }))
    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()
  })
})
