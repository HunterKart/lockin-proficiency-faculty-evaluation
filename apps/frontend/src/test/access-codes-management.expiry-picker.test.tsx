import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import {
  AccessCodesPage,
  getAccessCodeDetailButtons,
  renderWithQueryClient,
} from './access-codes-management.helpers'

describe('AccessCodesPage expiry picker controls', { timeout: 90000 }, () => {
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
})
