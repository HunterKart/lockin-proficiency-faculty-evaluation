import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/features/evaluations/admin/download-utils', () => ({
  triggerBlobDownload: vi.fn(),
}))

import { triggerBlobDownload } from '@/features/evaluations/admin/download-utils'
import UniversityAdminReportCenterPage from '@/features/evaluations/university-admin/UniversityAdminReportCenterPage'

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
  })

  it('renders only the report type step before any selection is made', () => {
    render(<UniversityAdminReportCenterPage />)

    expect(screen.getByRole('heading', { name: 'Report Center', level: 2 })).toBeInTheDocument()
    expect(screen.queryByText('STEP 1')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Summary Report/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Data Export/i })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Academic Year/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Review' })).not.toBeInTheDocument()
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
  })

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

    expect(screen.getByText('Review and Generate')).toBeInTheDocument()
    expect(screen.getByText('Output Format')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Generate Export' })).toBeInTheDocument()
  })

  it('downloads a summary report after the review step is confirmed', async () => {
    const user = userEvent.setup()

    render(<UniversityAdminReportCenterPage />)

    await user.click(screen.getByRole('button', { name: /Summary Report/i }))
    await user.click(screen.getByRole('radio', { name: 'University' }))
    await chooseSelectOption(user, /Academic Year/i, '2025 - 2026')
    await user.click(screen.getByRole('radio', { name: 'Combined' }))
    await user.click(screen.getByRole('button', { name: 'Review' }))
    await user.click(screen.getByRole('button', { name: 'Generate Report' }))

    expect(triggerBlobDownload).toHaveBeenCalledTimes(1)
    expect(vi.mocked(triggerBlobDownload).mock.calls[0]?.[0]).toBeInstanceOf(Blob)
    expect(vi.mocked(triggerBlobDownload).mock.calls[0]?.[0]?.type).toBe('application/pdf')
    expect(vi.mocked(triggerBlobDownload).mock.calls[0]?.[1]).toBe(
      'summary-report-university-2025-2026.pdf',
    )
  })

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

    await user.click(screen.getByRole('radio', { name: 'Department Head' }))
    expect(screen.queryByRole('combobox', { name: /Subject/i })).not.toBeInTheDocument()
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
    expect(screen.queryByRole('radio', { name: 'Department Head' })).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /Subject/i })).toBeInTheDocument()
    expect(reviewButton).not.toBeDisabled()

    await user.click(reviewButton)
    expect(screen.getByText('Evaluation Source')).toBeInTheDocument()
    expect(screen.getByText('Students')).toBeInTheDocument()
  })
})
