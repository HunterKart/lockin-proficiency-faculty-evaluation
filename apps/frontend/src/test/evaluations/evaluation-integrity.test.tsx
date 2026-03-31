import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type {
  EvaluationDraftState,
  EvaluationDraftUpsertRequest,
  EvaluationPendingDetail,
  EvaluationSubmitRequest,
} from '@/api/evaluations/execution'
import {
  FACULTY_EVALUATION_SECTIONS,
  REQUIRED_OPEN_ENDED_QUESTION,
} from '@/features/evaluations/components/faculty-evaluation-content'
import {
  detectEvaluationIntegrityIssues,
  type EvaluationIntegrityIssueCode,
} from '@/features/evaluations/components/evaluation-integrity'
import EvaluateFacultyForm from '@/features/evaluations/student/EvaluateFacultyForm'

const TEST_TEMPLATE = {
  template_id: 1001,
  template_version_id: 2001,
  template_name: 'Student Faculty Evaluation',
  intended_evaluator: 'student',
  likert_scale: '5_point' as const,
  questions: [
    {
      id: 11,
      criterion_id: 1,
      criterion_title: 'I. Preparation (15%)',
      type: 'likert' as const,
      prompt: FACULTY_EVALUATION_SECTIONS[0]?.criteria[0] ?? 'Preparation criterion 1',
      placeholder: null,
      is_required: true,
      order_index: 0,
    },
    {
      id: 12,
      criterion_id: 1,
      criterion_title: 'I. Preparation (15%)',
      type: 'likert' as const,
      prompt: FACULTY_EVALUATION_SECTIONS[0]?.criteria[1] ?? 'Preparation criterion 2',
      placeholder: null,
      is_required: true,
      order_index: 1,
    },
    {
      id: 13,
      criterion_id: 2,
      criterion_title: 'II. Teaching and Learning Process (35%)',
      type: 'likert' as const,
      prompt:
        FACULTY_EVALUATION_SECTIONS[1]?.criteria[0] ?? 'Teaching and Learning Process criterion 1',
      placeholder: null,
      is_required: true,
      order_index: 2,
    },
    {
      id: 14,
      criterion_id: 2,
      criterion_title: 'II. Teaching and Learning Process (35%)',
      type: 'likert' as const,
      prompt:
        FACULTY_EVALUATION_SECTIONS[1]?.criteria[1] ?? 'Teaching and Learning Process criterion 2',
      placeholder: null,
      is_required: true,
      order_index: 3,
    },
    {
      id: 15,
      criterion_id: null,
      criterion_title: null,
      type: 'open_ended' as const,
      prompt: REQUIRED_OPEN_ENDED_QUESTION,
      placeholder: 'Share a specific example.',
      is_required: true,
      order_index: 4,
    },
  ],
}

function buildPendingDetail(): EvaluationPendingDetail {
  return {
    evaluation_id: 501,
    role: 'student',
    status: 'pending',
    faculty: {
      id: 41,
      display_name: 'Dr. Alexander Y. Bucol',
      department_id: 7,
      department_name: 'College of Computer Studies',
    },
    period: {
      id: 61,
      term_id: 4,
      semester: '1st Semester',
      school_year_label: 'AY 2025 - 2026',
      modality_id: 2,
      modality_label: 'Face-to-Face',
      assessment_period: 'midterm',
      start_at: '2026-03-20T08:00:00+08:00',
      end_at: '2026-04-20T17:00:00+08:00',
      due_at: '2026-04-20T17:00:00+08:00',
    },
    subject: {
      id: 81,
      subject_name_abbreviated: 'IT-CPSTONE40',
      subject_full_name: 'Capstone Project 4.0',
    },
    subject_offering: {
      id: 91,
      edp_code: '44760',
      subject_type: 'Standard',
      start_time: '08:00:00',
      end_time: '09:30:00',
      days: 'Mon,Wed',
      room: 'RM-302',
    },
    template: TEST_TEMPLATE,
    draft: null,
    can_submit: true,
    progress_pct: 0,
    draft_saved_at: null,
  }
}

function createDraftState(payload: EvaluationDraftUpsertRequest): EvaluationDraftState {
  return {
    task_id: 501,
    responses: payload.responses,
    progress_pct: payload.progress_pct ?? 0,
    started_at: payload.started_at ?? null,
    draft_saved_at: new Date().toISOString(),
  }
}

function renderEvaluationForm(options?: {
  onSubmitEvaluation?: (payload: EvaluationSubmitRequest) => Promise<void>
  onSubmitSuccess?: () => void
}) {
  render(
    <EvaluateFacultyForm
      detail={buildPendingDetail()}
      onBack={() => {}}
      onSubmitSuccess={options?.onSubmitSuccess ?? (() => {})}
      onSaveDraft={async (payload) => createDraftState(payload)}
      onSubmitEvaluation={options?.onSubmitEvaluation ?? (async () => {})}
    />,
  )
}

