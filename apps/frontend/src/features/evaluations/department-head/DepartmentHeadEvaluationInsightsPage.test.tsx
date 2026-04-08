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

import DepartmentHeadEvaluationInsightsPage from '@/features/evaluations/department-head/DepartmentHeadEvaluationInsightsPage'
import { redirectToReportCenter } from '@/features/evaluations/shared/report-center-prefill'

async function chooseSelectOption(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  option: string,
): Promise<void> {
  await user.click(screen.getByRole('combobox', { name: label }))
  await user.click(screen.getByRole('option', { name: option }))
}

describe('DepartmentHeadEvaluationInsightsPage', { timeout: 30_000 }, () => {
  beforeEach(() => {
    vi.mocked(redirectToReportCenter).mockClear()
  })

  it('renders the period list view with department rating copy', { timeout: 60_000 }, () => {
    render(<DepartmentHeadEvaluationInsightsPage />)

    expect(screen.getByRole('heading', { name: 'Evaluation Result', level: 2 })).toBeInTheDocument()
    expect(screen.getByText('Evaluation Analytics')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Search Evaluation Insights...')).toBeInTheDocument()
    expect(screen.getByText('Overall Department Rating')).toBeInTheDocument()
    expect(screen.queryByText('Student Rating')).not.toBeInTheDocument()
  })

  it('defaults to Department scope on the summary view and shows Subject only for Self', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<DepartmentHeadEvaluationInsightsPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View details for 1st Semester 2021 - 2022 Midterm/i,
      }),
    )

    expect(screen.getByRole('radio', { name: 'Department' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Department vs. University Average', level: 3 }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Self' }))

    expect(screen.getByRole('radio', { name: 'Self' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Your Score vs. Department Average', level: 3 }),
    ).toBeInTheDocument()
  })

  it('hides Evaluation Source for Self and restores it for Department scope', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<DepartmentHeadEvaluationInsightsPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View details for 1st Semester 2021 - 2022 Midterm/i,
      }),
    )
    await user.click(screen.getByRole('radio', { name: 'Self' }))
    await user.click(screen.getByRole('button', { name: /View Detailed Evaluation Results/i }))

    expect(screen.getByRole('heading', { name: 'Evaluation Report', level: 3 })).toBeInTheDocument()
    expect(screen.queryByText('Evaluation Details')).not.toBeInTheDocument()
    expect(screen.getByText('Faculty Name')).toBeInTheDocument()
    expect(screen.queryByText('Evaluation Source')).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Evaluation Source' })).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
    expect(
      screen.queryByText(/Open-ended student comments are not included in the Dept. Head source/i),
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Department' }))

    expect(screen.getByRole('combobox', { name: 'Evaluation Source' })).toBeInTheDocument()
    expect(screen.getByText('Department Name')).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()

    await chooseSelectOption(user, 'Evaluation Source', 'Dept. Head')

    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()
    expect(
      screen.getByText(/Open-ended student comments are not included in the Dept. Head source/i),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Self' }))

    expect(screen.queryByRole('combobox', { name: 'Evaluation Source' })).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Subject' })).toBeInTheDocument()
    expect(
      screen.queryByText(/Open-ended student comments are not included in the Dept. Head source/i),
    ).not.toBeInTheDocument()
  })

  it('redirects to report center with scope-aware prefilled values', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<DepartmentHeadEvaluationInsightsPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View details for 1st Semester 2021 - 2022 Midterm/i,
      }),
    )
    await user.click(screen.getByRole('radio', { name: 'Self' }))
    await user.click(screen.getByRole('button', { name: /View Detailed Evaluation Results/i }))
    await screen.findByRole('heading', { name: 'Evaluation Report', level: 3 })
    await user.click(screen.getByRole('button', { name: /Export Report/i }))

    expect(redirectToReportCenter).toHaveBeenCalledWith({
      reportType: 'summary',
      scope: 'self',
      academicYear: '2021-2022',
      semester: 'first-semester',
      period: 'midterm',
      evaluationSource: 'students',
      subject: '',
      facultyName: 'Eduardo Perez',
      origin: 'evaluation_result',
    })

    await user.click(screen.getByRole('radio', { name: 'Department' }))
    await screen.findByRole('combobox', { name: 'Evaluation Source' })
    await user.click(screen.getByRole('button', { name: /Export Report/i }))

    expect(redirectToReportCenter).toHaveBeenLastCalledWith({
      reportType: 'summary',
      scope: 'department',
      academicYear: '2021-2022',
      semester: 'first-semester',
      period: 'midterm',
      evaluationSource: 'combined',
      subject: '',
      departmentName: 'College of Computer Studies',
      origin: 'evaluation_result',
    })
  }, 60_000)

  it('opens the detailed comments modal and filters comments by tone', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<DepartmentHeadEvaluationInsightsPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View details for 1st Semester 2021 - 2022 Midterm/i,
      }),
    )
    await user.click(screen.getByRole('radio', { name: 'Self' }))
    await user.click(screen.getByRole('button', { name: /View Detailed Evaluation Results/i }))
    await screen.findByRole('heading', { name: 'Evaluation Report', level: 3 })
    await user.click(screen.getByRole('button', { name: /View Detailed Comments/i }))

    const dialog = screen.getByRole('dialog', { name: 'Detailed Comments' })
    const improvementHeading = within(dialog).getByRole('heading', {
      name: 'What areas should the teacher improve?',
    })
    const improvementSection = improvementHeading.closest('section')

    expect(improvementSection).not.toBeNull()
    expect(
      within(improvementSection as HTMLElement).getByText(
        /Follow-up after decisions could be more explicit/i,
      ),
    ).toBeInTheDocument()

    await user.click(
      within(improvementSection as HTMLElement).getByRole('button', { name: 'Positive (1)' }),
    )

    expect(
      within(improvementSection as HTMLElement).getByText(
        /Availability for consultation is already valued/i,
      ),
    ).toBeInTheDocument()
    expect(
      within(improvementSection as HTMLElement).queryByText(
        /Follow-up after decisions could be more explicit/i,
      ),
    ).not.toBeInTheDocument()
  }, 30_000)
})
