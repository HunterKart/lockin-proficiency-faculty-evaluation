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
  routerStateMock,
  selectComboboxOption,
  waitForWizardReady,
  setupRegisterUniversitySuite,
} from './register-university.helpers'

describe(
  'Public university registration wizard - navigation and reset behavior',
  { timeout: 30000 },
  () => {
    setupRegisterUniversitySuite()

    it('warns when street duplicates other address fields and cleans the preview', async () => {
      const user = userEvent.setup()
      renderRegisterUniversityRoute()

      await waitForWizardReady()

      await fillStepOne(user, { state: 'Cebu', city: 'Mandaue City' })
      const streetInput = screen.getByLabelText(/Street address/i)
      await user.clear(streetInput)
      await user.type(streetInput, 'Camino Vicinal St, Mandaue City, 6014, Cebu')
      fireEvent.blur(streetInput)
      const postalInput = screen.getByLabelText(/Postal code/i)
      await user.clear(postalInput)
      await user.type(postalInput, '6014')

      await waitFor(() =>
        expect(
          screen.getByText(
            /We’ll automatically remove duplicate city, province, country, or postal code details/i,
          ),
        ).toBeInTheDocument(),
      )

      await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
      await fillStepTwo(user)
      await user.click(screen.getByRole('button', { name: /Review details/i }))

      expect(
        screen.getByText('Camino Vicinal St, Mandaue City, Cebu, Philippines, 6014'),
      ).toBeInTheDocument()
    })

    it('does not warn when street contains unique content or embedded postal numbers', async () => {
      const user = userEvent.setup()
      renderRegisterUniversityRoute()

      await waitForWizardReady()

      await user.type(screen.getByLabelText(/University name/i), 'Sample University')
      await user.type(screen.getByLabelText(/Street address/i), '123 Example Blvd Unit 6014A')
      const streetInput = screen.getByLabelText(/Street address/i)
      fireEvent.blur(streetInput)
      await selectComboboxOption(user, 'country-combobox-trigger', 'Philippines')
      await selectComboboxOption(user, 'state-combobox-trigger', 'Metro Manila')
      await selectComboboxOption(user, 'city-combobox-trigger', 'Makati City')
      await user.type(screen.getByLabelText(/Postal code/i), '6014')

      await waitFor(() =>
        expect(
          screen.queryByText(
            /We’ll automatically remove duplicate city, province, country, or postal code details/i,
          ),
        ).not.toBeInTheDocument(),
      )
    })

    it('keeps preview labels aligned and values wrapping with long strings', async () => {
      const user = userEvent.setup()
      renderRegisterUniversityRoute()

      await waitForWizardReady()

      const longWebsite =
        'https://example-university-with-a-very-long-domain-name-and-path.edu/admissions/2025/apply-now'
      await user.type(screen.getByLabelText(/University name/i), 'Wide Horizon University')
      await user.type(screen.getByLabelText(/Official website/i), longWebsite)
      await user.type(screen.getByLabelText(/Street address/i), '123 Heritage Blvd')
      await selectComboboxOption(user, 'country-combobox-trigger', 'Philippines')
      await selectComboboxOption(user, 'state-combobox-trigger', 'Metro Manila')
      await selectComboboxOption(user, 'city-combobox-trigger', 'Quezon City')
      await user.type(screen.getByLabelText(/Postal code/i), '6100')

      await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
      await fillStepTwo(user)
      await user.click(screen.getByRole('button', { name: /Review details/i }))

      const websiteValue = screen.getByText(longWebsite)
      const websiteContainer = websiteValue.closest('dd')
      expect(websiteContainer).toHaveClass('break-words')
      const label = screen.getByText(/^Website$/i)
      expect(label).toHaveClass('w-40')
    }, 30000)

    it('keeps checkbox labels clickable and consistent', async () => {
      const user = userEvent.setup()
      renderRegisterUniversityRoute()

      await waitForWizardReady()

      await fillStepOne(user)
      await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
      await fillStepTwo(user)
      await user.click(screen.getByRole('button', { name: /Review details/i }))

      const authorityCheckbox = screen.getByRole('checkbox', {
        name: /I confirm that I am authorized/i,
      }) as HTMLInputElement
      const authorityLabel = screen.getByText(/I confirm that I am authorized/i)
      expect(authorityCheckbox).not.toBeChecked()
      await user.click(authorityLabel)
      expect(authorityCheckbox).toBeChecked()

      const termsCheckbox = screen.getByRole('checkbox', {
        name: /I have read and agreed/i,
      }) as HTMLInputElement
      const termsLabel = screen.getByText(/I have read and agreed to Proficiency’s/i)
      expect(termsCheckbox).not.toBeChecked()
      await user.click(termsLabel)
      expect(termsCheckbox).toBeChecked()
    }, 30000)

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
      renderRegisterUniversityRoute()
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
    }, 30000)

    it('falls back to the stored origin when browser history cannot go back', async () => {
      routerStateMock.location.state = { from: '/signup' }
      const historyBackSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {})
      const historyLengthSpy = vi.spyOn(window.history, 'length', 'get').mockReturnValue(1)
      const user = userEvent.setup()

      renderRegisterUniversityRoute()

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

      renderRegisterUniversityRoute()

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
      const view = renderRegisterUniversityRoute()

      await waitForWizardReady()

      await fillStepOne(user)
      await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
      expect(
        screen.getByRole('heading', { level: 2, name: /Personal details/i }),
      ).toBeInTheDocument()

      view.unmount()

      renderRegisterUniversityRoute()
      await waitForWizardReady()
      expect(screen.getByLabelText(/University name/i)).toHaveValue('')
      expect(screen.getByRole('heading', { level: 2, name: /University/i })).toBeInTheDocument()
    })
  },
)
