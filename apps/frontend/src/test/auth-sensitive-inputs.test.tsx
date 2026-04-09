import type { ReactNode } from 'react'

import { render, screen } from '@testing-library/react'
import { describe, expect, it, beforeEach, vi } from 'vitest'

import ForgotPasswordRoute from '@/routes/public/forgot-password'
import ResetPasswordRoute from '@/routes/public/reset-password'
import { renderWithQueryClient } from '@/test/utils'

const navigateMock = vi.fn()
const routerStateMock = {
  location: {
    search: '?token=test-token',
    state: undefined as unknown,
  },
}

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => navigateMock,
  useRouterState: () => routerStateMock,
}))

vi.mock('@/api/auth', async () => {
  const actual = await vi.importActual<typeof import('@/api/auth')>('@/api/auth')
  return {
    ...actual,
    requestPasswordReset: vi.fn().mockResolvedValue({
      message: null,
      policy: {
        verification: { required: false, passed: true },
        cooldown: { active: false, endsAt: null, secondsRemaining: null },
        daily: { limitReached: false, nextAllowedAt: null },
        ipBackstop: { status: 'idle', retryAfterSeconds: null },
      },
      requestId: null,
    }),
    validateResetPasswordToken: vi.fn().mockResolvedValue(undefined),
    resetPassword: vi.fn().mockResolvedValue({ changed: true }),
  }
})

vi.mock('@/components/verification/CaptchaTurnstile', () => ({
  CaptchaTurnstile: () => <div data-testid="turnstile-mock" />,
}))

describe('Sensitive input autofill guards', () => {
  beforeEach(() => {
    navigateMock.mockReset()
    routerStateMock.location.search = '?token=test-token'
  })

  it('uses standards-based autofill semantics on forgot password email input', () => {
    render(<ForgotPasswordRoute />)

    const emailField = screen.getByLabelText(/Email/i)
    expect(emailField).toHaveAttribute('autocomplete', 'email')
    expect(emailField).toHaveAttribute('autocapitalize', 'none')
    expect(emailField).toHaveAttribute('autocorrect', 'off')
    expect(emailField).toHaveAttribute('spellcheck', 'false')
    expect(emailField).not.toHaveAttribute('data-1p-ignore')
    expect(emailField).not.toHaveAttribute('data-lpignore')
    expect(emailField).not.toHaveAttribute('data-form-type')
  })

  it('uses standards-based autofill semantics on reset password inputs', async () => {
    renderWithQueryClient(<ResetPasswordRoute />)

    const newPassword = await screen.findByLabelText(/^New Password$/i)
    const confirmPassword = screen.getByLabelText(/^Confirm New Password$/i)

    for (const field of [newPassword, confirmPassword]) {
      expect(field).toHaveAttribute('autocomplete', 'new-password')
      expect(field).toHaveAttribute('autocapitalize', 'none')
      expect(field).toHaveAttribute('autocorrect', 'off')
      expect(field).toHaveAttribute('spellcheck', 'false')
      expect(field).not.toHaveAttribute('data-1p-ignore')
      expect(field).not.toHaveAttribute('data-lpignore')
      expect(field).not.toHaveAttribute('data-form-type')
    }
  })
})
