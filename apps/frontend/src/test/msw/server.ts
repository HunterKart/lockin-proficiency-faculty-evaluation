import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

import { getTestApiBase } from '@/test/api'
import {
  getEvaluationExecutionHandlers,
  resetEvaluationExecutionState,
} from '@/test/api/evaluation-execution'
import {
  getAcademicReferenceHandlers,
  getEvaluationHandlers,
  resetEvaluationTestState,
} from '@/test/api/evaluations'
import { getManualSignupHandlers, resetManualSignupState } from '@/test/api/manual-signup'
import {
  getUniversityAdminAccessCodeHandlers,
  resetUniversityAdminAccessCodesState,
} from '@/test/api/university-admin-access-codes'

const API_BASE_URL = getTestApiBase()

const geoCountries = [
  { code: 'PH', name: 'Philippines' },
  { code: 'SG', name: 'Singapore' },
]

const geoStates: Record<string, { id: number; code: string | null; name: string }[]> = {
  PH: [
    { id: 1, code: 'MM', name: 'Metro Manila' },
    { id: 2, code: 'CEB', name: 'Cebu' },
  ],
  SG: [],
}

const geoCitiesByState: Record<number, { id: number; name: string }[]> = {
  1: [
    { id: 101, name: 'Quezon City' },
    { id: 102, name: 'Makati City' },
  ],
  2: [
    { id: 201, name: 'Cebu City' },
    { id: 202, name: 'Mandaue City' },
  ],
}

const geoCitiesByCountry: Record<string, { id: number; name: string }[]> = {
  SG: [{ id: 301, name: 'Singapore' }],
}

const defaultProfile = {
  university_id: 1,
  university_name: 'University of Cebu: Lapu-Lapu and Mandaue',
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

const defaultUniversityDirectorySummary = {
  total: 0,
  active: 0,
  inactive: 0,
}

export const server = setupServer(
  http.get(`${API_BASE_URL}/api/v1/geo/countries`, () =>
    HttpResponse.json(geoCountries, { status: 200 }),
  ),
  http.get(`${API_BASE_URL}/api/v1/geo/countries/:countryIso2/states`, ({ params }) => {
    const code = (params.countryIso2 as string | undefined)?.toUpperCase() ?? ''
    return HttpResponse.json(geoStates[code] ?? [], { status: 200 })
  }),
  http.get(
    `${API_BASE_URL}/api/v1/geo/countries/:countryIso2/states/:stateIso2/cities`,
    ({ request }) => {
      const url = new URL(request.url)
      const stateIdParam = url.searchParams.get('stateId')
      const stateId = stateIdParam ? Number(stateIdParam) : NaN
      const query = (url.searchParams.get('q') ?? '').toLowerCase()
      const options = geoCitiesByState[stateId] ?? []
      const filtered = query
        ? options.filter((city) => city.name.toLowerCase().includes(query))
        : options
      return HttpResponse.json(filtered, { status: 200 })
    },
  ),
  http.get(`${API_BASE_URL}/api/v1/geo/countries/:countryIso2/cities`, ({ params, request }) => {
    const code = (params.countryIso2 as string | undefined)?.toUpperCase() ?? ''
    const url = new URL(request.url)
    const query = (url.searchParams.get('q') ?? '').toLowerCase()
    const options = geoCitiesByCountry[code] ?? []
    const filtered = query
      ? options.filter((city) => city.name.toLowerCase().includes(query))
      : options
    return HttpResponse.json(filtered, { status: 200 })
  }),
  http.get(`${API_BASE_URL}/api/v1/auth/me`, () =>
    HttpResponse.json(defaultProfile, { status: 200 }),
  ),
  http.get(`${API_BASE_URL}/api/v1/users/me/preferences`, () =>
    HttpResponse.json(currentPrefs, { status: 200 }),
  ),
  http.get(/\/api\/v1\/university-admin\/university-setup\/enrollments\/import-batches$/, () =>
    HttpResponse.json({ batches: [] }, { status: 200 }),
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
  http.get(`${API_BASE_URL}/api/v1/super-admin/dashboard/summary`, () =>
    HttpResponse.json(
      {
        totals: {
          totalUniversities: 0,
          pendingRegistrations: 0,
          totalUsers: 0,
          platformAdmins: 0,
        },
        recentActivity: [],
      },
      { status: 200 },
    ),
  ),
  http.get(`${API_BASE_URL}/api/v1/super-admin/dashboard/university-growth`, ({ request }) => {
    const url = new URL(request.url)
    const windowMonths = Number(url.searchParams.get('windowMonths'))

    return HttpResponse.json(
      {
        windowMonths: windowMonths === 12 ? 12 : 6,
        points: [],
      },
      { status: 200 },
    )
  }),
  http.get(`${API_BASE_URL}/api/v1/super-admin/universities`, ({ request }) => {
    const url = new URL(request.url)
    const page = Number(url.searchParams.get('page'))
    const pageSize = Number(url.searchParams.get('pageSize'))

    return HttpResponse.json(
      {
        items: [],
        page: Number.isInteger(page) && page > 0 ? page : 1,
        pageSize: Number.isInteger(pageSize) && pageSize > 0 ? pageSize : 10,
        total: 0,
        summary: defaultUniversityDirectorySummary,
      },
      { status: 200 },
    )
  }),
  http.get(`${API_BASE_URL}/api/v1/public/university-registration/status`, () =>
    HttpResponse.json({ allowed: true, requestId: null, status: null }, { status: 200 }),
  ),
  http.post(`${API_BASE_URL}/api/v1/super-admin/notifications/:id/acknowledge`, () =>
    HttpResponse.text('', { status: 204 }),
  ),
  http.post(`${API_BASE_URL}/api/v1/super-admin/notifications/acknowledge-all`, () =>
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
  ...getEvaluationExecutionHandlers(),
  ...getAcademicReferenceHandlers(),
  ...getEvaluationHandlers(),
  ...getManualSignupHandlers(),
  ...getUniversityAdminAccessCodeHandlers(),
)

export function resetServerState(): void {
  currentPrefs = { ...defaultPrefs }
  resetEvaluationExecutionState()
  resetEvaluationTestState()
  resetManualSignupState()
  resetUniversityAdminAccessCodesState()
}
