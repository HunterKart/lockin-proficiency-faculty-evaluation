import { createBrowserHistory, createMemoryHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { http, HttpResponse } from 'msw'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'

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

function createBrowserHistoryWithEntry(entry: string) {
  window.history.replaceState({}, '', entry)
  return createBrowserHistory()
}

async function fillLikertPrompts(user: ReturnType<typeof userEvent.setup>) {
  const fields = screen.getAllByLabelText(/likert question/i)
  for (const [index, field] of fields.entries()) {
    const node = field as HTMLTextAreaElement
    if (!node.value.trim()) {
      await user.type(field, `Likert prompt ${index + 1}`)
    }
  }
}

async function removeBlankEntriesAndContinue(user: ReturnType<typeof userEvent.setup>) {
  let dialog: HTMLElement | null = null
  try {
    dialog = await screen.findByRole(
      'dialog',
      { name: /remove blank question entries/i },
      { timeout: 1500 },
    )
  } catch {
    dialog = null
  }

  if (!dialog) {
    return
  }

  await user.click(
    within(dialog).getByRole('button', { name: /remove blank entries and continue/i }),
  )
}

describe('Evaluation template wizard routing', () => {
  beforeEach(() => {
    resetServerState()
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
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

  it('shows a low-weight helper when a criterion weight is below 5%', async () => {
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: ['/university-admin/dashboard?view=evaluation_form&templateStatus=draft'],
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

    await user.type(screen.getByLabelText(/template name/i), 'Low weight helper')
    await user.click(screen.getByRole('button', { name: /next/i }))

    const weightInputs = await screen.findAllByLabelText(/weight %/i)
    await user.clear(weightInputs[0])
    await user.type(weightInputs[0], '4')

    expect(
      await screen.findByText(/weights below 5% are uncommon, but still allowed/i),
    ).toBeVisible()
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

    await user.click(within(dialog).getByRole('button', { name: /discard changes/i }))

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

    await user.click(within(dialog).getByRole('button', { name: /save as draft/i }))
    await removeBlankEntriesAndContinue(user)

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

  it('saves the template and returns to the list without showing the unsaved dialog', async () => {
    mockUniversityAdminSession()
    const createRequests: unknown[] = []
    server.use(
      http.post(`${API_BASE_URL}/api/v1/evaluations/templates`, async ({ request }) => {
        const payload = await request.json()
        createRequests.push(payload)
        return HttpResponse.json(
          {
            id: 101,
            code: 'TMP-101',
            name: payload.name ?? 'New template',
            status: 'active',
            intended_evaluator: payload.intended_evaluator ?? 'student',
            likert_scale: payload.likert_scale ?? '5_point',
            version: 1,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            activation_ready: true,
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
      initialEntries: ['/university-admin/dashboard?view=evaluation_form'],
    })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    const user = userEvent.setup()
    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })

    await user.click(screen.getByRole('button', { name: /create template/i }))
    await screen.findByRole('heading', { name: /new evaluation template/i })
    await user.type(screen.getByLabelText(/template name/i), 'Saved template')

    await user.click(screen.getByRole('button', { name: /^next$/i }))
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    await fillLikertPrompts(user)
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    await user.click(screen.getByRole('button', { name: /^next$/i }))

    await user.click(screen.getByRole('button', { name: /save template/i }))
    await removeBlankEntriesAndContinue(user)

    await waitFor(() => {
      expect(createRequests.length).toBe(1)
    })

    expect(
      screen.queryByRole('dialog', { name: /leave the template builder/i }),
    ).not.toBeInTheDocument()

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/university-admin/dashboard')
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
      })
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateMode')
    })
  }, 30000)

  it('cleans wizard params when navigating via the sidebar', async () => {
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: [
        '/university-admin/dashboard?view=evaluation_form&templateMode=create&templateStatus=draft&templateSearch=Science',
      ],
    })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /new evaluation template/i }, { timeout: 5000 })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /^dashboard$/i }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/university-admin/dashboard')
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'home',
      })
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateMode')
    })
  })

  it('resets view-local params when switching to Evaluation Form from another view', async () => {
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: [
        '/university-admin/dashboard?view=evaluation_assignment&templateMode=edit&templateId=999',
      ],
    })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /scheduled & active windows/i }, { timeout: 5000 })

    const user = userEvent.setup()
    await user.click(screen.getByRole('link', { name: /evaluation form/i }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/university-admin/dashboard')
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
      })
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateMode')
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateId')
    })
  })

  it('blocks sidebar navigation when the wizard is dirty and proceeds to the target after leaving', async () => {
    vi.stubGlobal('__ENABLE_GUARDS_IN_TEST__', true)
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createBrowserHistoryWithEntry(
      '/university-admin/dashboard?view=evaluation_form',
    )
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /create template/i }))
    await screen.findByRole('heading', { name: /new evaluation template/i })
    await user.type(screen.getByLabelText(/template name/i), 'Dirty template')
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /save as draft and exit/i })).toBeEnabled()
    })

    await user.click(screen.getByRole('link', { name: /evaluation assignment/i }))

    const dialog = await screen.findByRole('dialog', { name: /leave the template builder/i })
    expect(dialog).toBeVisible()
    expect(getSearchFromHref(router.state.location.href)).toMatchObject({
      view: 'evaluation_form',
    })

    await user.click(within(dialog).getByRole('button', { name: /discard changes/i }))

    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_assignment',
      })
    })
  })

  it('blocks sidebar navigation from the wizard even before edits', async () => {
    vi.stubGlobal('__ENABLE_GUARDS_IN_TEST__', true)
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createBrowserHistoryWithEntry(
      '/university-admin/dashboard?view=evaluation_form&templateMode=create',
    )
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /new evaluation template/i }, { timeout: 5000 })

    const user = userEvent.setup()
    await user.click(screen.getByRole('link', { name: /evaluation assignment/i }))

    const dialog = await screen.findByRole('dialog', { name: /leave the template builder/i })
    expect(dialog).toBeVisible()
    expect(getSearchFromHref(router.state.location.href)).toMatchObject({
      view: 'evaluation_form',
      templateMode: 'create',
    })
  })

  it('saves draft and navigates to the originally clicked destination', async () => {
    vi.stubGlobal('__ENABLE_GUARDS_IN_TEST__', true)
    mockUniversityAdminSession()
    const draftRequests: unknown[] = []
    server.use(
      http.post(`${API_BASE_URL}/api/v1/evaluations/templates`, async ({ request }) => {
        const payload = await request.json()
        draftRequests.push(payload)
        return HttpResponse.json(
          {
            id: 100,
            code: 'TMP-100',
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
    const history = createBrowserHistoryWithEntry(
      '/university-admin/dashboard?view=evaluation_form',
    )
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /create template/i }))
    await screen.findByRole('heading', { name: /new evaluation template/i })
    await user.type(screen.getByLabelText(/template name/i), 'Sidebar draft')
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /save as draft and exit/i })).toBeEnabled()
    })

    await user.click(screen.getByRole('link', { name: /evaluation assignment/i }))

    const dialog = await screen.findByRole('dialog', { name: /leave the template builder/i })
    await user.click(within(dialog).getByRole('button', { name: /save as draft/i }))
    await removeBlankEntriesAndContinue(user)

    await waitFor(() => {
      expect(draftRequests.length).toBe(1)
    })
    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_assignment',
      })
    })
  })

  it('does not navigate away when draft saving fails', async () => {
    vi.stubGlobal('__ENABLE_GUARDS_IN_TEST__', true)
    mockUniversityAdminSession()
    server.use(
      http.post(`${API_BASE_URL}/api/v1/evaluations/templates`, () =>
        HttpResponse.json(
          {
            error: { code: 'TEMPLATE_VALIDATION_ERROR', message: 'Invalid template data.' },
          },
          { status: 422 },
        ),
      ),
    )

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createBrowserHistoryWithEntry(
      '/university-admin/dashboard?view=evaluation_form',
    )
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /create template/i }))
    await screen.findByRole('heading', { name: /new evaluation template/i })
    await user.type(screen.getByLabelText(/template name/i), 'Sidebar draft failure')
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /save as draft and exit/i })).toBeEnabled()
    })

    await user.click(screen.getByRole('link', { name: /evaluation assignment/i }))

    const dialog = await screen.findByRole('dialog', { name: /leave the template builder/i })
    await user.click(within(dialog).getByRole('button', { name: /save as draft/i }))
    await removeBlankEntriesAndContinue(user)

    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
      })
    })
    expect(screen.getByRole('dialog', { name: /leave the template builder/i })).toBeInTheDocument()
  })
})
