import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import DepartmentHeadFacultyDirectoryPage from '@/features/evaluations/department-head/DepartmentHeadFacultyDirectoryPage'

describe('DepartmentHeadFacultyDirectoryPage', () => {
  it('renders a search-only directory table for department heads', () => {
    render(<DepartmentHeadFacultyDirectoryPage />)

    expect(
      screen.getByRole('heading', { name: 'Faculty Directory', level: 2 }),
    ).toBeInTheDocument()
    expect(screen.getByPlaceholderText("Search teacher's name...")).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Department' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Academic Year' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Semester' })).not.toBeInTheDocument()
    expect(screen.getByText('UCLM-FAC-001')).toBeInTheDocument()
    expect(screen.getByText('Engr. Virginia Verdun')).toBeInTheDocument()
  })

  it('opens the selected faculty report with the required time and source filters', async () => {
    const user = userEvent.setup()

    render(<DepartmentHeadFacultyDirectoryPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View evaluation results for Engr\. Virginia Verdun/i,
      }),
    )

    expect(screen.getByRole('heading', { name: 'Evaluation Report' })).toBeInTheDocument()
    expect(screen.getByText('Engr. Virginia Verdun')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Evaluation Source' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Academic Year' })).toHaveTextContent(
      '2025 - 2026',
    )
    expect(screen.getByRole('combobox', { name: 'Semester' })).toHaveTextContent(
      '2nd Semester',
    )
    expect(screen.getByRole('combobox', { name: 'Period' })).toHaveTextContent('Final')
    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Department' })).not.toBeInTheDocument()
  })

  it('shows subject only for combined and students sources', async () => {
    const user = userEvent.setup()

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
    const user = userEvent.setup()

    render(<DepartmentHeadFacultyDirectoryPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View evaluation results for Dr\. Alexander Y\. Bucol/i,
      }),
    )
    await user.click(screen.getByRole('button', { name: /Back to Faculty Directory/i }))

    expect(
      screen.getByRole('heading', { name: 'Faculty Directory', level: 2 }),
    ).toBeInTheDocument()
    expect(screen.getByText('Dr. Alexander Y. Bucol')).toBeInTheDocument()
  })

  it('exports a formal faculty evaluation report with conditional subject metadata', async () => {
    const user = userEvent.setup()
    const openSpy = vi.spyOn(window, 'open')

    render(<DepartmentHeadFacultyDirectoryPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View evaluation results for Engr\. Virginia Verdun/i,
      }),
    )
    await user.click(screen.getByRole('button', { name: /Export Report/i }))

    const combinedFrame = document.querySelector(
      '#department-head-faculty-directory-print-frame',
    ) as HTMLIFrameElement | null
    const combinedHtml = combinedFrame?.srcdoc ?? ''

    expect(openSpy).not.toHaveBeenCalled()
    expect(combinedFrame).not.toBeNull()
    expect(combinedHtml).toContain('Evaluation Report')
    expect(combinedHtml).toContain('Engr. Virginia Verdun')
    expect(combinedHtml).toContain('College of Computer Studies')
    expect(combinedHtml).toContain('Faculty Name')
    expect(combinedHtml).toContain('2nd Semester AY 2025 - 2026 Final')
    expect(combinedHtml).not.toContain('>Term<')
    expect(combinedHtml).toContain('Respondents')
    expect(combinedHtml).toContain('Source')
    expect(combinedHtml).toContain('Combined')
    expect(combinedHtml).toContain('>Subject<')
    expect(combinedHtml).not.toContain('View Detailed Comments')

    await user.click(screen.getByRole('combobox', { name: 'Evaluation Source' }))
    await user.click(screen.getByRole('option', { name: 'Dept. Head' }))
    await user.click(screen.getByRole('button', { name: /Export Report/i }))

    const deptHeadFrame = document.querySelector(
      '#department-head-faculty-directory-print-frame',
    ) as HTMLIFrameElement | null
    const deptHeadHtml = deptHeadFrame?.srcdoc ?? ''

    expect(deptHeadHtml).toContain('Dept. Head')
    expect(deptHeadHtml).not.toContain('>Subject<')

    openSpy.mockRestore()
  })
})
