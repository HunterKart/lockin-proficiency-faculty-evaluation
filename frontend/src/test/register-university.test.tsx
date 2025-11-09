import { useEffect, type ReactNode } from 'react'

import { http, HttpResponse } from 'msw'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import RegisterUniversityRoute from '@/routes/public/signup/register-university'
import { publicPaths } from '@/routes/paths'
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

const waitForWizardReady = () => screen.findByText(/Your entries are not saved/i)

describe('Public university registration wizard', () => {
  beforeEach(() => {
    navigateMock.mockClear()
    invalidateMock.mockClear()
    clearCacheMock.mockClear()
    routerStateMock.location.state = undefined
    window.localStorage.clear()
    server.use(
      http.get(`${API_BASE}/api/v1/public/university-registration/status`, () =>
        HttpResponse.json({ allowed: true, requestId: null, status: null }, { status: 200 }),
      ),
    )
  })

  it('shows the persistence notice on every step', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()

    await waitForWizardReady()

    const noticeText = /Your entries are not saved/i
    expect(await screen.findByText(noticeText)).toBeInTheDocument()

    await fillStepOne(user)
    await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
    expect(screen.getByText(noticeText)).toBeInTheDocument()
  })

  it('focuses the first invalid field when attempting to continue with errors', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()

    await waitForWizardReady()

    const universityInput = screen.getByLabelText(/University name/i)
    await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))

    await waitFor(() => expect(universityInput).toHaveFocus())
  })

  it('shows friendly messages for short university names and long postal codes', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()

    await user.type(screen.getByLabelText(/University name/i), 'A')
    await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
    expect(
      await screen.findByText(/University name must be at least 2 characters/i),
    ).toBeInTheDocument()

    await user.clear(screen.getByLabelText(/University name/i))
    await user.type(screen.getByLabelText(/University name/i), 'Example University of Learning')
    await user.type(screen.getByLabelText(/Street address/i), '123 Example Street')
    await user.type(screen.getByLabelText(/^City$/i), 'Metro City')
    await user.type(screen.getByLabelText(/Province/i), 'Cebu')
    await user.type(screen.getByLabelText(/^Country$/i), 'Philippines')
    const postalField = screen.getByLabelText(/Postal code/i)
    await user.clear(postalField)
    await user.type(postalField, '123456789012345678901')

    await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
    expect(
      await screen.findByText(/Postal code must be 20 characters or fewer/i),
    ).toBeInTheDocument()
  })

  it('retains values while navigating between steps in a single visit', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()

    await fillStepOne(user)
    await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
    const [stepOneButton] = screen.getAllByRole('button', { name: /University details/i })
    await user.click(stepOneButton)

    expect(screen.getByLabelText(/University name/i)).toHaveValue('Example University of Learning')
  })

  it('prevents moving to the next step until required fields are filled', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()

    await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))

    expect(
      await screen.findByText(/Please complete the required fields highlighted below/i),
    ).toBeInTheDocument()
    expect(screen.getByLabelText(/University name/i)).toHaveAttribute('aria-invalid', 'true')
  })

  it('shows the confirmation modal and auto-redirects after submission', async () => {
    const submissionSpy = vi.fn()

    server.use(
      http.post(`${API_BASE}/api/v1/public/university-registration`, async ({ request }) => {
        const formData = await request.formData()
        submissionSpy(Object.fromEntries(formData.entries()))
        return HttpResponse.json(
          {
            requestId: 1234,
            status: 'submitted',
            reviewEta: 'within two to three business days',
          },
          { status: 201 },
        )
      }),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()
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

    await waitFor(() => expect(submissionSpy).toHaveBeenCalledTimes(1))

    expect(
      await screen.findByText(/Thank you for submitting your registration/i),
    ).toBeInTheDocument()
    expect(screen.getByText('#1234')).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toBeInTheDocument()

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith({ to: publicPaths.home }))

    const payload = submissionSpy.mock.calls[0][0] as Record<string, FormDataEntryValue>
    expect(payload.universityName).toBe('Example University of Learning')
    expect(payload.province).toBe('Cebu')
    expect(payload.registrantSchoolId).toBe('2025-ADM-001')
    expect(payload.registrantUsername).toBe('example-2025-adm001')
    if (payload.verificationToken) {
      expect(payload.verificationToken).toBe('test-token')
    }
  })

  it('allows users to go home immediately from the confirmation modal', async () => {
    server.use(
      http.post(`${API_BASE}/api/v1/public/university-registration`, () =>
        HttpResponse.json(
          {
            requestId: 4321,
            status: 'submitted',
            reviewEta: 'within two to three business days',
          },
          { status: 201 },
        ),
      ),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<RegisterUniversityRoute />)
    await waitForWizardReady()

    await fillStepOne(user)
    await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
    await fillStepTwo(user)
    await user.click(screen.getByRole('button', { name: /Review details/i }))
    await user.click(screen.getByRole('checkbox', { name: /authorized/i }))
    await user.click(screen.getByRole('checkbox', { name: /terms and conditions/i }))
    await user.click(screen.getByRole('button', { name: /Submit for review/i }))

    await screen.findByText(/Thank you for submitting your registration/i)
    await user.click(screen.getByRole('button', { name: /Go to Home now/i }))

    expect(navigateMock).toHaveBeenCalledWith({ to: publicPaths.home })
  })

  it('falls back to the stored origin when browser history cannot go back', async () => {
    routerStateMock.location.state = { from: '/signup' }
    const historyBackSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {})
    const historyLengthSpy = vi.spyOn(window.history, 'length', 'get').mockReturnValue(1)
    const user = userEvent.setup()

    renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()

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

    await waitForWizardReady()

    const backButton = screen.getByRole('button', { name: /back to log in/i })
    await user.click(backButton)

    expect(historyBackSpy).toHaveBeenCalledTimes(1)
    expect(navigateMock).not.toHaveBeenCalled()

    historyBackSpy.mockRestore()
    historyLengthSpy.mockRestore()
  })

  it('resets the wizard when remounting the route', async () => {
    const user = userEvent.setup()
    const view = renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()

    await fillStepOne(user)
    await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
    expect(screen.getByRole('heading', { level: 2, name: /Registrant/i })).toBeInTheDocument()

    view.unmount()

    renderWithQueryClient(<RegisterUniversityRoute />)
    await waitForWizardReady()
    expect(screen.getByLabelText(/University name/i)).toHaveValue('')
    expect(screen.getByRole('heading', { level: 2, name: /University/i })).toBeInTheDocument()
  })

  it('never touches localStorage or sessionStorage during normal usage', async () => {
    const user = userEvent.setup()
    const localGet = vi.spyOn(window.localStorage, 'getItem')
    const localSet = vi.spyOn(window.localStorage, 'setItem')
    const localRemove = vi.spyOn(window.localStorage, 'removeItem')
    const sessionGet = vi.spyOn(window.sessionStorage, 'getItem')
    const sessionSet = vi.spyOn(window.sessionStorage, 'setItem')
    const sessionRemove = vi.spyOn(window.sessionStorage, 'removeItem')

    renderWithQueryClient(<RegisterUniversityRoute />)
    await waitForWizardReady()
    await user.type(screen.getByLabelText(/University name/i), 'Sample University')
    await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))

    expect(localGet).not.toHaveBeenCalled()
    expect(localSet).not.toHaveBeenCalled()
    expect(localRemove).not.toHaveBeenCalled()
    expect(sessionGet).not.toHaveBeenCalled()
    expect(sessionSet).not.toHaveBeenCalled()
    expect(sessionRemove).not.toHaveBeenCalled()

    localGet.mockRestore()
    localSet.mockRestore()
    localRemove.mockRestore()
    sessionGet.mockRestore()
    sessionSet.mockRestore()
    sessionRemove.mockRestore()
  })

  it('shows friendly validation messages for email and username', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()

    await fillStepOne(user)
    await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
    await fillStepTwo(user)

    const emailField = screen.getByLabelText(/Work email/i)
    await user.clear(emailField)
    await user.type(emailField, 'alex.rivera@')

    const usernameField = screen.getByLabelText(/^Username/i)
    await user.clear(usernameField)
    await user.type(usernameField, '.invalid-user')

    await user.click(screen.getByRole('button', { name: /Review details/i }))

    expect(await screen.findByText(/Enter a valid email address/i)).toBeInTheDocument()
    expect(
      screen.getByText(/Use lowercase letters, numbers, dots, and hyphens only/i),
    ).toBeInTheDocument()
  })

  it('displays backend error messages in the banner when submission fails', async () => {
    server.use(
      http.post(`${API_BASE}/api/v1/public/university-registration`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'ATTACHMENT_REQUIRED',
              message: 'Please upload at least one supporting document.',
            },
            requestId: 'test-request',
          },
          { status: 400 },
        ),
      ),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()

    await fillStepOne(user)
    await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
    await fillStepTwo(user)
    await user.click(screen.getByRole('button', { name: /Review details/i }))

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

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/Please upload at least one supporting document/i)
  })

  it('adds attachments through the dropzone input', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()

    const dropzoneInput = screen.getByTestId('dropzone-input') as HTMLInputElement
    const pdfFile = new File(['hello'], 'proof.pdf', { type: 'application/pdf' })

    await user.upload(dropzoneInput, pdfFile)

    expect(screen.getByText(/proof.pdf/i)).toBeInTheDocument()
  })

  it('rejects unsupported files and announces an error', async () => {
    renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()

    const dropzoneInput = screen.getByTestId('dropzone-input') as HTMLInputElement
    const invalidFile = new File(['oops'], 'document.doc', { type: 'application/msword' })

    fireEvent.change(dropzoneInput, { target: { files: [invalidFile] } })

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/Please upload a .docx file instead of .doc/i)
  })

  it('toggles active state on drag events', async () => {
    renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()

    const dropzone = screen.getByRole('button', { name: /Supporting documents/i })
    fireEvent.dragEnter(dropzone, { dataTransfer: { files: [] } })
    expect(dropzone).toHaveAttribute('data-state', 'active')
    fireEvent.dragLeave(dropzone, { dataTransfer: { files: [] } })
    expect(dropzone).toHaveAttribute('data-state', 'idle')
  })

  it('blocks the wizard when a pending request exists', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/public/university-registration/status`, () =>
        HttpResponse.json({ allowed: false, requestId: 987, status: 'submitted' }, { status: 200 }),
      ),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<RegisterUniversityRoute />)

    expect(await screen.findByText(/We already have your registration/i)).toBeInTheDocument()
    expect(screen.getByText(/#987/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Understood/i }))
    expect(navigateMock).toHaveBeenCalledWith({ to: publicPaths.home })
  })

  it('shows a graceful notice when status checks fail and still renders the wizard', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/public/university-registration/status`, () =>
        HttpResponse.json({ error: { code: 'SERVER_ERROR', message: 'oops' } }, { status: 500 }),
      ),
    )

    renderWithQueryClient(<RegisterUniversityRoute />)

    expect(
      await screen.findByText(/We couldn’t confirm your submission status right now/i),
    ).toBeInTheDocument()
    expect(await screen.findByText(/Your entries are not saved/i)).toBeInTheDocument()
  })
})
