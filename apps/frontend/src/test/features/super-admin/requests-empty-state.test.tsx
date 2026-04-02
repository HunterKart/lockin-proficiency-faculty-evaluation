import { http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { server } from '@/test/msw/server'
import { getTestApiBase } from '@/test/api'
import { renderWithQueryClient, selectOptionByLabel } from '@/test/utils'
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
      await screen.findByText(/All caught up!/i),
    ).toBeInTheDocument()
    expect(screen.getByText(/No registration requests to review right now./i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Clear filters/i })).not.toBeInTheDocument()
  })

  it('shows the filter-specific empty state when the queue is narrowed down', async () => {
    const user = userEvent.setup()

    server.use(
      http.get(`${API_BASE}/api/v1/super-admin/requests`, () =>
        HttpResponse.json({ page: 1, pageSize: 25, total: 0, items: [] }, { status: 200 }),
      ),
    )

    renderWithQueryClient(<RequestsWorkbench />)

    await screen.findByText(/All caught up!/i)
    await selectOptionByLabel(user, /Filter by status/i, /^Pending$/i)

    expect(await screen.findByText(/No registration requests found/i)).toBeInTheDocument()
    expect(
      screen.getByText(/No university applications match your current search or filter criteria./i),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Clear filters/i })).toBeInTheDocument()
  })
})
