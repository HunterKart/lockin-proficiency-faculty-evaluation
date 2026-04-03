import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const navigateMock = vi.fn()
const routerStateMock = {
  location: {
    pathname: '/university-admin/dashboard',
    search: {
      view: 'university_setup_historical_data',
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

import HistoricalDataPage from '@/features/university-setup/pages/HistoricalDataPage'

const IMPORT_FLOW_TIMEOUT_MS = 50_000

describe('HistoricalDataPage', () => {
  beforeEach(() => {
    navigateMock.mockReset()
    routerStateMock.location.pathname = '/university-admin/dashboard'
    routerStateMock.location.search = {
      view: 'university_setup_historical_data',
    }
  })

  it(
    'uses academic year and semester dropdowns in the import dialog',
    { timeout: IMPORT_FLOW_TIMEOUT_MS },
    async () => {
      const user = userEvent.setup({ pointerEventsCheck: 'never' })

      render(<HistoricalDataPage />)

      await user.click(screen.getByRole('button', { name: /Import new data/i }))

      const dialog = screen.getByRole('dialog', { name: /Import Historical Data/i })
      expect(within(dialog).getByText(/^Fill Up$/i)).toBeInTheDocument()
      const academicYearField = within(dialog).getByRole('combobox', { name: /Academic Year/i })
      const semesterField = within(dialog).getByRole('combobox', { name: /Semester/i })

      expect(within(dialog).queryByLabelText(/^Start year$/i)).not.toBeInTheDocument()
      expect(within(dialog).queryByLabelText(/^End year$/i)).not.toBeInTheDocument()
      expect(within(dialog).queryByRole('button', { name: /^1st SEM$/i })).not.toBeInTheDocument()

      await user.click(academicYearField)
      let listbox = await screen.findByRole('listbox')
      expect(within(listbox).getByRole('option', { name: /^2026-2027$/i })).toBeInTheDocument()
      expect(within(listbox).getByRole('option', { name: /^2022-2023$/i })).toBeInTheDocument()
      await user.click(within(listbox).getByRole('option', { name: /^2026-2027$/i }))

      await user.click(semesterField)
      listbox = await screen.findByRole('listbox')
      expect(within(listbox).getByRole('option', { name: /^1st Semester$/i })).toBeInTheDocument()
      expect(within(listbox).getByRole('option', { name: /^2nd Semester$/i })).toBeInTheDocument()
      expect(within(listbox).getByRole('option', { name: /^Summer$/i })).toBeInTheDocument()
    },
  )

  it(
    'provides back buttons on the upload and analyze steps',
    { timeout: IMPORT_FLOW_TIMEOUT_MS },
    async () => {
      const user = userEvent.setup({ pointerEventsCheck: 'never' })

      render(<HistoricalDataPage />)

      await user.click(screen.getByRole('button', { name: /Import new data/i }))

      const metaDialog = screen.getByRole('dialog', { name: /Import Historical Data/i })

      await user.click(within(metaDialog).getByRole('radio', { name: /^Basic Ed$/i }))
      await user.click(within(metaDialog).getByRole('combobox', { name: /Academic Year/i }))
      let listbox = await screen.findByRole('listbox')
      await user.click(within(listbox).getByRole('option', { name: /^2021-2022$/i }))
      await user.click(within(metaDialog).getByRole('combobox', { name: /Semester/i }))

      listbox = await screen.findByRole('listbox')
      await user.click(within(listbox).getByRole('option', { name: /^1st Semester$/i }))
      await user.click(within(metaDialog).getByRole('button', { name: /^Continue$/i }))

      const uploadDialog = screen.getByRole('dialog', { name: /Import Historical Data/i })
      expect(within(uploadDialog).getByText(/^Upload File$/i)).toBeInTheDocument()
      expect(within(uploadDialog).getByRole('button', { name: /^Back$/i })).toBeInTheDocument()

      await user.click(within(uploadDialog).getByRole('button', { name: /^Back$/i }))

      const metaDialogAgain = screen.getByRole('dialog', { name: /Import Historical Data/i })
      expect(metaDialogAgain).toBeInTheDocument()
      expect(within(metaDialogAgain).getByText(/^Fill Up$/i)).toBeInTheDocument()
      await user.click(within(metaDialogAgain).getByRole('button', { name: /^Continue$/i }))

      const uploadDialogAgain = screen.getByRole('dialog', { name: /Import Historical Data/i })
      const fileInput = uploadDialog.ownerDocument.getElementById(
        'historical-import-file',
      ) as HTMLInputElement
      const file = new File(
        ['academic_year,semester,type\n2021-2022,1st Semester,Basic Ed\n'],
        'historical_data_template.csv',
        {
          type: 'text/csv',
        },
      )

      await user.upload(fileInput, file)
      await user.click(within(uploadDialogAgain).getByRole('button', { name: /^Analyze File$/i }))

      const analyzeDialog = screen.getByRole('dialog', { name: /Import Historical Data/i })
      expect(within(analyzeDialog).getByText(/^Analyze File$/i)).toBeInTheDocument()
      expect(analyzeDialog).toHaveClass('sm:max-w-3xl')
      expect(analyzeDialog).toHaveClass('max-h-[calc(100vh-2rem)]')
      expect(screen.getByTestId('historical-import-modal-body')).toHaveClass('overflow-y-auto')
      expect(within(analyzeDialog).getByText(/Validation summary/i)).toBeInTheDocument()
      expect(within(analyzeDialog).getByText(/Import details/i)).toBeInTheDocument()
      expect(within(analyzeDialog).getByRole('button', { name: /^Back$/i })).toBeInTheDocument()

      await user.click(within(analyzeDialog).getByRole('button', { name: /^Back$/i }))

      expect(screen.getByRole('dialog', { name: /Import Historical Data/i })).toBeInTheDocument()
      expect(screen.getByText(/^Upload File$/i)).toBeInTheDocument()
    },
  )

  it('links academic year helper to manage school years modal in evaluation assignment', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<HistoricalDataPage />)

    await user.click(screen.getByRole('button', { name: /Import new data/i }))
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
