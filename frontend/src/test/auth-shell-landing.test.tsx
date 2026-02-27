import { createMemoryHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'

import { server } from './msw/server'

const API_BASE_URL = getTestApiBase()
const STUDENT_DASHBOARD_HOME_HEADING = /welcome back/i

function renderAuthenticatedShell(initial: string) {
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

describe('Authenticated shell landing', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
  })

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

    const { router } = renderAuthenticatedShell('/student/dashboard?view=home')

    await screen.findByRole('heading', { name: STUDENT_DASHBOARD_HOME_HEADING }, { timeout: 5000 })

    expect(screen.queryByRole('link', { name: /Log in/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Sign up/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Contact Us/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Terms & Conditions/i })).not.toBeInTheDocument()

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/student/dashboard')
    })
  })

  it('keeps authenticated header controls edge-aligned inside the header row', async () => {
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

    renderAuthenticatedShell('/student/dashboard?view=home')
    await screen.findByRole('heading', { name: STUDENT_DASHBOARD_HOME_HEADING }, { timeout: 5000 })

    const header = document.querySelector('[data-slot="sidebar-inset"] > header')
    expect(header).toBeInTheDocument()
    if (!(header instanceof HTMLElement)) {
      throw new Error('Expected authenticated shell header to render')
    }

    expect(header).toHaveClass('justify-between', 'px-3', 'sm:px-4', 'lg:px-6')
    expect(header).not.toHaveClass('px-8')
    expect(header).not.toHaveClass('sm:px-12')
    expect(header).not.toHaveClass('lg:px-16')
  })
})
