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
  it('uses the shared pagination footer without a duplicate range summary on the list view', async () => {
    installAnalysisResultsHandlers()

    renderWithQueryClient(<DepartmentHeadEvaluationInsightsPage />)

    expect(
      await screen.findByRole('heading', { name: 'Evaluation Results', level: 2 }),
    ).toBeInTheDocument()
    expect(await screen.findAllByRole('button', { name: /View details for/i })).not.toHaveLength(0)
    expect(
      await screen.findByText((content) => /^Page \d+ of \d+ \(\d+ total\)$/.test(content)),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Showing .* results/i)).not.toBeInTheDocument()
  })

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

  it('hides self-authored remarks in self scope and keeps subject filtering only for supported self reports', async () => {
    const baseOverview = createDepartmentOverviewResponse()

    installAnalysisResultsHandlers({
      departmentOverview: createDepartmentOverviewResponse({
        collections: {
          ...baseOverview.collections,
          department_head_remarks: [
            {
              ...baseOverview.collections.department_head_remarks[0],
              authored_by_current_user: true,
              text: 'Self-authored remark that should stay hidden in self scope.',
            },
          ],
        },
      }),
    })

    const user = userEvent.setup()
    renderWithQueryClient(<DepartmentHeadEvaluationInsightsPage />)

    await user.click((await screen.findAllByRole('button', { name: /View details for/i }))[0])
    await user.click(screen.getByRole('radio', { name: 'Self' }))

    expect(
      await screen.findByRole('heading', { name: 'Student Feedback', level: 3 }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: 'Department Head Remark', level: 3 }),
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'View Detailed Results' }))

    expect(await screen.findByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
    expect(screen.getByText('Department Head')).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Evaluation Source' }))
    await user.click(await screen.findByRole('option', { name: 'Dept. Head' }))
    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Department' }))
    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()
  })
})
