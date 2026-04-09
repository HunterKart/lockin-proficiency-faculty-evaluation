import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { SelectField } from '@/components/ui/select-field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

describe('SelectField', { timeout: 20_000 }, () => {
  it('uses the shared default field baseline on form selects', () => {
    const { container } = render(
      <SelectField
        id="department"
        label="Department"
        value=""
        onValueChange={vi.fn()}
        placeholder="Select department"
        options={[
          { value: 'math', label: 'Mathematics' },
          { value: 'science', label: 'Science' },
        ]}
      />,
    )

    const trigger = container.querySelector('[data-slot="select-trigger"]')

    expect(trigger).not.toBeNull()
    expect(trigger).toHaveClass(
      'data-[size=default]:h-11',
      'data-[size=default]:px-4',
      'shadow-sm',
      'w-full',
    )
    expect(trigger).toHaveAttribute('data-size', 'default')
  })

  it('keeps the compact select size available for pagination and calendar controls', () => {
    const { container } = render(
      <Select value="5" onValueChange={vi.fn()}>
        <SelectTrigger aria-label="Rows per page" size="sm" className="w-auto min-w-[4.5rem]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="5">5</SelectItem>
          <SelectItem value="10">10</SelectItem>
        </SelectContent>
      </Select>,
    )

    const trigger = container.querySelector('[data-slot="select-trigger"]')

    expect(trigger).not.toBeNull()
    expect(trigger).toHaveClass(
      'data-[size=sm]:h-8',
      'data-[size=sm]:px-2.5',
      'data-[size=sm]:text-xs',
      'w-auto',
    )
    expect(trigger).toHaveAttribute('data-size', 'sm')
  })

  it('shows a tooltip for disabled options with a disabled reason', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    const handleValueChange = vi.fn()

    render(
      <SelectField
        id="semester"
        label="Semester"
        value=""
        onValueChange={handleValueChange}
        placeholder="Select semester"
        options={[
          {
            value: 'first',
            label: '1st Semester · Unavailable',
            disabled: true,
            disabledReason: '1st Semester can no longer be scheduled for this school year.',
          },
          { value: 'second', label: '2nd Semester' },
        ]}
      />,
    )

    await user.click(screen.getByRole('combobox', { name: /^Semester$/i }))
    const unavailableOption = await screen.findByRole('option', {
      name: /1st Semester · Unavailable/i,
    })

    await user.hover(unavailableOption)

    expect(
      await screen.findByRole('tooltip', {
        name: /1st Semester can no longer be scheduled for this school year\./i,
      }),
    ).toBeVisible()

    await user.click(unavailableOption)
    await user.unhover(unavailableOption)
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    })

    expect(handleValueChange).not.toHaveBeenCalled()
  })

  it('does not show a tooltip for disabled options without a disabled reason', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(
      <SelectField
        id="assessment-period"
        label="Assessment period"
        value=""
        onValueChange={vi.fn()}
        placeholder="Select assessment period"
        options={[
          {
            value: 'midterm',
            label: 'Midterm · Unavailable',
            disabled: true,
          },
          { value: 'final', label: 'Finals' },
        ]}
      />,
    )

    await user.click(screen.getByRole('combobox', { name: /^Assessment period$/i }))
    const unavailableOption = await screen.findByRole('option', {
      name: /Midterm · Unavailable/i,
    })

    await user.hover(unavailableOption)

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    await user.unhover(unavailableOption)
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    })
  })
})
