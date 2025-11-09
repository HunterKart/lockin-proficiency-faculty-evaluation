import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

import { getTestApiBase } from '@/test/api'

const API_BASE_URL = getTestApiBase()

const defaultProfile = {
  university_id: 1,
  school_id: 'S-1000',
  first_name: 'Student',
  last_name: 'One',
  middle_name: null,
  username: 'student.one',
  token_version: 1,
}

const defaultPrefs: {
  theme_mode: 'light' | 'dark' | 'system'
  panel_collapsed: boolean
  admin_group_state: Record<string, unknown> | null
} = {
  theme_mode: 'system',
  panel_collapsed: false,
  admin_group_state: null,
}

let currentPrefs = { ...defaultPrefs }

export const server = setupServer(
  http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
    HttpResponse.json(defaultProfile, { status: 200 }),
  ),
  http.get(`${API_BASE_URL}/api/v1/users/me/preferences`, () =>
    HttpResponse.json(currentPrefs, { status: 200 }),
  ),
  http.get(`${API_BASE_URL}/api/v1/super-admin/notifications`, () =>
    HttpResponse.json(
      {
        unreadCount: 0,
        items: [],
      },
      { status: 200 },
    ),
  ),
  http.get(`${API_BASE_URL}/api/v1/public/university-registration/status`, () =>
    HttpResponse.json({ allowed: true, requestId: null, status: null }, { status: 200 }),
  ),
  http.post(`${API_BASE_URL}/api/v1/super-admin/notifications/:id/acknowledge`, () =>
    HttpResponse.text('', { status: 204 }),
  ),
  http.put(`${API_BASE_URL}/api/v1/users/me/preferences`, async ({ request }) => {
    try {
      const body = (await request.json()) as Partial<{
        theme_mode: 'light' | 'dark' | 'system'
        panel_collapsed: boolean
        admin_group_state: Record<string, unknown> | null
      }>
      currentPrefs = {
        theme_mode: body.theme_mode ?? currentPrefs.theme_mode,
        panel_collapsed:
          typeof body.panel_collapsed === 'boolean'
            ? body.panel_collapsed
            : currentPrefs.panel_collapsed,
        admin_group_state:
          body.admin_group_state == null
            ? currentPrefs.admin_group_state
            : (body.admin_group_state as Record<string, unknown>),
      }
      return HttpResponse.json(currentPrefs, { status: 200 })
    } catch {
      return HttpResponse.json(
        { error: { code: 'BAD_REQUEST', message: 'Invalid' } },
        { status: 400 },
      )
    }
  }),
)

export function resetServerState(): void {
  currentPrefs = { ...defaultPrefs }
}
