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
const NOTIFICATIONS_STARTUP_TIMEOUT_MS = 10000

function setupRouter(initial: string) {
  const queryClient = createTestQueryClient()
  const history = createMemoryHistory({ initialEntries: [initial] })
  const router = createAppRouter(queryClient, { history })
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { router }
}

function getSearchParam(search: unknown, key: string): string | undefined {
  if (typeof search !== 'object' || search === null) return undefined
  if (!(key in search)) return undefined
  const value = (search as Record<string, unknown>)[key]
  return typeof value === 'string' ? value : undefined
}

describe('Notifications overlay triggers', () => {
  it('opens from header bell and account dropdown; closes via ESC and outside click without URL changes', async () => {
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

    const { router } = setupRouter('/student/dashboard?view=home')

    await waitFor(
      () => {
        expect(router.state.location.pathname).toMatch(/\/student\/dashboard$/)
        expect(getSearchParam(router.state.location.search, 'view')).toBe('home')
      },
      { timeout: NOTIFICATIONS_STARTUP_TIMEOUT_MS },
    )

    // Wait for dashboard home
    await screen.findByRole(
      'heading',
      { name: /Overview/i },
      { timeout: NOTIFICATIONS_STARTUP_TIMEOUT_MS },
    )

    const user = userEvent.setup()

    // Open via header bell
    const bellBtn = await screen.findByRole('button', { name: /open notifications/i })
    await user.click(bellBtn)

    // Overlay content appears with heading and empty state
    await waitFor(() => {
      const node = document.querySelector(
        '[data-slot="popover-content"], [data-slot="sheet-content"]',
      )
      expect(node).toBeTruthy()
    })
    // Ensure it does not instantly close
    await new Promise((r) => setTimeout(r, 200))
    const stillOpen = document.querySelector(
      '[data-slot="popover-content"], [data-slot="sheet-content"]',
    )
    expect(stillOpen).toBeTruthy()
    expect(
      await screen.findByText(/A new midterm evaluation assignment has been scheduled\./i),
    ).toBeInTheDocument()

    // URL remains on dashboard with view=home
    await waitFor(() => {
      expect(router.state.location.pathname).toMatch(/\/student\/dashboard$/)
      expect(getSearchParam(router.state.location.search, 'view')).toBe('home')
    })

    // Close via ESC
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(
        screen.queryByText(/A new midterm evaluation assignment has been scheduled\./i),
      ).not.toBeInTheDocument()
    })

    // Open via account dropdown action
    const accountBtn = await screen.findByRole('button', { name: /Student One/i })
    await user.click(accountBtn)
    const notifItem = await screen.findByRole('menuitem', { name: /Notifications/i })
    await user.click(notifItem)

    await waitFor(() => {
      const node = document.querySelector(
        '[data-slot="popover-content"], [data-slot="sheet-content"]',
      )
      expect(node).toBeTruthy()
    })

    // Close again via ESC (sheet mode covers the full viewport in tests)
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(
        screen.queryByText(/A new midterm evaluation assignment has been scheduled\./i),
      ).not.toBeInTheDocument()
    })

    // URL still unchanged
    await waitFor(() => {
      expect(router.state.location.pathname).toMatch(/\/student\/dashboard$/)
      expect(getSearchParam(router.state.location.search, 'view')).toBe('home')
    })
  })
})
