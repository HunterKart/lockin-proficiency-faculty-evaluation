import { http, HttpResponse } from 'msw'
import { createBrowserHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { createAppRouter } from '@/routes/router'

import { getTestApiBase } from '@/test/api'
import { server } from '@/test/msw/server'

import {
  createAnalysisRunDetail,
  createAnalysisRunsResponse,
  installAnalysisRunHandlers,
} from './analysis-pages.helpers'

const API_BASE_URL = getTestApiBase()

function createBrowserHistoryWithEntry(entry: string) {
  window.history.replaceState({}, '', entry)
  return createBrowserHistory()
}

function renderRoute(entry: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createAppRouter(queryClient, { history: createBrowserHistoryWithEntry(entry) })

  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

describe('analysis admin run management integration', () => {
  afterEach(() => {
    window.localStorage.clear()
  })

  it('loads run data, opens detail, reruns failed runs, and exposes escalation for partial runs only', async () => {
    // Route boot requires an authenticated university-admin session.
    installUniversityAdminSession()

    const runs = createAnalysisRunsResponse({
      data: [
        {
          id: 701,
          period_id: 3001,
          period_label: 'Midterm Faculty Analysis',
          school_year_label: 'AY 2025 - 2026',
          semester: '1st Semester',
          assessment_period: 'midterm',
          status: 'failed',
          triggered_at: '2026-04-06T09:00:00+08:00',
          completed_at: '2026-04-06T09:12:00+08:00',
          form_config_type: 'shared',
          score_composition: 'composite',
          can_rerun: true,
          requires_explicit_escalation: false,
        },
        {
          id: 702,
          period_id: 3002,
          period_label: 'Final University Analysis',
          school_year_label: 'AY 2025 - 2026',
          semester: '1st Semester',
          assessment_period: 'final',
          status: 'completed_partial',
          triggered_at: '2026-04-05T09:00:00+08:00',
          completed_at: '2026-04-05T09:10:00+08:00',
          form_config_type: 'separate',
          score_composition: 'composite',
          can_rerun: false,
          requires_explicit_escalation: true,
        },
        {
          id: 703,
          period_id: 3003,
          period_label: 'Completed Locked Run',
          school_year_label: 'AY 2025 - 2026',
          semester: '2nd Semester',
          assessment_period: 'midterm',
          status: 'completed',
          triggered_at: '2026-04-04T09:00:00+08:00',
          completed_at: '2026-04-04T09:10:00+08:00',
          form_config_type: 'shared',
          score_composition: 'composite',
          can_rerun: false,
          requires_explicit_escalation: false,
        },
      ],
    })

    installAnalysisRunHandlers({
      runs,
      details: {
        701: createAnalysisRunDetail({
          ...runs.data[0],
          error_summary: [{ code: 'analysis_enqueue_failed' }],
        }),
        702: createAnalysisRunDetail({
          ...runs.data[1],
          has_incomplete_results_warning: true,
          error_summary: [{ code: 'ANALYSIS_BATCH_TRANSIENT_FAILURE' }],
        }),
        703: createAnalysisRunDetail({
          ...runs.data[2],
          error_count: 0,
          error_summary: [],
          batch_summary: {
            total: 1,
            pending: 0,
            in_progress: 0,
            completed: 1,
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
        }),
      },
    })

    renderRoute('/university-admin/dashboard?view=analysis_runs')
    const user = userEvent.setup()

    expect(await screen.findByRole('heading', { name: 'Analysis Runs' })).toBeInTheDocument()
    const detailButtons = await screen.findAllByRole('button', {
      name: /View analysis run details/i,
    })
    expect(detailButtons).toHaveLength(3)

    await user.click(detailButtons[0])

    const failedDialog = await screen.findByRole('dialog', { name: /Analysis run details/i })
    expect(within(failedDialog).getByText(/analysis_enqueue_failed/i)).toBeVisible()
    const rerunButton = within(failedDialog).getByRole('button', { name: /Rerun analysis/i })
    expect(rerunButton).toBeVisible()
    expect(
      within(failedDialog).queryByRole('button', { name: /Escalate to failed/i }),
    ).not.toBeInTheDocument()

    await user.click(rerunButton)
    expect(await within(failedDialog).findByText('Pending')).toBeVisible()

    await user.click(within(failedDialog).getAllByRole('button', { name: 'Close' })[0])

    await user.click(detailButtons[1])

    const partialDialog = await screen.findByRole('dialog', { name: /Analysis run details/i })
    expect(within(partialDialog).getByText(/ANALYSIS_BATCH_TRANSIENT_FAILURE/i)).toBeVisible()
    expect(within(partialDialog).getByRole('button', { name: /Escalate to failed/i })).toBeVisible()
    expect(
      within(partialDialog).queryByRole('button', { name: /Rerun analysis/i }),
    ).not.toBeInTheDocument()

    await user.click(within(partialDialog).getByRole('button', { name: /Escalate to failed/i }))
    expect(
      await within(partialDialog).findByRole('button', { name: /Rerun analysis/i }),
    ).toBeVisible()

    await user.click(within(partialDialog).getAllByRole('button', { name: 'Close' })[0])

    await user.click(detailButtons[2])
    const completedDialog = await screen.findByRole('dialog', { name: /Analysis run details/i })
    expect(within(completedDialog).getByText(/This run is locked/i)).toBeVisible()
    expect(
      within(completedDialog).queryByRole('button', { name: /Rerun analysis/i }),
    ).not.toBeInTheDocument()
  })
})

function installUniversityAdminSession() {
  server.use(
    http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
      HttpResponse.json(
        {
          userId: 33,
          role: 'university_admin',
          tenantId: 1,
          redirectPath: '/university-admin/dashboard',
        },
        { status: 200 },
      ),
    ),
  )
}
