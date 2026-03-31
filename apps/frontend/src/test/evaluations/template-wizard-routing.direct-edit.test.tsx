import { describe, it } from 'vitest'

import {
  API_BASE_URL,
  QueryClientProvider,
  RouterProvider,
  createAppRouter,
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

describe('Evaluation template wizard routing - direct edit and locks', { timeout: 90000 }, () => {
  setupTemplateWizardRoutingSuite()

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
})
