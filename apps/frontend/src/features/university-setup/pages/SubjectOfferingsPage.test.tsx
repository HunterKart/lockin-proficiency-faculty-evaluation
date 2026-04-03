import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import SubjectOfferingsPage from '@/features/university-setup/pages/SubjectOfferingsPage'

const IMPORT_FLOW_TIMEOUT_MS = 35_000

describe('SubjectOfferingsPage', { timeout: IMPORT_FLOW_TIMEOUT_MS }, () => {
  it('shows the refined table column order with a combined schedule column', () => {
    render(<SubjectOfferingsPage />)

    const namedHeaders = screen
      .getAllByRole('columnheader')
      .map((header) => header.textContent?.trim() ?? '')
      .filter(Boolean)

    expect(namedHeaders).toEqual([
      'EDP Code',
      'Course Code',
      'Schedule',
      'Academic Term',
      'Instructor',
      'Action',
    ])

    expect(screen.queryByRole('columnheader', { name: /^Program$/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: /^Room$/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: /^Class Type$/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: /^Days$/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: /^Time$/i })).not.toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: /^Academic Term$/i })).toBeInTheDocument()
    expect(screen.queryByText(/^Lecture$/i)).not.toBeInTheDocument()
    expect(screen.getAllByText('TTHSU • 2:30 PM – 3:30 PM').length).toBeGreaterThan(0)
    expect(screen.getAllByText('2025-2026 · 1st Semester').length).toBeGreaterThan(0)
  })

  it('uses text inputs for course code and instructor and native time fields', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<SubjectOfferingsPage />)

    await user.click(screen.getByRole('button', { name: /Add offering/i }))

    const dialog = await screen.findByRole('dialog', { name: /Add Offering Details/i })

    expect(within(dialog).queryByLabelText(/^Program$/i)).not.toBeInTheDocument()
    expect(within(dialog).queryByText(/^Subject \/ Descriptive Title$/i)).not.toBeInTheDocument()
    expect(within(dialog).getByText(/^Time$/i)).toBeInTheDocument()
    expect(within(dialog).getAllByText(/^Days$/i)).toHaveLength(1)
    expect(within(dialog).getByLabelText(/^Course Code$/i)).toHaveAttribute('type', 'text')
    expect(within(dialog).getByLabelText(/^Room$/i)).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/^Instructor$/i)).toHaveAttribute('type', 'text')
    expect(
      within(dialog).queryByRole('combobox', { name: /^Course Code$/i }),
    ).not.toBeInTheDocument()
    expect(
      within(dialog).queryByRole('combobox', { name: /^Instructor$/i }),
    ).not.toBeInTheDocument()
    expect(within(dialog).getByLabelText(/^Start time$/i)).toHaveAttribute('type', 'time')
    expect(within(dialog).getByLabelText(/^End time$/i)).toHaveAttribute('type', 'time')
    expect(
      within(dialog).queryByRole('button', { name: /^Open start time picker$/i }),
    ).not.toBeInTheDocument()
    expect(
      within(dialog).queryByRole('button', { name: /^Open end time picker$/i }),
    ).not.toBeInTheDocument()
    expect(within(dialog).getByRole('combobox', { name: /^Class Type$/i })).toBeInTheDocument()

    await user.click(within(dialog).getByRole('combobox', { name: /^Class Type$/i }))

    const listbox = await screen.findByRole('listbox')
    expect(within(listbox).getByRole('option', { name: /^Lecture$/i })).toBeInTheDocument()
    expect(within(listbox).getByRole('option', { name: /^Lab$/i })).toBeInTheDocument()
    expect(within(listbox).getByRole('option', { name: /^Both$/i })).toBeInTheDocument()
  })

  it('keeps the edit action enabled when opening an editable offering unchanged', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<SubjectOfferingsPage />)

    await user.click(screen.getAllByRole('button', { name: /^Edit offering$/i })[0])

    const dialog = await screen.findByRole('dialog', { name: /Edit Offering Details/i })
    expect(within(dialog).getByRole('button', { name: /^Edit Offerings$/i })).toBeEnabled()
  })

  it('widens the import review modal and gives the body its own scrollbar', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<SubjectOfferingsPage />)

    await user.click(screen.getByRole('button', { name: /Import offerings/i }))

    const uploadDialog = screen.getByRole('dialog', { name: /Import Subject Offerings/i })
    const fileInput = uploadDialog.ownerDocument.getElementById(
      'import-offerings-file',
    ) as HTMLInputElement
    const file = new File(
      [
        'edp_code,course_code,days,start_time,end_time,program,instructor\n49626,CC-ACCTG21,MWF,02:30 PM,03:30 PM,BSIT,Dr. Janette Tanquis\n',
      ],
      'subject_offerings.csv',
      {
        type: 'text/csv',
      },
    )

    await user.upload(fileInput, file)
    await user.click(within(uploadDialog).getByRole('button', { name: /Upload & Preview/i }))

    const reviewDialog = await screen.findByRole('dialog', { name: /Import Subject Offerings/i })
    expect(reviewDialog).toHaveClass('sm:max-w-6xl')
    expect(reviewDialog).toHaveClass('max-h-[calc(100vh-2rem)]')

    expect(screen.getByTestId('subject-offerings-import-review-body')).toHaveClass(
      'overflow-y-auto',
    )
  })
})
