import { createMemoryHistory } from '@tanstack/react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'
import { server } from '@/test/msw/server'
import { createTestQueryClient } from '@/test/utils'

const API_BASE_URL = getTestApiBase()
const STUDENT_DASHBOARD_HOME_HEADING = /welcome back/i

function setupRouter(initial: string) {
  const queryClient = createTestQueryClient()
  const history = createMemoryHistory({ initialEntries: [initial] })
  const router = createAppRouter(queryClient, { history })
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { queryClient, router }
}

describe('Assignment notifications inbox', () => {
  it('renders live notifications and updates the unread badge after acknowledge', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
        HttpResponse.json(
          { userId: 1, role: 'student', tenantId: 1, redirectPath: '/student/dashboard' },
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
      http.get(`${API_BASE_URL}/api/v1/users/me/email/change-status`, () =>
        HttpResponse.json({ pending: false, new_email: null }, { status: 200 }),
      ),
      http.options(`${API_BASE_URL}/api/v1/users/me/email/change-status`, () =>
        HttpResponse.json({}, { status: 200 }),
      ),
    )

    setupRouter('/student/dashboard?view=home')

    await screen.findByRole('heading', { name: STUDENT_DASHBOARD_HOME_HEADING })

    const user = userEvent.setup()
    const bellButton = await screen.findByRole('button', {
      name: /open notifications \(1 unread\)/i,
    })
    await user.click(bellButton)

    expect(
      await screen.findByText(/A new midterm evaluation assignment has been scheduled\./i),
    ).toBeInTheDocument()
    expect(
      await screen.findByText(/Your assigned evaluation starts in 3 days\./i),
    ).toBeInTheDocument()

    const acknowledgeButton = await screen.findByRole('button', { name: /mark as read/i })
    await user.click(acknowledgeButton)

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /mark as read/i })).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(bellButton).toHaveAttribute('aria-label', 'Open notifications')
    })
  })
})
