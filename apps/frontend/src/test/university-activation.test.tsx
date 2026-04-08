import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const navigateMock = vi.fn()
const invalidateMock = vi.fn()
const clearCacheMock = vi.fn()

const { completeUniversityActivationMock, getUniversityActivationStatusMock } = vi.hoisted(() => ({
  completeUniversityActivationMock: vi.fn(),
  getUniversityActivationStatusMock: vi.fn(),
}))

const { logoutMock } = vi.hoisted(() => ({
  logoutMock: vi.fn(),
}))

vi.mock('@tanstack/react-router', async () => {
  const actual =
    await vi.importActual<typeof import('@tanstack/react-router')>('@tanstack/react-router')
  return {
    ...actual,
    useNavigate: () => navigateMock,
    useRouterState: ({
      select,
    }: {
      select?: (state: { location: { pathname: string } }) => unknown
    }) =>
      select
        ? select({ location: { pathname: '/signup/university-activation/token-123' } })
        : { location: { pathname: '/signup/university-activation/token-123' } },
    useRouter: () => ({ invalidate: invalidateMock, clearCache: clearCacheMock }),
  }
})

vi.mock('@/api/public', async () => {
  const actual = await vi.importActual<typeof import('@/api/public')>('@/api/public')
  return {
    ...actual,
    completeUniversityActivation: completeUniversityActivationMock,
    getUniversityActivationStatus: getUniversityActivationStatusMock,
  }
})

vi.mock('@/api/auth', async () => {
  const actual = await vi.importActual<typeof import('@/api/auth')>('@/api/auth')
  return {
    ...actual,
    logout: logoutMock,
  }
})

vi.mock('@/components/layout/AuthShell', () => ({
  AuthShell: ({ children }: { children: unknown }) => <div>{children}</div>,
}))

import UniversityActivationRoute from '@/routes/public/signup/university-activation'
import { publicPaths } from '@/routes/paths'
import { renderWithQueryClient } from '@/test/utils'

function buildPasswordInvalidError(message: string) {
  return Object.assign(new Error(message), {
    isAxiosError: true,
    response: {
      data: {
        error: { code: 'PASSWORD_INVALID', message, meta: null },
        requestId: 'test-request-id',
      },
    },
  })
}

