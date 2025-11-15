import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import TemplatesPage from '@/features/evaluations/admin/TemplatesPage'

function renderTemplatesPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={queryClient}>
      <TemplatesPage />
    </QueryClientProvider>,
  )
  return { user }
}

describe('Evaluation templates – admin experience', () => {
  it('filters templates using lifecycle tabs', async () => {
    const { user } = renderTemplatesPage()

    await screen.findByText('Student Faculty Evaluation')
    await user.click(screen.getByRole('button', { name: /draft/i }))
    await waitFor(() => expect(screen.getByText('Department Head Evaluation')).toBeVisible())
    await waitFor(() => expect(screen.queryByText('Student Faculty Evaluation')).toBeNull())

    await user.click(screen.getByRole('button', { name: /all/i }))
    expect(await screen.findByText('Student Faculty Evaluation')).toBeVisible()
  })

  it('creates a template through the wizard flow', async () => {
    const { user } = renderTemplatesPage()
    await screen.findByText('Student Faculty Evaluation')

    await user.click(screen.getByRole('button', { name: /create template/i }))
    const nameInput = await screen.findByLabelText(/template name/i)
    await user.clear(nameInput)
    await user.type(nameInput, 'Advisory Template')

    await user.click(screen.getByRole('button', { name: /next/i }))
    await user.click(screen.getByRole('button', { name: /next/i }))
    await user.click(screen.getByRole('button', { name: /next/i }))
    await user.click(screen.getByRole('button', { name: /save template/i }))

    expect(await screen.findByText('Advisory Template')).toBeVisible()
  })

  it('archives a template after confirming the typed phrase', async () => {
    const { user } = renderTemplatesPage()
    await screen.findByText('Student Faculty Evaluation')

    const studentRow = screen.getByText('Student Faculty Evaluation').closest('[role="row"]')
    if (!studentRow) throw new Error('Row not found')
    await user.click(within(studentRow).getByRole('button', { name: /^archive$/i }))
    const phraseInput = await screen.findByLabelText(/type archive template to confirm/i)
    await user.type(phraseInput, 'ARCHIVE TEMPLATE')
    await user.click(screen.getByRole('button', { name: /archive template/i }))

    await user.click(screen.getByRole('button', { name: /active/i }))
    await waitFor(() => expect(screen.queryByText('Student Faculty Evaluation')).toBeNull())

    await user.click(screen.getByRole('button', { name: /archived/i }))
    expect(await screen.findByText('Student Faculty Evaluation')).toBeVisible()
  })
})
