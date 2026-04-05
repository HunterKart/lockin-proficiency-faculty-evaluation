import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const navigateMock = vi.fn()
const invalidateMock = vi.fn()
const clearCacheMock = vi.fn()

const { completeUniversityAdminInvitationMock, getUniversityAdminInvitationStatusMock } =
  vi.hoisted(() => ({
    completeUniversityAdminInvitationMock: vi.fn(),
    getUniversityAdminInvitationStatusMock: vi.fn(),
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
        ? select({ location: { pathname: '/signup/university-admin-activation/token-123' } })
        : { location: { pathname: '/signup/university-admin-activation/token-123' } },
    useRouter: () => ({ invalidate: invalidateMock, clearCache: clearCacheMock }),
  }
})

vi.mock('@/api/public', async () => {
  const actual = await vi.importActual<typeof import('@/api/public')>('@/api/public')
  return {
    ...actual,
    completeUniversityAdminInvitation: completeUniversityAdminInvitationMock,
    getUniversityAdminInvitationStatus: getUniversityAdminInvitationStatusMock,
  }
})

vi.mock('@/components/layout/AuthShell', () => ({
  AuthShell: ({ children }: { children: unknown }) => <div>{children}</div>,
}))

import UniversityAdminActivationRoute from '@/routes/public/signup/university-admin-activation'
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

describe('UniversityAdminActivationRoute', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows expired invitations as read-only and directs the user to contact a platform admin', async () => {
    getUniversityAdminInvitationStatusMock.mockResolvedValue({
      state: 'expired',
      universityId: 9,
      universityName: 'Northfield State University',
      adminName: 'Marco Santos',
      adminEmail: 'marco.santos@nsu.edu',
      expiresAt: '2026-04-05T12:00:00+08:00',
    })

    renderWithQueryClient(<UniversityAdminActivationRoute />)

    expect(await screen.findByText(/This link has expired/i)).toBeInTheDocument()
    expect(
      screen.getByText(/Contact your platform admin to request a new verification email/i),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Request a new verification email/i }),
    ).not.toBeInTheDocument()
  })

  it('prevents submit when the password is missing a symbol and shows inline guidance', async () => {
    const user = userEvent.setup()
    getUniversityAdminInvitationStatusMock.mockResolvedValue({
      state: 'valid',
      universityId: 9,
      universityName: 'Northfield State University',
      adminName: 'Marco Santos',
      adminEmail: 'marco.santos@nsu.edu',
      expiresAt: '2026-04-05T12:00:00+08:00',
    })

    renderWithQueryClient(<UniversityAdminActivationRoute />)

    await screen.findByText(/Activate your university admin account/i)

    await user.type(screen.getByLabelText(/^Password$/i), 'StrongPass19')
    await user.type(screen.getByLabelText(/Confirm password/i), 'StrongPass19')
    await user.type(screen.getByLabelText(/^6-digit PIN$/i), '482915')
    await user.type(screen.getByLabelText(/Confirm PIN/i), '482915')

    expect(screen.getByTestId('password-requirement-symbol')).toHaveTextContent(
      '[ ] At least one symbol',
    )
    expect(screen.getByRole('button', { name: /Complete account setup/i })).toBeDisabled()
    expect(completeUniversityAdminInvitationMock).not.toHaveBeenCalled()
  })

  it('surfaces backend password validation inline when completion fails', async () => {
    const user = userEvent.setup()
    getUniversityAdminInvitationStatusMock.mockResolvedValue({
      state: 'valid',
      universityId: 9,
      universityName: 'Northfield State University',
      adminName: 'Marco Santos',
      adminEmail: 'marco.santos@nsu.edu',
      expiresAt: '2026-04-05T12:00:00+08:00',
    })
    completeUniversityAdminInvitationMock.mockRejectedValueOnce(
      buildPasswordInvalidError('Password must contain at least one symbol.'),
    )

    renderWithQueryClient(<UniversityAdminActivationRoute />)

    await screen.findByText(/Activate your university admin account/i)

    await user.type(screen.getByLabelText(/^Password$/i), 'StrongPass!9')
    await user.type(screen.getByLabelText(/Confirm password/i), 'StrongPass!9')
    await user.type(screen.getByLabelText(/^6-digit PIN$/i), '482915')
    await user.type(screen.getByLabelText(/Confirm PIN/i), '482915')
    await user.click(screen.getByRole('button', { name: /Complete account setup/i }))

    await waitFor(() => {
      expect(completeUniversityAdminInvitationMock).toHaveBeenCalledTimes(1)
    })
    await waitFor(() => {
      expect(screen.getAllByText(/Password must contain at least one symbol\./i).length).toBe(1)
    })
  })
})
