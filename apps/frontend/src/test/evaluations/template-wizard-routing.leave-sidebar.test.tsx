import { describe, it } from 'vitest'

import {
  API_BASE_URL,
  ROUTING_STARTUP_TIMEOUT_MS,
  QueryClientProvider,
  RouterProvider,
  createAppRouter,
  createBrowserHistoryWithEntry,
  createMemoryHistory,
  createTestQueryClient,
  expect,
  fillLikertPrompts,
  getSearchFromHref,
  http,
  HttpResponse,
  mockUniversityAdminSession,
  removeBlankEntriesAndContinue,
  render,
  screen,
  server,
  userEvent,
  vi,
  waitFor,
  waitForTemplateListReady,
  within,
  setupTemplateWizardRoutingSuite,
} from './template-wizard-routing.helpers'

describe(
  'Evaluation template wizard routing - leave guards and sidebar navigation',
  { timeout: 90000 },
  () => {
    setupTemplateWizardRoutingSuite()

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
      await waitForTemplateListReady(router, { waitForLegacyFilterCleanup: true })
      await user.click(screen.getAllByRole('button', { name: /create template/i })[0])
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
      await waitForTemplateListReady(router, { waitForLegacyFilterCleanup: true })
      await user.click(screen.getAllByRole('button', { name: /create template/i })[0])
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
      await waitForTemplateListReady(router)
      await user.click(screen.getAllByRole('button', { name: /create template/i })[0])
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
      await waitForTemplateListReady(router)
      await user.click(screen.getAllByRole('button', { name: /create template/i })[0])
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
      await waitForTemplateListReady(router)
      await user.click(screen.getAllByRole('button', { name: /create template/i })[0])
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
      expect(
        screen.getByRole('dialog', { name: /leave the template builder/i }),
      ).toBeInTheDocument()
    })
  },
)
