import { http, HttpResponse } from 'msw'
import { createBrowserHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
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

  it('loads row metrics, opens the widened detail view, reruns failed runs, and exposes escalation for partial runs only', async () => {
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
          submission_count: 32,
          qualitative_response_count: 19,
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
          submission_count: 21,
          qualitative_response_count: 13,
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
          submission_count: 15,
          qualitative_response_count: 10,
          can_rerun: false,
          requires_explicit_escalation: false,
        },
      ],
      filters: {
        school_year_labels: ['AY 2025 - 2026'],
        semesters: ['1st Semester', '2nd Semester'],
      },
    })

    installAnalysisRunHandlers({
      runs,
      details: {
        701: createAnalysisRunDetail({
          ...runs.data[0],
          error_summary: [{ code: 'analysis_enqueue_failed' }],
          issues: [
            {
              severity: 'high',
              title: 'Run could not enter the worker queue',
              summary:
                'The system could not send this analysis run to the background workers. No processing started.',
              recommended_action:
                'Retry the run. If this keeps happening, ask technical support to check the queue workers.',
              technical_code: 'analysis_enqueue_failed',
              technical_details: { code: 'analysis_enqueue_failed' },
            },
          ],
        }),
        702: createAnalysisRunDetail({
          ...runs.data[1],
          has_incomplete_results_warning: true,
          error_summary: [{ code: 'ANALYSIS_BATCH_TRANSIENT_FAILURE' }],
          issues: [
            {
              severity: 'medium',
              title: 'Part of the run timed out and was skipped',
              summary:
                'One batch exceeded its processing window or hit a temporary worker problem. The rest of the run may still be usable.',
              recommended_action:
                'Retry the run. If the same batch keeps failing, contact technical support with the run details.',
              affected_batch: 0,
              technical_code: 'ANALYSIS_BATCH_TRANSIENT_FAILURE',
              technical_details: { code: 'ANALYSIS_BATCH_TRANSIENT_FAILURE' },
            },
          ],
        }),
        703: createAnalysisRunDetail({
          ...runs.data[2],
          error_count: 0,
          error_summary: [],
          issues: [],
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
    expect(await screen.findByText('Evaluation Period')).toBeVisible()
    const detailButtons = await screen.findAllByRole('button', {
      name: /View analysis run details/i,
    })
    expect(detailButtons).toHaveLength(3)

    const failedRunRow = detailButtons[0].closest('tr')
    expect(failedRunRow).not.toBeNull()
    expect(failedRunRow).toHaveTextContent('32')
    expect(failedRunRow).toHaveTextContent('evaluation submissions')
    expect(failedRunRow).toHaveTextContent('19')
    expect(failedRunRow).toHaveTextContent('qualitative responses')
    expect(failedRunRow).toHaveTextContent('AY 2025 - 2026 · 1st Semester · Midterm')

    await user.click(detailButtons[0])

    const failedDialog = await screen.findByRole('dialog', { name: 'Analysis Run Details' })
    expect(within(failedDialog).getByText(/^Evaluation submissions$/i)).toBeVisible()
    expect(within(failedDialog).getByText('32')).toBeVisible()
    expect(within(failedDialog).getByText(/^Qualitative responses$/i)).toBeVisible()
    expect(within(failedDialog).getByText('AY 2025 - 2026 · 1st Semester · Midterm')).toBeVisible()
    expect(
      within(failedDialog).getByText(
        /These metrics refer to processing batches, not individual responses/i,
      ),
    ).toBeVisible()
    expect(within(failedDialog).getByText(/Run could not enter the worker queue/i)).toBeVisible()
    expect(
      within(failedDialog).getByText(/The system could not send this analysis run/i),
    ).toBeVisible()
    const rerunButton = within(failedDialog).getByRole('button', { name: /Rerun analysis/i })
    expect(rerunButton).toBeVisible()
    expect(
      within(failedDialog).queryByRole('button', { name: /Escalate to failed/i }),
    ).not.toBeInTheDocument()

    await user.click(rerunButton)
    expect(await within(failedDialog).findByText('Pending')).toBeVisible()
    expect(within(failedDialog).getByText(/This run is queued/i)).toBeVisible()
    expect(
      within(failedDialog).queryByText(/Completed runs stay view-only here/i),
    ).not.toBeInTheDocument()
    expect(
      within(failedDialog).queryByText(/Run could not enter the worker queue/i),
    ).not.toBeInTheDocument()
    expect(screen.getByText('Queued to start')).toBeVisible()

    await user.click(within(failedDialog).getAllByRole('button', { name: 'Close' })[0])

    await user.click(detailButtons[1])

    const partialDialog = await screen.findByRole('dialog', { name: 'Analysis Run Details' })
    expect(
      within(partialDialog).getByText(/Part of the run timed out and was skipped/i),
    ).toBeVisible()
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
    const completedDialog = await screen.findByRole('dialog', { name: 'Analysis Run Details' })
    expect(within(completedDialog).getByText(/This run is locked/i)).toBeVisible()
    expect(
      within(completedDialog).queryByRole('button', { name: /Rerun analysis/i }),
    ).not.toBeInTheDocument()
  })

  it('syncs route state to the list request, resets pagination on search changes, and clears filters', async () => {
    installUniversityAdminSession()

    const requests: URL[] = []
    const runs = createAnalysisRunsResponse({
      data: [
        {
          id: 801,
          period_id: 4001,
          period_label: 'AY 2025 - 2026 · 1st Semester · Midterm',
          school_year_label: 'AY 2025 - 2026',
          semester: '1st Semester',
          assessment_period: 'midterm',
          status: 'failed',
          triggered_at: '2026-04-06T09:00:00+08:00',
          completed_at: '2026-04-06T09:12:00+08:00',
          form_config_type: 'shared',
          score_composition: 'composite',
          submission_count: 16,
          qualitative_response_count: 8,
          can_rerun: true,
          requires_explicit_escalation: false,
        },
        {
          id: 802,
          period_id: 4002,
          period_label: 'AY 2025 - 2026 · Summer · Final',
          school_year_label: 'AY 2025 - 2026',
          semester: 'Summer',
          assessment_period: 'final',
          status: 'completed',
          triggered_at: '2026-04-05T09:00:00+08:00',
          completed_at: '2026-04-05T09:10:00+08:00',
          form_config_type: 'shared',
          score_composition: 'composite',
          submission_count: 22,
          qualitative_response_count: 14,
          can_rerun: false,
          requires_explicit_escalation: false,
        },
        {
          id: 803,
          period_id: 4003,
          period_label: 'AY 2026 - 2027 · 1st Semester · Final',
          school_year_label: 'AY 2026 - 2027',
          semester: '1st Semester',
          assessment_period: 'final',
          status: 'completed',
          triggered_at: '2026-04-04T09:00:00+08:00',
          completed_at: '2026-04-04T09:10:00+08:00',
          form_config_type: 'shared',
          score_composition: 'composite',
          submission_count: 18,
          qualitative_response_count: 12,
          can_rerun: false,
          requires_explicit_escalation: false,
        },
      ],
      filters: {
        school_year_labels: ['AY 2025 - 2026', 'AY 2026 - 2027'],
        semesters: ['1st Semester', 'Summer'],
      },
    })

    installAnalysisRunHandlers({
      runs,
      onListRunsRequest: (request) => requests.push(new URL(request.url)),
    })

    renderRoute(
      '/university-admin/dashboard?view=analysis_runs&analysisRunStatus=completed&analysisRunPage=2&analysisRunPageSize=1',
    )
    const user = userEvent.setup()

    expect(await screen.findByRole('heading', { name: 'Analysis Runs' })).toBeInTheDocument()
    await waitFor(() => {
      expect(requests.at(-1)?.searchParams.get('status')).toBe('completed')
      expect(requests.at(-1)?.searchParams.get('page')).toBe('2')
      expect(requests.at(-1)?.searchParams.get('page_size')).toBe('1')
    })

    const searchBox = screen.getByRole('textbox', { name: /Search analysis runs/i })
    await user.type(searchBox, 'Summer')

    await waitFor(() => {
      expect(requests.at(-1)?.searchParams.get('search')).toBe('Summer')
      expect(requests.at(-1)?.searchParams.get('page')).toBe('1')
    })
    expect(screen.getByDisplayValue('Summer')).toBeVisible()

    await user.click(screen.getByRole('button', { name: /Reset filters/i }))

    await waitFor(() => {
      expect(requests.at(-1)?.searchParams.get('search')).toBeNull()
      expect(requests.at(-1)?.searchParams.get('status')).toBeNull()
      expect(requests.at(-1)?.searchParams.get('page')).toBe('1')
      expect(requests.at(-1)?.searchParams.get('page_size')).toBe('5')
    })
    expect(screen.getByRole('textbox', { name: /Search analysis runs/i })).toHaveValue('')
    expect(
      await screen.findAllByRole('button', { name: /View analysis run details/i }),
    ).toHaveLength(3)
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
