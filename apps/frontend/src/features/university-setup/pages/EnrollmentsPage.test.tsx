import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const navigateMock = vi.fn()
const routerStateMock = {
  location: {
    pathname: '/university-admin/dashboard',
    search: {
      view: 'university_setup_enrollments',
    } as Record<string, unknown>,
  },
}

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateMock,
  useRouterState: ({
    select,
  }: {
    select?: (state: typeof routerStateMock) => unknown
  } = {}) => (select ? select(routerStateMock) : routerStateMock),
}))

import EnrollmentsPage from '@/features/university-setup/pages/EnrollmentsPage'

const IMPORT_FLOW_TIMEOUT_MS = 35_000

describe('EnrollmentsPage', { timeout: 35_000 }, () => {
  beforeEach(() => {
    navigateMock.mockReset()
    routerStateMock.location.pathname = '/university-admin/dashboard'
    routerStateMock.location.search = {
      view: 'university_setup_enrollments',
    }
  })

  it('keeps the page import-only with batch-level table columns', () => {
    render(<EnrollmentsPage />)

    const namedHeaders = screen
      .getAllByRole('columnheader')
      .map((header) => header.textContent?.trim() ?? '')
      .filter(Boolean)

    expect(namedHeaders).toEqual(['Academic Year', 'Semester', 'Date Uploaded', 'Actions'])
    expect(screen.getByRole('button', { name: /Import Enrollments/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add Enrollment/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Edit enrollment/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: /Student/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/rows detected/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/enrollments_sy_2025_summer\.csv/i)).not.toBeInTheDocument()
    expect(screen.getByText(/^Jun 03, 2025$/i)).toBeInTheDocument()
    expect(screen.queryByText(/9:18 AM/i)).not.toBeInTheDocument()
  })

  it(
    'uses academic year and semester selects in the import flow and adds a new batch',
    { timeout: IMPORT_FLOW_TIMEOUT_MS },
    async () => {
      const user = userEvent.setup({ pointerEventsCheck: 'never' })

      render(<EnrollmentsPage />)

      await user.click(screen.getByRole('button', { name: /Import Enrollments/i }))

      const selectDialog = screen.getByRole('dialog', { name: /Import Enrollments/i })
      expect(within(selectDialog).getByText(/^Fill Up$/i)).toBeInTheDocument()
      expect(within(selectDialog).queryByText(/^Enrollment File$/i)).not.toBeInTheDocument()

      const academicYearField = within(selectDialog).getByRole('combobox', {
        name: /Academic Year/i,
      })
      const semesterField = within(selectDialog).getByRole('combobox', { name: /Semester/i })

      await user.click(academicYearField)
      let listbox = await screen.findByRole('listbox')
      await user.click(within(listbox).getByRole('option', { name: /^2026-2027$/i }))

      await user.click(semesterField)
      listbox = await screen.findByRole('listbox')
      await user.click(within(listbox).getByRole('option', { name: /^2nd Semester$/i }))

      await user.click(within(selectDialog).getByRole('button', { name: /^Continue$/i }))

      const uploadDialog = screen.getByRole('dialog', { name: /Import Enrollments/i })
      expect(within(uploadDialog).getByText(/^Upload File$/i)).toBeInTheDocument()
      expect(within(uploadDialog).getByRole('button', { name: /^Back$/i })).toBeInTheDocument()
      expect(within(uploadDialog).getByText(/^Enrollment File$/i)).toBeInTheDocument()
      expect(within(uploadDialog).getByText(/Need a template\?/i)).toBeInTheDocument()

      const fileInput = uploadDialog.ownerDocument.getElementById(
        'enrollments-import-file',
      ) as HTMLInputElement
      const file = new File(
        ['student_id,subject_code\n2025101,CC-DASTRUC21\n'],
        'enrollments_ready.xlsx',
        {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
      )

      await user.upload(fileInput, file)
      expect(
        within(uploadDialog).queryByRole('button', { name: /Replace File/i }),
      ).not.toBeInTheDocument()
      expect(
        within(uploadDialog).queryByRole('button', { name: /^Remove$/i }),
      ).not.toBeInTheDocument()
      expect(within(uploadDialog).getByRole('button', { name: /Remove file/i })).toBeInTheDocument()
      await user.click(within(uploadDialog).getByRole('button', { name: /^Analyze File$/i }))

      const analyzeDialog = screen.getByRole('dialog', { name: /Import Enrollments/i })
      expect(within(analyzeDialog).getByText(/^Analyze File$/i)).toBeInTheDocument()
      expect(analyzeDialog).toHaveClass('sm:max-w-3xl')
      expect(analyzeDialog).toHaveClass('max-h-[calc(100vh-2rem)]')
      expect(screen.getByTestId('enrollments-import-modal-body')).toHaveClass('overflow-y-auto')
      expect(
        within(analyzeDialog).getByText(/Enrollment file is ready to import\./i),
      ).toBeInTheDocument()

      await user.click(within(analyzeDialog).getByRole('button', { name: /^Import Enrollments$/i }))

      expect(screen.queryByRole('dialog', { name: /Import Enrollments/i })).not.toBeInTheDocument()
      const academicYear = screen.getByText(/^2026-2027$/i)
      const row = academicYear.closest('tr')

      expect(row).not.toBeNull()
      expect(within(row as HTMLTableRowElement).getByText(/^2026-2027$/i)).toBeInTheDocument()
      expect(within(row as HTMLTableRowElement).getByText(/^2nd Semester$/i)).toBeInTheDocument()
      expect(
        within(row as HTMLTableRowElement).queryByText(/enrollments_ready\.xlsx/i),
      ).not.toBeInTheDocument()
      expect(
        within(row as HTMLTableRowElement).queryByText(/rows detected/i),
      ).not.toBeInTheDocument()
    },
  )

  it(
    'archives a batch through the confirmation dialog',
    { timeout: IMPORT_FLOW_TIMEOUT_MS },
    async () => {
      const user = userEvent.setup({ pointerEventsCheck: 'never' })

      render(<EnrollmentsPage />)

      expect(
        screen.getByRole('button', { name: /Archive record for 2025-2026 1st Semester/i }),
      ).toBeInTheDocument()

      await user.click(
        screen.getByRole('button', { name: /Archive record for 2025-2026 1st Semester/i }),
      )

      const dialog = screen.getByRole('dialog', { name: /Archive Enrollment Record\?/i })
      expect(
        within(dialog).getByText(/This enrollment dataset will be archived and removed/i),
      ).toBeInTheDocument()

      await user.click(within(dialog).getByRole('button', { name: /^Archive$/i }))

      expect(
        screen.queryByRole('button', { name: /Archive record for 2025-2026 1st Semester/i }),
      ).not.toBeInTheDocument()
    },
  )

  it('links academic year helper to manage school years modal in evaluation assignment', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<EnrollmentsPage />)

    await user.click(screen.getByRole('button', { name: /Import Enrollments/i }))
    await user.click(screen.getByRole('button', { name: /Year Not Found\? Click Here/i }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/university-admin/dashboard',
      search: {
        view: 'evaluation_assignment',
        manageSchoolYears: 'open',
      },
    })
  })
})
