import { afterEach, describe, expect, it } from 'vitest'
import userEvent from '@testing-library/user-event'
import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'

import ThemeToggle from '@/features/shell/ThemeToggle'
import { server } from '@/test/msw/server'
import { renderWithQueryClient } from '@/test/utils'

const API_BASE_URL = 'http://localhost:8000'

describe('ThemeToggle', () => {
  afterEach(() => {
    // reset theme class and storage between tests
    document.documentElement.classList.remove('dark')
    window.localStorage.clear()
  })

  it('persists theme to server and updates UI', async () => {
    let updateCalls = 0
    let lastBody: Record<string, unknown> = {}
    server.use(
      http.put(`${API_BASE_URL}/api/v1/users/me/preferences`, async ({ request }) => {
        updateCalls += 1
        const raw = await request.json()
        const body =
          raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
        lastBody = body
        const themeMode =
          typeof body.theme_mode === 'string' ? body.theme_mode : undefined
        return HttpResponse.json(
          {
            theme_mode: themeMode ?? 'system',
            panel_collapsed: false,
            admin_group_state: null,
          },
          { status: 200 },
        )
      }),
    )

    renderWithQueryClient(<ThemeToggle />)

    const sw = await screen.findByRole('switch', { name: /theme mode/i })
    // Turn ON (dark)
    await userEvent.click(sw)

    await waitFor(() => expect(updateCalls).toBeGreaterThan(0))
    expect(lastBody).toMatchObject({ theme_mode: 'dark' })
    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(true))
    expect(window.localStorage.getItem('proficiency:themeMode')).toBe('dark')
    expect(window.localStorage.getItem('proficiency:themeMode:pending')).toBeNull()
  })

  it('falls back to local and reconciles later when server write fails', async () => {
    // First, make server fail
    server.use(
      http.put(`${API_BASE_URL}/api/v1/users/me/preferences`, () =>
        HttpResponse.json({ error: { code: 'X', message: 'fail' } }, { status: 500 }),
      ),
    )

    const { unmount } = renderWithQueryClient(<ThemeToggle />)

    const sw = await screen.findByRole('switch', { name: /theme mode/i })
    // Toggle ON (dark) — server will fail so we expect pending
    await userEvent.click(sw)

    // Local applied and pending set (allow transition tick)
    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(true))
    expect(window.localStorage.getItem('proficiency:themeMode')).toBe('dark')
    expect(window.localStorage.getItem('proficiency:themeMode:pending')).toBe('dark')

    // Now enable server success and re-mount component to trigger reconciliation effect
    let updateCalls = 0
    server.use(
      http.put(`${API_BASE_URL}/api/v1/users/me/preferences`, async ({ request }) => {
        updateCalls += 1
        const raw = await request.json()
        const body =
          raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
        const themeMode =
          typeof body.theme_mode === 'string' ? body.theme_mode : undefined
        return HttpResponse.json(
          {
            theme_mode: themeMode ?? 'system',
            panel_collapsed: false,
            admin_group_state: null,
          },
          { status: 200 },
        )
      }),
    )

    unmount()
    renderWithQueryClient(<ThemeToggle />)

    await waitFor(() => expect(updateCalls).toBeGreaterThan(0))
    expect(window.localStorage.getItem('proficiency:themeMode:pending')).toBeNull()
  })
})
