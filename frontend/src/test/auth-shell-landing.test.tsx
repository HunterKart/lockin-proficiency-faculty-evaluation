import { createMemoryHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'

import { server } from './msw/server'

const API_BASE_URL = getTestApiBase()

describe('Authenticated shell landing', () => {
  it('hides public header/footer and lands by role', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
        HttpResponse.json(
          {
            userId: 1,
            role: 'student',
            tenantId: 1,
            redirectPath: '/student/dashboard',
          },
          { status: 200 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
        HttpResponse.json(
          {
            university_id: 1,
            school_id: 'S-1001',
            first_name: 'Student',
            last_name: 'One',
            middle_name: null,
            username: 'student.one',
            token_version: 1,
          },
          { status: 200 },
        ),
      ),
    )

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({ initialEntries: ['/student/dashboard?view=home'] })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /Overview/i }, { timeout: 5000 })

    expect(screen.queryByRole('link', { name: /Log in/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Sign up/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Contact Us/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Terms & Conditions/i })).not.toBeInTheDocument()

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/student/dashboard')
    })
  })
})
