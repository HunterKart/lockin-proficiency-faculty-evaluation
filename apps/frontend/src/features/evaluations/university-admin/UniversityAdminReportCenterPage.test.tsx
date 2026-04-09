import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/features/evaluations/admin/download-utils', () => ({
  triggerBlobDownload: vi.fn(),
}))

vi.mock(
  '@/features/evaluations/university-admin/report-center-summary-print',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('@/features/evaluations/university-admin/report-center-summary-print')
      >()
    return {
      ...actual,
      printReportCenterSummaryPayload: vi.fn(),
    }
  },
)

import { triggerBlobDownload } from '@/features/evaluations/admin/download-utils'
import UniversityAdminReportCenterPage from '@/features/evaluations/university-admin/UniversityAdminReportCenterPage'
import { printReportCenterSummaryPayload } from '@/features/evaluations/university-admin/report-center-summary-print'
import { facultyDirectoryReportContextQueryOptions } from '@/hooks/useFacultyDirectory'
import { createFacultyDirectoryResolvedContext } from '@/test/faculty-directory-handlers'
import { createTestQueryClient, renderWithQueryClient as render } from '@/test/utils'

function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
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
  await user.click(screen.getByRole('option', { name: new RegExp(escapeForRegExp(option), 'i') }))
}

describe('UniversityAdminReportCenterPage', () => {
  beforeEach(() => {
    vi.mocked(triggerBlobDownload).mockClear()
    vi.mocked(printReportCenterSummaryPayload).mockClear()
    window.history.replaceState({}, '', '/')
  })

  it('renders only the report type step before any selection is made', () => {
    render(<UniversityAdminReportCenterPage />)

    expect(screen.getByRole('heading', { name: 'Report Center', level: 2 })).toBeInTheDocument()
    expect(screen.getByText('Preview-only report generation')).toBeInTheDocument()
    expect(screen.queryByText('STEP 1')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Summary Report/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Data Export/i })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Academic Year/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Review' })).not.toBeInTheDocument()
  })

  it('skips steps 1 and 2 and opens the review step for evaluation-result prefill context', () => {
    window.history.replaceState(
      {},
      '',
      '/?view=reports_center&report_prefill=1&report_type=summary&report_scope=department&report_academic_year=2025-2026&report_semester=second-semester&report_period=final&report_source=combined&report_department_id=CCS&report_origin=evaluation_result',
    )

    render(<UniversityAdminReportCenterPage />)

    expect(screen.queryByRole('button', { name: /Summary Report/i })).not.toBeInTheDocument()
    expect(screen.queryByText('Report Configuration')).not.toBeInTheDocument()
    expect(screen.getByText('Review Preview Output')).toBeInTheDocument()
    expect(screen.getByText(/^Scope$/)).toBeInTheDocument()
    expect(screen.getAllByText(/^Department$/).length).toBeGreaterThan(0)
    expect(screen.getByText('College of Computer Studies')).toBeInTheDocument()
    expect(screen.getByText(/^Academic Year$/)).toBeInTheDocument()
    expect(screen.getByText('2025 - 2026')).toBeInTheDocument()
    expect(screen.getByText(/^Semester$/)).toBeInTheDocument()
    expect(screen.getByText('2nd Semester')).toBeInTheDocument()
    expect(screen.getByText(/^Period$/)).toBeInTheDocument()
    expect(screen.getByText('Final')).toBeInTheDocument()
    expect(screen.getByText(/^Evaluation Source$/)).toBeInTheDocument()
    expect(screen.getByText('Combined')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Review' })).not.toBeInTheDocument()
  })

  it('prioritizes faculty name above department for faculty-directory entry context', () => {
    window.history.replaceState(
      {},
      '',
      '/?view=reports_center&report_prefill=1&report_type=summary&report_scope=self&report_academic_year=2025-2026&report_semester=second-semester&report_period=final&report_source=combined&report_department_name=Maritime&report_faculty_name=Juan%20Dela%20Cruz&report_origin=faculty_directory',
    )

    render(<UniversityAdminReportCenterPage />)

    const facultyLabel = screen.getByText(/^Faculty Name$/)
    const departmentLabel = screen.getByText(/^Department$/)

    expect(screen.getByText('Juan Dela Cruz')).toBeInTheDocument()
    expect(screen.getByText('Maritime')).toBeInTheDocument()
    expect(screen.queryByText(/^Scope$/)).not.toBeInTheDocument()
    expect(
      facultyLabel.compareDocumentPosition(departmentLabel) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('shows department and subject context rows for evaluation-result entry when applicable', () => {
    window.history.replaceState(
      {},
      '',
      '/?view=reports_center&report_prefill=1&report_type=summary&report_scope=department&report_academic_year=2025-2026&report_semester=second-semester&report_period=final&report_source=students&report_department_id=CCS&report_subject=CC-TECHNO32&report_origin=evaluation_result',
    )

    render(<UniversityAdminReportCenterPage />)

    expect(screen.getByText(/^Subject$/)).toBeInTheDocument()
    expect(screen.getByText('CC-TECHNO32')).toBeInTheDocument()
  })

  it('shows subject in faculty-directory context when prefilled', () => {
    window.history.replaceState(
      {},
      '',
      '/?view=reports_center&report_prefill=1&report_type=summary&report_scope=self&report_academic_year=2025-2026&report_semester=second-semester&report_period=final&report_source=combined&report_subject=distributed-systems&report_department_name=Maritime&report_faculty_name=Juan%20Dela%20Cruz&report_origin=faculty_directory',
    )

    render(<UniversityAdminReportCenterPage />)

    expect(screen.getByText(/^Subject$/)).toBeInTheDocument()
    expect(screen.getByText('Distributed Systems')).toBeInTheDocument()
  })

  it('resolves faculty-directory report-context tokens into the review step', async () => {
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

    expect(await screen.findByText('Review Preview Output')).toBeInTheDocument()
    expect(screen.queryByText(/^Scope$/)).not.toBeInTheDocument()
    expect(screen.getByText(/^Faculty Name$/)).toBeInTheDocument()
    expect(screen.getByText('Dr. Alexander Y. Bucol')).toBeInTheDocument()
    expect(screen.getByText(/^Department$/)).toBeInTheDocument()
    expect(screen.getByText('College of Computer Studies')).toBeInTheDocument()
    expect(screen.getByText(/^Subject$/)).toBeInTheDocument()
    expect(screen.getByText('CS-401')).toBeInTheDocument()
  })

  it('preserves backend faculty-directory context values in review and summary output', async () => {
    const user = userEvent.setup()

    window.history.replaceState(
      {},
      '',
      '/?view=reports_center&report_context_token=manual-qa-token',
    )
    const queryClient = createTestQueryClient()
    const queryOptions = facultyDirectoryReportContextQueryOptions('manual-qa-token')
    queryClient.setQueryDefaults(queryOptions.queryKey, {
      gcTime: Number.POSITIVE_INFINITY,
      staleTime: Number.POSITIVE_INFINITY,
    })
    queryClient.setQueryData(queryOptions.queryKey, {
      report_type: 'summary',
      scope: 'self',
      academic_year: '2025-2026',
      semester: 'first-semester',
      period: 'final',
      evaluation_source: 'combined',
      subject: null,
      department_name: 'Computing and Data Studies',
      faculty_id: 'UCLM-FAC-010',
      faculty_name: 'Benicio Castro',
      origin: 'faculty_directory',
    })

    render(<UniversityAdminReportCenterPage role="faculty" />, queryClient)

    expect(await screen.findByText('Review Preview Output')).toBeInTheDocument()
    expect(screen.getByText(/^Faculty Name$/)).toBeInTheDocument()
    expect(screen.getByText('Benicio Castro')).toBeInTheDocument()
    expect(screen.getByText(/^Department$/)).toBeInTheDocument()
    expect(screen.getByText('Computing and Data Studies')).toBeInTheDocument()
    expect(screen.getByText(/^Semester$/)).toBeInTheDocument()
    expect(screen.getByText('1st Semester')).toBeInTheDocument()
    expect(screen.getByText(/^Period$/)).toBeInTheDocument()
    expect(screen.getByText('Final')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Preview Report' }))

    const [printPayload] = vi.mocked(printReportCenterSummaryPayload).mock.calls.at(-1) ?? []
    const printHtml = printPayload?.markup ?? ''

    expect(printPayload?.title).toBe('1st Semester AY 2025 - 2026 Final - Benicio Castro')
    expect(printHtml).toContain('Computing and Data Studies')
  })

  it('refreshes the review preview when the report-context token changes', async () => {
    window.history.replaceState({}, '', '/?view=reports_center&report_context_token=token-one')
    const queryClient = createTestQueryClient()
    const firstQueryOptions = facultyDirectoryReportContextQueryOptions('token-one')
    const secondQueryOptions = facultyDirectoryReportContextQueryOptions('token-two')

    queryClient.setQueryDefaults(firstQueryOptions.queryKey, {
      gcTime: Number.POSITIVE_INFINITY,
      staleTime: Number.POSITIVE_INFINITY,
    })
    queryClient.setQueryDefaults(secondQueryOptions.queryKey, {
      gcTime: Number.POSITIVE_INFINITY,
      staleTime: Number.POSITIVE_INFINITY,
    })
    queryClient.setQueryData(firstQueryOptions.queryKey, {
      report_type: 'summary',
      scope: 'self',
      academic_year: '2025-2026',
      semester: 'first-semester',
      period: 'final',
      evaluation_source: 'combined',
      subject: null,
      department_name: 'Computing and Data Studies',
      faculty_id: 'UCLM-FAC-010',
      faculty_name: 'Benicio Castro',
      origin: 'faculty_directory',
    })
    queryClient.setQueryData(secondQueryOptions.queryKey, {
      report_type: 'summary',
      scope: 'self',
      academic_year: '2025-2026',
      semester: 'second-semester',
      period: 'midterm',
      evaluation_source: 'students',
      subject: 'distributed-systems',
      department_name: 'College of Computer Studies',
      faculty_id: 'UCLM-FAC-010',
      faculty_name: 'Benicio Castro',
      origin: 'faculty_directory',
    })

    render(<UniversityAdminReportCenterPage role="faculty" />, queryClient)

    expect(await screen.findByText('1st Semester')).toBeInTheDocument()
    expect(screen.getByText('Computing and Data Studies')).toBeInTheDocument()

    await act(async () => {
      window.history.replaceState({}, '', '/?view=reports_center&report_context_token=token-two')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })

    await waitFor(() => {
      expect(screen.getByText('2nd Semester')).toBeInTheDocument()
      expect(screen.getByText('Midterm')).toBeInTheDocument()
      expect(screen.getByText('College of Computer Studies')).toBeInTheDocument()
      expect(screen.getByText('Distributed Systems')).toBeInTheDocument()
    })
  })

  it('uses subject display label in printable summary metadata', async () => {
    const user = userEvent.setup()

    window.history.replaceState(
      {},
      '',
      '/?view=reports_center&report_prefill=1&report_type=summary&report_scope=self&report_academic_year=2025-2026&report_semester=second-semester&report_period=final&report_source=students&report_subject=distributed-systems&report_department_name=College%20of%20Computer%20Studies&report_faculty_name=Ms.%20Analou%20S.%20Cag-Ong&report_origin=faculty_directory',
    )

    render(<UniversityAdminReportCenterPage />)

    await user.click(screen.getByRole('button', { name: 'Preview Report' }))

    const [printPayload] = vi.mocked(printReportCenterSummaryPayload).mock.calls.at(-1) ?? []
    const printHtml = printPayload?.markup ?? ''

    expect(printHtml).toContain('<div class="report-meta-label">Subject</div>')
    expect(printHtml).toContain('<div class="report-meta-value">Distributed Systems</div>')
  })

  it('uses browser back navigation from direct context entries', async () => {
    const user = userEvent.setup()
    const backSpy = vi.spyOn(window.history, 'back')

    window.history.replaceState({}, '', '/?view=faculty_directory')
    window.history.pushState(
      {},
      '',
      '/?view=reports_center&report_prefill=1&report_type=summary&report_scope=self&report_academic_year=2025-2026&report_semester=second-semester&report_period=final&report_source=combined&report_department_name=Maritime&report_faculty_name=Juan%20Dela%20Cruz&report_origin=faculty_directory',
    )

    render(<UniversityAdminReportCenterPage />)

    await user.click(screen.getByRole('button', { name: 'Back' }))

    expect(backSpy).toHaveBeenCalledTimes(1)
    backSpy.mockRestore()
  })

  it('requires explicit scope, department, academic year, and source before review is enabled', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminReportCenterPage />)

    await user.click(screen.getByRole('button', { name: /Summary Report/i }))

    const reviewButton = screen.getByRole('button', { name: 'Review' })
    expect(screen.getByRole('radio', { name: 'University' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
    expect(screen.getByRole('radio', { name: 'Department' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
    expect(reviewButton).toBeDisabled()
    expect(screen.queryByRole('combobox', { name: /Department/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Academic Year/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'Combined' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Department' }))

    expect(screen.getByRole('combobox', { name: /Department/i })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Academic Year/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'Combined' })).not.toBeInTheDocument()

    await chooseDepartmentOption(user, 'College of Computer Studies')

    expect(screen.getByRole('combobox', { name: /Academic Year/i })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /Semester/i })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: /Period/i })).toBeDisabled()
    expect(screen.queryByRole('radio', { name: 'Combined' })).not.toBeInTheDocument()

    await chooseSelectOption(user, /Academic Year/i, '2025 - 2026')

    expect(screen.getByRole('combobox', { name: /Semester/i })).not.toBeDisabled()
    expect(screen.getByRole('combobox', { name: /Period/i })).toBeDisabled()
    expect(screen.getByRole('radio', { name: 'Combined' })).toBeInTheDocument()
    expect(reviewButton).toBeDisabled()

    await chooseSelectOption(user, /Semester/i, '1st Semester')
    expect(screen.getByRole('combobox', { name: /Period/i })).not.toBeDisabled()

    await user.click(screen.getByRole('radio', { name: 'Combined' }))

    expect(reviewButton).not.toBeDisabled()
  }, 30_000)

  it('offers all-semester and restricted period options in timeframe selectors', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminReportCenterPage />)

    await user.click(screen.getByRole('button', { name: /Summary Report/i }))
    await user.click(screen.getByRole('radio', { name: 'University' }))
    await chooseSelectOption(user, /Academic Year/i, '2025 - 2026')

    await user.click(screen.getByRole('combobox', { name: /Semester/i }))
    expect(screen.getByRole('option', { name: 'All Semester' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: '1st Semester' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: '2nd Semester' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Summer' })).toBeInTheDocument()
    await user.click(screen.getByRole('option', { name: 'All Semester' }))

    await user.click(screen.getByRole('combobox', { name: /Period/i }))
    expect(screen.getByRole('option', { name: 'All Period' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Midterm' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Final' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Preliminary' })).not.toBeInTheDocument()
  }, 20_000)

  it('requires an explicit output format for data exports and shows the review step after configuration', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminReportCenterPage />)

    await user.click(screen.getByRole('button', { name: /Data Export/i }))

    const reviewButton = screen.getByRole('button', { name: 'Review' })

    await user.click(screen.getByRole('radio', { name: 'University' }))
    expect(screen.queryByRole('radio', { name: 'CSV' })).not.toBeInTheDocument()

    await chooseSelectOption(user, /Academic Year/i, '2024 - 2025')
    expect(screen.queryByRole('radio', { name: 'CSV' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Combined' }))
    expect(screen.getByRole('radio', { name: 'CSV' })).toBeInTheDocument()

    expect(reviewButton).toBeDisabled()

    await user.click(screen.getByRole('radio', { name: 'CSV' }))
    expect(reviewButton).not.toBeDisabled()

    await user.click(reviewButton)

    expect(screen.getByText('Review Preview Output')).toBeInTheDocument()
    expect(screen.getByText('Output Format')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Preview Export' })).toBeInTheDocument()
  })

  it('opens a printable summary report after review is confirmed', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminReportCenterPage />)

    await user.click(screen.getByRole('button', { name: /Summary Report/i }))
    await user.click(screen.getByRole('radio', { name: 'University' }))
    await chooseSelectOption(user, /Academic Year/i, '2025 - 2026')
    await chooseSelectOption(user, /Semester/i, '2nd Semester')
    await chooseSelectOption(user, /Period/i, 'Final')
    await user.click(screen.getByRole('radio', { name: 'Combined' }))
    await user.click(screen.getByRole('button', { name: 'Review' }))
    await user.click(screen.getByRole('button', { name: 'Preview Report' }))

    const [printPayload] = vi.mocked(printReportCenterSummaryPayload).mock.calls.at(-1) ?? []
    const printHtml = printPayload?.markup ?? ''

    expect(triggerBlobDownload).not.toHaveBeenCalled()
    expect(printReportCenterSummaryPayload).toHaveBeenCalledTimes(1)
    expect(printHtml).toContain('Evaluation Report')
    expect(printHtml).toContain('UNIVERSITY OF CEBU LAPU-LAPU AND MANDAUE')
    expect(printHtml).toContain('Rating Scale Legend')
    expect(printHtml).toContain('Open-Ended Questions')
    expect(printHtml).toContain('Evaluation Result')
    expect(printHtml).toContain('Section Rating Average')
    expect(printPayload?.title).toBe('2nd Semester AY 2025 - 2026 Final')
  })

  it('uses faculty printable title with faculty name suffix', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminReportCenterPage role="faculty" />)

    await user.click(screen.getByRole('button', { name: /Summary Report/i }))
    await chooseSelectOption(user, /Academic Year/i, '2025 - 2026')
    await chooseSelectOption(user, /Semester/i, '2nd Semester')
    await chooseSelectOption(user, /Period/i, 'Final')
    await user.click(screen.getByRole('radio', { name: 'Students' }))
    await user.click(screen.getByRole('button', { name: 'Review' }))
    await user.click(screen.getByRole('button', { name: 'Preview Report' }))

    const [printPayload] = vi.mocked(printReportCenterSummaryPayload).mock.calls.at(-1) ?? []

    expect(printPayload?.title).toBe('2nd Semester AY 2025 - 2026 Final - Dr.Alexander Y. Bucol')
  })

  it('uses department printable title with department name suffix', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminReportCenterPage />)

    await user.click(screen.getByRole('button', { name: /Summary Report/i }))
    await user.click(screen.getByRole('radio', { name: 'Department' }))
    await chooseDepartmentOption(user, 'College of Computer Studies')
    await chooseSelectOption(user, /Academic Year/i, '2025 - 2026')
    await chooseSelectOption(user, /Semester/i, '2nd Semester')
    await chooseSelectOption(user, /Period/i, 'Final')
    await user.click(screen.getByRole('radio', { name: 'Combined' }))
    await user.click(screen.getByRole('button', { name: 'Review' }))
    await user.click(screen.getByRole('button', { name: 'Preview Report' }))

    const [printPayload] = vi.mocked(printReportCenterSummaryPayload).mock.calls.at(-1) ?? []

    expect(printPayload?.title).toBe(
      '2nd Semester AY 2025 - 2026 Final - College of Computer Studies',
    )
  }, 20_000)

  it('uses faculty report-center controls with fixed self scope and conditional subject visibility', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminReportCenterPage role="faculty" />)

    await user.click(screen.getByRole('button', { name: /Summary Report/i }))

    expect(screen.queryByRole('radio', { name: 'University' })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'Department' })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'Self' })).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /Academic Year/i })).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'Combined' })).not.toBeInTheDocument()

    await chooseSelectOption(user, /Academic Year/i, '2025 - 2026')
    await user.click(screen.getByRole('radio', { name: 'Students' }))

    expect(screen.getByRole('combobox', { name: /Subject/i })).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Dept. Head' }))
    expect(screen.queryByRole('combobox', { name: /Subject/i })).not.toBeInTheDocument()
  })

  it('lets faculty reset a selected subject back to all subjects', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminReportCenterPage role="faculty" />)

    await user.click(screen.getByRole('button', { name: /Summary Report/i }))
    await chooseSelectOption(user, /Academic Year/i, '2025 - 2026')
    await user.click(screen.getByRole('radio', { name: 'Students' }))
    await chooseSelectOption(user, /Subject/i, 'CC-TECHNO32')
    await chooseSelectOption(user, /Subject/i, 'All Subjects')
    await user.click(screen.getByRole('button', { name: 'Review' }))

    expect(screen.queryByText(/^Subject$/)).not.toBeInTheDocument()
  }, 20_000)

  it('omits scope from faculty review summary', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminReportCenterPage role="faculty" />)

    await user.click(screen.getByRole('button', { name: /Summary Report/i }))
    await chooseSelectOption(user, /Academic Year/i, '2025 - 2026')
    await user.click(screen.getByRole('radio', { name: 'Students' }))
    await user.click(screen.getByRole('button', { name: 'Review' }))

    expect(screen.getByText('Review Preview Output')).toBeInTheDocument()
    expect(screen.queryByText(/^Scope$/)).not.toBeInTheDocument()
  })

  it('omits scope for department-head faculty-directory self review entries', () => {
    window.history.replaceState(
      {},
      '',
      '/?view=reports_center&report_prefill=1&report_type=summary&report_scope=self&report_academic_year=2025-2026&report_semester=first-semester&report_period=final&report_source=students&report_department_name=Computing%20and%20Data%20Studies&report_faculty_name=Benicio%20Castro&report_origin=faculty_directory',
    )

    render(<UniversityAdminReportCenterPage role="department_head" />)

    expect(screen.getByText('Review Preview Output')).toBeInTheDocument()
    expect(screen.queryByText(/^Scope$/)).not.toBeInTheDocument()
    expect(screen.getByText(/^Faculty Name$/)).toBeInTheDocument()
    expect(screen.getByText('Benicio Castro')).toBeInTheDocument()
  })

  it('keeps academic year, semester, and period adjacent in the review summary', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminReportCenterPage />)

    await user.click(screen.getByRole('button', { name: /Summary Report/i }))
    await user.click(screen.getByRole('radio', { name: 'University' }))
    await chooseSelectOption(user, /Academic Year/i, '2025 - 2026')
    await chooseSelectOption(user, /Semester/i, '1st Semester')
    await chooseSelectOption(user, /Period/i, 'Final')
    await user.click(screen.getByRole('radio', { name: 'Combined' }))
    await user.click(screen.getByRole('button', { name: 'Review' }))

    const academicYearLabel = screen.getByText(/^Academic Year$/)
    const semesterLabel = screen.getByText(/^Semester$/)
    const periodLabel = screen.getByText(/^Period$/)
    const evaluationSourceLabel = screen.getByText(/^Evaluation Source$/)

    expect(
      academicYearLabel.compareDocumentPosition(semesterLabel) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(
      semesterLabel.compareDocumentPosition(periodLabel) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(
      periodLabel.compareDocumentPosition(evaluationSourceLabel) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('uses department-head report-center controls with fixed self source and subject visibility', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminReportCenterPage role="department_head" />)

    await user.click(screen.getByRole('button', { name: /Summary Report/i }))

    expect(screen.getByRole('radio', { name: 'Department' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
    expect(screen.getByRole('radio', { name: 'Self' })).toHaveAttribute('aria-checked', 'false')
    expect(screen.queryByRole('combobox', { name: /Department/i })).not.toBeInTheDocument()

    const reviewButton = screen.getByRole('button', { name: 'Review' })

    await user.click(screen.getByRole('radio', { name: 'Department' }))
    await chooseSelectOption(user, /Academic Year/i, '2025 - 2026')
    await user.click(screen.getByRole('radio', { name: 'Students' }))
    expect(screen.queryByRole('combobox', { name: /Subject/i })).not.toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Self' }))
    await chooseSelectOption(user, /Academic Year/i, '2025 - 2026')

    expect(screen.queryByText('Evaluation Source Selection')).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'Combined' })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'Students' })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'Dept. Head' })).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /Subject/i })).toBeInTheDocument()
    expect(reviewButton).not.toBeDisabled()

    await user.click(reviewButton)
    expect(screen.getByText('Evaluation Source')).toBeInTheDocument()
    expect(screen.getByText('Students')).toBeInTheDocument()
  })
})
