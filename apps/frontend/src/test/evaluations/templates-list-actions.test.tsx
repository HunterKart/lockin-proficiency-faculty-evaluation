import { createMemoryHistory } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, beforeEach } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'

import { resetServerState, server } from '../msw/server'
import { HttpResponse, http } from 'msw'

const API_BASE_URL = getTestApiBase()

describe('TemplatesPage actions layout', () => {
  beforeEach(() => {
    resetServerState()
  })

  function mockUniversityAdminSession() {
    server.use(
      // Keep router auth happy
      http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
        HttpResponse.json(
          {
            userId: 1,
            role: 'university_admin',
            tenantId: 1,
            redirectPath: '/university-admin/dashboard',
          },
          { status: 200 },
        ),
      ),
    )
  }

  it('shows Preview/Edit inline with Export/Archive inside a menu and opens preview from the explicit action', async () => {
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: ['/university-admin/dashboard?view=evaluation_form'],
    })
    const router = createAppRouter(queryClient, { history })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })

    const table = await screen.findByRole('table', undefined, { timeout: 5000 })
    const rows = within(table).getAllByRole('row')
    const row = rows.find((candidate) =>
      within(candidate).queryByText('Student Faculty Evaluation'),
    )
    expect(row).toBeTruthy()
    const cells = within(row as HTMLTableRowElement).getAllByRole('cell')
    const actionsCell = cells[cells.length - 1] as HTMLElement
    expect(actionsCell.className).not.toContain('text-right')

    expect(
      within(actionsCell).getByRole('button', { name: /preview student faculty evaluation/i }),
    ).toBeVisible()
    expect(
      within(actionsCell).getByRole('button', { name: /edit student faculty evaluation/i }),
    ).toBeVisible()

    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    await user.click(row as HTMLTableRowElement)
    expect(
      screen.queryByRole('dialog', { name: /student faculty evaluation/i }),
    ).not.toBeInTheDocument()

    await user.click(
      within(actionsCell).getByRole('button', { name: /preview student faculty evaluation/i }),
    )
    expect(await screen.findByRole('dialog', { name: /student faculty evaluation/i })).toBeVisible()
    await user.keyboard('{Escape}')
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: /student faculty evaluation/i }),
      ).not.toBeInTheDocument(),
    )

    await user.click(
      within(actionsCell).getByRole('button', {
        name: /More actions for Student Faculty Evaluation/i,
      }),
    )
    const exportMenu = await screen.findByRole('menuitem', { name: /export template/i })
    expect(exportMenu).toBeVisible()
    expect(await screen.findByRole('menuitem', { name: /archive/i })).toBeVisible()
    await user.hover(exportMenu)
    expect(await screen.findByRole('menuitem', { name: /export as xlsx/i })).toBeVisible()
    await user.keyboard('{Escape}')

    // Bulk selection bar appears and bulk export remains usable
    fireEvent.click(screen.getByLabelText('Select Student Faculty Evaluation'))
    expect(
      screen.queryByRole('dialog', { name: /student faculty evaluation/i }),
    ).not.toBeInTheDocument()
    expect(await screen.findByText(/Selected 1 template/)).toBeVisible()
    await user.click(screen.getByRole('button', { name: /bulk export/i }))
    expect(await screen.findByRole('menuitem', { name: /Export as XLSX/i })).toBeVisible()
  })

  it('does not open preview when edit is canceled', async () => {
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: ['/university-admin/dashboard?view=evaluation_form'],
    })
    const router = createAppRouter(queryClient, { history })
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })

    const table = await screen.findByRole('table', undefined, { timeout: 5000 })
    const rows = within(table).getAllByRole('row')
    const row = rows.find((candidate) =>
      within(candidate).queryByText('Student Faculty Evaluation'),
    )
    expect(row).toBeTruthy()

    await user.click(
      within(row as HTMLTableRowElement).getByRole('button', {
        name: /edit student faculty evaluation/i,
      }),
    )
    expect(await screen.findByRole('heading', { name: /edit evaluation template/i })).toBeVisible()

    await user.click(screen.getByRole('button', { name: /^cancel$/i }))

    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: /edit evaluation template/i }),
      ).not.toBeInTheDocument(),
    )
    expect(
      screen.queryByRole('dialog', { name: /student faculty evaluation/i }),
    ).not.toBeInTheDocument()
  })

  it('enforces acknowledgement and server-provided phrase for bulk archive', async () => {
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: ['/university-admin/dashboard?view=evaluation_form'],
    })
    const router = createAppRouter(queryClient, { history })
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })
    await user.click(await screen.findByLabelText('Select Student Faculty Evaluation'))
    await user.click(await screen.findByLabelText('Select Department Head Evaluation'))
    expect(await screen.findByText(/Selected 2 templates/)).toBeVisible()

    await user.click(screen.getByRole('button', { name: /bulk archive/i }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Archive selected templates/i)).toBeVisible()
    expect(within(dialog).getAllByText(/Student Faculty Evaluation/)[0]).toBeVisible()
    expect(within(dialog).getAllByText(/Department Head Evaluation/)[0]).toBeVisible()

    const phraseText = await screen.findByText('Archive-Confirm-Two-Templates')
    expect(phraseText).toBeVisible()

    const archiveButton = await screen.findByRole('button', { name: /Archive selected/i })
    expect(archiveButton).toBeDisabled()

    const acknowledgement = screen.getByLabelText(/archive these templates/i)
    await user.click(acknowledgement)
    expect(archiveButton).toBeDisabled()

    const input = screen.getByPlaceholderText('Archive-Confirm-Two-Templates')
    await user.type(input, 'Wrong Phrase')
    expect(archiveButton).toBeDisabled()

    await user.clear(input)
    await user.type(input, 'Archive-Confirm-Two-Templates')
    expect(archiveButton).toBeEnabled()
  })

  it('disables row-level actions when multiple templates are selected', async () => {
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: ['/university-admin/dashboard?view=evaluation_form'],
    })
    const router = createAppRouter(queryClient, { history })
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })
    await user.click(await screen.findByLabelText('Select Student Faculty Evaluation'))
    await user.click(await screen.findByLabelText('Select Department Head Evaluation'))

    const table = await screen.findByRole('table', undefined, { timeout: 5000 })
    const rows = within(table).getAllByRole('row')
    const studentRow = rows.find((row) => within(row).queryByText('Student Faculty Evaluation'))
    expect(studentRow).toBeTruthy()
    const previewButton = within(studentRow as HTMLTableRowElement).getByRole('button', {
      name: /preview student faculty evaluation/i,
    })
    expect(previewButton).toBeDisabled()
  })

  it('bulk unarchives archived templates and clears the selection', async () => {
    mockUniversityAdminSession()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const history = createMemoryHistory({
      initialEntries: ['/university-admin/dashboard?view=evaluation_form'],
    })
    const router = createAppRouter(queryClient, { history })
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: /evaluation templates/i }, { timeout: 5000 })
    await user.click(await screen.findByLabelText('Select Archived Evaluation'))
    const bulkUnarchive = await screen.findByRole('button', { name: /bulk unarchive/i })
    await user.click(bulkUnarchive)

    await waitFor(() =>
      expect(screen.queryByText(/Selected \d+ templates?/i)).not.toBeInTheDocument(),
    )
  })
})
