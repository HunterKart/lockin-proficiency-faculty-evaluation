import { describe, it } from 'vitest'

import {
  API_BASE_URL,
  ROUTING_STARTUP_TIMEOUT_MS,
  QueryClientProvider,
  RouterProvider,
  createAppRouter,
  createDeferred,
  createMemoryHistory,
  createTestQueryClient,
  expect,
  getSearchFromHref,
  http,
  HttpResponse,
  mockUniversityAdminSession,
  render,
  screen,
  server,
  userEvent,
  waitFor,
  setupTemplateWizardRoutingSuite,
} from './template-wizard-routing.helpers'

describe('Evaluation template wizard routing - mode and query params', { timeout: 90000 }, () => {
  setupTemplateWizardRoutingSuite()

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
})
