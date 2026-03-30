import { createMemoryHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'
import { http, HttpResponse } from 'msw'
import { server } from './msw/server'

const API_BASE_URL = getTestApiBase()

function setupRouter(initial: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const history = createMemoryHistory({ initialEntries: [initial] })
  const router = createAppRouter(queryClient, { history })
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { queryClient }
}

describe('Sidebar collapsible groups highlight behavior', () => {
  it('does not highlight group trigger when a child is active', async () => {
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
            school_id: 'UA-1',
            first_name: 'Alice',
            last_name: 'Reeves',
            token_version: 1,
          },
          { status: 200 },
        ),
      ),
    )

    setupRouter('/university-admin/dashboard?view=home')

    // Wait for the university admin evaluation results dashboard home screen
    await screen.findByRole('heading', { name: /Evaluation Results/i }, { timeout: 5000 })

    const user = userEvent.setup()

    // Open the "Evaluation Analytics" group
    const groupTrigger = screen.getByRole('button', { name: 'Evaluation Analytics' })
    await user.click(groupTrigger)

    // Click a child item under the group, e.g., Reports Center
    const reportsLink = await screen.findByRole('link', { name: 'Reports Center' })
    await user.click(reportsLink)

    // Group trigger should NOT be marked active
    expect(groupTrigger).not.toHaveAttribute('data-active', 'true')

    // The clicked child should be marked active
    await waitFor(() => expect(reportsLink).toHaveAttribute('data-active', 'true'))
  })
})
