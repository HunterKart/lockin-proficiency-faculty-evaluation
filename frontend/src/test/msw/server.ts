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
)
