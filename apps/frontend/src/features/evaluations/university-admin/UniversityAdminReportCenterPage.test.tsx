import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/features/evaluations/admin/download-utils', () => ({
  triggerBlobDownload: vi.fn(),
}))

import { triggerBlobDownload } from '@/features/evaluations/admin/download-utils'
import UniversityAdminReportCenterPage from '@/features/evaluations/university-admin/UniversityAdminReportCenterPage'
import { facultyDirectoryReportContextQueryOptions } from '@/hooks/useFacultyDirectory'
import { createDefaultReportSummaryPreviewResponse } from '@/test/api/evaluations'
import { createFacultyDirectoryResolvedContext } from '@/test/faculty-directory-handlers'
import { resetServerState, server } from '@/test/msw/server'
import { createTestQueryClient, renderWithQueryClient as render } from '@/test/utils'

function apiUrl(path: string): string {
  return `http://localhost:8000${path}`
}

async function chooseSelectOption(
  user: ReturnType<typeof userEvent.setup>,
  label: RegExp,
  option: string,
): Promise<void> {
  await user.click(screen.getByRole('combobox', { name: label }))
  await user.click(screen.getByRole('option', { name: option }))
}

async function chooseDepartmentOption(
  user: ReturnType<typeof userEvent.setup>,
  option: string,
): Promise<void> {
  await user.click(screen.getByRole('combobox', { name: /Department/i }))
  const searchInput = screen.getByPlaceholderText(/Search department/i)
  await user.clear(searchInput)
  await user.type(searchInput, option)
  await user.click(screen.getByRole('option', { name: new RegExp(option, 'i') }))
}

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

