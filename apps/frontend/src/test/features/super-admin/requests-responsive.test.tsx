import { http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { server } from '@/test/msw/server'
import { getTestApiBase } from '@/test/api'
import { renderWithQueryClient } from '@/test/utils'
import RequestsWorkbench from '@/features/super-admin/registration/requests-workbench'

const API_BASE = getTestApiBase()

function mockViewport(width: number) {
  Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: width })
  window.matchMedia = ((query: string) => ({
    matches: query === '(max-width: 767px)' ? width < 768 : false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia
  window.dispatchEvent(new Event('resize'))
}

const listResponse = {
  page: 1,
  pageSize: 25,
  total: 1,
  items: [
    {
      id: 3,
      universityName: 'Harborview University',
      acronym: 'HU',
      status: 'pending_review',
      submittedAt: '2026-04-03T09:30:00+08:00',
      decisionAt: null,
      claim: {
        status: 'unclaimed',
        claimedBy: null,
        claimStartedAt: null,
        lastHeartbeatAt: null,
        expiresAt: null,
        isOwnedByRequester: false,
      },
      registrant: {
        fullName: 'Jordan Castillo',
        jobTitle: 'Director',
        email: 'jordan.castillo@harborview.edu',
        phone: null,
      },
    },
  ],
}

describe('Requests workbench responsive layout', () => {
  it('renders a table on wider screens', async () => {
    mockViewport(1280)

    server.use(
      http.get(`${API_BASE}/api/v1/super-admin/requests`, () =>
        HttpResponse.json(listResponse, { status: 200 }),
      ),
    )

    renderWithQueryClient(<RequestsWorkbench />)

    expect(await screen.findByRole('table')).toBeInTheDocument()
    expect(screen.queryByTestId('registration-requests-mobile-list')).not.toBeInTheDocument()
  })

  it('renders stacked cards on narrow screens', async () => {
    mockViewport(480)

    server.use(
      http.get(`${API_BASE}/api/v1/super-admin/requests`, () =>
        HttpResponse.json(listResponse, { status: 200 }),
      ),
    )

    renderWithQueryClient(<RequestsWorkbench />)

    expect(await screen.findByTestId('registration-requests-mobile-list')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})
