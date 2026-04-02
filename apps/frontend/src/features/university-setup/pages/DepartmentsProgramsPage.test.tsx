import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import DepartmentsProgramsPage from '@/features/university-setup/pages/DepartmentsProgramsPage'
import { selectOptionByLabel } from '@/test/utils'

describe('DepartmentsProgramsPage', () => {
  it(
    'renders the hierarchy table with a major department column and expandable programs',
    async () => {
      const user = userEvent.setup()

      render(<DepartmentsProgramsPage />)

      expect(screen.getByRole('columnheader', { name: 'Major Department' })).toBeInTheDocument()
      expect(screen.getByText('College of Computer Science')).toBeInTheDocument()
      expect(screen.getAllByText('College').length).toBeGreaterThan(0)

      await user.click(
        screen.getByRole('button', { name: /Expand College of Computer Science/i }),
      )

      const firstProgramRow = screen.getByText('BS Information Technology').closest('tr')

      expect(firstProgramRow).not.toBeNull()
      expect(screen.getByText('BS Information Technology')).toBeInTheDocument()
      expect(within(firstProgramRow as HTMLElement).getByText('BSIT')).toBeInTheDocument()
      expect(screen.getByText('BSCS')).toBeInTheDocument()
      expect(screen.queryByRole('columnheader', { name: 'Program Name' })).not.toBeInTheDocument()
    },
    20000,
  )

  it('filters the table by major department', async () => {
    const user = userEvent.setup()

    render(<DepartmentsProgramsPage />)

    await selectOptionByLabel(user, /Filter by major department/i, /^Basic Education$/i)

    expect(screen.getByText('Basic Education Department')).toBeInTheDocument()
    expect(screen.queryByText('College of Computer Science')).not.toBeInTheDocument()
    expect(screen.queryByText('Senior High School Department')).not.toBeInTheDocument()
  })

  it(
    'manages major departments from the dedicated modal and keeps add flow limited to three setup choices',
    async () => {
      const user = userEvent.setup()

      render(<DepartmentsProgramsPage />)

      await user.click(screen.getByRole('button', { name: /Manage Major Departments/i }))

      const majorDialog = screen.getByRole('dialog', { name: /Manage Major Departments/i })

      expect(
        within(majorDialog).getByText(/Manage top-level academic categories used to group departments\./i),
      ).toBeInTheDocument()

      await user.click(within(majorDialog).getByRole('button', { name: /^Add Major Department$/i }))
      const majorFormDialog = screen.getByRole('dialog', { name: /Add Major Department/i })

      fireEvent.change(within(majorFormDialog).getByLabelText(/Major Department Name/i), {
        target: { value: 'Graduate School' },
      })
      fireEvent.change(within(majorFormDialog).getByLabelText(/^Code \*/i), {
        target: { value: 'GS' },
      })
      await user.click(within(majorFormDialog).getByRole('button', { name: /^Save$/i }))

      expect(within(majorDialog).getByText('Graduate School')).toBeInTheDocument()
      expect(within(majorDialog).getByText('0')).toBeInTheDocument()

      const closeButton = within(majorDialog)
        .getAllByRole('button', { name: /^Close$/i })
        .find((button) => button.textContent?.trim() === 'Close')
      expect(closeButton).toBeDefined()
      await user.click(closeButton as HTMLButtonElement)

      await user.click(screen.getByRole('button', { name: /Add Department/i }))

      const dialog = screen.getByRole('dialog', { name: /Add Academic Structure/i })

      expect(within(dialog).queryByText(/^Select Setup Type$/i)).not.toBeInTheDocument()
      expect(
        within(dialog).queryByRole('button', { name: /^Major Departments$/i }),
      ).not.toBeInTheDocument()
      expect(within(dialog).getByRole('button', { name: /^Departments$/i })).toBeInTheDocument()
      expect(within(dialog).getByRole('button', { name: /^Programs$/i })).toBeInTheDocument()
      expect(
        within(dialog).getByRole('button', { name: /^Departments & Programs$/i }),
      ).toBeInTheDocument()

      await user.click(within(dialog).getByRole('button', { name: /^Departments$/i }))
      await user.click(within(dialog).getByRole('button', { name: 'Continue' }))
      await selectOptionByLabel(user, /Major Department/i, /^Graduate School$/i, dialog)
    },
    20000,
  )

  it(
    'adds programs through the programs-only setup option',
    async () => {
      const user = userEvent.setup()

      render(<DepartmentsProgramsPage />)

      await user.click(screen.getByRole('button', { name: /Add Department/i }))

      const dialog = screen.getByRole('dialog', { name: /Add Academic Structure/i })

      await user.click(within(dialog).getByRole('button', { name: /^Programs$/i }))
      await user.click(within(dialog).getByRole('button', { name: 'Continue' }))

      await selectOptionByLabel(user, /Major Department/i, /^College$/i, dialog)
      await selectOptionByLabel(user, /^Department \*$/i, /^College of Engineering$/i, dialog)
      await user.click(within(dialog).getByRole('button', { name: /Continue to Programs/i }))

      expect(within(dialog).getByText('College of Engineering')).toBeInTheDocument()
      expect(
        within(dialog).getByText(/Programs will be added under this department\./i),
      ).toBeInTheDocument()
      expect(
        within(dialog).queryByText(/Add one or more programs to the selected department\./i),
      ).not.toBeInTheDocument()

      fireEvent.change(within(dialog).getByLabelText(/Program Name/i), {
        target: { value: 'BS Industrial Engineering' },
      })
      fireEvent.change(within(dialog).getByLabelText(/Program Code/i), {
        target: { value: 'BSIE' },
      })
      await user.click(within(dialog).getByRole('button', { name: /^Add$/i }))
      await user.click(within(dialog).getByRole('button', { name: /^Add Programs$/i }))

      await waitFor(() =>
        expect(
          screen.queryByRole('dialog', { name: /Add Academic Structure/i }),
        ).not.toBeInTheDocument(),
      )

      expect(screen.getByText('BS Industrial Engineering')).toBeInTheDocument()
      expect(screen.getByText('BSIE')).toBeInTheDocument()
    },
    20000,
  )

  it(
    'uses the shared table pagination footer for the programs table in the modal',
    async () => {
      const user = userEvent.setup()

      render(<DepartmentsProgramsPage />)

      await user.click(
        screen.getByRole('button', { name: /Edit department College of Computer Science/i }),
      )

      const dialog = screen.getByRole('dialog', { name: /Edit Department & Program/i })

      expect(within(dialog).queryByText(/^Department Details$/i)).not.toBeInTheDocument()
      expect(
        within(dialog).queryByText(/Update the academic hierarchy details for this record\./i),
      ).not.toBeInTheDocument()
      await user.click(within(dialog).getByRole('button', { name: /Continue to Programs/i }))

      expect(within(dialog).getByText('College of Computer Science')).toBeInTheDocument()
      expect(
        within(dialog).getByText(/Programs under this department can be added, updated, or removed\./i),
      ).toBeInTheDocument()
      expect(
        within(dialog).queryByText(/Add Programs \(Optional\)/i),
      ).not.toBeInTheDocument()
      expect(within(dialog).getByText(/Page 1 of 1 \(2 total\)/i)).toBeInTheDocument()
      expect(within(dialog).getByRole('combobox', { name: /Rows per page/i })).toBeInTheDocument()
      expect(
        within(dialog).getByRole('button', { name: /Go to previous page/i }),
      ).toBeDisabled()
      expect(within(dialog).getByRole('button', { name: /Go to next page/i })).toBeDisabled()
      expect(
        within(dialog).queryByRole('button', { name: /Go to first page/i }),
      ).not.toBeInTheDocument()
    },
    20000,
  )

  it(
    'guides the departments import flow and allows importing valid rows while excluding errors',
    async () => {
      vi.useFakeTimers()

      render(<DepartmentsProgramsPage />)

      fireEvent.click(screen.getByRole('button', { name: /Import/i }))

      const selectDialog = screen.getByRole('dialog', { name: /^Select What to Import$/i })
      const continueButton = within(selectDialog).getByRole('button', { name: /^Continue$/i })

      expect(within(selectDialog).queryByText(/^Select Type$/i)).not.toBeInTheDocument()
      expect(
        within(selectDialog).queryByRole('button', { name: /^Major Departments$/i }),
      ).not.toBeInTheDocument()
      expect(continueButton).toBeDisabled()
      fireEvent.click(within(selectDialog).getByRole('button', { name: /^Departments$/i }))
      expect(continueButton).toBeEnabled()
      fireEvent.click(continueButton)

      const uploadDialog = screen.getByRole('dialog', { name: /^Import Departments$/i })

      expect(
        within(uploadDialog).getByText(
          /maps each department to an existing managed major department/i,
        ),
      ).toBeInTheDocument()
      expect(within(uploadDialog).queryByText(/^Upload File$/i)).not.toBeInTheDocument()
      expect(within(uploadDialog).getByText(/Need a template\?/i)).toBeInTheDocument()
      expect(within(uploadDialog).queryByText(/Selected import type/i)).not.toBeInTheDocument()
      expect(within(uploadDialog).queryByText(/What happens next/i)).not.toBeInTheDocument()

      const fileInput = within(uploadDialog).getByLabelText(/Upload Departments file/i, {
        selector: 'input',
      })
      const file = new File(['type,name,code,target_major_department'], 'departments-import.csv', {
        type: 'text/csv',
      })

      fireEvent.change(fileInput, { target: { files: [file] } })
      fireEvent.click(within(uploadDialog).getByRole('button', { name: /Analyze File/i }))
      await act(async () => {
        await vi.runAllTimersAsync()
      })

      const analyzeDialog = screen.getByRole('dialog', { name: /^Analyze File$/i })

      expect(analyzeDialog).toHaveClass('sm:max-w-6xl')
      expect(analyzeDialog).toHaveClass('lg:max-w-[78rem]')

      expect(within(analyzeDialog).getByRole('columnheader', { name: 'Type' })).toBeInTheDocument()
      expect(
        within(analyzeDialog).getByRole('columnheader', { name: 'Target Major Department' }),
      ).toBeInTheDocument()
      expect(
        within(analyzeDialog).queryByRole('columnheader', { name: 'Target Department' }),
      ).not.toBeInTheDocument()
      expect(
        within(analyzeDialog).getByRole('columnheader', { name: 'Validation Status' }),
      ).toBeInTheDocument()
      expect(
        within(analyzeDialog).getByText(
          /Major department does not exist\. Select an existing managed major department\./i,
        ),
      ).toBeInTheDocument()
      expect(
        within(analyzeDialog).getByText(/Some rows contain errors and will be skipped/i),
      ).toBeInTheDocument()
      expect(
        within(analyzeDialog).getByText(/2 rows will be imported\. 1 row will be skipped due to errors\./i),
      ).toBeInTheDocument()
      expect(
        within(analyzeDialog).getByRole('button', { name: /^Download Error Rows$/i }),
      ).toBeEnabled()
      expect(
        within(analyzeDialog).getByRole('button', { name: /^Import Valid Rows \(2\)$/i }),
      ).toBeEnabled()
      vi.useRealTimers()
    },
    20000,
  )

  it(
    'blocks deletion for major departments that still have linked departments',
    async () => {
      const user = userEvent.setup()

      render(<DepartmentsProgramsPage />)

      await user.click(screen.getByRole('button', { name: /Manage Major Departments/i }))

      const majorDialog = screen.getByRole('dialog', { name: /Manage Major Departments/i })
      await user.click(
        within(majorDialog).getByRole('button', { name: /Delete major department College/i }),
      )

      const deleteDialog = screen.getByRole('dialog', { name: /Delete major department\?/i })
      expect(
        within(deleteDialog).getByText(/Reassign linked departments before deleting this major department\./i),
      ).toBeInTheDocument()
      expect(within(deleteDialog).getByRole('button', { name: /^Delete$/i })).toBeDisabled()
    },
    20000,
  )
})
