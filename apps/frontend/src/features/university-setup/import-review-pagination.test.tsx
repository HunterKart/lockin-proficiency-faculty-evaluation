import type { ReactElement } from 'react'

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import SubjectOfferingsPage from '@/features/university-setup/pages/SubjectOfferingsPage'
import SubjectsPage from '@/features/university-setup/pages/SubjectsPage'
import UsersPage from '@/features/university-setup/pages/UsersPage'

async function openImportReview(params: {
  ui: ReactElement
  openLabel: string | RegExp
  inputId: string
  fileName: string
}) {
  const user = userEvent.setup()

  render(params.ui)

  await user.click(screen.getByRole('button', { name: params.openLabel }))

  const input = document.getElementById(params.inputId) as HTMLInputElement | null
  expect(input).not.toBeNull()

  await user.upload(
    input as HTMLInputElement,
    new File(['header\nvalue'], params.fileName, {
      type: 'text/csv',
    }),
  )
  await user.click(screen.getByRole('button', { name: /Upload & Preview/i }))

  const dialog = await screen.findByRole('dialog')
  expect(
    await within(dialog).findByText('Data Preview (Rows 1–5)', undefined, { timeout: 3000 }),
  ).toBeInTheDocument()
  expect(within(dialog).queryByText('Showing 1 to 5 of 24 results')).not.toBeInTheDocument()
  expect(within(dialog).queryByRole('button', { name: 'Previous' })).not.toBeInTheDocument()
  expect(within(dialog).queryByRole('button', { name: 'Page 1' })).not.toBeInTheDocument()
  expect(within(dialog).queryByRole('button', { name: 'Next' })).not.toBeInTheDocument()
}

describe('University setup import review surfaces', () => {
  it('removes mock pagination from the users import review preview', async () => {
    await openImportReview({
      ui: <UsersPage />,
      openLabel: /Import CSV/i,
      inputId: 'import-users-file',
      fileName: 'users.csv',
    })
  })

  it('removes mock pagination from the subjects import review preview', async () => {
    await openImportReview({
      ui: <SubjectsPage />,
      openLabel: /Import subject/i,
      inputId: 'import-subjects-file',
      fileName: 'subjects.csv',
    })
  })

  it('removes mock pagination from the subject offerings import review preview', async () => {
    await openImportReview({
      ui: <SubjectOfferingsPage />,
      openLabel: /Import offerings/i,
      inputId: 'import-offerings-file',
      fileName: 'offerings.csv',
    })
  })
})
