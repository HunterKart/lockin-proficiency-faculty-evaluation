import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { EvaluationSubmissionModal } from '@/features/evaluations/components/EvaluationSubmissionModal'
import { EvaluationUnsavedChangesDialog } from '@/features/evaluations/components/EvaluationUnsavedChangesDialog'
import { EvaluatorActiveWindowBanner } from '@/features/evaluations/components/evaluation-window-state'
import TeacherDetailsModal from '@/features/evaluations/department-head/TeacherDetailsModal'

function getDialogOverlay(): HTMLElement {
  const overlay = document.querySelector('[data-slot="dialog-overlay"]')
  expect(overlay).toBeInstanceOf(HTMLElement)
  return overlay as HTMLElement
}

describe('evaluation dialog behavior', () => {
  it('closes the teacher preview modal on outside click and Escape', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()

    render(
      <TeacherDetailsModal
        isOpen
        onClose={onClose}
        onProceed={() => {}}
        teacher={{
          facultyName: 'Dr. Alexander Y. Bucol',
          status: 'Pending',
          department: 'College of Computer Studies',
        }}
      />,
    )

    await user.click(getDialogOverlay())
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))

    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2))
  })

  it('closes the read-only evaluation details modal on outside click and Escape', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()

    render(
      <EvaluationSubmissionModal
        open
        onClose={onClose}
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
            question_prompt: 'Question 1',
            criterion_title: 'Preparation',
            response_type: 'likert',
            likert_value: 4,
          },
        ]}
        profileFields={[
          { label: 'Teacher Name', value: 'Dr. Alexander Y. Bucol' },
          { label: 'EDP Code', value: '44760' },
        ]}
      />,
    )

    await user.click(getDialogOverlay())
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))

    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2))
  })

  it('keeps the unsaved-changes dialog open on outside click', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()

    render(
      <EvaluationUnsavedChangesDialog
        open
        onOpenChange={onOpenChange}
        onStay={() => {}}
        onLeave={() => {}}
      />,
    )

    await user.click(getDialogOverlay())
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: /unsaved changes/i })).toBeVisible()
  })

  it('opens the active evaluation details dialog at the wider width and closes on Escape', async () => {
    const user = userEvent.setup()

    render(
      <EvaluatorActiveWindowBanner
        role="student"
        storageKey="student-test-banner"
        activePeriods={[
          {
            period_id: 101,
            school_year_label: 'AY 2025 - 2026',
            semester: '1st Semester',
            assessment_period: 'midterm',
            modality_label: 'Face-to-Face',
            template_mode: 'shared',
            start_at: '2026-03-20T08:00:00+08:00',
            end_at: '2026-04-20T17:00:00+08:00',
            state: 'active',
          },
        ]}
      />,
    )

    await user.click(screen.getByRole('button', { name: /view details/i }))

    const dialog = await screen.findByRole('dialog', { name: /evaluation period information/i })
    expect(dialog.className).toContain('sm:max-w-xl')
    expect(screen.getByText('Academic term')).toBeVisible()
    expect(screen.getByText('Schedule')).toBeVisible()
    expect(screen.getByText('Setup')).toBeVisible()
    expect(screen.getByText(/AY 2025 - 2026 • 1st Semester • Midterm/i)).toBeVisible()

    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: /evaluation period information/i }),
      ).not.toBeInTheDocument(),
    )
  })

  it('renders a structured summary block for each active period', async () => {
    const user = userEvent.setup()

    render(
      <EvaluatorActiveWindowBanner
        role="student"
        storageKey="student-test-banner-multiple"
        activePeriods={[
          {
            period_id: 101,
            school_year_label: 'AY 2025 - 2026',
            semester: '1st Semester',
            assessment_period: 'midterm',
            modality_label: 'Face-to-Face',
            template_mode: 'shared',
            start_at: '2026-03-20T08:00:00+08:00',
            end_at: '2026-04-20T17:00:00+08:00',
            state: 'active',
          },
          {
            period_id: 102,
            school_year_label: 'AY 2025 - 2026',
            semester: '2nd Semester',
            assessment_period: 'final',
            modality_label: 'Online',
            template_mode: 'separate',
            start_at: '2026-05-01T08:00:00+08:00',
            end_at: '2026-05-15T17:00:00+08:00',
            state: 'active',
          },
        ]}
      />,
    )

    await user.click(screen.getByRole('button', { name: /view details/i }))

    await screen.findByRole('dialog', { name: /evaluation period information/i })
    expect(screen.getByText('Midterm evaluation')).toBeVisible()
    expect(screen.getByText('Final evaluation')).toBeVisible()
    expect(screen.getAllByText('Academic term')).toHaveLength(2)
    expect(screen.getAllByText('Schedule')).toHaveLength(2)
    expect(screen.getAllByText('Setup')).toHaveLength(2)
  })
})
