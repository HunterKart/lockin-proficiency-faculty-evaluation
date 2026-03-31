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
        template={{
          template_id: 1,
          template_version_id: 1,
          template_name: 'Student Faculty Evaluation',
          intended_evaluator: 'student',
          likert_scale: '5_point',
          questions: [],
        }}
        itemsDetail={[
          {
            question_id: 1,
            question_prompt:
              'Provides a copy of the syllabus/course guide/lesson guide and relevant instructional materials beforehand for the students to prepare and study in advance.',
            criterion_title: 'Preparation',
            response_type: 'likert',
            likert_value: 4,
          },
        ]}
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
