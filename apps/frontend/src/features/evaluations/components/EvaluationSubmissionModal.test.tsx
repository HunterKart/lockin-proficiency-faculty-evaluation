import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { EvaluationSubmissionModal } from '@/features/evaluations/components/EvaluationSubmissionModal'

describe('EvaluationSubmissionModal', () => {
  it('renders as a wide preview dialog and exposes likert tooltips', async () => {
    const user = userEvent.setup()

    render(
      <EvaluationSubmissionModal
        open
        onClose={vi.fn()}
        submittedDate="Oct 15, 2025"
        profileFields={[
          { label: 'Teacher Name', value: 'Dr. Alexander Y. Bucol' },
          { label: 'EDP Code', value: '44760' },
          { label: 'Course Code', value: 'IT-CPSTONE40' },
        ]}
      />,
    )

    const dialog = screen.getByRole('dialog', { name: /view evaluation details/i })
    expect(dialog.className).toContain('!max-w-[72rem]')
    expect(dialog.className).toContain('w-[min(96vw,72rem)]')

    await user.hover(
      screen.getByLabelText(
        /4 - Agree for Provides a copy of the syllabus\/course guide\/lesson guide/i,
      ),
    )

    expect(await screen.findByRole('tooltip')).toHaveTextContent('4 - Agree')
  })
})
