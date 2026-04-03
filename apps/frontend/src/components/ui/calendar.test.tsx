import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Calendar } from '@/components/ui/calendar'

describe('Calendar', { timeout: 35_000 }, () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('updates the visible month grid when the shared month and year dropdowns change', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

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

  it('keeps today visually secondary and shows a tooltip when another date is selected', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2029, 2, 28, 10, 0, 0))

    render(
      <Calendar
        mode="single"
        selected={new Date(2029, 2, 30)}
        defaultMonth={new Date(2029, 2, 1)}
        startMonth={new Date(2029, 0, 1)}
        endMonth={new Date(2029, 11, 31)}
      />,
    )

    const todayButton = document.querySelector('button[data-day="3/28/2029"]')
    expect(todayButton).not.toBeNull()

    const todayCell = (todayButton as HTMLElement).closest('td')
    expect(todayCell).not.toBeNull()
    expect(todayCell as HTMLElement).toHaveClass('border-dashed')
    expect(todayCell as HTMLElement).not.toHaveClass('bg-accent')

    const selectedButton = document.querySelector('button[data-day="3/30/2029"]')
    expect(selectedButton).not.toBeNull()
    expect(selectedButton as HTMLElement).toHaveAttribute('data-selected-single', 'true')

    expect(todayButton as HTMLElement).toHaveAttribute('data-slot', 'tooltip-trigger')
  })
})
