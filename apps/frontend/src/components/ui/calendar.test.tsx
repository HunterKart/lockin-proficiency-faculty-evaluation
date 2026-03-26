import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { Calendar } from '@/components/ui/calendar'

describe('Calendar', () => {
  it('updates the visible month grid when the shared month and year dropdowns change', async () => {
    const user = userEvent.setup()

    render(
      <Calendar
        mode="single"
        captionLayout="dropdown"
        defaultMonth={new Date(2027, 6, 1)}
        startMonth={new Date(2027, 0, 1)}
        endMonth={new Date(2029, 11, 31)}
      />,
    )

    expect(screen.getByRole('grid', { name: /july 2027/i })).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Choose the Year' }))
    let listbox = await screen.findByRole('listbox')
    await user.click(within(listbox).getByRole('option', { name: '2029' }))

    expect(screen.getByRole('grid', { name: /july 2029/i })).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Choose the Month' }))
    listbox = await screen.findByRole('listbox')
    await user.click(within(listbox).getByRole('option', { name: 'Mar' }))

    expect(screen.getByRole('grid', { name: /march 2029/i })).toBeInTheDocument()
  })
})
