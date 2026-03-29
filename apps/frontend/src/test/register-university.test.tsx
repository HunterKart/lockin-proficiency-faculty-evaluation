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
  location: { pathname: '/signup/register-university', state: undefined as unknown },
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
  useBlocker: () => ({
    status: 'unblocked',
    proceed: vi.fn(),
    reset: vi.fn(),
  }),
}))

vi.mock('@marsidev/react-turnstile', () => ({
  Turnstile: ({ onSuccess }: { onSuccess?: (token: string) => void }) => {
    useEffect(() => {
      onSuccess?.('test-token')
    }, [onSuccess])
    return <div data-testid="turnstile" />
  },
}))

const selectComboboxOption = async (
  user: ReturnType<typeof userEvent.setup>,
  triggerTestId: string,
  optionLabel: RegExp | string,
) => {
  const trigger = await screen.findByTestId(triggerTestId)
  await user.click(trigger)
  const option = await screen.findByRole('option', { name: optionLabel })
  await user.click(option)
}

type GeoOverrides = {
  country?: string
  state?: string | null
  city?: string
}

const fillStepOne = async (
  user: ReturnType<typeof userEvent.setup>,
  overrides: GeoOverrides = {},
) => {
  const { country = 'Philippines', state = 'Metro Manila', city = 'Makati City' } = overrides
  await user.type(screen.getByLabelText(/University name/i), 'Example University of Learning')
  await user.type(screen.getByLabelText(/Official website/i), 'example.edu')
  await user.type(screen.getByLabelText(/Street address/i), '123 Example Street')
  await selectComboboxOption(user, 'country-combobox-trigger', country)
  if (state) {
    await selectComboboxOption(user, 'state-combobox-trigger', state)
    await waitFor(() => {
      const cityTrigger = screen.getByTestId('city-combobox-trigger')
      expect(cityTrigger).not.toHaveAttribute('disabled')
    })
  }
  await selectComboboxOption(user, 'city-combobox-trigger', city)
  await user.type(screen.getByLabelText(/Postal code/i), '6000')
}

const fillStepTwo = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByLabelText(/University\/School ID/i), '2025ADM001')
  await user.type(screen.getByLabelText(/^First name/i), 'Alex')
  await user.type(screen.getByLabelText(/Middle name/i), 'Reyes')
  await user.type(screen.getByLabelText(/^Last name/i), 'Rivera')
  await user.type(screen.getByLabelText(/Job title/i), 'Director of Admissions')
  await user.type(screen.getByLabelText(/Work email/i), 'alex.rivera@example.edu')
  await user.type(screen.getByLabelText(/Contact phone/i), '9171234567')
}

const waitForWizardReady = () => screen.findByText(/Your entries are not saved/i)

