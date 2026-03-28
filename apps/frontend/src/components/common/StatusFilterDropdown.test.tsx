import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { StatusFilterDropdown } from '@/components/common/StatusFilterDropdown'

describe('StatusFilterDropdown', () => {
  it('aligns the trigger with the shared form-field baseline', () => {
    render(
      <StatusFilterDropdown
        value="all"
        allValue="all"
        onValueChange={vi.fn()}
        options={[
          { value: 'all', label: 'All statuses' },
          { value: 'pending', label: 'Pending' },
        ]}
      />,
    )

    const trigger = screen.getByRole('button', { name: 'Filter by Status' })

    expect(trigger).toHaveClass('h-11', 'px-4', 'text-sm', 'font-normal', 'shadow-sm')
  })
})
