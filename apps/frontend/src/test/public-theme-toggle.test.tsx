import { createMemoryHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'
import { server } from '@/test/msw/server'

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
}

describe('Public theme toggle', () => {
  it('updates local theme and applies dark class on public pages', async () => {
    window.localStorage.clear()
    document.documentElement.classList.remove('dark')
    window.localStorage.setItem('proficiency:themeMode', 'light')

    server.use(
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
        HttpResponse.json(
          { error: { code: 'UNAUTHORIZED', message: 'unauthorized' } },
          { status: 401 },
        ),
      ),
    )

    setupRouter('/')

    const user = userEvent.setup()
    const toggle = await screen.findByRole('button', { name: /switch to dark mode/i })
    await user.click(toggle)

    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(true))
    expect(window.localStorage.getItem('proficiency:themeMode')).toBe('dark')
  })
})
