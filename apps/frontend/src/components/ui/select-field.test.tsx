import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { SelectField } from '@/components/ui/select-field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

describe('SelectField', () => {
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
})
