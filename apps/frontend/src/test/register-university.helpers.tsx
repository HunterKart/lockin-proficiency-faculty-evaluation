import { useEffect, type ReactNode } from 'react'

import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, vi } from 'vitest'

import RegisterUniversityRoute from '@/routes/public/signup/register-university'
import { getTestApiBase } from '@/test/api'
import { server } from '@/test/msw/server'
import { renderWithQueryClient } from '@/test/utils'

export const API_BASE = getTestApiBase()
export const navigateMock = vi.fn()
export const invalidateMock = vi.fn().mockResolvedValue(undefined)
export const clearCacheMock = vi.fn()
export const routerStateMock = {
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

export const selectComboboxOption = async (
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

export const fillStepOne = async (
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

export const fillStepTwo = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByLabelText(/University\/School ID/i), '2025ADM001')
  await user.type(screen.getByLabelText(/^First name/i), 'Alex')
  await user.type(screen.getByLabelText(/Middle name/i), 'Reyes')
  await user.type(screen.getByLabelText(/^Last name/i), 'Rivera')
  await user.type(screen.getByLabelText(/Job title/i), 'Director of Admissions')
  await user.type(screen.getByLabelText(/Work email/i), 'alex.rivera@example.edu')
  await user.type(screen.getByLabelText(/Contact phone/i), '9171234567')
}

export const waitForWizardReady = () =>
  screen.findByRole('heading', { name: /Submit Your University for Review/i })

export function renderRegisterUniversityRoute(
  queryClient?: Parameters<typeof renderWithQueryClient>[1],
) {
  return renderWithQueryClient(<RegisterUniversityRoute />, queryClient)
}

export function setupRegisterUniversitySuite() {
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
}
