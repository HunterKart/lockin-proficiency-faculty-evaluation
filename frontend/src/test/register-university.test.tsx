import { useEffect, type ReactNode } from 'react'

import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import RegisterUniversityRoute from '@/routes/public/signup/register-university'
import { getTestApiBase } from '@/test/api'
import { renderWithQueryClient } from '@/test/utils'
import { server } from '@/test/msw/server'

const API_BASE = getTestApiBase()
const navigateMock = vi.fn()
const invalidateMock = vi.fn().mockResolvedValue(undefined)
const clearCacheMock = vi.fn()
const routerStateMock = {
  location: { pathname: '/signup/university', state: undefined as unknown },
}

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => navigateMock,
  useRouterState: () => routerStateMock,
  useRouter: () => ({ invalidate: invalidateMock, clearCache: clearCacheMock }),
}))

vi.mock('@marsidev/react-turnstile', () => ({
  Turnstile: ({ onSuccess }: { onSuccess?: (token: string) => void }) => {
    useEffect(() => {
      onSuccess?.('test-token')
    }, [onSuccess])
    return <div data-testid="turnstile" />
  },
}))

const fillStepOne = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByLabelText(/University name/i), 'Example University of Learning')
  await user.type(screen.getByLabelText(/Official website/i), 'example.edu')
  await user.type(screen.getByLabelText(/Street address/i), '123 Example Street')
  await user.type(screen.getByLabelText(/^City$/i), 'Metro City')
  await user.type(screen.getByLabelText(/Province/i), 'Cebu')
  await user.type(screen.getByLabelText(/^Country$/i), 'Philippines')
  await user.type(screen.getByLabelText(/Postal code/i), '6000')
}

const fillStepTwo = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByLabelText(/School ID/i), '2025-ADM-001')
  await user.type(screen.getByLabelText(/^First name/i), 'Alex')
  await user.type(screen.getByLabelText(/Middle name/i), 'Reyes')
  await user.type(screen.getByLabelText(/^Last name/i), 'Rivera')
  await user.type(screen.getByLabelText(/Job title/i), 'Director of Admissions')
  await user.type(screen.getByLabelText(/Work email/i), 'alex.rivera@example.edu')
  await user.type(screen.getByLabelText(/Contact phone/i), '+639171234567')
  const usernameField = screen.getByLabelText(/^Username/i)
  await user.clear(usernameField)
  await user.type(usernameField, 'example-2025-adm001')
}

describe('Public university registration wizard', () => {
  beforeEach(() => {
    navigateMock.mockClear()
    invalidateMock.mockClear()
    clearCacheMock.mockClear()
    routerStateMock.location.state = undefined
    window.localStorage.clear()
  })

  it('prevents moving to the next step until required fields are filled', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<RegisterUniversityRoute />)

    await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))

    expect(
      await screen.findByText(/Please complete the required fields highlighted below/i),
    ).toBeInTheDocument()
    expect(screen.getByLabelText(/University name/i)).toHaveAttribute('aria-invalid', 'true')
  })

  it('submits the wizard flow and shows the confirmation summary', async () => {
    const submissionSpy = vi.fn()

    server.use(
      http.post(`${API_BASE}/api/v1/public/university-registration`, async ({ request }) => {
        const formData = await request.formData()
        submissionSpy(Object.fromEntries(formData.entries()))
        return HttpResponse.json(
          { requestId: 1234, status: 'submitted', reviewEta: 'within two business days' },
          { status: 201 },
        )
      }),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<RegisterUniversityRoute />)

    await fillStepOne(user)
    await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))

    await fillStepTwo(user)
    await user.click(screen.getByRole('button', { name: /Review details/i }))

    expect(await screen.findByText(/Preview/i)).toBeInTheDocument()
    expect(screen.getByText(/Example University of Learning/i)).toBeInTheDocument()

    await user.click(
      screen.getByRole('checkbox', {
        name: /I confirm that I am authorized/i,
      }),
    )
    await user.click(
      screen.getByRole('checkbox', {
        name: /terms and conditions/i,
      }),
    )

    await user.click(screen.getByRole('button', { name: /Submit for review/i }))

    await screen.findByText(/Request ID/i)
    expect(screen.getByText('#1234')).toBeInTheDocument()
    await waitFor(() => expect(submissionSpy).toHaveBeenCalledTimes(1))

    const payload = submissionSpy.mock.calls[0][0] as Record<string, FormDataEntryValue>
    expect(payload.universityName).toBe('Example University of Learning')
    expect(payload.province).toBe('Cebu')
    expect(payload.registrantSchoolId).toBe('2025-ADM-001')
    expect(payload.registrantUsername).toBe('example-2025-adm001')
    if (payload.verificationToken) {
      expect(payload.verificationToken).toBe('test-token')
    }
  })

  it('falls back to the stored origin when browser history cannot go back', async () => {
    routerStateMock.location.state = { from: '/signup' }
    const historyBackSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {})
    const historyLengthSpy = vi.spyOn(window.history, 'length', 'get').mockReturnValue(1)
    const user = userEvent.setup()

    renderWithQueryClient(<RegisterUniversityRoute />)

    const backButton = screen.getByRole('button', { name: /back to sign up/i })
    await user.click(backButton)

    expect(historyBackSpy).not.toHaveBeenCalled()
    expect(navigateMock).toHaveBeenCalledWith({ to: '/signup' })

    historyBackSpy.mockRestore()
    historyLengthSpy.mockRestore()
  })

  it('uses browser history when available and updates label for login origin', async () => {
    routerStateMock.location.state = { from: '/login' }
    const historyBackSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {})
    const historyLengthSpy = vi.spyOn(window.history, 'length', 'get').mockReturnValue(2)
    const user = userEvent.setup()

    renderWithQueryClient(<RegisterUniversityRoute />)

    const backButton = screen.getByRole('button', { name: /back to log in/i })
    await user.click(backButton)

    expect(historyBackSpy).toHaveBeenCalledTimes(1)
    expect(navigateMock).not.toHaveBeenCalled()

    historyBackSpy.mockRestore()
    historyLengthSpy.mockRestore()
  })
})
