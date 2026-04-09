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
    expect(screen.getAllByText('XLSX').length).toBeGreaterThan(0)

    await user.click(screen.getByRole('button', { name: 'Generate Export' }))
    expect(await screen.findByText('Report Ready')).toBeInTheDocument()
    await waitFor(() => {
      expect(triggerBlobDownload).toHaveBeenCalledTimes(1)
    })
    expect(screen.getByText(/faculty-evaluation-data-export-2025-2026\.xlsx/i)).toBeInTheDocument()
  })

  it('keeps faculty-directory handoff in hidden self scope and lands on review', async () => {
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

    expect(await screen.findByText('Review Report Output')).toBeInTheDocument()
    expect(screen.queryByText(/^Scope$/)).not.toBeInTheDocument()
    expect(await screen.findByText('Dr. Alexander Y. Bucol')).toBeInTheDocument()
    expect(screen.getByText('College of Computer Studies')).toBeInTheDocument()
    expect(screen.getByText('CS-401')).toBeInTheDocument()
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