function selectRatingForAll(value: number) {
  const inputs = Array.from(
    document.querySelectorAll<HTMLInputElement>(`input[type="radio"][value="${value}"]`),
  )
  expect(inputs.length).toBeGreaterThan(0)
  inputs.forEach((input) => {
    fireEvent.click(input)
  })
}

function selectVariedRatings() {
  const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="radio"]'))
  const groupNames = Array.from(new Set(inputs.map((input) => input.name)))

  groupNames.forEach((groupName, index) => {
    const value = String((index % 5) + 1)
    const target = document.querySelector<HTMLInputElement>(
      `input[name="${groupName}"][value="${value}"]`,
    )

    if (target) {
      fireEvent.click(target)
    }
  })
}

async function goToOpenEndedPage(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Next' }))
  await screen.findByText(/open-ended questions/i)
}

describe('evaluation integrity warning', () => {
  afterEach(() => {
    window.localStorage.clear()
  })

  it('detects quick completion, identical ratings, and rating-comment mismatch', () => {
    const issues = detectEvaluationIntegrityIssues({
      startedAtMs: 0,
      submittedAtMs: 8_000,
      ratings: [1, 1, 1],
      comments: ['Great and excellent teaching style.'],
      ratingQuestionCount: 3,
      openQuestionCount: 2,
    })

    const issueCodes = issues.map((issue) => issue.code) as EvaluationIntegrityIssueCode[]
    expect(issueCodes).toContain('fast_completion')
    expect(issueCodes).toContain('identical_ratings')
    expect(issueCodes).toContain('rating_comment_mismatch')
  })

  it('does not raise warnings for balanced completion and responses', () => {
    const issues = detectEvaluationIntegrityIssues({
      startedAtMs: 0,
      submittedAtMs: 45_000,
      ratings: [3, 4, 5],
      comments: ['Good class pacing but sometimes confusing examples.'],
      ratingQuestionCount: 3,
      openQuestionCount: 2,
    })

    expect(issues).toHaveLength(0)
  })

  it('detects identical ratings when at least one section has uniform ratings', () => {
    const issues = detectEvaluationIntegrityIssues({
      startedAtMs: 0,
      submittedAtMs: 45_000,
      ratings: [1, 2, 3, 4, 5, 2, 2, 2],
      sectionRatings: [
        [1, 2, 3, 4, 5],
        [2, 2, 2],
      ],
      comments: ['Feedback is fair and mostly balanced.'],
      ratingQuestionCount: 8,
      openQuestionCount: 1,
    })

    expect(issues.map((issue) => issue.code)).toContain('identical_ratings')
  })

  it('prevents moving to page 2 when required rating criteria are incomplete', async () => {
    const user = userEvent.setup()

    renderEvaluationForm()

    await user.click(screen.getByRole('button', { name: 'Next' }))

    expect(
      screen.getByText(/complete all required rating criteria before proceeding/i),
    ).toBeVisible()
    expect(screen.queryByText(/open-ended questions/i)).not.toBeInTheDocument()
  })

  it('blocks submit with inline validation when the required open-ended response is invalid', async () => {
    const user = userEvent.setup()

    renderEvaluationForm()

    selectRatingForAll(1)
    await goToOpenEndedPage(user)

    const submitButton = screen.getByRole('button', { name: 'Submit' })
    const requiredTextarea = screen.getByLabelText(
      /what are your general comments to the teacher\?/i,
    )

    expect(submitButton).toBeEnabled()
    expect(screen.getByText('30 more characters required')).toBeVisible()

    await user.click(submitButton)
    expect(screen.getByText('30 more characters required')).toBeVisible()
    expect(screen.getByText('Minimum 30 characters required')).toBeVisible()
    expect(
      screen.queryByRole('dialog', { name: /review your evaluation/i }),
    ).not.toBeInTheDocument()

    const shortAnswer = 'This answer is short.'
    fireEvent.change(requiredTextarea, { target: { value: shortAnswer } })
    await user.click(submitButton)
    expect(screen.getByText(`${30 - shortAnswer.length} more characters required`)).toBeVisible()
    expect(screen.getByText('Minimum 30 characters required')).toBeVisible()
    expect(
      screen.queryByRole('dialog', { name: /review your evaluation/i }),
    ).not.toBeInTheDocument()

    fireEvent.change(requiredTextarea, { target: { value: '' } })
    fireEvent.change(requiredTextarea, { target: { value: 'a'.repeat(2001) } })
    await user.click(submitButton)
    expect(screen.getByText('-1')).toBeVisible()
    expect(screen.getByText('Maximum 2000 characters exceeded')).toBeVisible()
    expect(
      screen.queryByRole('dialog', { name: /review your evaluation/i }),
    ).not.toBeInTheDocument()

    const validAnswer =
      'Great faculty with clear lessons, helpful examples, supportive feedback, and engaging activities.'
    fireEvent.change(requiredTextarea, { target: { value: validAnswer } })

    await waitFor(() => {
      expect(screen.getByText(`${validAnswer.length} characters`)).toBeVisible()
    })

    await user.click(submitButton)
    expect(await screen.findByRole('dialog', { name: /review your evaluation/i })).toBeVisible()
  })

  it('shows inline review summary and highlights only affected areas', async () => {
    const user = userEvent.setup()

    renderEvaluationForm()

    selectRatingForAll(1)
    await goToOpenEndedPage(user)

    fireEvent.change(screen.getByLabelText(/what are your general comments to the teacher\?/i), {
      target: {
        value:
          'Great faculty with clear lessons, helpful examples, supportive feedback, and engaging activities.',
      },
    })

    await user.click(screen.getByRole('button', { name: 'Submit' }))
    const dialog = await screen.findByRole('dialog', { name: /review your evaluation/i })
    expect(within(dialog).getByText('Evaluation completed very quickly')).toBeVisible()
    expect(within(dialog).getByText('Same rating selected for all questions')).toBeVisible()
    expect(within(dialog).getByText('Comments may not match the numerical ratings')).toBeVisible()

    await user.click(within(dialog).getByRole('button', { name: 'Review My Answers' }))

    expect(
      await screen.findByText('Some responses may need review before submitting.'),
    ).toBeVisible()
    expect(screen.queryByText(/open-ended questions/i)).not.toBeInTheDocument()
    expect(screen.getAllByText(/I\.\s*preparation\s*\(15%\)/i).length).toBeGreaterThan(0)
    expect(screen.getByText('Detected issues')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Review Questions' })).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Review Questions' }))
    expect(screen.getAllByText(/I\.\s*preparation\s*\(15%\)/i).length).toBeGreaterThan(0)
  })

  it('acknowledges dismissed summary warnings and submits without repeating them', async () => {
    const user = userEvent.setup()

    renderEvaluationForm({
      onSubmitEvaluation: vi.fn(async () => {}),
    })

    selectRatingForAll(1)
    await goToOpenEndedPage(user)

    fireEvent.change(screen.getByLabelText(/what are your general comments to the teacher\?/i), {
      target: {
        value:
          'Great faculty with clear lessons, helpful examples, supportive feedback, and engaging activities.',
      },
    })

    await user.click(screen.getByRole('button', { name: 'Submit' }))
    const dialog = await screen.findByRole('dialog', { name: /review your evaluation/i })
    await user.click(within(dialog).getByRole('button', { name: 'Review My Answers' }))

    expect(
      await screen.findByText('Some responses may need review before submitting.'),
    ).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(
      screen.queryByText('Some responses may need review before submitting.'),
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByText(/open-ended questions/i)
    await user.click(screen.getByRole('button', { name: 'Submit' }))
    await screen.findByRole(
      'heading',
      { name: /evaluation submitted successfully/i },
      { timeout: 5000 },
    )
  })

  it('shows banner-only warning for fast-completion-only cases', async () => {
    const user = userEvent.setup()

    renderEvaluationForm()

    selectVariedRatings()
    await goToOpenEndedPage(user)

    fireEvent.change(screen.getByLabelText(/what are your general comments to the teacher\?/i), {
      target: {
        value:
          'The class pacing was generally balanced, with clear explanations and fair activities overall.',
      },
    })

    await user.click(screen.getByRole('button', { name: 'Submit' }))
    const dialog = await screen.findByRole('dialog', { name: /review your evaluation/i })
    expect(within(dialog).getByText('Evaluation completed very quickly')).toBeVisible()

    await user.click(within(dialog).getByRole('button', { name: 'Review My Answers' }))
    expect(
      await screen.findByText('Some responses may need review before submitting.'),
    ).toBeVisible()
    expect(screen.getByText('Evaluation completed very quickly')).toBeVisible()
    expect(screen.queryByText('Same rating selected for all questions')).toBeNull()
    expect(screen.queryByText('Comments may not match the numerical ratings')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Review Questions' }))
    expect(screen.getByRole('heading', { name: /faculty evaluation/i })).toBeVisible()
  })

  it('submits immediately when choosing submit anyway from the warning modal', async () => {
    const user = userEvent.setup()

    renderEvaluationForm()

    selectRatingForAll(1)
    await goToOpenEndedPage(user)

    fireEvent.change(screen.getByLabelText(/what are your general comments to the teacher\?/i), {
      target: {
        value:
          'Great faculty with clear lessons, helpful examples, supportive feedback, and engaging activities.',
      },
    })

    await user.click(screen.getByRole('button', { name: 'Submit' }))
    const dialog = await screen.findByRole('dialog', { name: /review your evaluation/i })
    await user.click(within(dialog).getByRole('button', { name: 'Submit Anyway' }))

    await screen.findByRole('heading', {
      name: /evaluation submitted successfully/i,
    })
  })
})
