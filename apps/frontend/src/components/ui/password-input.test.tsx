import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { PasswordInput } from '@/components/ui/password-input'

describe('PasswordInput', () => {
  it('keeps the toggle hidden until the field has a value and hides it again when cleared', async () => {
    const user = userEvent.setup()
    render(<PasswordInput aria-label="Password" />)

    const input = screen.getByLabelText('Password')
    expect(input).toHaveAttribute('type', 'password')
    expect(screen.queryByRole('button', { name: /show password/i })).not.toBeInTheDocument()

    await user.type(input, 'Passw0rd!')
    expect(screen.getByRole('button', { name: /show password/i })).toBeInTheDocument()

    await user.clear(input)
    expect(screen.queryByRole('button', { name: /show password/i })).not.toBeInTheDocument()
  })

  it('toggles between hidden and revealed states once the field has a value', async () => {
    const user = userEvent.setup()
    render(<PasswordInput aria-label="Password" defaultValue="Passw0rd!" />)

    const input = screen.getByLabelText('Password')
    expect(input).toHaveAttribute('type', 'password')

    await user.click(screen.getByRole('button', { name: /show password/i }))
    expect(input).toHaveAttribute('type', 'text')

    await user.click(screen.getByRole('button', { name: /hide password/i }))
    expect(input).toHaveAttribute('type', 'password')
  })

  it('preserves semantic autocomplete values on credential fields', () => {
    render(
      <PasswordInput
        aria-label="New Password"
        autoComplete="new-password"
        defaultValue="Passw0rd!"
      />,
    )

    const input = screen.getByLabelText('New Password')
    expect(input).toHaveAttribute('autocomplete', 'new-password')
    expect(input).not.toHaveAttribute('data-1p-ignore')
    expect(input).not.toHaveAttribute('data-lpignore')
    expect(input).not.toHaveAttribute('data-form-type')
  })
})
