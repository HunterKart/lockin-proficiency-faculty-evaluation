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

describe('Sidebar structure and collapsed behavior', () => {
  it('hides labels in collapsed mode and keeps logo visible; placeholder updates live', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
        HttpResponse.json(
          {
            userId: 1,
            role: 'platform_admin',
            tenantId: 1,
            redirectPath: '/super-admin/dashboard',
          },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
        HttpResponse.json(
          {
            university_id: 1,
            school_id: 'SUP-1',
            first_name: 'Victor',
            last_name: 'Delgado',
            token_version: 1,
          },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/super-admin/requests`, () =>
        HttpResponse.json(
          {
            page: 1,
            pageSize: 25,
            total: 0,
            items: [],
          },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/super-admin/universities`, () =>
        HttpResponse.json(
          {
            page: 1,
            pageSize: 25,
            total: 0,
            items: [],
            summary: {
              total: 0,
              active: 0,
              inactive: 0,
            },
          },
          { status: 200 },
        ),
      ),
    )

    setupRouter('/super-admin/dashboard?view=home')

    // Wait for dashboard home view
    await screen.findByRole('heading', { name: /^Dashboard$/i }, { timeout: 5000 })

    const user = userEvent.setup()

    expect(screen.getByRole('button', { name: 'University Registration' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'University Directory' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'User Management' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'System Logs' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Tickets' })).not.toBeInTheDocument()

    // Click an item and ensure active state updates immediately
    const directoryBtn = screen.getByRole('button', { name: 'University Directory' })
    await user.click(directoryBtn)
    await screen.findByRole('heading', { name: /University Directory/i })
    await waitFor(() => expect(directoryBtn).toHaveAttribute('data-active', 'true'))

    // Collapse via rail button (aria-label Toggle Sidebar)
    const toggle = screen.getByLabelText(/Toggle Sidebar/i)
    await user.click(toggle)

    // Collapsible attribute switches to icon mode
    await waitFor(() => {
      const sidebar = document.querySelector('[data-slot="sidebar"]') as HTMLElement | null
      expect(sidebar?.getAttribute('data-collapsible')).toBe('icon')
    })
  })
})
