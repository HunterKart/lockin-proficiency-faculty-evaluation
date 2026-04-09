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

describe('Sidebar collapsed indicator and group state persistence', () => {
  it('keeps active indicator in collapsed mode and can open admin group (before collapse)', async () => {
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

    // Expand the admin results group and ensure sub-items appear
    const groupTriggerPre = await screen.findByRole('button', { name: 'Evaluation Analytics' })
    await user.click(groupTriggerPre)
    await screen.findByRole('link', { name: 'Reports Center' })

    // Expand University Setup and navigate to a sub-item to test collapsed indicator
    const setupGroup = await screen.findByRole('button', { name: 'University Setup' })
    await user.click(setupGroup)
    const departmentsLink = await screen.findByRole('link', { name: 'Departments & Programs' })
    await user.click(departmentsLink)

    // Collapse via rail
    const toggle = screen.getByLabelText(/Toggle Sidebar/i)
    await user.click(toggle)

    // Active view should stay highlighted by icon (data-active=true)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'University Setup' })).toHaveAttribute(
        'data-active',
        'true',
      ),
    )
  })
})
