import { render, screen } from '@testing-library/react'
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

import DepartmentHeadFacultyDirectoryPage from '@/features/evaluations/department-head/DepartmentHeadFacultyDirectoryPage'
import { redirectToReportCenter } from '@/features/evaluations/shared/report-center-prefill'

describe('DepartmentHeadFacultyDirectoryPage', { timeout: 30_000 }, () => {
  beforeEach(() => {
    vi.mocked(redirectToReportCenter).mockClear()
  })

  it('renders a search-only directory table for department heads', () => {
    render(<DepartmentHeadFacultyDirectoryPage />)

    expect(screen.getByRole('heading', { name: 'Faculty Directory', level: 2 })).toBeInTheDocument()
    expect(screen.getByPlaceholderText("Search teacher's name...")).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Department' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Academic Year' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Semester' })).not.toBeInTheDocument()
    expect(screen.getByText('UCLM-FAC-001')).toBeInTheDocument()
    expect(screen.getByText('Engr. Virginia Verdun')).toBeInTheDocument()
    expect(screen.getByText(/Page 1 of/i)).toBeInTheDocument()
    expect(screen.queryByText(/Showing .* results/i)).not.toBeInTheDocument()
  })

  it('opens the selected faculty report with the required time and source filters', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<DepartmentHeadFacultyDirectoryPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View evaluation results for Engr\. Virginia Verdun/i,
      }),
    )

    expect(screen.getByRole('heading', { name: 'Evaluation Report' })).toBeInTheDocument()
    expect(screen.getByText('Engr. Virginia Verdun')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Evaluation Source' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Academic Year' })).toHaveTextContent('2025 - 2026')
    expect(screen.getByRole('combobox', { name: 'Semester' })).toHaveTextContent('2nd Semester')
    expect(screen.getByRole('combobox', { name: 'Period' })).toHaveTextContent('Final')
    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Department' })).not.toBeInTheDocument()
  })

  it('shows subject only for combined and students sources', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<DepartmentHeadFacultyDirectoryPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View evaluation results for Engr\. Virginia Verdun/i,
      }),
    )

    await user.click(screen.getByRole('combobox', { name: 'Evaluation Source' }))
    await user.click(screen.getByRole('option', { name: 'Dept. Head' }))

    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Evaluation Source' }))
    await user.click(screen.getByRole('option', { name: 'Students' }))

    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
  })

  it('returns to the faculty directory from the report screen', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<DepartmentHeadFacultyDirectoryPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View evaluation results for Dr\. Alexander Y\. Bucol/i,
      }),
    )
    await user.click(screen.getByRole('button', { name: /Back to Faculty Directory/i }))

    expect(screen.getByRole('heading', { name: 'Faculty Directory', level: 2 })).toBeInTheDocument()
    expect(screen.getByText('Dr. Alexander Y. Bucol')).toBeInTheDocument()
  })

  it('redirects to report center with prefilled faculty-directory values', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<DepartmentHeadFacultyDirectoryPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View evaluation results for Engr\. Virginia Verdun/i,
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
      departmentName: 'College of Computer Studies',
      facultyId: 'UCLM-FAC-004',
      facultyName: 'Engr. Virginia Verdun',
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
      departmentName: 'College of Computer Studies',
      facultyId: 'UCLM-FAC-004',
      facultyName: 'Engr. Virginia Verdun',
      origin: 'faculty_directory',
    })
  })
})
