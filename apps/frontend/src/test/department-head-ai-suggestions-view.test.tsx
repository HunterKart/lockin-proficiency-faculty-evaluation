import { createMemoryHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'
import { http, HttpResponse } from 'msw'

import { server } from './msw/server'

const API_BASE_URL = getTestApiBase()

vi.mock('@/features/evaluations/department-head/DepartmentHeadAISuggestionsPage', () => ({
  default: function MockDepartmentHeadAISuggestionsPage() {
    return (
      <section>
        <h2>AI Suggestions</h2>
        <button type="button">Generate Suggestions</button>
        <h3>No saved AI suggestions yet</h3>
      </section>
    )
  },
}))

function setupRouter(initial: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const history = createMemoryHistory({ initialEntries: [initial] })
  const router = createAppRouter(queryClient, { history })
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { router }
}

describe('Department Head AI Suggestions view routing', () => {
  function mockDepartmentHeadSession() {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
        HttpResponse.json(
          {
            userId: 2,
            role: 'department_head',
            tenantId: 1,
            redirectPath: '/department-head/dashboard',
          },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/users/me/preferences`, () =>
        HttpResponse.json(
          { theme_mode: 'system', panel_collapsed: false, admin_group_state: null },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
        HttpResponse.json(
          {
            university_id: 1,
            school_id: 'DEP-002',
            first_name: 'Eduardo',
            last_name: 'Perez',
            token_version: 1,
          },
          { status: 200 },
        ),
      ),
    )
  }

  it('renders the department head AI Suggestions page for the ai_suggestions view', async () => {
    mockDepartmentHeadSession()
    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/ai-suggestions/department-head/runs`, () =>
        HttpResponse.json(
          {
            data: [],
            pagination: {
              page: 1,
              page_size: 5,
              total_items: 0,
              total_pages: 0,
            },
            filters: {
              status: 'all',
              scope: 'all',
            },
          },
          { status: 200 },
        ),
      ),
    )

    setupRouter('/department-head/dashboard?view=ai_suggestions')

    expect(
      await screen.findByRole('heading', { name: 'AI Suggestions', level: 2 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Generate Suggestions' })).toBeInTheDocument()
    expect(
      await screen.findByRole('heading', { name: 'No saved AI suggestions yet', level: 3 }),
    ).toBeInTheDocument()
  })

  it('preserves generate-mode route state while normalizing the dashboard search', async () => {
    mockDepartmentHeadSession()

    const { router } = setupRouter(
      '/department-head/dashboard?view=ai_suggestions&aiSuggestionsMode=generate',
    )

    await screen.findByRole('heading', { name: 'AI Suggestions', level: 2 })
    await waitFor(() => {
      expect(router.state.location.search).toEqual({
        view: 'ai_suggestions',
        aiSuggestionsMode: 'generate',
      })
    })
  })

  it('preserves detail-mode and scope route state while normalizing the dashboard search', async () => {
    mockDepartmentHeadSession()

    const { router } = setupRouter(
      '/department-head/dashboard?view=ai_suggestions&aiSuggestionsMode=detail&aiSuggestionId=9201&aiSuggestionsPage=2&aiSuggestionsStatus=archived&aiSuggestionsScope=faculty',
    )

    await screen.findByRole('heading', { name: 'AI Suggestions', level: 2 })
    await waitFor(() => {
      expect(router.state.location.search).toEqual({
        view: 'ai_suggestions',
        aiSuggestionsMode: 'detail',
        aiSuggestionId: '9201',
        aiSuggestionsPage: '2',
        aiSuggestionsStatus: 'archived',
        aiSuggestionsScope: 'faculty',
      })
    })
  })

  it('renders the reports center for the reports_center view', async () => {
    mockDepartmentHeadSession()

    setupRouter('/department-head/dashboard?view=reports_center')

    expect(
      await screen.findByRole('heading', { name: 'Report Center', level: 2 }),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Generate and export academic performance reports.'),
    ).toBeInTheDocument()
  })
})
