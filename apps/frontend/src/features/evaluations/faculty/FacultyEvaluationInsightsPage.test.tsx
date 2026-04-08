import { render, screen, within } from '@testing-library/react'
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

import FacultyEvaluationInsightsPage from '@/features/evaluations/faculty/FacultyEvaluationInsightsPage'
import { redirectToReportCenter } from '@/features/evaluations/shared/report-center-prefill'

async function chooseSelectOption(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  option: string,
): Promise<void> {
  await user.click(screen.getByRole('combobox', { name: label }))
  await user.click(screen.getByRole('option', { name: option }))
}

describe('FacultyEvaluationInsightsPage', { timeout: 30_000 }, () => {
  beforeEach(() => {
    vi.mocked(redirectToReportCenter).mockClear()
  })

  it('renders the historical list view with the expected faculty copy', () => {
    render(<FacultyEvaluationInsightsPage />)

    expect(screen.getByRole('heading', { name: 'Evaluation Result', level: 2 })).toBeInTheDocument()
    expect(screen.getByText('Evaluation Analytics')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Search Evaluation Insights...')).toBeInTheDocument()
    expect(screen.getByText('Student Rating')).toBeInTheDocument()
    expect(screen.getByText('Dept. Head Rating')).toBeInTheDocument()
    expect(screen.queryByText(/Course Code/i)).not.toBeInTheDocument()
  }, 30_000)

  it('shows and hides the Subject filter based on Evaluation Source in detail and report views', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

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
      screen.getByText(
        /Student comments are not included when the Evaluation Source is set to Dept. Head/i,
      ),
    ).toBeInTheDocument()

    await chooseSelectOption(user, 'Evaluation Source', 'Students')

    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
    expect(
      screen.getByText(/Department Head remarks are not included in the student-only view/i),
    ).toBeInTheDocument()

    await chooseSelectOption(user, 'Evaluation Source', 'Dept. Head')
    await user.click(screen.getByRole('button', { name: /View Detailed Evaluation Results/i }))

    expect(screen.getByRole('heading', { name: 'Evaluation Report', level: 3 })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Evaluation Source' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()
    expect(
      screen.getByText(/Open-ended student comments are not included in the Dept. Head source/i),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Course Code/i)).not.toBeInTheDocument()
  })

  it('opens the detailed comments modal, filters comments per question, and closes it', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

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
    expect(within(dialog).queryByRole('button', { name: 'Export PDF' })).not.toBeInTheDocument()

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

  it('redirects to report center with prefilled values and scope-aware source mapping', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<FacultyEvaluationInsightsPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View details for 1st Semester 2021 - 2022 Midterm/i,
      }),
    )
    await user.click(screen.getByRole('button', { name: /View Detailed Evaluation Results/i }))
    await screen.findByRole('heading', { name: 'Evaluation Report', level: 3 })
    await user.click(screen.getByRole('button', { name: /Export Report/i }))

    expect(redirectToReportCenter).toHaveBeenCalledWith({
      reportType: 'summary',
      scope: 'self',
      academicYear: '2021-2022',
      semester: 'first-semester',
      period: 'midterm',
      evaluationSource: 'combined',
      subject: '',
      facultyName: 'Luis Ramirez',
      origin: 'evaluation_result',
    })

    await chooseSelectOption(user, 'Evaluation Source', 'Dept. Head')
    await user.click(screen.getByRole('button', { name: /Export Report/i }))

    expect(redirectToReportCenter).toHaveBeenLastCalledWith({
      reportType: 'summary',
      scope: 'self',
      academicYear: '2021-2022',
      semester: 'first-semester',
      period: 'midterm',
      evaluationSource: 'department_head',
      subject: '',
      facultyName: 'Luis Ramirez',
      origin: 'evaluation_result',
    })
  }, 30_000)
})
