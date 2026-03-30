import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import {
  ACCESS_CODES_URL,
  AccessCodesPage,
  chooseStatusFilter,
  dateMatcher,
  getAccessCodeDetailButtons,
  http,
  HttpResponse,
  openFirstAccessCodeDetails,
  renderWithQueryClient,
  server,
  shiftDateByDays,
  toastError,
  toastSuccess,
} from './access-codes-management.helpers'

describe('AccessCodesPage detail and bulk actions', { timeout: 90000 }, () => {
  it('shows conflict toast when edit request returns 409', async () => {
    const user = userEvent.setup()
    toastError.mockReset()

    server.use(
      http.patch(`${ACCESS_CODES_URL}/:accessCodeId`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_VERSION_CONFLICT',
              message:
                'This access code was updated by another admin. Please refresh and try again.',
            },
            requestId: 'req-test',
          },
          { status: 409 },
        ),
      ),
    )

    renderWithQueryClient(<AccessCodesPage />)

    const [detailButton] = await getAccessCodeDetailButtons()
    await user.click(detailButton)
    await screen.findByText('Access Code Details')
    await user.click(await screen.findByRole('button', { name: 'Edit Limits' }))

    const editUsageInput = await screen.findByLabelText('Edit usage limit')
    await user.clear(editUsageInput)
    await user.type(editUsageInput, '120')
    await user.click(screen.getByRole('button', { name: 'Save Changes' }))

    await waitFor(() => {
      expect(toastError).toHaveBeenCalledWith(
        'This access code changed in another session. Refreshing data now.',
      )
    })
  })

  it('blocks edit submission when usage limit is set to 0', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    const [detailButton] = await getAccessCodeDetailButtons()
    await user.click(detailButton)
    await screen.findByText('Access Code Details')
    await user.click(await screen.findByRole('button', { name: 'Edit Limits' }))

    const editUsageInput = await screen.findByLabelText('Edit usage limit')
    await user.clear(editUsageInput)
    await user.type(editUsageInput, '0')

    expect(
      await screen.findByText(
        'Usage limit must be at least 1. To make a code unusable, revoke it after creation.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled()
  })

  it('opens separate modals for limits and expiry edits', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    const [detailButton] = await getAccessCodeDetailButtons()
    await user.click(detailButton)
    await screen.findByText('Access Code Details')

    expect(screen.getByRole('button', { name: 'Edit Expiry' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Extend Expiry' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Edit Limits' }))
    const limitsDialog = await screen.findByRole('dialog', { name: 'Edit Limits' })
    expect(within(limitsDialog).getByLabelText('Edit usage limit')).toBeInTheDocument()
    expect(within(limitsDialog).queryByLabelText('Edit expiry date')).not.toBeInTheDocument()
    await user.click(within(limitsDialog).getByRole('button', { name: 'Cancel' }))

    await user.click(screen.getByRole('button', { name: 'Edit Expiry' }))
    const expiryDialog = await screen.findByRole('dialog', { name: 'Edit Expiry' })
    expect(within(expiryDialog).getByLabelText('Edit expiry date')).toBeInTheDocument()
    expect(within(expiryDialog).queryByLabelText('Edit usage limit')).not.toBeInTheDocument()
  })

  it('disables selecting today in the expiry date picker', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    const [detailButton] = await getAccessCodeDetailButtons()
    await user.click(detailButton)
    await screen.findByText('Access Code Details')
    await user.click(screen.getByRole('button', { name: 'Edit Expiry' }))

    const expiryDialog = await screen.findByRole('dialog', { name: 'Edit Expiry' })
    const editExpiryTrigger = within(expiryDialog).getByLabelText('Edit expiry date')
    await user.click(editExpiryTrigger)

    const todayOption = await screen.findByRole('button', { name: dateMatcher(new Date()) })
    expect(todayOption).toBeDisabled()
    expect(todayOption).not.toHaveAttribute('data-selected-single', 'true')

    const futureDate = new Date()
    futureDate.setDate(futureDate.getDate() + 2)

    const futureOption = await screen.findByRole('button', { name: dateMatcher(futureDate) })
    await user.click(futureOption)
    expect(editExpiryTrigger).toHaveTextContent(
      futureDate.toLocaleDateString('en-US', {
        month: 'numeric',
        day: 'numeric',
        year: 'numeric',
      }),
    )

    await user.click(editExpiryTrigger)
    const reopenedTodayOption = await screen.findByRole('button', { name: dateMatcher(new Date()) })
    const reopenedFutureOption = await screen.findByRole('button', {
      name: dateMatcher(futureDate),
    })
    expect(reopenedTodayOption).not.toHaveAttribute('data-selected-single', 'true')
    expect(reopenedFutureOption).toHaveAttribute('data-selected-single', 'true')
  })

  it('removes quick-add presets from edit expiry and still allows saving a picker selection', async () => {
    const user = userEvent.setup()
    toastSuccess.mockReset()
    renderWithQueryClient(<AccessCodesPage />)

    await openFirstAccessCodeDetails(user)
    await user.click(screen.getByRole('button', { name: 'Edit Expiry' }))

    const expiryDialog = await screen.findByRole('dialog', { name: 'Edit Expiry' })
    expect(within(expiryDialog).queryByRole('button', { name: '+7 days' })).not.toBeInTheDocument()
    expect(within(expiryDialog).queryByRole('button', { name: '+30 days' })).not.toBeInTheDocument()
    expect(within(expiryDialog).queryByRole('button', { name: '+90 days' })).not.toBeInTheDocument()

    const selectedDate = shiftDateByDays(new Date(), 2)
    const editExpiryTrigger = within(expiryDialog).getByLabelText('Edit expiry date')
    await user.click(editExpiryTrigger)
    await user.click(await screen.findByRole('button', { name: dateMatcher(selectedDate) }))

    expect(editExpiryTrigger).toHaveTextContent(selectedDate.toLocaleDateString('en-US'))

    await user.click(within(expiryDialog).getByRole('button', { name: 'Save Changes' }))
    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith('Access code updated.')
    })
  })

  it('uses month and year dropdowns in both generate and edit expiry pickers', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await user.click(screen.getByRole('button', { name: 'Generate Access Code' }))

    await user.click(await screen.findByLabelText('Generate expiry date'))
    await waitFor(() => {
      const popoverContent = document.querySelector('[data-slot="popover-content"]')
      expect(popoverContent).toBeTruthy()
      expect(within(popoverContent as HTMLElement).getAllByRole('combobox')).toHaveLength(2)
    })
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    const [detailButton] = await getAccessCodeDetailButtons()
    await user.click(detailButton)
    await screen.findByText('Access Code Details')
    await user.click(screen.getByRole('button', { name: 'Edit Expiry' }))

    const expiryDialog = await screen.findByRole('dialog', { name: 'Edit Expiry' })
    await user.click(within(expiryDialog).getByLabelText('Edit expiry date'))
    await waitFor(() => {
      const popoverContent = document.querySelector('[data-slot="popover-content"]')
      expect(popoverContent).toBeTruthy()
      expect(within(popoverContent as HTMLElement).getAllByRole('combobox')).toHaveLength(2)
    })
  })

  it('requires archive confirmation text and warns about 7-day permanent deletion', async () => {
    const user = userEvent.setup()
    toastSuccess.mockReset()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await chooseStatusFilter(user, 'Used')
    await waitFor(() => {
      expect(screen.getByText('Page 1 of 1 (1 total)')).toBeInTheDocument()
    })

    await openFirstAccessCodeDetails(user)

    const detailDialog = await screen.findByRole('dialog')
    await user.click(within(detailDialog).getByRole('button', { name: 'Archive Code' }))

    const archiveDialog = await screen.findByRole('dialog', { name: 'Archive Access Code' })
    expect(archiveDialog).toBeInTheDocument()
    expect(within(archiveDialog).getByText(/archived now, not deleted/i)).toBeInTheDocument()
    expect(within(archiveDialog).getByText(/permanently deleted after 7 days/i)).toBeInTheDocument()

    const archiveInput = within(archiveDialog).getByLabelText('Archive confirmation phrase')
    const archiveButton = within(archiveDialog).getByRole('button', { name: 'Archive' })

    expect(archiveButton).toBeDisabled()
    await user.type(archiveInput, 'Archive Access')
    expect(archiveButton).toBeDisabled()

    await user.clear(archiveInput)
    await user.type(archiveInput, 'Archive Access Code')
    expect(archiveButton).toBeEnabled()

    await user.click(archiveButton)
    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith('Access code archived.')
    })
    expect(screen.queryByRole('button', { name: 'Reactivate Code' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Restore Code' })).not.toBeInTheDocument()
  })

  it('opens reactivation confirmation and can switch to generate-new flow', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await waitFor(() => {
      expect(screen.getByText('Page 1 of 1 (3 total)')).toBeInTheDocument()
    })
    const table = await screen.findByRole('table', undefined, { timeout: 5000 })
    const archivedRow = within(table)
      .getAllByRole('row')
      .find((row) => within(row).queryByText(/^Archived$/))
    expect(archivedRow).toBeTruthy()
    await user.click(
      within(archivedRow as HTMLTableRowElement).getByRole('button', { name: /view details for/i }),
    )
    await screen.findByText('Access Code Details')

    await user.click(screen.getByRole('button', { name: 'Reactivate Code' }))
    expect(
      await screen.findByRole('dialog', { name: 'Reactivate Access Code' }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Generate New Code' }))
    await waitFor(() => {
      expect(screen.getByText('Configuration Details')).toBeInTheDocument()
    })
  })

  it('reactivates archived codes after confirmation', async () => {
    const user = userEvent.setup()
    toastSuccess.mockReset()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await waitFor(() => {
      expect(screen.getByText('Page 1 of 1 (3 total)')).toBeInTheDocument()
    })
    const table = await screen.findByRole('table', undefined, { timeout: 5000 })
    const archivedRow = within(table)
      .getAllByRole('row')
      .find((row) => within(row).queryByText(/^Archived$/))
    expect(archivedRow).toBeTruthy()
    await user.click(
      within(archivedRow as HTMLTableRowElement).getByRole('button', { name: /view details for/i }),
    )
    await screen.findByText('Access Code Details')

    await user.click(screen.getByRole('button', { name: 'Reactivate Code' }))
    expect(
      await screen.findByRole('dialog', { name: 'Reactivate Access Code' }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Continue Reactivation' }))
    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith('Access code reactivated.')
    })
  })

  it('defaults to all statuses and supports bulk revoke for eligible active selections', async () => {
    const user = userEvent.setup()
    toastSuccess.mockReset()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    expect(screen.getByRole('button', { name: /filter by status/i })).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getByText('Page 1 of 1 (3 total)')).toBeInTheDocument()
    })

    await user.click(screen.getByLabelText('Select all visible access codes'))
    expect(screen.getByText(/selected 3 access codes/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Bulk revoke' }))

    expect(
      await screen.findByRole('dialog', { name: 'Bulk Revoke Access Codes' }),
    ).toBeInTheDocument()
    const bulkRevokeInput = screen.getByLabelText('Bulk revoke confirmation phrase')
    const revokeSelectedButton = screen.getByRole('button', { name: 'Revoke selected' })
    expect(revokeSelectedButton).toBeDisabled()

    await user.type(bulkRevokeInput, 'Revoke Access Code')
    expect(revokeSelectedButton).toBeEnabled()
    await user.click(revokeSelectedButton)

    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith('Revoked 1 access code (2 skipped: not eligible).')
    })
  })

  it('archives only eligible terminal selections and skips active rows', async () => {
    const user = userEvent.setup()
    toastSuccess.mockReset()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await waitFor(() => {
      expect(screen.getByText('Page 1 of 1 (3 total)')).toBeInTheDocument()
    })

    await user.click(screen.getByLabelText('Select all visible access codes'))
    await user.click(screen.getByRole('button', { name: 'Bulk archive' }))

    expect(
      await screen.findByRole('dialog', { name: 'Bulk Archive Access Codes' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/2 selected access codes are not eligible and will be skipped/i),
    ).toBeInTheDocument()

    const bulkArchiveInput = screen.getByLabelText('Bulk archive confirmation phrase')
    await user.type(bulkArchiveInput, 'Archive Access Code')
    await user.click(screen.getByRole('button', { name: 'Archive selected' }))

    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith('Archived 1 access code (2 skipped: not eligible).')
    })
  })

  it('supports selecting filtered used codes for bulk archive', async () => {
    const user = userEvent.setup()
    toastSuccess.mockReset()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await chooseStatusFilter(user, 'Used')
    await waitFor(() => {
      expect(screen.getByText('Page 1 of 1 (1 total)')).toBeInTheDocument()
    })

    await user.click(screen.getByLabelText('Select all visible access codes'))
    expect(screen.getByText(/selected 1 access code/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Bulk archive' }))

    expect(
      await screen.findByRole('dialog', { name: 'Bulk Archive Access Codes' }),
    ).toBeInTheDocument()
    const bulkArchiveInput = screen.getByLabelText('Bulk archive confirmation phrase')
    const archiveSelectedButton = screen.getByRole('button', { name: 'Archive selected' })
    expect(archiveSelectedButton).toBeDisabled()

    await user.type(bulkArchiveInput, 'Archive Access Code')
    expect(archiveSelectedButton).toBeEnabled()
    await user.click(archiveSelectedButton)

    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith('Archived 1 access code.')
    })
  })
})
