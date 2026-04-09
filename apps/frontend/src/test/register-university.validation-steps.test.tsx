import { screen, waitFor } from '@testing-library/react'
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
  selectComboboxOption,
  waitForWizardReady,
  setupRegisterUniversitySuite,
} from './register-university.helpers'

describe(
  'Public university registration wizard - validation and step progression',
  { timeout: 30000 },
  () => {
    setupRegisterUniversitySuite()

    it('keeps the wizard context visible while moving through steps', async () => {
      const user = userEvent.setup()
      renderRegisterUniversityRoute()

      await waitForWizardReady()

      expect(
        screen.getByText(/Our Platform Admin team reviews every submission/i),
      ).toBeInTheDocument()

      await fillStepOne(user)
      await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
      expect(screen.getByRole('button', { name: /Step 2/i })).toBeInTheDocument()
      expect(
        screen.getByRole('heading', { level: 2, name: /Personal Details/i }),
      ).toBeInTheDocument()
    })

    it('focuses the first invalid field when attempting to continue with errors', async () => {
      const user = userEvent.setup()
      renderRegisterUniversityRoute()

      await waitForWizardReady()

      const universityInput = screen.getByLabelText(/University name/i)
      await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))

      await waitFor(() => expect(universityInput).toHaveFocus())
    })

    it('shows friendly messages for short university names and long postal codes', async () => {
      const user = userEvent.setup()
      renderRegisterUniversityRoute()

      await waitForWizardReady()

      await user.type(screen.getByLabelText(/University name/i), 'A')
      await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
      expect(
        await screen.findByText(/University name must be at least 2 characters/i),
      ).toBeInTheDocument()

      await user.clear(screen.getByLabelText(/University name/i))
      await user.type(screen.getByLabelText(/University name/i), 'Example University of Learning')
      await user.type(screen.getByLabelText(/Street address/i), '123 Example Street')
      await selectComboboxOption(user, 'country-combobox-trigger', 'Philippines')
      await selectComboboxOption(user, 'state-combobox-trigger', 'Metro Manila')
      await selectComboboxOption(user, 'city-combobox-trigger', 'Makati City')
      const postalField = screen.getByLabelText(/Postal code/i)
      await user.clear(postalField)
      await user.type(postalField, '123456789012345678901')

      await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
      expect(
        await screen.findByText(/Postal code must be 20 characters or fewer/i),
      ).toBeInTheDocument()
    })

    it('deduplicates countries that share the same ISO code', async () => {
      server.use(
        http.get(`${API_BASE}/api/v1/geo/countries`, () =>
          HttpResponse.json(
            [
              { code: 'PH', name: 'Philippines' },
              { code: ' ph ', name: 'Philippines Duplicate' },
              { code: 'SG', name: 'Singapore' },
            ],
            { status: 200 },
          ),
        ),
      )

      const user = userEvent.setup()
      renderRegisterUniversityRoute()

      await waitForWizardReady()

      const trigger = await screen.findByTestId('country-combobox-trigger')
      await user.click(trigger)

      const options = await screen.findAllByRole('option', { name: 'Philippines' })
      expect(options).toHaveLength(1)
      expect(screen.queryByRole('option', { name: 'Philippines Duplicate' })).toBeNull()
    })

    it('retains values while navigating between steps in a single visit', async () => {
      const user = userEvent.setup()
      renderRegisterUniversityRoute()

      await waitForWizardReady()

      await fillStepOne(user)
      await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
      const [stepOneButton] = screen.getAllByRole('button', { name: /University details/i })
      await user.click(stepOneButton)

      expect(screen.getByLabelText(/University name/i)).toHaveValue(
        'Example University of Learning',
      )
    })

    it('prevents moving to the next step until required fields are filled', async () => {
      const user = userEvent.setup()
      renderRegisterUniversityRoute()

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
      renderRegisterUniversityRoute()

      await waitForWizardReady()
      await fillStepOne(user)
      await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
      await fillStepTwo(user)
      await user.click(screen.getByRole('button', { name: /Review details/i }))

      expect(
        await screen.findByRole('heading', { name: /University Details/i }),
      ).toBeInTheDocument()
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
      expect(payload.countryIso2).toBe('PH')
      expect(payload.stateId).toBe('1')
      expect(payload.cityId).toBe('102')
      expect(payload.registrantPhone).toBe('+639171234567')
      expect(payload.registrantSchoolId).toBe('2025ADM001')
      expect(payload.registrantUsername).toBeUndefined()
      if (payload.verificationToken) {
        expect(payload.verificationToken).toBe('test-token')
      }
    })
  },
)
