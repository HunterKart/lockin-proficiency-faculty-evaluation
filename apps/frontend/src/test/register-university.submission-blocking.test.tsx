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
  waitForWizardReady,
  setupRegisterUniversitySuite,
} from './register-university.helpers'

describe(
  'Public university registration wizard - submission and blocking states',
  { timeout: 30000 },
  () => {
    setupRegisterUniversitySuite()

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
      const { queryClient, unmount } = renderRegisterUniversityRoute()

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
          HttpResponse.json(
            { allowed: false, requestId: 555, status: 'submitted' },
            { status: 200 },
          ),
        ),
      )

      unmount()
      renderRegisterUniversityRoute(queryClient)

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
      const { queryClient, unmount } = renderRegisterUniversityRoute()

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
      renderRegisterUniversityRoute(queryClient)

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
      renderRegisterUniversityRoute()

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
  },
)
