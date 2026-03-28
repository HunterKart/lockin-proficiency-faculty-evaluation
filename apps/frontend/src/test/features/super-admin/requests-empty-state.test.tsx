import { http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { server } from '@/test/msw/server'
import { getTestApiBase } from '@/test/api'
import { renderWithQueryClient } from '@/test/utils'
import RequestsWorkbench from '@/features/super-admin/registration/requests-workbench'

const API_BASE = getTestApiBase()

describe('Requests workbench empty state', () => {
  it('renders a friendly empty-state message when no requests are returned', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/super-admin/requests`, () =>
        HttpResponse.json({ page: 1, pageSize: 25, total: 0, items: [] }, { status: 200 }),
      ),
    )

    renderWithQueryClient(<RequestsWorkbench />)

    expect(
      await screen.findByText(/All caught up! No registration requests to review right now./i),
    ).toBeInTheDocument()
  })
})
