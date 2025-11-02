import type { ReactNode } from 'react'

import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { server } from '@/test/msw/server'
import { getTestApiBase } from '@/test/api'
import RegisterUniversityRoute from '@/routes/public/signup/register-university'
import { renderWithQueryClient } from '@/test/utils'

const API_BASE = getTestApiBase()
const navigateMock = vi.fn()
const invalidateMock = vi.fn().mockResolvedValue(undefined)
const clearCacheMock = vi.fn()
const routerStateMock = { location: { pathname: '/signup/university' } }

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

describe('Public university registration form', () => {
  beforeEach(() => {
    navigateMock.mockClear()
    invalidateMock.mockClear()
    clearCacheMock.mockClear()
  })

  it('renders the registration form with primary fields', () => {
    renderWithQueryClient(<RegisterUniversityRoute />)

    expect(
      screen.getByRole('heading', { name: /Submit your university for review/i }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText(/University name/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Official website/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Work email/i)).toBeInTheDocument()
  })

  it('submits the form and shows the confirmation summary', async () => {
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

    await user.type(screen.getByLabelText(/University name/i), 'Example University')
    await user.type(screen.getByLabelText(/Acronym/i), 'EU')
    await user.type(screen.getByLabelText(/Official website/i), 'https://example.edu')
    await user.type(screen.getByLabelText(/Street address/i), '123 Example Street')
    await user.type(screen.getByLabelText(/^City$/i), 'Metro City')
    await user.type(screen.getByLabelText(/^Country$/i), 'Philippines')
    await user.type(screen.getByLabelText(/Postal code/i), '1200')
    await user.type(screen.getByLabelText(/First name/i), 'Alex')
    await user.type(screen.getByLabelText(/Last name/i), 'Rivera')
    await user.type(screen.getByLabelText(/Job title/i), 'Director of Admissions')
    await user.type(screen.getByLabelText(/Work email/i), 'alex.rivera@example.edu')

    await user.click(
      screen.getByRole('checkbox', {
        name: /authorized to submit this registration/i,
      }),
    )
    await user.click(
      screen.getByRole('checkbox', {
        name: /agree to the proficiency terms/i,
      }),
    )

    await user.click(screen.getByRole('button', { name: /Submit for review/i }))

    await screen.findByText(/Request ID/i)
    expect(screen.getByText('#1234')).toBeInTheDocument()
    await waitFor(() => expect(submissionSpy).toHaveBeenCalled())
  })
})
