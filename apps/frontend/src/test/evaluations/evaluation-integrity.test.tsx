import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type {
  EvaluationDraftState,
  EvaluationDraftUpsertRequest,
  EvaluationPendingDetail,
  EvaluationQuestionIssue,
  EvaluationSubmitRequest,
  EvaluationSubmitResult,
  EvaluationTriggeredRule,
  EvaluationValidationSummary,
} from '@/api/evaluations/execution'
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
      criterion_title: 'Instruction Clarity',
      type: 'likert' as const,
      prompt: 'Explains lessons clearly.',
      placeholder: null,
      is_required: true,
      order_index: 0,
    },
    {
      id: 12,
      criterion_id: 1,
      criterion_title: 'Instruction Clarity',
      type: 'likert' as const,
      prompt: 'Connects concepts to real examples.',
      placeholder: null,
      is_required: true,
      order_index: 1,
    },
    {
      id: 13,
      criterion_id: 2,
      criterion_title: 'Student Support',
      type: 'likert' as const,
      prompt: 'Responds to questions in a helpful way.',
      placeholder: null,
      is_required: true,
      order_index: 2,
    },
    {
      id: 17,
      criterion_id: null,
      criterion_title: null,
      type: 'open_ended' as const,
      prompt: 'What are your general comments to the teacher?',
      placeholder: 'Share a specific example.',
      is_required: true,
      order_index: 3,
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

function buildTriggeredRule(overrides: Partial<EvaluationTriggeredRule>): EvaluationTriggeredRule {
  return {
    code: 'too_fast_completion',
    scope: 'submission',
    action: 'warn',
    score: 2,
    override: false,
    question_id: null,
    message: 'This evaluation was completed much faster than expected.',
    acknowledgement_code: 'too_fast_completion',
    metadata: { target: 'header' },
    ...overrides,
  }
}

function buildQuestionIssue(overrides: Partial<EvaluationQuestionIssue>): EvaluationQuestionIssue {
  return {
    code: 'generic_response_warning',
    message: 'Generic feedback is not very helpful. Please add specific details.',
    severity: 'warn',
    rule_code: 'low_information',
    ...overrides,
  }
}

function buildValidationSummary(
  overrides: Partial<EvaluationValidationSummary>,
): EvaluationValidationSummary {
  return {
    version: 2,
    outcome: 'allow',
    total_score: 0,
    submission_flags: [],
    triggered_rules: [],
    question_issues: {},
    validated_at: '2026-04-07T10:00:00+08:00',
    ...overrides,
  }
}

function buildSubmittedResult(
  validation: EvaluationValidationSummary = buildValidationSummary({ outcome: 'allow' }),
): EvaluationSubmitResult {
  return {
    outcome: 'submitted',
    submission_id: 9001,
    evaluation_id: 501,
    submitted_at: '2026-04-07T10:01:00+08:00',
    status: 'submitted',
    validation,
  }
}

function renderEvaluationForm(options?: {
  onSubmitEvaluation?: (payload: EvaluationSubmitRequest) => Promise<EvaluationSubmitResult>
  onSubmitSuccess?: () => void
}) {
  render(
    <EvaluateFacultyForm
      detail={buildPendingDetail()}
      onBack={() => {}}
      onSubmitSuccess={options?.onSubmitSuccess ?? (() => {})}
      onSaveDraft={async (payload) => createDraftState(payload)}
      onSubmitEvaluation={options?.onSubmitEvaluation ?? (async () => buildSubmittedResult())}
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

async function goToOpenEndedPage(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Next' }))
  await screen.findByText(/open-ended questions/i)
}

describe('faculty evaluation submission validation', () => {
  afterEach(() => {
    window.localStorage.clear()
  })

  it('blocks submit with local inline validation when the required open-ended response is invalid', async () => {
    const user = userEvent.setup()
    const onSubmitEvaluation = vi.fn(async () => buildSubmittedResult())

    renderEvaluationForm({ onSubmitEvaluation })

    selectRatingForAll(4)
    await goToOpenEndedPage(user)

    const submitButton = screen.getByRole('button', { name: 'Submit' })
    const requiredTextarea = screen.getByLabelText(
      /what are your general comments to the teacher\?/i,
    )

    await user.click(submitButton)
    expect(screen.getByText('30 more characters required')).toBeVisible()
    expect(screen.getByText('Minimum 30 characters required')).toBeVisible()
    expect(onSubmitEvaluation).not.toHaveBeenCalled()

    fireEvent.change(requiredTextarea, { target: { value: 'This answer is short.' } })
    await user.click(submitButton)
    expect(screen.getByText('9 more characters required')).toBeVisible()
    expect(onSubmitEvaluation).not.toHaveBeenCalled()

    fireEvent.change(requiredTextarea, { target: { value: 'a'.repeat(2001) } })
    await user.click(submitButton)
    expect(screen.getByText('Maximum 2000 characters exceeded')).toBeVisible()
    expect(onSubmitEvaluation).not.toHaveBeenCalled()
  })

  it('submits immediately when the server returns a submitted outcome', async () => {
    const user = userEvent.setup()
    const onSubmitEvaluation = vi.fn(async () => buildSubmittedResult())

    renderEvaluationForm({ onSubmitEvaluation })

    selectRatingForAll(4)
    await goToOpenEndedPage(user)

    fireEvent.change(screen.getByLabelText(/what are your general comments to the teacher\?/i), {
      target: {
        value:
          'The faculty member explained difficult topics clearly and used examples that were easy to follow.',
      },
    })

    await user.click(screen.getByRole('button', { name: 'Submit' }))

    expect(
      await screen.findByRole('heading', { name: /evaluation submitted successfully/i }),
    ).toBeVisible()
    expect(onSubmitEvaluation).toHaveBeenCalledTimes(1)
  })

  it('shows the warning modal and review banner from server validation results', async () => {
    const user = userEvent.setup()
    const warningValidation = buildValidationSummary({
      outcome: 'warn',
      total_score: 4,
      submission_flags: ['TOO_FAST_COMPLETION', 'SUSPICIOUS_RESPONSE_DETECTED'],
      triggered_rules: [
        buildTriggeredRule({}),
        buildTriggeredRule({
          code: 'low_information',
          scope: 'response',
          question_id: 17,
          message: 'Please provide more specific, meaningful feedback.',
          acknowledgement_code: 'low_information:17',
          metadata: {},
        }),
      ],
      question_issues: {
        17: [buildQuestionIssue({})],
      },
    })
    const onSubmitEvaluation = vi.fn(async () => ({
      outcome: 'warn',
      evaluation_id: 501,
      confirmation_required: true,
      validation: warningValidation,
    }))

    renderEvaluationForm({ onSubmitEvaluation })

    selectRatingForAll(4)
    await goToOpenEndedPage(user)

    fireEvent.change(screen.getByLabelText(/what are your general comments to the teacher\?/i), {
      target: {
        value: 'Good good good good good good good good',
      },
    })

    await user.click(screen.getByRole('button', { name: 'Submit' }))

    const dialog = await screen.findByRole('dialog', { name: /review your responses/i })
    expect(within(dialog).getByText(/completed much faster than expected/i)).toBeVisible()
    expect(within(dialog).getByText(/more specific, meaningful feedback/i)).toBeVisible()

    await user.click(within(dialog).getByRole('button', { name: 'Review Responses' }))

    expect(
      await screen.findByText('Some responses may need review before submitting.'),
    ).toBeVisible()
    expect(onSubmitEvaluation).toHaveBeenCalledTimes(1)
  })

  it('disables submit anyway when the warning includes gibberish', async () => {
    const user = userEvent.setup()
    const warningValidation = buildValidationSummary({
      outcome: 'warn',
      total_score: 2,
      submission_flags: ['SUSPICIOUS_RESPONSE_DETECTED'],
      triggered_rules: [
        buildTriggeredRule({
          code: 'gibberish',
          scope: 'response',
          action: 'warn',
          score: 2,
          override: false,
          question_id: 17,
          message: 'Please replace this response with clear, meaningful feedback.',
          acknowledgement_code: 'gibberish:17',
          metadata: {},
        }),
      ],
      question_issues: {
        17: [
          buildQuestionIssue({
            code: 'invalid_text_detected',
            message: 'Invalid or meaningless text was detected. Please rewrite this response clearly.',
            severity: 'warn',
            rule_code: 'gibberish',
          }),
        ],
      },
    })
    const onSubmitEvaluation = vi.fn(async () => ({
      outcome: 'warn',
      evaluation_id: 501,
      confirmation_required: true,
      validation: warningValidation,
    }))

    renderEvaluationForm({ onSubmitEvaluation })

    selectRatingForAll(4)
    await goToOpenEndedPage(user)

    fireEvent.change(screen.getByLabelText(/what are your general comments to the teacher\?/i), {
      target: {
        value: 'dsadsadassdadasdasda asdsadasdad',
      },
    })

    await user.click(screen.getByRole('button', { name: 'Submit' }))

    const dialog = await screen.findByRole('dialog', { name: /review your responses/i })
    expect(within(dialog).getByRole('button', { name: 'Submit Anyway' })).toBeDisabled()
    expect(onSubmitEvaluation).toHaveBeenCalledTimes(1)
  })

  it('resubmits warning cases with acknowledgement codes when submit anyway is chosen', async () => {
    const user = userEvent.setup()
    const warningValidation = buildValidationSummary({
      outcome: 'warn',
      total_score: 4,
      triggered_rules: [
        buildTriggeredRule({}),
        buildTriggeredRule({
          code: 'low_information',
          scope: 'response',
          question_id: 17,
          message: 'Please provide more specific, meaningful feedback.',
          acknowledgement_code: 'low_information:17',
          metadata: {},
        }),
      ],
      question_issues: {
        17: [buildQuestionIssue({})],
      },
    })
    const onSubmitEvaluation = vi
      .fn(async (_payload: EvaluationSubmitRequest) => buildSubmittedResult(warningValidation))
      .mockResolvedValueOnce({
        outcome: 'warn',
        evaluation_id: 501,
        confirmation_required: true,
        validation: warningValidation,
      })
      .mockResolvedValueOnce(buildSubmittedResult(warningValidation))

    renderEvaluationForm({ onSubmitEvaluation })

    selectRatingForAll(4)
    await goToOpenEndedPage(user)

    fireEvent.change(screen.getByLabelText(/what are your general comments to the teacher\?/i), {
      target: {
        value: 'Good good good good good good good good',
      },
    })

    await user.click(screen.getByRole('button', { name: 'Submit' }))
    const dialog = await screen.findByRole('dialog', { name: /review your responses/i })
    await user.click(within(dialog).getByRole('button', { name: 'Submit Anyway' }))

    expect(
      await screen.findByRole('heading', { name: /evaluation submitted successfully/i }),
    ).toBeVisible()
    expect(onSubmitEvaluation).toHaveBeenCalledTimes(2)
    expect(onSubmitEvaluation.mock.calls[1]?.[0].acknowledged_warning_codes).toEqual([
      'too_fast_completion',
      'low_information:17',
    ])
  })

  it('shows a submission blocked dialog and inline server issue messages for blocked responses', async () => {
    const user = userEvent.setup()
    const blockValidation = buildValidationSummary({
      outcome: 'block',
      total_score: 4,
      submission_flags: ['SUSPICIOUS_RESPONSE_DETECTED'],
      triggered_rules: [
        buildTriggeredRule({
          code: 'symbols_only',
          action: 'block',
          score: 4,
          override: true,
          scope: 'response',
          question_id: 17,
          message: 'Responses made only of symbols or numbers are not allowed.',
          acknowledgement_code: null,
          metadata: {},
        }),
      ],
      question_issues: {
        17: [
          buildQuestionIssue({
            code: 'avoid_symbols_only',
            message: 'Avoid using symbols or numbers only. Please enter meaningful text.',
            severity: 'block',
            rule_code: 'symbols_only',
          }),
        ],
      },
    })
    const onSubmitEvaluation = vi.fn(async () => ({
      outcome: 'block',
      evaluation_id: 501,
      confirmation_required: false,
      validation: blockValidation,
    }))

    renderEvaluationForm({ onSubmitEvaluation })

    selectRatingForAll(4)
    await goToOpenEndedPage(user)

    fireEvent.change(screen.getByLabelText(/what are your general comments to the teacher\?/i), {
      target: {
        value: '!!! 1234 !!! 5678 ### 9999 @@@ ###',
      },
    })

    await user.click(screen.getByRole('button', { name: 'Submit' }))

    const dialog = await screen.findByRole('dialog', { name: /submission blocked/i })
    expect(within(dialog).getByText(/symbols or numbers are not allowed/i)).toBeVisible()

    await user.click(within(dialog).getByRole('button', { name: 'Go Back and Edit' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /submission blocked/i })).not.toBeInTheDocument()
    })
  })
})