describe('Public university registration wizard', { timeout: 30000 }, () => {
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
    renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()

    const trigger = await screen.findByTestId('country-combobox-trigger')
    await user.click(trigger)

    const options = await screen.findAllByRole('option', { name: 'Philippines' })
    expect(options).toHaveLength(1)
    expect(screen.queryByRole('option', { name: 'Philippines Duplicate' })).toBeNull()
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

  it('blocks immediately after submission when returning to the route', async () => {
    const submissionSpy = vi.fn()

    server.use(
      http.post(`${API_BASE}/api/v1/public/university-registration`, async ({ request }) => {
        const formData = await request.formData()
        submissionSpy(Object.fromEntries(formData.entries()))
        return HttpResponse.json(
          {
            requestId: 555,
            status: 'submitted',
            reviewEta: 'within two to three business days',
          },
          { status: 201 },
        )
      }),
    )

    const user = userEvent.setup()
    const { queryClient, unmount } = renderWithQueryClient(<RegisterUniversityRoute />)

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
    await screen.findByText(/Thank you for submitting your registration/i)

    await waitFor(() => expect(submissionSpy).toHaveBeenCalledTimes(1))

    server.use(
      http.get(`${API_BASE}/api/v1/public/university-registration/status`, () =>
        HttpResponse.json({ allowed: false, requestId: 555, status: 'submitted' }, { status: 200 }),
      ),
    )

    unmount()
    renderWithQueryClient(<RegisterUniversityRoute />, queryClient)

    await waitFor(() =>
      expect(screen.getByText(/We already have your registration/i)).toBeInTheDocument(),
    )
    await waitFor(() => expect(screen.getByText(/#555/)).toBeInTheDocument())
    const contactButton = screen.getByRole('button', { name: /Contact us/i })
    await user.click(contactButton)
    expect(navigateMock).toHaveBeenCalledWith({ to: publicPaths.contact })
  }, 30000)

  it('keeps blocking state even when status checks fail after submission', async () => {
    const submissionSpy = vi.fn()

    server.use(
      http.post(`${API_BASE}/api/v1/public/university-registration`, async ({ request }) => {
        const formData = await request.formData()
        submissionSpy(Object.fromEntries(formData.entries()))
        return HttpResponse.json(
          {
            requestId: 777,
            status: 'submitted',
            reviewEta: 'within two to three business days',
          },
          { status: 201 },
        )
      }),
    )

    const user = userEvent.setup()
    const { queryClient, unmount } = renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()
    await fillStepOne(user)
    await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
    await fillStepTwo(user)
    await user.click(screen.getByRole('button', { name: /Review details/i }))
    await user.click(screen.getByRole('checkbox', { name: /authorized/i }))
    await user.click(screen.getByRole('checkbox', { name: /terms and conditions/i }))
    await user.click(screen.getByRole('button', { name: /Submit for review/i }))

    await screen.findByText(/Thank you for submitting your registration/i)

    await waitFor(() => expect(submissionSpy).toHaveBeenCalledTimes(1))

    server.use(
      http.get(`${API_BASE}/api/v1/public/university-registration/status`, () =>
        HttpResponse.json({ error: { message: 'oops' } }, { status: 500 }),
      ),
    )

    unmount()
    renderWithQueryClient(<RegisterUniversityRoute />, queryClient)

    await waitFor(() =>
      expect(screen.getByText(/We already have your registration/i)).toBeInTheDocument(),
    )
    expect(screen.getByText(/#777/)).toBeInTheDocument()
  })

  it('offers a Contact us action in the post-submission dialog', async () => {
    const submissionSpy = vi.fn()

    server.use(
      http.post(`${API_BASE}/api/v1/public/university-registration`, async ({ request }) => {
        const formData = await request.formData()
        submissionSpy(Object.fromEntries(formData.entries()))
        return HttpResponse.json(
          {
            requestId: 1001,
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
    await user.click(screen.getByRole('checkbox', { name: /authorized/i }))
    await user.click(screen.getByRole('checkbox', { name: /terms and conditions/i }))
    await user.click(screen.getByRole('button', { name: /Submit for review/i }))

    await waitFor(() => expect(submissionSpy).toHaveBeenCalledTimes(1))
    const dialogContactButton = await screen.findByRole('button', { name: /Contact us/i })
    await user.click(dialogContactButton)
    expect(navigateMock).toHaveBeenCalledWith({ to: publicPaths.contact })
  })

  it('warns when street duplicates other address fields and cleans the preview', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<RegisterUniversityRoute />)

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
    renderWithQueryClient(<RegisterUniversityRoute />)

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
    renderWithQueryClient(<RegisterUniversityRoute />)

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
    renderWithQueryClient(<RegisterUniversityRoute />)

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
  }, 30000)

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
    expect(screen.getByRole('heading', { level: 2, name: /Personal details/i })).toBeInTheDocument()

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

  it('organizes step two into personal, role/contact, and account sections', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()

    await fillStepOne(user)
    await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))

    expect(screen.getByRole('heading', { level: 2, name: /Personal details/i })).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { level: 2, name: /Role and contact information/i }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: /Account setup/i })).toBeInTheDocument()
    expect(screen.getByLabelText(/^Username/i)).toHaveAttribute('readonly')
    expect(screen.getByRole('button', { name: /Review details/i })).toBeInTheDocument()
  })

  it('generates username suggestions for short numeric school IDs without repeated digits', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()
    await fillStepOne(user)
    await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))

    const schoolIdField = screen.getByLabelText(/University\/School ID/i)
    await user.type(schoolIdField, '2')

    await waitFor(() => expect(screen.getByLabelText(/^Username/i)).toHaveValue('eul-2000'))
  })

  it('shows friendly validation messages for email and University/School ID', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()

    await fillStepOne(user)
    await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))
    await fillStepTwo(user)

    const emailField = screen.getByLabelText(/Work email/i)
    await user.clear(emailField)
    await user.type(emailField, 'alex.rivera@')

    const schoolIdField = screen.getByLabelText(/University\/School ID/i)
    await user.clear(schoolIdField)
    await user.type(schoolIdField, 'invalid-001')

    await user.click(screen.getByRole('button', { name: /Review details/i }))

    expect(await screen.findByText(/Enter a valid email address/i)).toBeInTheDocument()
    expect(
      screen.getByText(/University\/School ID must contain letters and numbers only/i),
    ).toBeInTheDocument()
  }, 25000)

  it('validates the contact phone input and allows clearing it', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<RegisterUniversityRoute />)

    await waitForWizardReady()

    await fillStepOne(user)
    await user.click(screen.getByRole('button', { name: /Continue to registrant/i }))

    const phoneField = screen.getByLabelText(/Contact phone/i)
    const jobField = screen.getByLabelText(/Job title/i)
    await user.type(phoneField, '917')
    await user.click(jobField)

    expect(
      await screen.findByText(/Enter a valid phone number including country code/i),
    ).toBeInTheDocument()

    await user.click(phoneField)
    await user.clear(phoneField)
    await user.click(jobField)
    await waitFor(() =>
      expect(
        screen.queryByText(/Enter a valid phone number including country code/i),
      ).not.toBeInTheDocument(),
    )

    await user.click(phoneField)
    await user.type(phoneField, '9171234567')
    await user.click(jobField)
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

    const step2Button = screen.getAllByRole('button', { name: /Registrant/i })[0]
    await user.click(step2Button)

    const emailField = screen.getByLabelText(/Work email/i)
    await waitFor(() => expect(emailField).toHaveAttribute('aria-invalid', 'true'))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/An account already exists with this email/i)
  }, 30000)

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
      await screen.findByText(/We couldn’t confirm your submission status right now/i, undefined, {
        timeout: 2000,
      }),
    ).toBeInTheDocument()
    expect(await screen.findByText(/Your entries are not saved/i)).toBeInTheDocument()
  })
})
