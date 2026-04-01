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

import UniversityAdminEvaluationInsightsPage from '@/features/evaluations/university-admin/UniversityAdminEvaluationInsightsPage'
import { redirectToReportCenter } from '@/features/evaluations/shared/report-center-prefill'

function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function chooseSelectOption(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  option: string,
): Promise<void> {
  await user.click(screen.getByRole('combobox', { name: new RegExp(escapeForRegExp(label), 'i') }))

  const optionMatcher = new RegExp(escapeForRegExp(option), 'i')
  const visibleOption = screen.queryByRole('option', { name: optionMatcher })
  if (visibleOption) {
    await user.click(visibleOption)
    return
  }

  const departmentSearchInput = screen.queryByPlaceholderText('Search department or head...')
  if (departmentSearchInput) {
    await user.clear(departmentSearchInput)
    await user.type(departmentSearchInput, option)
  }

  await user.click(screen.getByRole('option', { name: optionMatcher }))
}

describe('UniversityAdminEvaluationInsightsPage', () => {
  beforeEach(() => {
    vi.mocked(redirectToReportCenter).mockClear()
  })

  it('renders the historical list with university-level copy', () => {
    render(<UniversityAdminEvaluationInsightsPage />)

    expect(screen.getByRole('heading', { name: 'Evaluation Result', level: 2 })).toBeInTheDocument()
    expect(screen.getByText('Evaluation Analytics')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Search Evaluation Insights...')).toBeInTheDocument()
    expect(screen.getByText('Overall University Rating')).toBeInTheDocument()
    expect(screen.queryByText('Subject')).not.toBeInTheDocument()
  })

  it('defaults to University scope on summary and only shows the department picker in Department scope', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<UniversityAdminEvaluationInsightsPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View details for 1st Semester 2021 - 2022 Final/i,
      }),
    )

    expect(screen.getByRole('radio', { name: 'University' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(
      screen.getByRole('heading', { name: 'University Overall Average', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByText('CBA')).toBeInTheDocument()
    expect(screen.getByText('UNI AVG')).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Select Department/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Evaluation Source' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Department' }))

    expect(screen.getByRole('radio', { name: 'Department' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(
      screen.getByRole('heading', { name: 'Select a department to view results', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /Select Department/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /View Detailed Evaluation Results/i })).toBeDisabled()
    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: /Select Department/i }))
    expect(
      screen.getByRole('option', {
        name: /College of Computer Studies — Dr\. Janette Tanquis/i,
      }),
    ).toBeInTheDocument()
    await user.type(screen.getByPlaceholderText('Search department or head...'), 'Tanquis')
    await user.click(
      screen.getByRole('option', {
        name: /College of Computer Studies — Dr\. Janette Tanquis/i,
      }),
    )

    expect(screen.getByRole('combobox', { name: /Select Department/i })).toHaveTextContent(
      'College of Computer Studies',
    )

    expect(
      screen.getByRole('heading', { name: 'Department vs. University Average', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Student Feedback', level: 3 })).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Department Remarks', level: 3 }),
    ).toBeInTheDocument()
    expect(screen.getByText('Dr. Janette Tanquis')).toBeInTheDocument()
    expect(screen.getByText('Dean of College of Computer Studies')).toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: 'University Overall Average', level: 3 }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: 'Overall Feedback', level: 3 }),
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'University' }))
    await user.click(screen.getByRole('radio', { name: 'Department' }))

    expect(screen.getByRole('combobox', { name: /Select Department/i })).toHaveTextContent(
      'College of Computer Studies',
    )
    expect(
      screen.getByRole('heading', { name: 'Department vs. University Average', level: 3 }),
    ).toBeInTheDocument()
  })

  it('keeps Evaluation Source available in the detailed report, removes the department picker, and never shows Subject', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<UniversityAdminEvaluationInsightsPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View details for 1st Semester 2021 - 2022 Final/i,
      }),
    )
    await user.click(screen.getByRole('radio', { name: 'Department' }))
    await chooseSelectOption(user, 'Select Department', 'Engineering')
    await user.click(screen.getByRole('button', { name: /View Detailed Evaluation Results/i }))

    expect(screen.getByRole('heading', { name: 'Evaluation Report', level: 3 })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Department' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByRole('combobox', { name: 'Evaluation Source' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Select Department/i })).not.toBeInTheDocument()
    expect(screen.getByText('Department Name')).toBeInTheDocument()
    expect(screen.getByText('Engineering')).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()

    await chooseSelectOption(user, 'Evaluation Source', 'Dept. Head')

    expect(screen.getByRole('combobox', { name: 'Evaluation Source' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Select Department/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()
    expect(
      screen.getByText(/Open-ended student comments are not included in the Dept. Head source/i),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'University' }))

    expect(screen.getByText('Report Scope')).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Select Department/i })).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Evaluation Source' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Subject' })).not.toBeInTheDocument()
  })

  it('opens the shared detailed comments modal and filters a question by sentiment', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminEvaluationInsightsPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View details for 1st Semester 2021 - 2022 Final/i,
      }),
    )
    await user.click(screen.getByRole('button', { name: /View Detailed Evaluation Results/i }))
    await user.click(screen.getByRole('button', { name: /View Detailed Comments/i }))

    const dialog = screen.getByRole('dialog', { name: 'Detailed Comments' })
    const improvementHeading = within(dialog).getByRole('heading', {
      name: 'What areas should the teacher improve?',
    })
    const improvementSection = improvementHeading.closest('section')

    expect(improvementSection).not.toBeNull()
    expect(
      within(improvementSection as HTMLElement).getByText(
        /Respondents asked university to shorten turnaround time for feedback/i,
      ),
    ).toBeInTheDocument()

    await user.click(
      within(improvementSection as HTMLElement).getByRole('button', { name: 'Neutral (1)' }),
    )

    expect(
      within(improvementSection as HTMLElement).getByText(
        /Comments also noted that workload distribution in university is generally manageable/i,
      ),
    ).toBeInTheDocument()
    expect(
      within(improvementSection as HTMLElement).queryByText(
        /Respondents asked university to shorten turnaround time for feedback/i,
      ),
    ).not.toBeInTheDocument()
  })

  it('redirects to report center with prefilled values for university and department scopes', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminEvaluationInsightsPage />)

    await user.click(
      screen.getByRole('button', {
        name: /View details for 1st Semester 2021 - 2022 Final/i,
      }),
    )
    await user.click(screen.getByRole('radio', { name: 'Department' }))
    await chooseSelectOption(user, 'Select Department', 'College of Business and Accountancy')
    await user.click(screen.getByRole('button', { name: /View Detailed Evaluation Results/i }))
    expect(screen.queryByRole('combobox', { name: /Select Department/i })).not.toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'University' }))
    await user.click(screen.getByRole('button', { name: /Export Report/i }))

    expect(redirectToReportCenter).toHaveBeenCalledWith({
      reportType: 'summary',
      scope: 'university',
      academicYear: '2021-2022',
      semester: 'first-semester',
      period: 'final',
      evaluationSource: 'combined',
      departmentId: undefined,
      departmentName: undefined,
      origin: 'evaluation_result',
    })

    await user.click(screen.getByRole('radio', { name: 'Department' }))
    expect(screen.queryByRole('combobox', { name: /Select Department/i })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Export Report/i }))

    expect(redirectToReportCenter).toHaveBeenLastCalledWith({
      reportType: 'summary',
      scope: 'department',
      academicYear: '2021-2022',
      semester: 'first-semester',
      period: 'final',
      evaluationSource: 'combined',
      departmentId: 'CBA',
      departmentName: 'College of Business and Accountancy',
      origin: 'evaluation_result',
    })
  })
})
