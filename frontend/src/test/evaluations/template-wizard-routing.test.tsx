import { createMemoryHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { http, HttpResponse } from 'msw'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, beforeEach } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'

import { resetServerState, server } from '../msw/server'

const API_BASE_URL = getTestApiBase()

function getSearchFromHref(href: string) {
  const queryIndex = href.indexOf('?')
  if (queryIndex === -1) return {}
  const params = new URLSearchParams(href.slice(queryIndex + 1))
  const result: Record<string, string> = {}
  params.forEach((value, key) => {
    result[key] = value
  })
  return result
}

describe('Evaluation template wizard routing', () => {
  beforeEach(() => {
    resetServerState()
  })

  function mockUniversityAdminSession() {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
        HttpResponse.json(
          {
            userId: 1,
            role: 'university_admin',
            tenantId: 1,
            redirectPath: '/university-admin/dashboard',
          },
          { status: 200 },
        ),
      ),
    )
  }

  it('toggles create mode via query params and preserves filters', async () => {
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: [
        '/university-admin/dashboard?view=evaluation_form&templateStatus=draft&templateSearch=Science',
      ],
    })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /create template/i }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/university-admin/dashboard')
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
        templateStatus: 'draft',
        templateSearch: 'Science',
        templateMode: 'create',
      })
    })

    expect(await screen.findByRole('heading', { name: /new evaluation template/i })).toBeVisible()

    await user.click(screen.getByRole('button', { name: /back to templates/i }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/university-admin/dashboard')
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
        templateStatus: 'draft',
        templateSearch: 'Science',
      })
    })
  })

  it('opens import mode from the list view and restores filters on exit', async () => {
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: [
        '/university-admin/dashboard?view=evaluation_form&templateStatus=active&templateSearch=Eng',
      ],
    })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /import form/i }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/university-admin/dashboard')
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
        templateStatus: 'active',
        templateSearch: 'Eng',
        templateMode: 'import',
      })
    })

    expect(
      await screen.findByRole('heading', { name: /import evaluation template/i }),
    ).toBeVisible()
    expect(await screen.findByRole('heading', { name: /upload template/i })).toBeVisible()

    await user.click(screen.getByRole('button', { name: /back to templates/i }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/university-admin/dashboard')
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
        templateStatus: 'active',
        templateSearch: 'Eng',
      })
    })
  })

  it('preloads and renders template data when deep-linking via query params', async () => {
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: [
        '/university-admin/dashboard?view=evaluation_form&templateMode=edit&templateId=1&templateStatus=active',
      ],
    })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    expect(await screen.findByRole('heading', { name: /edit evaluation template/i })).toBeVisible()

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /back to templates/i }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/university-admin/dashboard')
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
        templateStatus: 'active',
      })
    })
  })

  it('prompts for unsaved changes when leaving via the Back to templates action', async () => {
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: [
        '/university-admin/dashboard?view=evaluation_form&templateStatus=draft&templateSearch=Science',
      ],
    })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /create template/i }))
    await screen.findByRole('heading', { name: /new evaluation template/i })

    await user.type(screen.getByLabelText(/template name/i), 'Unsaved template')

    await user.click(screen.getByRole('button', { name: /back to templates/i }))

    const dialog = await screen.findByRole('dialog', { name: /leave the template builder/i })
    expect(within(dialog).getByText(/unsaved changes/i)).toBeVisible()

    await user.click(within(dialog).getByRole('button', { name: /leave without saving/i }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/university-admin/dashboard')
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
        templateStatus: 'draft',
        templateSearch: 'Science',
      })
    })
  })

  it('offers Save as draft from the unsaved prompt before leaving the wizard', async () => {
    mockUniversityAdminSession()
    const draftRequests: unknown[] = []
    server.use(
      http.post(`${API_BASE_URL}/api/v1/evaluations/templates`, async ({ request }) => {
        const payload = await request.json()
        draftRequests.push(payload)
        return HttpResponse.json(
          {
            id: 99,
            code: 'TMP-099',
            name: payload.name ?? 'Draft template',
            status: 'draft',
            intended_evaluator: payload.intended_evaluator ?? 'student',
            likert_scale: payload.likert_scale ?? '5_point',
            version: 1,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            activation_ready: false,
            activation_blockers: [],
            criteria: payload.criteria ?? [],
            questions: payload.questions ?? [],
            assigned_counts: null,
          },
          { status: 201 },
        )
      }),
    )

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: ['/university-admin/dashboard?view=evaluation_form&templateStatus=active'],
    })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /create template/i }))
    await screen.findByRole('heading', { name: /new evaluation template/i })

    await user.type(screen.getByLabelText(/template name/i), 'Draft exit template')

    await user.click(screen.getByRole('button', { name: /back to templates/i }))
    const dialog = await screen.findByRole('dialog', { name: /leave the template builder/i })

    await user.click(within(dialog).getByRole('button', { name: /save as draft and leave/i }))

    await waitFor(() => {
      expect(draftRequests.length).toBe(1)
    })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/university-admin/dashboard')
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
        templateStatus: 'active',
      })
    })
  })
})
