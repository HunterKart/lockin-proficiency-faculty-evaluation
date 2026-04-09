import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { publicPaths } from '@/routes/paths'
import { server } from '@/test/msw/server'

import {
  API_BASE,
  fillStepOne,
  fillStepTwo,
  navigateMock,
  renderRegisterUniversityRoute,
  waitForWizardReady,
  setupRegisterUniversitySuite,
} from './register-university.helpers'

describe(
  'Public university registration wizard - geo and status edge cases',
  { timeout: 30000 },
  () => {
    setupRegisterUniversitySuite()

    it('never touches localStorage or sessionStorage during normal usage', async () => {
      const user = userEvent.setup()
      const localGet = vi.spyOn(window.localStorage, 'getItem')
      const localSet = vi.spyOn(window.localStorage, 'setItem')
      const localRemove = vi.spyOn(window.localStorage, 'removeItem')
      const sessionGet = vi.spyOn(window.sessionStorage, 'getItem')
      const sessionSet = vi.spyOn(window.sessionStorage, 'setItem')
      const sessionRemove = vi.spyOn(window.sessionStorage, 'removeItem')

      renderRegisterUniversityRoute()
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

    it('organizes step two into personal, role/contact, and account sections', async () => {
      const user = userEvent.setup()
      renderRegisterUniversityRoute()

      await waitForWizardReady()

      await fillStepOne(user)
      await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))

      expect(
        screen.getByRole('heading', { level: 2, name: /Personal details/i }),
      ).toBeInTheDocument()
      expect(
        screen.getByRole('heading', { level: 2, name: /Role and contact information/i }),
      ).toBeInTheDocument()
      expect(screen.getByRole('heading', { level: 2, name: /Account setup/i })).toBeInTheDocument()
      expect(screen.getByLabelText(/^Username/i)).toHaveAttribute('readonly')
      expect(screen.getByRole('button', { name: /Review details/i })).toBeInTheDocument()
    })

    it('generates username suggestions for short numeric school IDs without repeated digits', async () => {
      const user = userEvent.setup()
      renderRegisterUniversityRoute()

      await waitForWizardReady()
      await fillStepOne(user)
      await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))

      const schoolIdField = screen.getByLabelText(/University\/School ID/i)
      await user.type(schoolIdField, '2')

      await waitFor(() => expect(screen.getByLabelText(/^Username/i)).toHaveValue('eul-2000'))
    })

    it('shows friendly validation messages for email and University/School ID', async () => {
      const user = userEvent.setup()
      renderRegisterUniversityRoute()

      await waitForWizardReady()

      await fillStepOne(user)
      await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
      await fillStepTwo(user)

      const emailField = screen.getByLabelText(/Work email/i)
      await user.clear(emailField)
      await user.type(emailField, 'alex.rivera@')

      const schoolIdField = screen.getByLabelText(/University\/School ID/i)
      await user.clear(schoolIdField)
      await user.type(schoolIdField, 'invalid/001')

      await user.click(screen.getByRole('button', { name: /Review details/i }))

      expect(await screen.findByText(/Enter a valid email address/i)).toBeInTheDocument()
      expect(
        screen.getByText(
          /University\/School ID may contain letters, numbers, underscores, and hyphens only/i,
        ),
      ).toBeInTheDocument()
    })

    it('accepts school IDs with underscores and hyphens during public registration', async () => {
      const user = userEvent.setup()
      renderRegisterUniversityRoute()

      await waitForWizardReady()
      await fillStepOne(user)
      await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
      await fillStepTwo(user)

      const schoolIdField = screen.getByLabelText(/University\/School ID/i)
      await user.clear(schoolIdField)
      await user.type(schoolIdField, 'ADM-2025_A')

      await user.click(screen.getByRole('button', { name: /Review details/i }))

      expect(await screen.findByRole('button', { name: /Submit for review/i })).toBeInTheDocument()
      expect(screen.getByText('ADM-2025_A')).toBeInTheDocument()
      expect(
        screen.queryByText(
          /University\/School ID may contain letters, numbers, underscores, and hyphens only/i,
        ),
      ).not.toBeInTheDocument()
    })

    it('keeps partial contact phone input non-blocking and allows clearing it', async () => {
      const user = userEvent.setup()
      renderRegisterUniversityRoute()

      await waitForWizardReady()

      await fillStepOne(user)
      await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))

      const phoneField = screen.getByLabelText(/Contact phone/i)
      await user.type(phoneField, '917')
      fireEvent.blur(phoneField)

      await waitFor(() =>
        expect(
          screen.queryByText(/Enter a valid phone number including country code/i),
        ).not.toBeInTheDocument(),
      )

      await user.click(phoneField)
      await user.keyboard('{Control>}a{/Control}{Backspace}')
      fireEvent.blur(phoneField)
      await waitFor(() =>
        expect(
          screen.queryByText(/Enter a valid phone number including country code/i),
        ).not.toBeInTheDocument(),
      )

      await user.type(phoneField, '9171234567')
      fireEvent.blur(phoneField)
      await waitFor(() =>
        expect(
          screen.queryByText(/Enter a valid phone number including country code/i),
        ).not.toBeInTheDocument(),
      )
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
      renderRegisterUniversityRoute()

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

    it('marks the work email field when the API reports a duplicate account', async () => {
      server.use(
        http.post(`${API_BASE}/api/v1/public/university-registration`, () =>
          HttpResponse.json(
            {
              error: {
                code: 'REGISTRANT_EMAIL_IN_USE',
                message: 'An account already exists with this email.',
              },
              requestId: 'test-request',
            },
            { status: 400 },
          ),
        ),
      )

      const user = userEvent.setup()
      renderRegisterUniversityRoute()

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

      const step2Button = screen.getAllByRole('button', { name: /Registrant/i })[0]
      await user.click(step2Button)

      const emailField = screen.getByLabelText(/Work email/i)
      await waitFor(() => expect(emailField).toHaveAttribute('aria-invalid', 'true'))

      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent(/An account already exists with this email/i)
    }, 30000)

    it('adds attachments through the dropzone input', async () => {
      const user = userEvent.setup()
      renderRegisterUniversityRoute()

      await waitForWizardReady()

      const dropzoneInput = screen.getByTestId('dropzone-input') as HTMLInputElement
      const pdfFile = new File(['hello'], 'proof.pdf', { type: 'application/pdf' })

      await user.upload(dropzoneInput, pdfFile)

      expect(screen.getByText(/proof.pdf/i)).toBeInTheDocument()
    })

    it('rejects unsupported files and announces an error', async () => {
      renderRegisterUniversityRoute()

      await waitForWizardReady()

      const dropzoneInput = screen.getByTestId('dropzone-input') as HTMLInputElement
      const invalidFile = new File(['oops'], 'document.doc', { type: 'application/msword' })

      fireEvent.change(dropzoneInput, { target: { files: [invalidFile] } })

      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent(/Please upload a .docx file instead of .doc/i)
    })

    it('toggles active state on drag events', async () => {
      renderRegisterUniversityRoute()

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
          HttpResponse.json(
            { allowed: false, requestId: 987, status: 'submitted' },
            { status: 200 },
          ),
        ),
      )

      const user = userEvent.setup()
      renderRegisterUniversityRoute()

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

      renderRegisterUniversityRoute()

      expect(
        await screen.findByText(
          /We couldn’t confirm your submission status right now/i,
          undefined,
          {
            timeout: 2000,
          },
        ),
      ).toBeInTheDocument()
      expect(
        await screen.findByRole('heading', { name: /Submit Your University for Review/i }),
      ).toBeInTheDocument()
    })
  },
)
