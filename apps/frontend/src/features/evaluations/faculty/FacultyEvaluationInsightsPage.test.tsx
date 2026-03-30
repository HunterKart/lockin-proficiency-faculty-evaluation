import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import FacultyEvaluationInsightsPage from '@/features/evaluations/faculty/FacultyEvaluationInsightsPage'

async function chooseSelectOption(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  option: string,
): Promise<void> {
  await user.click(screen.getByRole('combobox', { name: label }))
  await user.click(screen.getByRole('option', { name: option }))
}

describe('FacultyEvaluationInsightsPage', () => {
  it('renders the historical list view with the expected faculty copy', () => {
    render(<FacultyEvaluationInsightsPage />)

    expect(
      screen.getByRole('heading', { name: 'Evaluation Result', level: 2 }),
    ).toBeInTheDocument()
    expect(screen.getByText('Evaluation Analytics')).toBeInTheDocument()
    expect(
      screen.getByPlaceholderText('Search Evaluation Insights...'),
    ).toBeInTheDocument()
    expect(screen.getByText('Student Rating')).toBeInTheDocument()
    expect(screen.getByText('Dept. Head Rating')).toBeInTheDocument()
    expect(screen.queryByText(/Course Code/i)).not.toBeInTheDocument()
  })

  it('shows and hides the Subject filter based on Evaluation Source in detail and report views', async () => {
    const user = userEvent.setup()

    render(<FacultyEvaluationInsightsPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View details for 1st Semester 2021 - 2022 Midterm/i,
      }),
    )

    expect(
      screen.getByRole('heading', { name: '1st Semester 2021 - 2022 Report', level: 2 }),
    ).toBeInTheDocument()
    expect(screen.queryByText('DEPARTMENT')).not.toBeInTheDocument()
    expect(screen.queryByText('MY EVALUATION')).not.toBeInTheDocument()
    expect(screen.queryByText('FACULTY')).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Evaluation Source' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()

    await chooseSelectOption(user, 'Evaluation Source', 'Dept. Head')

    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()
    expect(
      screen.getByText(/Student comments are not included when the Evaluation Source is set to Dept. Head/i),
    ).toBeInTheDocument()

    await chooseSelectOption(user, 'Evaluation Source', 'Students')

    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
    expect(
      screen.getByText(/Department Head remarks are not included in the student-only view/i),
    ).toBeInTheDocument()

    await chooseSelectOption(user, 'Evaluation Source', 'Dept. Head')
    await user.click(screen.getByRole('button', { name: /View Detailed Evaluation Results/i }))

    expect(
      screen.getByRole('heading', { name: 'Evaluation Report', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Evaluation Source' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()
    expect(
      screen.getByText(/Open-ended student comments are not included in the Dept. Head source/i),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Course Code/i)).not.toBeInTheDocument()
  })

  it('opens the detailed comments modal, filters comments per question, and closes it', async () => {
    const user = userEvent.setup()

    render(<FacultyEvaluationInsightsPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View details for 1st Semester 2021 - 2022 Midterm/i,
      }),
    )
    await user.click(screen.getByRole('button', { name: /View Detailed Evaluation Results/i }))
    await user.click(screen.getByRole('button', { name: /View Detailed Comments/i }))

    const dialog = screen.getByRole('dialog', { name: 'Detailed Comments' })

    expect(within(dialog).getByText('Evaluation Feedback Overview')).toBeInTheDocument()
    expect(
      within(dialog).getByRole('heading', {
        name: 'What teaching practices worked best for you?',
      }),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByRole('button', { name: 'Export PDF' }),
    ).toBeInTheDocument()

    const improvementHeading = within(dialog).getByRole('heading', {
      name: 'What areas should the teacher improve?',
    })
    const improvementSection = improvementHeading.closest('section')

    expect(improvementSection).not.toBeNull()
    expect(
      within(improvementSection as HTMLElement).getByText(
        /Instructions for major deliverables could be more explicit/i,
      ),
    ).toBeInTheDocument()

    await user.click(
      within(improvementSection as HTMLElement).getByRole('button', { name: 'Positive (1)' }),
    )

    expect(
      within(improvementSection as HTMLElement).getByText(/Consultation hours are helpful/i),
    ).toBeInTheDocument()
    expect(
      within(improvementSection as HTMLElement).queryByText(
        /Instructions for major deliverables could be more explicit/i,
      ),
    ).not.toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Close Detailed View' }))

    expect(screen.queryByRole('dialog', { name: 'Detailed Comments' })).not.toBeInTheDocument()
  })

  it('generates a formal print report with conditional Subject metadata', async () => {
    const user = userEvent.setup()
    const openSpy = vi.spyOn(window, 'open')

    render(<FacultyEvaluationInsightsPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View details for 1st Semester 2021 - 2022 Midterm/i,
      }),
    )
    await user.click(screen.getByRole('button', { name: /View Detailed Evaluation Results/i }))
    await user.click(screen.getByRole('button', { name: /Export Report/i }))

    const combinedFrame = document.querySelector(
      '#faculty-evaluation-insights-print-frame',
    ) as HTMLIFrameElement | null
    const combinedHtml = combinedFrame?.srcdoc ?? ''

    expect(openSpy).not.toHaveBeenCalled()
    expect(combinedFrame).not.toBeNull()
    expect(combinedHtml).toContain('Evaluation Report')
    expect(combinedHtml).toContain('Combined (Student and Dept. Head)')
    expect(combinedHtml).toContain('>Subject<')
    expect(combinedHtml).not.toContain('Course Code')
    expect(combinedHtml).not.toContain('View Detailed Comments')

    await chooseSelectOption(user, 'Evaluation Source', 'Dept. Head')
    await user.click(screen.getByRole('button', { name: /Export Report/i }))

    const deptHeadFrame = document.querySelector(
      '#faculty-evaluation-insights-print-frame',
    ) as HTMLIFrameElement | null
    const deptHeadHtml = deptHeadFrame?.srcdoc ?? ''

    expect(deptHeadHtml).toContain('Dept. Head')
    expect(deptHeadHtml).not.toContain('>Subject<')

    openSpy.mockRestore()
  })
})