describe('UniversityAdminReportCenterPage', () => {
  beforeEach(() => {
    vi.mocked(triggerBlobDownload).mockClear()
    window.history.replaceState({}, '', '/')
  })

  it('renders the approved 3-step shell without the old preview-only warning', async () => {
    render(<UniversityAdminReportCenterPage />)

    expect(await screen.findByRole('heading', { name: 'Report Center', level: 2 })).toBeVisible()
    expect(await screen.findByRole('button', { name: /Summary Report/i })).toBeVisible()
    expect(screen.getByRole('button', { name: /Data Export/i })).toBeVisible()
    expect(screen.queryByText('Preview-only report generation')).not.toBeInTheDocument()
  })

  it('generates a summary PDF from live report endpoints', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminReportCenterPage />)

    await user.click(await screen.findByRole('button', { name: /Summary Report/i }))
    await user.click(screen.getByRole('radio', { name: 'University' }))
    await chooseSelectOption(user, /Academic Year/i, '2025 - 2026')
    await user.click(screen.getByRole('radio', { name: 'Combined' }))
    await user.click(screen.getByRole('button', { name: 'Review' }))
    expect(await screen.findByText('Evaluation Report')).toBeInTheDocument()
    expect(screen.getByText('Rating Scale Legend')).toBeInTheDocument()
    expect(screen.getByText('Open-Ended Questions')).toBeInTheDocument()
    expect(screen.getByText('Evaluation Result')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /View Detailed Comments/i }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/^Output Format$/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Generate Report' }))

    expect(await screen.findByText('Report Ready')).toBeInTheDocument()
    await waitFor(() => {
      expect(triggerBlobDownload).toHaveBeenCalledTimes(1)
    })
    expect(screen.getByText(/faculty-evaluation-summary-2025-2026\.pdf/i)).toBeInTheDocument()
    expect(screen.getAllByText('PDF').length).toBeGreaterThan(0)
  })

  it('uses XLSX as the only data-export output and removes csv selection', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminReportCenterPage />)

    await user.click(await screen.findByRole('button', { name: /Data Export/i }))
    await user.click(screen.getByRole('radio', { name: 'University' }))
    await chooseSelectOption(user, /Academic Year/i, '2025 - 2026')
    await user.click(screen.getByRole('radio', { name: 'Combined' }))

    expect(screen.queryByRole('radio', { name: 'CSV' })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'XLSX' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Review' }))
    expect(screen.getByText(/^Output Format$/)).toBeInTheDocument()
    expect(screen.queryByText('Evaluation Report')).not.toBeInTheDocument()
    expect(screen.getAllByText('XLSX').length).toBeGreaterThan(0)

    await user.click(screen.getByRole('button', { name: 'Generate Export' }))
    expect(await screen.findByText('Report Ready')).toBeInTheDocument()
    await waitFor(() => {
      expect(triggerBlobDownload).toHaveBeenCalledTimes(1)
    })
    expect(screen.getByText(/faculty-evaluation-data-export-2025-2026\.xlsx/i)).toBeInTheDocument()
  })

  it('keeps faculty-directory handoff in hidden self scope and lands on preview', async () => {
    window.history.replaceState({}, '', '/?view=reports_center&report_context_token=test-token')
    const queryClient = createTestQueryClient()
    const queryOptions = facultyDirectoryReportContextQueryOptions('test-token')
    queryClient.setQueryDefaults(queryOptions.queryKey, {
      gcTime: Number.POSITIVE_INFINITY,
      staleTime: Number.POSITIVE_INFINITY,
    })
    queryClient.setQueryData(
      queryOptions.queryKey,
      createFacultyDirectoryResolvedContext('test-token'),
    )

    render(<UniversityAdminReportCenterPage />, queryClient)

    expect(await screen.findByText('Summary Report Preview')).toBeInTheDocument()
    expect(await screen.findByText('Evaluation Report')).toBeInTheDocument()
    expect(screen.queryByText(/^Scope$/)).not.toBeInTheDocument()
    expect(await screen.findByText('Dr. Alexander Y. Bucol')).toBeInTheDocument()
    expect(screen.getByText('College of Computer Studies')).toBeInTheDocument()
    expect(screen.getByText('Subject')).toBeInTheDocument()
    expect(screen.getByText(/CS-401/)).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Evaluation Source/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Subject/i })).not.toBeInTheDocument()
    await waitFor(() => {
      const params = new URLSearchParams(window.location.search)
      expect(params.get('view')).toBe('reports_center')
      expect(params.get('report_context_token')).toBeNull()
    })
  })

  it('falls back to a clean report center entry when the faculty-directory token is invalid', async () => {
    window.history.replaceState({}, '', '/?view=reports_center&report_context_token=expired-token')

    render(<UniversityAdminReportCenterPage />)

    expect(await screen.findByText('Choose Report Type')).toBeInTheDocument()
    await waitFor(() => {
      const params = new URLSearchParams(window.location.search)
      expect(params.get('view')).toBe('reports_center')
      expect(params.get('report_context_token')).toBeNull()
    })
  })

  it('keeps the summary preview filters static and preserves the selected subject', async () => {
    const user = userEvent.setup()
    const requests: Array<{ source?: string; subjects?: string[] }> = []

    server.use(
      http.post(apiUrl('/api/v1/reports/summary-preview'), async ({ request }) => {
        const payload = (await request.json()) as {
          source?: string
          subjects?: string[]
        }
        requests.push(payload)

        const response = createDefaultReportSummaryPreviewResponse('self')
        response.identity.value = `Preview ${payload.source ?? 'missing'} ${payload.subjects?.[0] ?? 'all'}`
        return HttpResponse.json(response, { status: 200 })
      }),
    )

    render(<UniversityAdminReportCenterPage role="department_head" />)

    await user.click(await screen.findByRole('button', { name: /Summary Report/i }))
    await user.click(screen.getByRole('radio', { name: 'Self' }))
    await chooseSelectOption(user, /Academic Year/i, '2025 - 2026')
    await user.click(screen.getByRole('radio', { name: 'Combined' }))
    await chooseSelectOption(user, /Subject/i, 'CS-450 · Software Architecture')
    await user.click(screen.getByRole('button', { name: 'Review' }))

    expect(await screen.findByText('Preview combined CS-450')).toBeInTheDocument()
    expect(screen.getByText('CS-450')).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Evaluation Source/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Subject/i })).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /View Detailed Comments/i }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Show next template section/i }),
    ).not.toBeInTheDocument()

    await waitFor(() => {
      const signatures = requests.map(
        (request) => `${request.source}:${request.subjects?.[0] ?? 'all'}`,
      )
      expect(signatures).toContain('combined:CS-450')
    })
  })

  it('shows one summary preview period at a time with a pager', async () => {
    const user = userEvent.setup()

    server.use(
      http.post(apiUrl('/api/v1/reports/summary-preview'), () => {
        const response = createDefaultReportSummaryPreviewResponse('university')
        response.periods = [
          response.periods[0],
          {
            ...response.periods[0],
            period_id: 299,
            title: '2025 - 2026 · 1st Semester · Midterm',
          },
        ]
        return HttpResponse.json(response, { status: 200 })
      }),
    )

    render(<UniversityAdminReportCenterPage />)

    await user.click(await screen.findByRole('button', { name: /Summary Report/i }))
    await user.click(screen.getByRole('radio', { name: 'University' }))
    await chooseSelectOption(user, /Academic Year/i, '2025 - 2026')
    await user.click(screen.getByRole('radio', { name: 'Combined' }))
    await user.click(screen.getByRole('button', { name: 'Review' }))

    expect(await screen.findByText('Template 1 of 2')).toBeInTheDocument()
    expect(screen.getByText('2025 - 2026 · 2nd Semester · Final')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Show next report period/i }))

    expect(await screen.findByText('Template 2 of 2')).toBeInTheDocument()
    expect(screen.getByText('2025 - 2026 · 1st Semester · Midterm')).toBeInTheDocument()
  })

  it('clears stale summary preview content while a changed configuration refetches', async () => {
    const user = userEvent.setup()
    let releaseStudentsPreview: (() => void) | null = null

    server.use(
      http.post(apiUrl('/api/v1/reports/summary-preview'), async ({ request }) => {
        const payload = (await request.json()) as { source?: string }
        const response = createDefaultReportSummaryPreviewResponse('self')
        response.identity.value =
          payload.source === 'students' ? 'Students Preview' : 'Combined Preview'

        if (payload.source === 'students') {
          await new Promise<void>((resolve) => {
            releaseStudentsPreview = resolve
          })
        }

        return HttpResponse.json(response, { status: 200 })
      }),
    )

    render(<UniversityAdminReportCenterPage role="department_head" />)

    await user.click(await screen.findByRole('button', { name: /Summary Report/i }))
    await user.click(screen.getByRole('radio', { name: 'Self' }))
    await chooseSelectOption(user, /Academic Year/i, '2025 - 2026')
    await user.click(screen.getByRole('radio', { name: 'Combined' }))
    await user.click(screen.getByRole('button', { name: 'Review' }))

    expect(await screen.findByText('Combined Preview')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Back' }))
    await user.click(screen.getByRole('radio', { name: 'Students' }))
    await user.click(screen.getByRole('button', { name: 'Review' }))

    expect(await screen.findByText('Loading summary report preview.')).toBeInTheDocument()
    expect(screen.queryByText('Combined Preview')).not.toBeInTheDocument()

    releaseStudentsPreview?.()

    expect(await screen.findByText('Students Preview')).toBeInTheDocument()
  })

  it('shows the no-reports empty state when the backend reports no available data', async () => {
    server.use(
      http.get(apiUrl('/api/v1/reports/available-timeframes'), () =>
        HttpResponse.json(
          {
            academic_years: [],
            semesters: {},
            periods: {},
          },
          { status: 200 },
        ),
      ),
      http.get(apiUrl('/api/v1/reports/available-departments'), () =>
        HttpResponse.json({ departments: [] }, { status: 200 }),
      ),
    )

    render(<UniversityAdminReportCenterPage />)

    expect(await screen.findByText('No reports available yet')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Summary Report/i })).not.toBeInTheDocument()
  })

  it('loads department options from the live backend before showing timeframe controls', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminReportCenterPage />)

    await user.click(await screen.findByRole('button', { name: /Summary Report/i }))
    await user.click(screen.getByRole('radio', { name: 'Department' }))

    expect(screen.getByRole('combobox', { name: /Department/i })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Academic Year/i })).not.toBeInTheDocument()

    await chooseDepartmentOption(user, 'College of Computer Studies')
    expect(screen.getByRole('combobox', { name: /Academic Year/i })).toBeInTheDocument()
  })
})
