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

vi.mock('@/features/evaluations/faculty/FacultyAISuggestionsPage', () => ({
  default: function MockFacultyAISuggestionsPage() {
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

describe('Faculty AI Suggestions view routing', () => {
  function mockFacultySession() {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
        HttpResponse.json(
          {
            userId: 1,
            role: 'faculty',
            tenantId: 1,
            redirectPath: '/faculty/dashboard',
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
            school_id: 'FAC-001',
            first_name: 'Luis',
            last_name: 'Ramirez',
            token_version: 1,
          },
          { status: 200 },
        ),
      ),
    )
  }

  it('renders the faculty AI Suggestions page for the ai_suggestions view', async () => {
    mockFacultySession()
    server.use(
      http.get(`${API_BASE_URL}/api/v1/evaluations/ai-suggestions/faculty/runs`, () =>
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
              scope: null,
            },
          },
          { status: 200 },
        ),
      ),
    )

    setupRouter('/faculty/dashboard?view=ai_suggestions')

    expect(
      await screen.findByRole('heading', { name: 'AI Suggestions', level: 2 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Generate Suggestions' })).toBeInTheDocument()
    expect(
      await screen.findByRole('heading', { name: 'No saved AI suggestions yet', level: 3 }),
    ).toBeInTheDocument()
  })

  it('preserves generate-mode route state while normalizing the dashboard search', async () => {
    mockFacultySession()

    const { router } = setupRouter(
      '/faculty/dashboard?view=ai_suggestions&aiSuggestionsMode=generate',
    )

    await screen.findByRole('heading', { name: 'AI Suggestions', level: 2 })
    await waitFor(() => {
      expect(router.state.location.search).toEqual({
        view: 'ai_suggestions',
        aiSuggestionsMode: 'generate',
      })
    })
  })

  it('preserves detail-mode route state while normalizing the dashboard search', async () => {
    mockFacultySession()

    const { router } = setupRouter(
      '/faculty/dashboard?view=ai_suggestions&aiSuggestionsMode=detail&aiSuggestionId=9101&aiSuggestionsPage=2&aiSuggestionsStatus=archived',
    )

    await screen.findByRole('heading', { name: 'AI Suggestions', level: 2 })
    await waitFor(() => {
      expect(router.state.location.search).toEqual({
        view: 'ai_suggestions',
        aiSuggestionsMode: 'detail',
        aiSuggestionId: '9101',
        aiSuggestionsPage: '2',
        aiSuggestionsStatus: 'archived',
      })
    })
  })

  it('renders the reports center for the reports_center view', async () => {
    mockFacultySession()

    setupRouter('/faculty/dashboard?view=reports_center')

    expect(
      await screen.findByRole('heading', { name: 'Report Center', level: 2 }),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Generate and export academic performance reports.'),
    ).toBeInTheDocument()
  })

  it('redirects unauthorized evaluation routes back to home with the invalid-view notice', async () => {
    mockFacultySession()

    setupRouter('/faculty/dashboard?view=analysis_runs')

    expect(
      await screen.findByText(
        'The requested view is not available for your role. Showing Home instead.',
      ),
    ).toBeInTheDocument()
    expect(
      await screen.findByRole('heading', { name: 'Evaluation Results', level: 2 }),
    ).toBeInTheDocument()
  })
})
