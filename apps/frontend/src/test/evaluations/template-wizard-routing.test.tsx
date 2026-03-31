import { createBrowserHistory, createMemoryHistory } from '@tanstack/react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { http, HttpResponse } from 'msw'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'
import { createDeferred } from '@/test/deferred'
import { createTestQueryClient } from '@/test/utils'

import { resetServerState, server } from '../msw/server'

const API_BASE_URL = getTestApiBase()
const ROUTING_STARTUP_TIMEOUT_MS = 10000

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

describe('Evaluation template wizard routing', { timeout: 90000 }, () => {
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

  it('toggles create mode via query params and cleans legacy list filters', async () => {
    mockUniversityAdminSession()
    const queryClient = createTestQueryClient()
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

    await screen.findByRole(
      'heading',
      { name: /evaluation templates/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )
    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
      })
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateStatus')
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateSearch')
    })
    expect(screen.getByPlaceholderText(/search by name or code/i)).toHaveValue('Science')

    const user = userEvent.setup()
    await user.click(screen.getAllByRole('button', { name: /create template/i })[0])

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/university-admin/dashboard')
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
        templateMode: 'create',
      })
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateStatus')
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateSearch')
    })

    expect(await screen.findByRole('heading', { name: /new evaluation template/i })).toBeVisible()

    await user.click(screen.getByRole('button', { name: /back to templates/i }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/university-admin/dashboard')
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
      })
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateMode')
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateStatus')
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateSearch')
    })
  })

  it('opens import mode from the list view and keeps list filters local-only', async () => {
    mockUniversityAdminSession()
    const queryClient = createTestQueryClient()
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

    await screen.findByRole(
      'heading',
      { name: /evaluation templates/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /import form/i }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/university-admin/dashboard')
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
        templateMode: 'import',
      })
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateStatus')
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateSearch')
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
      })
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateMode')
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateStatus')
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateSearch')
    })
  })

  it('keeps filter changes local and avoids full-list loading swap on refetch', async () => {
    mockUniversityAdminSession()
    const activeTemplatesResponseGate = createDeferred<void>()
    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/templates`, async ({ request }) => {
        const url = new URL(request.url)
        const status = url.searchParams.get('status') ?? 'all'

        if (status === 'active') {
          await activeTemplatesResponseGate.promise
          return HttpResponse.json(
            {
              data: [
                {
                  id: 701,
                  code: 'TMP-701',
                  name: 'Active Physics Template',
                  intended_evaluator: 'student',
                  status: 'active',
                  likert_scale: '5_point',
                  version: 1,
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                  assigned_counts: { active: 0, scheduled: 0 },
                },
              ],
              pagination: {
                page: 1,
                page_size: 5,
                total_items: 1,
                total_pages: 1,
              },
              summary: {
                total: 1,
                draft: 0,
                active: 1,
                assigned: 0,
                archived: 0,
              },
            },
            { status: 200 },
          )
        }

        return HttpResponse.json(
          {
            data: [
              {
                id: 700,
                code: 'TMP-700',
                name: 'Legacy Draft Template',
                intended_evaluator: 'student',
                status: 'draft',
                likert_scale: '5_point',
                version: 1,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                assigned_counts: { active: 0, scheduled: 0 },
              },
            ],
            pagination: {
              page: 1,
              page_size: 5,
              total_items: 1,
              total_pages: 1,
            },
            summary: {
              total: 1,
              draft: 1,
              active: 0,
              assigned: 0,
              archived: 0,
            },
          },
          { status: 200 },
        )
      }),
    )

    const queryClient = createTestQueryClient()
    const history = createMemoryHistory({
      initialEntries: ['/university-admin/dashboard?view=evaluation_form'],
    })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole(
      'heading',
      { name: /evaluation templates/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )
    await screen.findAllByText('Legacy Draft Template')

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /filter by status/i }))
    await user.click(await screen.findByRole('menuitem', { name: /^Active$/i }))

    expect(screen.queryByText('Loading evaluation templates…')).not.toBeInTheDocument()
    expect(screen.getAllByText('Legacy Draft Template').length).toBeGreaterThan(0)

    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
      })
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateStatus')
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateSearch')
    })

    activeTemplatesResponseGate.resolve()

    expect((await screen.findAllByText('Active Physics Template')).length).toBeGreaterThan(0)
  })

  it('shows a low-weight helper when a criterion weight is below 5%', async () => {
    mockUniversityAdminSession()
    const queryClient = createTestQueryClient()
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
    const queryClient = createTestQueryClient()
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
      })
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateStatus')
    })
  })

  it('blocks direct edit routes when the loaded template has an active linked assignment', async () => {
    mockUniversityAdminSession()
    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/templates/1`, () =>
        HttpResponse.json(
          {
            id: 1,
            code: 'STU-001',
            name: 'Student Faculty Evaluation',
            status: 'assigned',
            intended_evaluator: 'student',
            likert_scale: '5_point',
            version: 1,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            activation_ready: true,
            activation_blockers: [],
            assigned_counts: { active: 1, scheduled: 0 },
            can_edit: false,
            can_archive: false,
            edit_lock_message: 'Edit unavailable while a linked assignment is active.',
            archive_lock_message: 'Archive unavailable while this template is in use.',
            criteria: [
              {
                id: 11,
                title: 'Instruction Clarity',
                description: null,
                weight_pct: 100,
                order_index: 0,
              },
            ],
            questions: [
              {
                id: 101,
                criterion_id: 11,
                type: 'likert',
                prompt: 'Explains objectives clearly',
                placeholder: null,
                is_required: true,
                order_index: 0,
              },
            ],
          },
          { status: 200 },
        ),
      ),
    )

    const queryClient = createTestQueryClient()
    const history = createMemoryHistory({
      initialEntries: [
        '/university-admin/dashboard?view=evaluation_form&templateMode=edit&templateId=1',
      ],
    })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    expect(await screen.findByRole('heading', { name: /edit evaluation template/i })).toBeVisible()
    expect(
      await screen.findByText(/edit unavailable while a linked assignment is active\./i),
    ).toBeVisible()
    expect(screen.queryByLabelText(/template name/i)).toBeNull()

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /back to templates/i }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/university-admin/dashboard')
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
      })
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateMode')
    })
  })

  it('allows direct edit routes when an assigned template remains editable', async () => {
    mockUniversityAdminSession()
    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/templates/1`, () =>
        HttpResponse.json(
          {
            id: 1,
            code: 'STU-001',
            name: 'Student Faculty Evaluation',
            status: 'assigned',
            intended_evaluator: 'student',
            likert_scale: '5_point',
            version: 3,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            activation_ready: true,
            activation_blockers: [],
            assigned_counts: { active: 0, scheduled: 2 },
            can_edit: true,
            can_archive: false,
            edit_lock_message: null,
            archive_lock_message: 'Archive unavailable while this template is in use.',
            criteria: [
              {
                id: 11,
                title: 'Instruction Clarity',
                description: null,
                weight_pct: 50,
                order_index: 0,
              },
              {
                id: 12,
                title: 'Engagement',
                description: null,
                weight_pct: 50,
                order_index: 1,
              },
            ],
            questions: [
              {
                id: 101,
                criterion_id: 11,
                type: 'likert',
                prompt: 'Explains objectives clearly',
                placeholder: null,
                is_required: true,
                order_index: 0,
              },
              {
                id: 102,
                criterion_id: 11,
                type: 'likert',
                prompt: 'Provides structured lessons',
                placeholder: null,
                is_required: true,
                order_index: 1,
              },
              {
                id: 103,
                criterion_id: 12,
                type: 'likert',
                prompt: 'Keeps sessions engaging',
                placeholder: null,
                is_required: true,
                order_index: 2,
              },
              {
                id: 104,
                criterion_id: 12,
                type: 'likert',
                prompt: 'Encourages participation',
                placeholder: null,
                is_required: true,
                order_index: 3,
              },
            ],
          },
          { status: 200 },
        ),
      ),
    )

    const queryClient = createTestQueryClient()
    const history = createMemoryHistory({
      initialEntries: [
        '/university-admin/dashboard?view=evaluation_form&templateMode=edit&templateId=1',
      ],
    })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    expect(await screen.findByRole('heading', { name: /edit evaluation template/i })).toBeVisible()
    expect(await screen.findByLabelText(/template name/i)).toBeVisible()
    expect(
      screen.queryByText(/edit unavailable while a linked assignment is active\./i),
    ).not.toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /back to templates/i }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/university-admin/dashboard')
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        view: 'evaluation_form',
      })
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateMode')
    })
  })

  it('shows the backend lock message instead of the generic save failure when an edit becomes locked', async () => {
    mockUniversityAdminSession()
    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/templates/1`, () =>
        HttpResponse.json(
          {
            id: 1,
            code: 'STU-001',
            name: 'Student Faculty Evaluation',
            status: 'active',
            intended_evaluator: 'student',
            likert_scale: '5_point',
            version: 1,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            activation_ready: true,
            activation_blockers: [],
            assigned_counts: { active: 0, scheduled: 0 },
            criteria: [
              {
                id: 11,
                title: 'Instruction Clarity',
                description: null,
                weight_pct: 50,
                order_index: 0,
              },
              {
                id: 12,
                title: 'Engagement',
                description: null,
                weight_pct: 50,
                order_index: 1,
              },
            ],
            questions: [
              {
                id: 101,
                criterion_id: 11,
                type: 'likert',
                prompt: 'Explains objectives clearly',
                placeholder: null,
                is_required: true,
                order_index: 0,
              },
              {
                id: 102,
                criterion_id: 11,
                type: 'likert',
                prompt: 'Provides structured lessons',
                placeholder: null,
                is_required: true,
                order_index: 1,
              },
              {
                id: 103,
                criterion_id: 12,
                type: 'likert',
                prompt: 'Keeps sessions engaging',
                placeholder: null,
                is_required: true,
                order_index: 2,
              },
              {
                id: 104,
                criterion_id: 12,
                type: 'likert',
                prompt: 'Encourages participation',
                placeholder: null,
                is_required: true,
                order_index: 3,
              },
              {
                id: 105,
                criterion_id: null,
                type: 'open_ended',
                prompt: 'What helped or hindered your learning the most?',
                placeholder: 'Share a specific example.',
                is_required: false,
                order_index: 4,
              },
            ],
          },
          { status: 200 },
        ),
      ),
      http.put(`${API_BASE_URL}/api/v1/evaluations/templates/1`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'TEMPLATE_LOCKED',
              message: 'Template edits are locked while assigned or archived.',
            },
          },
          { status: 409 },
        ),
      ),
    )

    const queryClient = createTestQueryClient()
    const history = createMemoryHistory({
      initialEntries: [
        '/university-admin/dashboard?view=evaluation_form&templateMode=edit&templateId=1',
      ],
    })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /edit evaluation template/i })

    const user = userEvent.setup()
    const nameInput = await screen.findByLabelText(/template name/i)
    await user.clear(nameInput)
    await user.type(nameInput, 'Student Faculty Evaluation Updated')
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    await user.click(screen.getByRole('button', { name: /update template/i }))

    expect(
      await screen.findByText(/template edits are locked while assigned or archived\./i),
    ).toBeVisible()
    expect(
      screen.queryByText(/unable to save the template\. review the errors and try again\./i),
    ).not.toBeInTheDocument()
    expect(router.state.location.href).toContain('templateMode=edit')
  })

  it('prompts for unsaved changes when leaving via the Back to templates action', async () => {
    mockUniversityAdminSession()
    const queryClient = createTestQueryClient()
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
      })
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateStatus')
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateSearch')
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

    const queryClient = createTestQueryClient()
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
      })
      expect(getSearchFromHref(router.state.location.href)).not.toHaveProperty('templateStatus')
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

    const queryClient = createTestQueryClient()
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
    await screen.findByRole(
      'heading',
      { name: /evaluation templates/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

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
  })

  it('cleans wizard params when navigating via the sidebar', async () => {
    mockUniversityAdminSession()
    const queryClient = createTestQueryClient()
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

    await screen.findByRole(
      'heading',
      { name: /new evaluation template/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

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
    const queryClient = createTestQueryClient()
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

    await screen.findByRole(
      'heading',
      { name: /evaluation assignment/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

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
    const queryClient = createTestQueryClient()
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

    const queryClient = createTestQueryClient()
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

    const queryClient = createTestQueryClient()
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