describe('UniversityActivationRoute', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows expired links as read-only and directs the user to contact the platform admin', async () => {
    getUniversityActivationStatusMock.mockResolvedValue({
      state: 'expired',
      requestId: 9,
      status: 'approved',
      universityName: 'Northfield State University',
      registrantName: 'Marco Santos',
      expiresAt: '2026-04-05T12:00:00+08:00',
    })

    renderWithQueryClient(<UniversityActivationRoute />)

    expect(await screen.findByText(/This link has expired/i)).toBeInTheDocument()
    expect(
      screen.getByText(
        /Contact the platform admin who approved your registration to request a new verification email/i,
      ),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Request a new verification email/i }),
    ).not.toBeInTheDocument()
  })

  it('prevents submit when the password is missing a symbol and shows inline guidance', async () => {
    const user = userEvent.setup()
    getUniversityActivationStatusMock.mockResolvedValue({
      state: 'valid',
      requestId: 9,
      status: 'approved',
      universityName: 'Northfield State University',
      registrantName: 'Marco Santos',
      registrantEmail: 'marco.santos@northfield.edu',
      expiresAt: '2026-04-05T12:00:00+08:00',
    })

    renderWithQueryClient(<UniversityActivationRoute />)

    await screen.findByText(/Activate your university account/i)
    expect(screen.getByText('Security')).toBeInTheDocument()
    expect(screen.getByText('Quick Access')).toBeInTheDocument()
    expect(screen.getByText('marco.santos@northfield.edu')).toBeInTheDocument()

    await user.type(screen.getByLabelText(/^Password$/i), 'StrongPass19')
    await user.type(screen.getByLabelText(/Confirm password/i), 'StrongPass19')
    await user.click(screen.getByLabelText(/^PIN digit 1 of 6$/i))
    await user.paste('482915')
    await user.click(screen.getByLabelText(/^Confirm PIN digit 1 of 6$/i))
    await user.paste('482915')

    expect(screen.getByTestId('password-requirement-symbol')).toHaveTextContent(
      'At least one symbol',
    )
    expect(screen.getByRole('button', { name: /Complete account setup/i })).toBeDisabled()
    expect(completeUniversityActivationMock).not.toHaveBeenCalled()
  })

  it('surfaces backend password validation inline when completion fails', async () => {
    const user = userEvent.setup()
    getUniversityActivationStatusMock.mockResolvedValue({
      state: 'valid',
      requestId: 9,
      status: 'approved',
      universityName: 'Northfield State University',
      registrantName: 'Marco Santos',
      expiresAt: '2026-04-05T12:00:00+08:00',
    })
    completeUniversityActivationMock.mockRejectedValueOnce(
      buildPasswordInvalidError('Password must contain at least one symbol.'),
    )

    renderWithQueryClient(<UniversityActivationRoute />)

    await screen.findByText(/Activate your university account/i)

    await user.type(screen.getByLabelText(/^Password$/i), 'StrongPass!9')
    await user.type(screen.getByLabelText(/Confirm password/i), 'StrongPass!9')
    await user.click(screen.getByLabelText(/^PIN digit 1 of 6$/i))
    await user.paste('482915')
    await user.click(screen.getByLabelText(/^Confirm PIN digit 1 of 6$/i))
    await user.paste('482915')
    await user.click(screen.getByRole('button', { name: /Complete account setup/i }))

    await waitFor(() => {
      expect(completeUniversityActivationMock).toHaveBeenCalledTimes(1)
    })
    expect(completeUniversityActivationMock).toHaveBeenCalledWith('token-123', {
      password: 'StrongPass!9',
      passwordConfirmation: 'StrongPass!9',
      pin: '482915',
      pinConfirmation: '482915',
    })
    await waitFor(() => {
      expect(screen.getAllByText(/Password must contain at least one symbol\./i).length).toBe(1)
    })
  })

  it('distributes pasted digits across segmented PIN inputs', async () => {
    const user = userEvent.setup()
    getUniversityActivationStatusMock.mockResolvedValue({
      state: 'valid',
      requestId: 9,
      status: 'approved',
      universityName: 'Northfield State University',
      registrantName: 'Marco Santos',
      registrantEmail: 'marco.santos@northfield.edu',
      expiresAt: '2026-04-05T12:00:00+08:00',
    })

    renderWithQueryClient(<UniversityActivationRoute />)

    await screen.findByText(/Activate your university account/i)

    await user.type(screen.getByLabelText(/^Password$/i), 'StrongPass!9')
    await user.type(screen.getByLabelText(/Confirm password/i), 'StrongPass!9')

    await user.click(screen.getByLabelText(/^PIN digit 1 of 6$/i))
    await user.paste('482915')
    await user.click(screen.getByLabelText(/^Confirm PIN digit 1 of 6$/i))
    await user.paste('482915')

    expect(screen.getByTestId('activation-pin-digit-1')).toHaveValue('4')
    expect(screen.getByTestId('activation-pin-digit-6')).toHaveValue('5')
    expect(screen.getByTestId('activation-pin-confirmation-digit-1')).toHaveValue('4')
    expect(screen.getByTestId('activation-pin-confirmation-digit-6')).toHaveValue('5')
    expect(screen.getByRole('button', { name: /Complete account setup/i })).toBeEnabled()
  })

  it('redirects to login after successful setup', async () => {
    const user = userEvent.setup()
    getUniversityActivationStatusMock.mockResolvedValue({
      state: 'valid',
      requestId: 9,
      status: 'approved',
      universityName: 'Northfield State University',
      registrantName: 'Marco Santos',
      registrantEmail: 'marco.santos@northfield.edu',
      expiresAt: '2026-04-05T12:00:00+08:00',
    })
    completeUniversityActivationMock.mockResolvedValue({
      redirectPath: '/university-admin/dashboard',
      tenantId: 9,
    })
    logoutMock.mockResolvedValue('completed')

    renderWithQueryClient(<UniversityActivationRoute />)

    await screen.findByText(/Activate your university account/i)
    await user.type(screen.getByLabelText(/^Password$/i), 'StrongPass!9')
    await user.type(screen.getByLabelText(/Confirm password/i), 'StrongPass!9')
    await user.click(screen.getByLabelText(/^PIN digit 1 of 6$/i))
    await user.paste('482915')
    await user.click(screen.getByLabelText(/^Confirm PIN digit 1 of 6$/i))
    await user.paste('482915')
    await user.click(screen.getByRole('button', { name: /Complete account setup/i }))

    await waitFor(() => {
      expect(completeUniversityActivationMock).toHaveBeenCalledTimes(1)
    })
    await waitFor(() => {
      expect(logoutMock).toHaveBeenCalledTimes(1)
    })
    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalledWith({ to: publicPaths.login, replace: true })
    })
  })
})
