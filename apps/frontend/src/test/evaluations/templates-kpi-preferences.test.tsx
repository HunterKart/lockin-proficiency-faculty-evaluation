import { createMemoryHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, beforeEach } from 'vitest'
import { HttpResponse, http } from 'msw'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'

import { resetServerState, server } from '../msw/server'

const API_BASE_URL = getTestApiBase()

function expectKpiValue(label: string, value: string): void {
  const labelNode = screen.getByText(label)
  const card = labelNode.closest('button') ?? labelNode.closest('div')
  expect(card).not.toBeNull()
  expect(card).toHaveTextContent(value)
}

function createRouterRender() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const history = createMemoryHistory({
    initialEntries: ['/university-admin/dashboard?view=evaluation_form'],
  })
  const router = createAppRouter(queryClient, { history })
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { ...view, queryClient, router }
}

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

describe('TemplatesPage KPI preferences', () => {
  beforeEach(() => {
    resetServerState()
  })

  it('keeps the top actions and visible KPI toggle in the same header band', async () => {
    mockUniversityAdminSession()

    createRouterRender()
    const heading = await screen.findByRole(
      'heading',
      { name: /evaluation templates/i },
      { timeout: 5000 },
    )
    const header = heading.closest('header')

    expect(header).not.toBeNull()
    expect(
      within(header as HTMLElement).getByRole('button', { name: /import form/i }),
    ).toBeInTheDocument()
    expect(
      within(header as HTMLElement).getByRole('button', { name: /create template/i }),
    ).toBeInTheDocument()
    expect(
      within(header as HTMLElement).getByRole('button', { name: /hide kpis/i }),
    ).toBeInTheDocument()
  })

  it('renders lifecycle KPI cards from summary data', async () => {
    mockUniversityAdminSession()
    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/templates`, () =>
        HttpResponse.json(
          {
            data: [
              {
                id: 1,
                code: 'TMP-001',
                name: 'Template One',
                intended_evaluator: 'student',
                status: 'active',
                likert_scale: '5_point',
                version: 1,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                assigned_counts: { active: 1, scheduled: 0 },
              },
            ],
            pagination: {
              page: 1,
              page_size: 5,
              total_items: 1,
              total_pages: 1,
            },
            summary: {
              total: 41,
              draft: 11,
              active: 13,
              assigned: 7,
              archived: 10,
            },
          },
          { status: 200 },
        ),
      ),
    )

    createRouterRender()
    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })

    expect(screen.getByText('Total Templates')).toBeInTheDocument()
    expect(screen.getByText('Draft')).toBeInTheDocument()
    expect(screen.getByText('Active')).toBeInTheDocument()
    expect(screen.getByText('Assigned')).toBeInTheDocument()
    expect(screen.getByText('Archived')).toBeInTheDocument()
    await waitFor(() => {
      expectKpiValue('Total Templates', '41')
      expectKpiValue('Draft', '11')
      expectKpiValue('Active', '13')
      expectKpiValue('Assigned', '7')
      expectKpiValue('Archived', '10')
    })
  })

  it('applies status filtering when a KPI card is clicked', async () => {
    mockUniversityAdminSession()
    const user = userEvent.setup()
    const requestedStatuses: Array<string | null> = []
    const templates = [
      {
        id: 1,
        code: 'TMP-001',
        name: 'Template One',
        intended_evaluator: 'student',
        status: 'active',
        likert_scale: '5_point',
        version: 1,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        assigned_counts: { active: 1, scheduled: 0 },
      },
      {
        id: 2,
        code: 'TMP-002',
        name: 'Template Two',
        intended_evaluator: 'department_head',
        status: 'archived',
        likert_scale: '4_point',
        version: 1,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        assigned_counts: { active: 0, scheduled: 0 },
      },
    ]

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/templates`, ({ request }) => {
        const url = new URL(request.url)
        const status = url.searchParams.get('status')
        requestedStatuses.push(status)
        const filtered =
          status == null ? templates : templates.filter((template) => template.status === status)

        return HttpResponse.json(
          {
            data: filtered,
            pagination: {
              page: 1,
              page_size: 5,
              total_items: filtered.length,
              total_pages: 1,
            },
            summary: {
              total: templates.length,
              draft: 0,
              active: 1,
              assigned: 0,
              archived: 1,
            },
          },
          { status: 200 },
        )
      }),
    )

    createRouterRender()
    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })
    await waitFor(() => expect(requestedStatuses.length).toBeGreaterThan(0))

    await user.click(screen.getByRole('button', { name: /filter templates by active status/i }))

    await waitFor(() => {
      expect(requestedStatuses).toContain('active')
      expect(screen.getByRole('button', { name: /filter by status/i })).toHaveTextContent(
        /^active$/i,
      )
      expect(screen.queryByText('Template Two')).not.toBeInTheDocument()
    })
  })

  it('supports role filtering and reset behavior', async () => {
    mockUniversityAdminSession()
    const user = userEvent.setup()
    const requestedIntendedEvaluators: Array<string | null> = []
    const templates = [
      {
        id: 1,
        code: 'TMP-001',
        name: 'Student Template',
        intended_evaluator: 'student',
        status: 'active',
        likert_scale: '5_point',
        version: 1,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        assigned_counts: { active: 1, scheduled: 0 },
      },
      {
        id: 2,
        code: 'TMP-002',
        name: 'Department Head Template',
        intended_evaluator: 'department_head',
        status: 'active',
        likert_scale: '5_point',
        version: 1,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        assigned_counts: { active: 1, scheduled: 0 },
      },
    ]

    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/templates`, ({ request }) => {
        const url = new URL(request.url)
        const intendedEvaluator = url.searchParams.get('intended_evaluator')
        requestedIntendedEvaluators.push(intendedEvaluator)
        const filtered =
          intendedEvaluator == null || intendedEvaluator === 'all'
            ? templates
            : templates.filter((template) => template.intended_evaluator === intendedEvaluator)

        return HttpResponse.json(
          {
            data: filtered,
            pagination: {
              page: 1,
              page_size: 5,
              total_items: filtered.length,
              total_pages: 1,
            },
            summary: {
              total: templates.length,
              draft: 0,
              active: templates.length,
              assigned: 0,
              archived: 0,
            },
          },
          { status: 200 },
        )
      }),
    )

    createRouterRender()
    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })
    await waitFor(() => expect(requestedIntendedEvaluators.length).toBeGreaterThan(0))

    const resetButton = screen.getByRole('button', { name: /reset/i })
    expect(resetButton).toBeInTheDocument()
    expect(resetButton).toBeDisabled()

    await user.click(screen.getByRole('button', { name: /filter by role/i }))
    await user.click(await screen.findByRole('menuitem', { name: /department head/i }))

    await waitFor(() => {
      expect(requestedIntendedEvaluators).toContain('department_head')
      expect(screen.queryAllByText(/department head template/i).length).toBeGreaterThan(0)
      expect(screen.queryAllByText(/student template/i)).toHaveLength(0)
      expect(resetButton).toBeEnabled()
    })

    await user.click(resetButton)

    await waitFor(() => {
      expect(screen.queryAllByText(/student template/i).length).toBeGreaterThan(0)
      expect(screen.queryAllByText(/department head template/i).length).toBeGreaterThan(0)
      expect(screen.getByRole('button', { name: /filter by role/i })).toHaveTextContent(
        /filter by role/i,
      )
      expect(resetButton).toBeDisabled()
    })
  })

  it('persists hide/unhide KPI preference through admin_group_state', async () => {
    mockUniversityAdminSession()
    let adminGroupState: Record<string, unknown> | null = null
    const preferencePayloads: Record<string, unknown>[] = []

    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me/preferences`, () =>
        HttpResponse.json(
          {
            theme_mode: 'system',
            panel_collapsed: false,
            admin_group_state: adminGroupState,
          },
          { status: 200 },
        ),
      ),
      http.put(`${API_BASE_URL}/api/v1/users/me/preferences`, async ({ request }) => {
        const payload = (await request.json()) as Record<string, unknown>
        preferencePayloads.push(payload)
        adminGroupState =
          (payload.admin_group_state as Record<string, unknown> | undefined | null) ?? null
        return HttpResponse.json(
          {
            theme_mode: 'system',
            panel_collapsed: false,
            admin_group_state: adminGroupState,
          },
          { status: 200 },
        )
      }),
    )

    const firstRender = createRouterRender()
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })
    await user.click(screen.getByRole('button', { name: /hide kpis/i }))

    await waitFor(() => expect(preferencePayloads).toHaveLength(1))
    const firstAdminGroupState = preferencePayloads[0].admin_group_state as Record<string, unknown>
    const firstKpiSection = firstAdminGroupState.evaluation_form as Record<string, unknown>
    expect(firstKpiSection.kpis_hidden).toBe(true)
    expect(screen.getByText(/kpis hidden/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /hide kpis/i })).not.toBeInTheDocument()

    firstRender.unmount()

    createRouterRender()
    await screen.findByText(/kpis hidden/i, undefined, { timeout: 5000 })
    const secondUser = userEvent.setup({ pointerEventsCheck: 'never' })
    await secondUser.click(
      await screen.findByRole('button', { name: /show kpis/i }, { timeout: 5000 }),
    )

    await waitFor(() => expect(preferencePayloads).toHaveLength(2))
    const secondAdminGroupState = preferencePayloads[1].admin_group_state as Record<string, unknown>
    const secondKpiSection = secondAdminGroupState.evaluation_form as Record<string, unknown>
    expect(secondKpiSection.kpis_hidden).toBe(false)
    expect(screen.getByText('Total Templates')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /hide kpis/i })).toBeInTheDocument()
  })
})
