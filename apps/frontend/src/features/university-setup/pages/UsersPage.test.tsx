import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import UsersPage from '@/features/university-setup/pages/UsersPage'

const IMPORT_FLOW_TIMEOUT_MS = 35_000

describe('UsersPage', { timeout: IMPORT_FLOW_TIMEOUT_MS }, () => {
  it('does not expose Admin as an add-user role option', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<UsersPage />)

    await user.click(screen.getByRole('button', { name: /Add user/i }))

    const dialog = await screen.findByRole('dialog', { name: /Add New User/i })
    await user.click(within(dialog).getByRole('combobox', { name: /User Role/i }))

    const listbox = await screen.findByRole('listbox')
    expect(within(listbox).queryByRole('option', { name: /^Admin$/i })).not.toBeInTheDocument()
    expect(within(listbox).getByRole('option', { name: /^Student$/i })).toBeInTheDocument()
    expect(within(listbox).getByRole('option', { name: /^Faculty$/i })).toBeInTheDocument()
    expect(within(listbox).getByRole('option', { name: /^Dept Head$/i })).toBeInTheDocument()
  })

  it('widens the import review modal and gives the body its own scrollbar', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<UsersPage />)

    await user.click(screen.getByRole('button', { name: /Import CSV/i }))

    const uploadDialog = screen.getByRole('dialog', { name: /Import Users/i })
    const fileInput = uploadDialog.ownerDocument.getElementById(
      'import-users-file',
    ) as HTMLInputElement
    const file = new File(
      [
        'id,last_name,first_name,role,department,program\nUCLM-ADM-001,BAUTISTA,HELEN,Dept Head,CCS,\n',
      ],
      'users.csv',
      {
        type: 'text/csv',
      },
    )

    await user.upload(fileInput, file)
    await user.click(within(uploadDialog).getByRole('button', { name: /Upload & Preview/i }))

    const reviewDialog = await screen.findByRole('dialog', { name: /Import Users/i })
    expect(reviewDialog).toHaveClass('sm:max-w-6xl')
    expect(reviewDialog).toHaveClass('max-h-[calc(100vh-2rem)]')

    expect(screen.getByTestId('users-import-review-body')).toHaveClass('overflow-y-auto')
  })
})
