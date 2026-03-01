import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import AssignmentPage from '@/features/evaluations/admin/AssignmentPage'
import { getTestApiBase } from '@/test/api'
import { server } from '@/test/msw/server'
import { renderWithQueryClient } from '@/test/utils'

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useBlocker: () => ({
      status: 'unblocked',
      proceed: vi.fn(),
      reset: vi.fn(),
    }),
  }
})

const API_BASE_URL = `${getTestApiBase()}/api/v1`

describe('AssignmentPage (read-only backend mode)', () => {
  it('shows read-only messaging and disables write actions', async () => {
    renderWithQueryClient(<AssignmentPage />)

    expect(await screen.findByText(/evaluation assignment read-only mode/i)).toBeInTheDocument()
    expect(screen.getByText(/list\/search\/pagination are now backend-driven/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /new assignment/i })).toBeDisabled()
  })

  it('renders backend data and supports status filtering', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AssignmentPage />)

    expect(await screen.findByText(/ay 2025 - 2026 · 1st semester/i)).toBeInTheDocument()
    expect(screen.getByText(/page 1 of 1 \(1 total\)/i)).toBeInTheDocument()
    expect(screen.queryByText(/showing \d+ to \d+ of \d+ results/i)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /filter by status/i }))
    await user.click(await screen.findByRole('menuitem', { name: /active/i }))

    await waitFor(() => {
      expect(screen.getByText(/no assignments found/i)).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /active/i }))
    await user.click(await screen.findByRole('menuitem', { name: /clear status filter/i }))

    await waitFor(() => {
      expect(screen.getByText(/ay 2025 - 2026 · 1st semester/i)).toBeInTheDocument()
    })
  })

  it('applies server-side search and recovers when cleared', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AssignmentPage />)

    const searchInput = await screen.findByPlaceholderText(/search term, templates and etc/i)
    await user.clear(searchInput)
    await user.type(searchInput, 'department head')

    await waitFor(() => {
      expect(screen.getByText(/no assignments found/i)).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /clear assignment search/i }))

    await waitFor(() => {
      expect(screen.getByText(/ay 2025 - 2026 · 1st semester/i)).toBeInTheDocument()
    })
  })

  it('keeps selected rows when changing pages and clears only on filter changes', async () => {
    const periods = Array.from({ length: 6 }, (_, index) => ({
      id: index + 1,
      term_id: 100 + index,
      term_label: `AY 2025 - 2026 · Section ${index + 1}`,
      modality_id: 2,
      modality_label: 'Face-to-Face',
      assessment_period: 'midterm',
      state: 'scheduled',
      start_at: new Date(Date.now() + 86400000).toISOString(),
      end_at: new Date(Date.now() + 86400000 * 7).toISOString(),
      template_assignments: [
        {
          role: 'student',
          template_id: 1,
          template_name: `Template ${index + 1}`,
          intended_evaluator: 'student',
          state: 'scheduled',
        },
      ],
      summary_snapshot: null,
    }))

    server.use(
      http.get(`${API_BASE_URL}/evaluations/periods`, ({ request }) => {
        const url = new URL(request.url)
        const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1)
        const pageSize = Math.max(1, Number(url.searchParams.get('page_size') ?? '5') || 5)
        const start = (page - 1) * pageSize
        const pagedData = periods.slice(start, start + pageSize)
        return HttpResponse.json({
          data: pagedData,
          pagination: {
            page,
            page_size: pageSize,
            total_items: periods.length,
            total_pages: Math.ceil(periods.length / pageSize),
          },
        })
      }),
    )

    const user = userEvent.setup()
    renderWithQueryClient(<AssignmentPage />)

    const firstRowCheckbox = await screen.findByRole('checkbox', {
      name: /select ay 2025 - 2026 · section 1/i,
    })
    await user.click(firstRowCheckbox)
    expect(screen.getByText(/selected 1 assignment/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /go to next page/i }))
    await waitFor(() => {
      expect(screen.getByText(/page 2 of 2 \(6 total\)/i)).toBeInTheDocument()
    })
    expect(screen.getByText(/selected 1 assignment/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /go to previous page/i }))
    await waitFor(() => {
      expect(
        screen.getByRole('checkbox', { name: /select ay 2025 - 2026 · section 1/i }),
      ).toBeChecked()
    })
  })
})
