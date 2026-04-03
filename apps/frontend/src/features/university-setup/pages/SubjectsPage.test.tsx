import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import SubjectsPage from '@/features/university-setup/pages/SubjectsPage'

const IMPORT_FLOW_TIMEOUT_MS = 35_000

describe('SubjectsPage', { timeout: IMPORT_FLOW_TIMEOUT_MS }, () => {
  it('does not show department field or table column', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<SubjectsPage />)

    expect(screen.queryByRole('columnheader', { name: /^Department$/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Filter by Department/i })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Add subject/i }))

    const dialog = await screen.findByRole('dialog', { name: /Add New Subject/i })
    expect(within(dialog).queryByLabelText(/^Department/i)).not.toBeInTheDocument()
    expect(within(dialog).getByLabelText(/^Course Code/i)).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/^Descriptive Title/i)).toBeInTheDocument()
  })

  it('widens the import review modal and gives the body its own scrollbar', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<SubjectsPage />)

    await user.click(screen.getByRole('button', { name: /Import subject/i }))

    const uploadDialog = screen.getByRole('dialog', { name: /Import Subjects/i })
    const fileInput = uploadDialog.ownerDocument.getElementById(
      'import-subjects-file',
    ) as HTMLInputElement
    const file = new File(
      ['course_code,descriptive_title\nENGL 100,Communication Arts\n'],
      'subjects.csv',
      {
        type: 'text/csv',
      },
    )

    await user.upload(fileInput, file)
    await user.click(within(uploadDialog).getByRole('button', { name: /Upload & Preview/i }))

    const reviewDialog = await screen.findByRole('dialog', { name: /Import Subject/i })
    expect(reviewDialog).toHaveClass('sm:max-w-5xl')
    expect(reviewDialog).toHaveClass('max-h-[calc(100vh-2rem)]')

    expect(screen.getByTestId('subjects-import-review-body')).toHaveClass('overflow-y-auto')
  })
})
