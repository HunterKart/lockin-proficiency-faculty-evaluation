import { describe, it } from 'vitest'

import {
  API_BASE_URL,
  QueryClientProvider,
  RouterProvider,
  createAppRouter,
  createMemoryHistory,
  createTestQueryClient,
  expect,
  http,
  HttpResponse,
  mockUniversityAdminSession,
  render,
  screen,
  server,
  userEvent,
  setupTemplateWizardRoutingSuite,
} from './template-wizard-routing.helpers'

describe('Evaluation template wizard routing - save lock handling', { timeout: 90000 }, () => {
  setupTemplateWizardRoutingSuite()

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
