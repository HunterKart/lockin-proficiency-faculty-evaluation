import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import FacultyDirectoryPage from '@/features/evaluations/shared/FacultyDirectoryPage'

async function chooseDepartment(
  user: ReturnType<typeof userEvent.setup>,
  optionName: string,
): Promise<void> {
  await user.click(screen.getByRole('combobox', { name: /Filter by Department/i }))
  await user.type(screen.getByPlaceholderText('Search department or head...'), optionName)
  await user.click(screen.getByRole('option', { name: new RegExp(optionName, 'i') }))
}

describe('FacultyDirectoryPage', () => {
  it('renders the university admin faculty directory with search and department filtering', async () => {
    const user = userEvent.setup()

    render(<FacultyDirectoryPage />)

    expect(screen.getByText('Evaluation Analytics')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Faculty Directory', level: 2 })).toBeInTheDocument()
    expect(screen.getByPlaceholderText("Search teacher's name...")).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /Filter by Department/i })).toBeInTheDocument()
    expect(screen.queryByText('Department')).not.toBeInTheDocument()
    expect(screen.getByText('Dr. Alexander Y. Bucol')).toBeInTheDocument()
    expect(screen.getAllByText('AY 2025 - 2026 • 2nd Semester').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Final').length).toBeGreaterThan(0)

    await user.type(screen.getByPlaceholderText("Search teacher's name..."), 'UCLM-FAC-007')

    expect(await screen.findByText('Engr. Paolo Sarmiento')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByText('Dr. Alexander Y. Bucol')).not.toBeInTheDocument()
    })
  })

  it('filters by department using the full department directory options', async () => {
    const user = userEvent.setup()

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
    const user = userEvent.setup()

    render(<FacultyDirectoryPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View evaluation results for Dr\. Alexander Y\. Bucol/i,
      }),
    )

    expect(screen.getByRole('heading', { name: 'Evaluation Report' })).toBeInTheDocument()
    expect(screen.getByText('Dr. Alexander Y. Bucol')).toBeInTheDocument()
    expect(screen.getByText('2nd Semester AY 2025 - 2026 Final')).toBeInTheDocument()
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

  it('exports a formal faculty report with conditional subject metadata', async () => {
    const user = userEvent.setup()
    const openSpy = vi.spyOn(window, 'open')

    render(<FacultyDirectoryPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View evaluation results for Engr\. Paolo Sarmiento/i,
      }),
    )
    await user.click(screen.getByRole('button', { name: /Export Report/i }))

    const combinedFrame = document.querySelector(
      '#university-admin-faculty-directory-print-frame',
    ) as HTMLIFrameElement | null
    const combinedHtml = combinedFrame?.srcdoc ?? ''

    expect(openSpy).not.toHaveBeenCalled()
    expect(combinedFrame).not.toBeNull()
    expect(combinedHtml).toContain('Evaluation Report')
    expect(combinedHtml).toContain('Engr. Paolo Sarmiento')
    expect(combinedHtml).toContain('Engineering')
    expect(combinedHtml).toContain('2nd Semester AY 2025 - 2026 Final')
    expect(combinedHtml).not.toContain('>Term<')
    expect(combinedHtml).toContain('Combined')
    expect(combinedHtml).toContain('>Subject<')
    expect(combinedHtml).not.toContain('View Detailed Comments')

    await user.click(screen.getByRole('combobox', { name: 'Evaluation Source' }))
    await user.click(screen.getByRole('option', { name: 'Dept. Head' }))
    await user.click(screen.getByRole('button', { name: /Export Report/i }))

    const deptHeadFrame = document.querySelector(
      '#university-admin-faculty-directory-print-frame',
    ) as HTMLIFrameElement | null
    const deptHeadHtml = deptHeadFrame?.srcdoc ?? ''

    expect(deptHeadHtml).toContain('Dept. Head')
    expect(deptHeadHtml).not.toContain('>Subject<')

    openSpy.mockRestore()
  })
})
