import { createMemoryHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { http, HttpResponse } from 'msw'
import { server } from './msw/server'

const API_BASE_URL = 'http://localhost:8000'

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

describe('Account footer dropdown and role label placement', () => {
  it('shows profile header inside dropdown and role label appears in page header, not footer', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
        HttpResponse.json(
          {
            userId: 1,
            role: 'super_admin',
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
            school_id: 'SU-1234567890',
            first_name: 'Victor',
            last_name: 'Delgado',
            token_version: 1,
          },
          { status: 200 },
        ),
      ),
    )

    setupRouter('/super-admin/dashboard')

    // Page header role label present (scoped within header element)
    const title = await screen.findByRole('heading', { name: /Super Admin Dashboard/i })
    const header = title.closest('header') as HTMLElement
    expect(header).toBeTruthy()
    expect(within(header).getByText(/Role:/i)).toBeInTheDocument()

    const user = userEvent.setup()

    // Open account dropdown (button labelled with full name)
    const accountBtn = await screen.findByRole('button', { name: /Victor Delgado/i })
    await user.click(accountBtn)

    // Dropdown opens and includes profile header info: ID appears both in trigger and in dropdown header
    await screen.findByRole('menu')
    expect(await screen.findAllByText(/ID:\s*SU-1234567890/i)).toHaveLength(2)
    // Ensure footer account line does not include role label text
    expect(screen.queryByText(/·\s*Super admin/i)).not.toBeInTheDocument()
  })
})
