import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/features/evaluations/shared/report-center-prefill', async () => {
  const actual = await vi.importActual<
    typeof import('@/features/evaluations/shared/report-center-prefill')
  >('@/features/evaluations/shared/report-center-prefill')

  return {
    ...actual,
    redirectToReportCenter: vi.fn(),
  }
})

import FacultyDirectoryPage from '@/features/evaluations/shared/FacultyDirectoryPage'
import { redirectToReportCenter } from '@/features/evaluations/shared/report-center-prefill'

async function chooseDepartment(
  user: ReturnType<typeof userEvent.setup>,
  optionName: string,
): Promise<void> {
  await user.click(screen.getByRole('combobox', { name: /Filter by Department/i }))
  await user.click(screen.getByRole('option', { name: new RegExp(optionName, 'i') }))
}

describe('FacultyDirectoryPage', { timeout: 30_000 }, () => {
  beforeEach(() => {
    vi.mocked(redirectToReportCenter).mockClear()
  })

  it('renders the university admin faculty directory with search and department filtering', async () => {
    render(<FacultyDirectoryPage />)

    expect(screen.getByText('Evaluation Analytics')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Faculty Directory', level: 2 })).toBeInTheDocument()
    expect(screen.getByPlaceholderText("Search teacher's name...")).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /Filter by Department/i })).toBeInTheDocument()
    expect(screen.queryByText('Department')).not.toBeInTheDocument()
    expect(screen.getByText('Dr. Alexander Y. Bucol')).toBeInTheDocument()
    expect(screen.getAllByText('AY 2025 - 2026 • 2nd Semester').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Final').length).toBeGreaterThan(0)
    expect(screen.getByText(/Page 1 of/i)).toBeInTheDocument()
    expect(screen.queryByText(/Showing .* results/i)).not.toBeInTheDocument()

    fireEvent.change(screen.getByPlaceholderText("Search teacher's name..."), {
      target: { value: 'UCLM-FAC-007' },
    })

    expect(
      await screen.findByText('Engr. Paolo Sarmiento', {}, { timeout: 5_000 }),
    ).toBeInTheDocument()
    await waitFor(
      () => {
        expect(screen.queryByText('Dr. Alexander Y. Bucol')).not.toBeInTheDocument()
      },
      { timeout: 5_000 },
    )
  })

  it('filters by department using the full department directory options', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<FacultyDirectoryPage />)

    await user.click(screen.getByRole('combobox', { name: /Filter by Department/i }))

    expect(
      screen.getByRole('option', {
        name: /College of Computer Studies — Dr\. Janette Tanquis/i,
      }),
    ).toBeInTheDocument()

    await user.keyboard('{Escape}')
    await chooseDepartment(user, 'Engineering')

    expect(screen.getByRole('combobox', { name: /Filter by Department/i })).toHaveTextContent(
      'Engineering',
    )
    expect(screen.getByText('Engr. Paolo Sarmiento')).toBeInTheDocument()
    expect(screen.queryByText('Dr. Alexander Y. Bucol')).not.toBeInTheDocument()
  })

  it('opens the faculty report with the required time and source filters', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<FacultyDirectoryPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View evaluation results for Dr\. Alexander Y\. Bucol/i,
      }),
    )

    expect(await screen.findByRole('heading', { name: 'Evaluation Report' })).toBeInTheDocument()
    expect(screen.getByText('Dr. Alexander Y. Bucol')).toBeInTheDocument()
    expect(screen.getByText('2nd Semester AY 2025 - 2026 Final')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Evaluation Source' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Academic Year' })).toHaveTextContent('2025 - 2026')
    expect(screen.getByRole('combobox', { name: 'Semester' })).toHaveTextContent('2nd Semester')
    expect(screen.getByRole('combobox', { name: 'Period' })).toHaveTextContent('Final')
    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Department' })).not.toBeInTheDocument()
  })

  it('shows subject only for combined and students sources', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<FacultyDirectoryPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View evaluation results for Dr\. Alexander Y\. Bucol/i,
      }),
    )

    await user.click(screen.getByRole('combobox', { name: 'Evaluation Source' }))
    await user.click(screen.getByRole('option', { name: 'Dept. Head' }))

    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Evaluation Source' }))
    await user.click(screen.getByRole('option', { name: 'Students' }))

    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
  })

  it('redirects to report center with prefilled directory context', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<FacultyDirectoryPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View evaluation results for Engr\. Paolo Sarmiento/i,
      }),
    )
    await user.click(screen.getByRole('button', { name: /Export Report/i }))

    expect(redirectToReportCenter).toHaveBeenCalledWith({
      reportType: 'summary',
      scope: 'self',
      academicYear: '2025-2026',
      semester: 'second-semester',
      period: 'final',
      evaluationSource: 'combined',
      subject: '',
      departmentId: 'ENG',
      departmentName: 'Engineering',
      facultyId: 'UCLM-FAC-007',
      facultyName: 'Engr. Paolo Sarmiento',
      origin: 'faculty_directory',
    })

    await user.click(screen.getByRole('combobox', { name: 'Evaluation Source' }))
    await user.click(screen.getByRole('option', { name: 'Dept. Head' }))
    await user.click(screen.getByRole('button', { name: /Export Report/i }))

    expect(redirectToReportCenter).toHaveBeenLastCalledWith({
      reportType: 'summary',
      scope: 'self',
      academicYear: '2025-2026',
      semester: 'second-semester',
      period: 'final',
      evaluationSource: 'department_head',
      subject: '',
      departmentId: 'ENG',
      departmentName: 'Engineering',
      facultyId: 'UCLM-FAC-007',
      facultyName: 'Engr. Paolo Sarmiento',
      origin: 'faculty_directory',
    })
  })
})
