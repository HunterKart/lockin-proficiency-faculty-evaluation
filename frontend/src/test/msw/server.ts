import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

const API_BASE_URL = 'http://localhost:8000'

const defaultProfile = {
  university_id: 1,
  school_id: 'S-1000',
  first_name: 'Student',
  last_name: 'One',
  middle_name: null,
  username: 'student.one',
  token_version: 1,
}

export const server = setupServer(
  http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
    HttpResponse.json(defaultProfile, { status: 200 }),
  ),
  http.get(`${API_BASE_URL}/api/v1/users/me/preferences`, () =>
    HttpResponse.json(
      {
        theme_mode: 'system',
        panel_collapsed: false,
        admin_group_state: null,
      },
      { status: 200 },
    ),
  ),
  http.put(`${API_BASE_URL}/api/v1/users/me/preferences`, async ({ request }) => {
    try {
      const body = (await request.json()) as Partial<{
        theme_mode: 'light' | 'dark' | 'system'
        panel_collapsed: boolean
        admin_group_state: Record<string, unknown> | null
      }>
      const theme_mode = body.theme_mode ?? 'system'
      const panel_collapsed = body.panel_collapsed ?? false
      const admin_group_state =
        body.admin_group_state == null ? null : (body.admin_group_state as Record<string, unknown>)
      return HttpResponse.json({ theme_mode, panel_collapsed, admin_group_state }, { status: 200 })
    } catch {
      return HttpResponse.json(
        { error: { code: 'BAD_REQUEST', message: 'Invalid' } },
        { status: 400 },
      )
    }
  }),
)
