import { createMemoryHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, beforeEach } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'

import { resetServerState, server } from '../msw/server'
import { HttpResponse, http } from 'msw'

const API_BASE_URL = getTestApiBase()

describe('TemplatesPage actions layout', () => {
  beforeEach(() => {
    resetServerState()
  })

  function mockUniversityAdminSession() {
    server.use(
      // Keep router auth happy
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

  it('shows Preview/Edit/Archive inline with export inside a menu and opens preview from the explicit action', async () => {
    mockUniversityAdminSession()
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

    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })

    const table = await screen.findByRole('table', undefined, { timeout: 5000 })
    const rows = within(table).getAllByRole('row')
    const row = rows.find((candidate) =>
      within(candidate).queryByText('Student Faculty Evaluation'),
    )
    expect(row).toBeTruthy()
    const cells = within(row as HTMLTableRowElement).getAllByRole('cell')
    const actionsCell = cells[cells.length - 1] as HTMLElement
    expect(actionsCell.className).not.toContain('text-right')

    expect(
      within(actionsCell).getByRole('button', { name: /preview student faculty evaluation/i }),
    ).toBeVisible()
    expect(
      within(actionsCell).getByRole('button', { name: /edit student faculty evaluation/i }),
    ).toBeVisible()
    expect(
      within(actionsCell).getByRole('button', { name: /archive student faculty evaluation/i }),
    ).toBeVisible()

    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    await user.click(row as HTMLTableRowElement)
    expect(
      screen.queryByRole('dialog', { name: /student faculty evaluation/i }),
    ).not.toBeInTheDocument()

    await user.click(
      within(actionsCell).getByRole('button', { name: /preview student faculty evaluation/i }),
    )
    expect(await screen.findByRole('dialog', { name: /student faculty evaluation/i })).toBeVisible()
    await user.keyboard('{Escape}')
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: /student faculty evaluation/i }),
      ).not.toBeInTheDocument(),
    )

    await user.click(
      within(actionsCell).getByRole('button', {
        name: /More actions for Student Faculty Evaluation/i,
      }),
    )
    const exportMenu = await screen.findByRole('menuitem', { name: /export template/i })
    expect(exportMenu).toBeVisible()
    expect(screen.queryByRole('menuitem', { name: /^archive$/i })).toBeNull()
    await user.hover(exportMenu)
    expect(await screen.findByRole('menuitem', { name: /export as xlsx/i })).toBeVisible()
    await user.keyboard('{Escape}')

    // Bulk selection bar appears and bulk export remains usable
    fireEvent.click(screen.getByLabelText('Select Student Faculty Evaluation'))
    expect(
      screen.queryByRole('dialog', { name: /student faculty evaluation/i }),
    ).not.toBeInTheDocument()
    expect(await screen.findByText(/Selected 1 template/)).toBeVisible()
    await user.click(screen.getByRole('button', { name: /bulk export/i }))
    expect(await screen.findByRole('menuitem', { name: /Export as XLSX/i })).toBeVisible()
  })

  it('shows disabled edit and archive actions for locked assigned templates while keeping assignment navigation available', async () => {
    mockUniversityAdminSession()
    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/templates`, () =>
        HttpResponse.json(
          {
            data: [
              {
                id: 701,
                code: 'ASN-701',
                name: 'Assigned Student Evaluation',
                intended_evaluator: 'student',
                status: 'assigned',
                likert_scale: '5_point',
                version: 3,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                assigned_counts: { active: 1, scheduled: 0 },
                can_edit: false,
                can_archive: false,
                edit_lock_message: 'Edit unavailable while a linked assignment is active.',
                archive_lock_message: 'Archive unavailable while this template is in use.',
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
              active: 0,
              assigned: 1,
              archived: 0,
            },
          },
          { status: 200 },
        ),
      ),
    )

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: ['/university-admin/dashboard?view=evaluation_form'],
    })
    const router = createAppRouter(queryClient, { history })
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })

    const table = await screen.findByRole('table', { name: /evaluation templates/i })
    const row = within(table)
      .getAllByRole('row')
      .find((candidate) => within(candidate).queryByText('Assigned Student Evaluation'))
    expect(row).toBeTruthy()

    expect(
      within(row as HTMLTableRowElement).queryByText(
        /locked while used by scheduled or active assignments/i,
      ),
    ).toBeNull()

    const editButton = within(row as HTMLTableRowElement).getByRole('button', {
      name: /edit assigned student evaluation/i,
    })
    const archiveButton = within(row as HTMLTableRowElement).getByRole('button', {
      name: /archive assigned student evaluation/i,
    })
    expect(editButton).toHaveAttribute('aria-disabled', 'true')
    expect(archiveButton).toHaveAttribute('aria-disabled', 'true')

    await user.hover(editButton)
    expect(
      await screen.findByRole('tooltip', {
        name: /edit unavailable while a linked assignment is active\./i,
      }),
    ).toBeVisible()
    await user.unhover(editButton)

    await user.hover(archiveButton)
    expect(
      await screen.findByRole('tooltip', {
        name: /archive unavailable while this template is in use\./i,
      }),
    ).toBeVisible()

    await user.click(editButton)
    expect(router.state.location.href).not.toContain('templateMode=edit')

    const actionsCell = within(row as HTMLTableRowElement)
      .getAllByRole('cell')
      .at(-1) as HTMLElement
    expect(
      within(actionsCell).queryByRole('button', {
        name: /more actions for assigned student evaluation/i,
      }),
    ).toBeVisible()

    await user.click(
      within(row as HTMLTableRowElement).getByRole('button', { name: /open in assignment/i }),
    )

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/university-admin/dashboard')
      expect(router.state.location.href).toContain('view=evaluation_assignment')
      expect(decodeURIComponent(router.state.location.href)).toContain('assignmentTemplateId="701"')
    })
  })

  it('disables bulk archive when the selection includes non-archivable templates', async () => {
    mockUniversityAdminSession()
    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/templates`, () =>
        HttpResponse.json(
          {
            data: [
              {
                id: 801,
                code: 'ACT-801',
                name: 'Archivable Active Template',
                intended_evaluator: 'student',
                status: 'active',
                likert_scale: '5_point',
                version: 2,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                assigned_counts: { active: 0, scheduled: 0 },
                can_edit: true,
                can_archive: true,
                edit_lock_message: null,
                archive_lock_message: null,
              },
              {
                id: 802,
                code: 'ASN-802',
                name: 'Locked Assigned Template',
                intended_evaluator: 'student',
                status: 'assigned',
                likert_scale: '5_point',
                version: 4,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                assigned_counts: { active: 1, scheduled: 0 },
                can_edit: false,
                can_archive: false,
                edit_lock_message: 'Edit unavailable while a linked assignment is active.',
                archive_lock_message: 'Archive unavailable while this template is in use.',
              },
            ],
            pagination: {
              page: 1,
              page_size: 5,
              total_items: 2,
              total_pages: 1,
            },
            summary: {
              total: 2,
              draft: 0,
              active: 1,
              assigned: 1,
              archived: 0,
            },
          },
          { status: 200 },
        ),
      ),
    )

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: ['/university-admin/dashboard?view=evaluation_form'],
    })
    const router = createAppRouter(queryClient, { history })
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })
    await user.click(await screen.findByLabelText('Select Archivable Active Template'))
    await user.click(await screen.findByLabelText('Select Locked Assigned Template'))

    expect(await screen.findByText(/selected 2 templates/i)).toBeVisible()
    expect(screen.getByText(/archive unavailable while this template is in use\./i)).toBeVisible()
    expect(screen.getByRole('button', { name: /bulk archive/i })).toBeDisabled()
  })

  it('does not open preview when edit is canceled', async () => {
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: ['/university-admin/dashboard?view=evaluation_form'],
    })
    const router = createAppRouter(queryClient, { history })
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })

    const table = await screen.findByRole('table', undefined, { timeout: 5000 })
    const rows = within(table).getAllByRole('row')
    const row = rows.find((candidate) =>
      within(candidate).queryByText('Student Faculty Evaluation'),
    )
    expect(row).toBeTruthy()

    await user.click(
      within(row as HTMLTableRowElement).getByRole('button', {
        name: /edit student faculty evaluation/i,
      }),
    )
    expect(await screen.findByRole('heading', { name: /edit evaluation template/i })).toBeVisible()

    await user.click(screen.getByRole('button', { name: /^cancel$/i }))

    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: /edit evaluation template/i }),
      ).not.toBeInTheDocument(),
    )
    expect(
      screen.queryByRole('dialog', { name: /student faculty evaluation/i }),
    ).not.toBeInTheDocument()
  })

  it('enforces acknowledgement and server-provided phrase for bulk archive', async () => {
    mockUniversityAdminSession()
    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/templates`, () =>
        HttpResponse.json(
          {
            data: [
              {
                id: 1,
                code: 'STU-001',
                name: 'Student Faculty Evaluation',
                intended_evaluator: 'student',
                status: 'active',
                likert_scale: '5_point',
                version: 1,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                assigned_counts: { active: 0, scheduled: 0 },
                can_edit: true,
                can_archive: true,
                edit_lock_message: null,
                archive_lock_message: null,
              },
              {
                id: 2,
                code: 'DH-001',
                name: 'Department Head Evaluation',
                intended_evaluator: 'department_head',
                status: 'active',
                likert_scale: '4_point',
                version: 1,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                assigned_counts: { active: 0, scheduled: 0 },
                can_edit: true,
                can_archive: true,
                edit_lock_message: null,
                archive_lock_message: null,
              },
            ],
            pagination: {
              page: 1,
              page_size: 5,
              total_items: 2,
              total_pages: 1,
            },
            summary: {
              total: 2,
              draft: 0,
              active: 2,
              assigned: 0,
              archived: 0,
            },
          },
          { status: 200 },
        ),
      ),
    )
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: ['/university-admin/dashboard?view=evaluation_form'],
    })
    const router = createAppRouter(queryClient, { history })
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })
    await user.click(await screen.findByLabelText('Select Student Faculty Evaluation'))
    await user.click(await screen.findByLabelText('Select Department Head Evaluation'))
    expect(await screen.findByText(/Selected 2 templates/)).toBeVisible()

    await user.click(screen.getByRole('button', { name: /bulk archive/i }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Archive selected templates/i)).toBeVisible()
    expect(within(dialog).getAllByText(/Student Faculty Evaluation/)[0]).toBeVisible()
    expect(within(dialog).getAllByText(/Department Head Evaluation/)[0]).toBeVisible()

    const phraseText = await screen.findByText('Archive-Confirm-Two-Templates')
    expect(phraseText).toBeVisible()

    const archiveButton = await screen.findByRole('button', { name: /Archive selected/i })
    expect(archiveButton).toBeDisabled()

    const acknowledgement = screen.getByLabelText(/archive these templates/i)
    await user.click(acknowledgement)
    expect(archiveButton).toBeDisabled()

    const input = screen.getByPlaceholderText('Archive-Confirm-Two-Templates')
    await user.type(input, 'Wrong Phrase')
    expect(archiveButton).toBeDisabled()

    await user.clear(input)
    await user.type(input, 'Archive-Confirm-Two-Templates')
    expect(archiveButton).toBeEnabled()
  })

  it('shows the backend lock message when a stale archive action is rejected', async () => {
    mockUniversityAdminSession()
    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/templates`, () =>
        HttpResponse.json(
          {
            data: [
              {
                id: 1,
                code: 'STU-001',
                name: 'Student Faculty Evaluation',
                intended_evaluator: 'student',
                status: 'active',
                likert_scale: '5_point',
                version: 1,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                assigned_counts: { active: 0, scheduled: 0 },
                can_edit: true,
                can_archive: true,
                edit_lock_message: null,
                archive_lock_message: null,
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
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/evaluations/templates/1`, () =>
        HttpResponse.json(
          {
            id: 1,
            code: 'STU-001',
            name: 'Student Faculty Evaluation',
            intended_evaluator: 'student',
            status: 'active',
            likert_scale: '5_point',
            version: 1,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            assigned_counts: { active: 0, scheduled: 0 },
            can_edit: true,
            can_archive: true,
            edit_lock_message: null,
            archive_lock_message: null,
            activation_ready: true,
            activation_blockers: [],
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
      http.delete(`${API_BASE_URL}/api/v1/evaluations/templates/1`, async ({ request }) => {
        const payload = (await request.json().catch(() => ({ confirmation_phrase: '' }))) as {
          confirmation_phrase?: string
        }
        if ((payload.confirmation_phrase ?? '') !== 'STU-001-Archive-Confirm') {
          return HttpResponse.json(
            {
              error: {
                code: 'TEMPLATE_ARCHIVE_CONFIRMATION_INVALID',
                message: 'Invalid phrase.',
              },
            },
            { status: 400 },
          )
        }
        return HttpResponse.json(
          {
            error: {
              code: 'TEMPLATE_LOCKED',
              message: 'Assigned templates cannot be archived until released.',
            },
          },
          { status: 409 },
        )
      }),
    )

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: ['/university-admin/dashboard?view=evaluation_form'],
    })
    const router = createAppRouter(queryClient, { history })
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })

    const table = await screen.findByRole('table', { name: /evaluation templates/i })
    const row = within(table)
      .getAllByRole('row')
      .find((candidate) => within(candidate).queryByText('Student Faculty Evaluation'))
    expect(row).toBeTruthy()

    await user.click(
      within(row as HTMLTableRowElement).getByRole('button', {
        name: /archive student faculty evaluation/i,
      }),
    )

    const dialog = await screen.findByRole('dialog', { name: /archive template/i })
    const input = within(dialog).getByLabelText(/STU-001-Archive-Confirm/i)
    await user.type(input, 'STU-001-Archive-Confirm')
    await user.click(within(dialog).getByRole('button', { name: /archive template/i }))

    expect(
      await screen.findByText(/assigned templates cannot be archived until released\./i),
    ).toBeVisible()
    expect(screen.getByRole('dialog', { name: /archive template/i })).toBeVisible()
    expect(screen.getByDisplayValue('STU-001-Archive-Confirm')).toBeVisible()
  })

  it('disables row-level actions when multiple templates are selected', async () => {
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: ['/university-admin/dashboard?view=evaluation_form'],
    })
    const router = createAppRouter(queryClient, { history })
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })
    await user.click(await screen.findByLabelText('Select Student Faculty Evaluation'))
    await user.click(await screen.findByLabelText('Select Department Head Evaluation'))

    const table = await screen.findByRole('table', undefined, { timeout: 5000 })
    const rows = within(table).getAllByRole('row')
    const studentRow = rows.find((row) => within(row).queryByText('Student Faculty Evaluation'))
    expect(studentRow).toBeTruthy()
    const previewButton = within(studentRow as HTMLTableRowElement).getByRole('button', {
      name: /preview student faculty evaluation/i,
    })
    expect(previewButton).toBeDisabled()
  })

  it('bulk unarchives archived templates and clears the selection', async () => {
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: ['/university-admin/dashboard?view=evaluation_form'],
    })
    const router = createAppRouter(queryClient, { history })
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })
    await user.click(await screen.findByLabelText('Select Archived Evaluation'))
    const bulkUnarchive = await screen.findByRole('button', { name: /bulk unarchive/i })
    await user.click(bulkUnarchive)

    await waitFor(() =>
      expect(screen.queryByText(/Selected \d+ templates?/i)).not.toBeInTheDocument(),
    )
  })
})
