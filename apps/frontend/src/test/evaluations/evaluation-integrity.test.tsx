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
  detail?: EvaluationPendingDetail
  onSubmitEvaluation?: (payload: EvaluationSubmitRequest) => Promise<EvaluationSubmitResult>
  onSubmitSuccess?: () => void
}) {
  render(
    <EvaluateFacultyForm
      detail={options?.detail ?? buildPendingDetail()}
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
    expect(
      within(dialog).queryByText(/this is a warning\. you may review it or submit anyway\./i),
    ).not.toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Review Responses' }))

    expect(
      await screen.findByText('Some responses may need review before submitting.'),
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Next' })).toBeVisible()
    const dismissButton = screen.getByRole('button', { name: 'Dismiss' })
    expect(dismissButton).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByText(/open-ended questions/i)
    fireEvent.change(screen.getByLabelText(/what are your general comments to the teacher\?/i), {
      target: {
        value: 'Updated draft after review banner was opened.',
      },
    })
    expect(screen.getByText('Some responses may need review before submitting.')).toBeVisible()
    await user.click(dismissButton)
    await waitFor(() => {
      expect(
        screen.queryByText('Some responses may need review before submitting.'),
      ).not.toBeInTheDocument()
    })
    expect(onSubmitEvaluation).toHaveBeenCalledTimes(1)
  })

  it('keeps submit anyway enabled when the warning includes mixed-quality gibberish', async () => {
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
            message:
              'Invalid or meaningless text was detected. Please rewrite this response clearly.',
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
        value: 'asdasdasdasd but the teacher explains well',
      },
    })

    await user.click(screen.getByRole('button', { name: 'Submit' }))

    const dialog = await screen.findByRole('dialog', { name: /review your responses/i })
    expect(within(dialog).getByRole('button', { name: 'Submit Anyway' })).toBeEnabled()
    expect(onSubmitEvaluation).toHaveBeenCalledTimes(1)
  })

  it('treats profanity as a blocking issue in the shared review modal', async () => {
    const user = userEvent.setup()
    const blockValidation = buildValidationSummary({
      outcome: 'block',
      total_score: 3,
      submission_flags: ['SUSPICIOUS_RESPONSE_DETECTED'],
      triggered_rules: [
        buildTriggeredRule({
          code: 'profanity',
          scope: 'response',
          action: 'block',
          score: 3,
          override: true,
          question_id: 17,
          message: 'Please remove inappropriate language before submitting.',
          acknowledgement_code: null,
          metadata: {
            severity: 'block',
            matches: ['dumb'],
          },
        }),
      ],
      question_issues: {
        17: [
          buildQuestionIssue({
            code: 'inappropriate_language_warning',
            message: 'Please remove inappropriate language from this response.',
            severity: 'block',
            rule_code: 'profanity',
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
        value: 'This teacher is dumb and unhelpful.',
      },
    })

    await user.click(screen.getByRole('button', { name: 'Submit' }))

    const dialog = await screen.findByRole('dialog', { name: /review your responses/i })
    expect(within(dialog).getByText(/remove inappropriate language/i)).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Submit Anyway' })).toBeDisabled()
  })

  it('removes the repetitive-rating warning from the banner once the ratings are fixed', async () => {
    const user = userEvent.setup()
    const repetitiveRatingsDetail = buildPendingDetail()
    repetitiveRatingsDetail.template = {
      ...TEST_TEMPLATE,
      questions: [
        ...TEST_TEMPLATE.questions.slice(0, 3),
        {
          id: 14,
          criterion_id: 2,
          criterion_title: 'Student Support',
          type: 'likert' as const,
          prompt: 'Maintains professionalism in class discussions.',
          placeholder: null,
          is_required: true,
          order_index: 3,
        },
        {
          ...TEST_TEMPLATE.questions[3],
          order_index: 4,
        },
      ],
    }
    const warningValidation = buildValidationSummary({
      outcome: 'warn',
      total_score: 2,
      submission_flags: ['STRAIGHT_LINING_DETECTED'],
      triggered_rules: [
        buildTriggeredRule({
          code: 'straight_lining',
          scope: 'submission',
          action: 'warn',
          score: 2,
          override: false,
          question_id: null,
          message: 'Your ratings follow a very repetitive pattern.',
          acknowledgement_code: 'straight_lining',
          metadata: {
            answered_likert_count: 4,
            distinct_rating_count: 1,
            dominant_share: 1,
            trigger_reason: 'global_uniform',
            target: 'ratings',
          },
        }),
      ],
      question_issues: {},
    })
    const onSubmitEvaluation = vi.fn(async () => ({
      outcome: 'warn',
      evaluation_id: 501,
      confirmation_required: true,
      validation: warningValidation,
    }))

    renderEvaluationForm({ detail: repetitiveRatingsDetail, onSubmitEvaluation })

    selectRatingForAll(1)
    await goToOpenEndedPage(user)

    fireEvent.change(screen.getByLabelText(/what are your general comments to the teacher\?/i), {
      target: {
        value:
          'The teacher explains difficult topics clearly and gives helpful examples during discussions.',
      },
    })

    await user.click(screen.getByRole('button', { name: 'Submit' }))

    const dialog = await screen.findByRole('dialog', { name: /review your responses/i })
    await user.click(within(dialog).getByRole('button', { name: 'Review Responses' }))

    expect(await screen.findByText('Your ratings follow a very repetitive pattern.')).toBeVisible()

    fireEvent.click(
      document.querySelector<HTMLInputElement>(
        'input[type="radio"][name="question-12"][value="2"]',
      )!,
    )

    await waitFor(() => {
      expect(
        screen.queryByText('Your ratings follow a very repetitive pattern.'),
      ).not.toBeInTheDocument()
    })
    expect(
      screen.queryByText('Some responses may need review before submitting.'),
    ).not.toBeInTheDocument()
  })

  it('keeps the must-correct banner visible until dismiss is clicked and jumps to exact issues', async () => {
    const user = userEvent.setup()
    const mixedValidation = buildValidationSummary({
      outcome: 'block',
      total_score: 6,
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
        buildTriggeredRule({
          code: 'symbols_only',
          scope: 'response',
          action: 'block',
          score: 4,
          override: true,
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
      validation: mixedValidation,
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

    const dialog = await screen.findByRole('dialog', { name: /review your responses/i })
    expect(within(dialog).getByText(/completed much faster than expected/i)).toBeVisible()
    expect(within(dialog).getByText(/symbols or numbers are not allowed/i)).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Submit Anyway' })).toBeDisabled()

    await user.click(within(dialog).getByRole('button', { name: 'Review Responses' }))

    const bannerText = await screen.findByText(
      'Some responses must be corrected before submitting.',
    )
    expect(bannerText).toBeVisible()
    const dismissButton = screen.getByRole('button', { name: 'Dismiss' })
    expect(dismissButton).toBeDisabled()

    const symbolsIssue = screen.getByText(
      'Responses made only of symbols or numbers are not allowed.',
    )
    const symbolsRow = symbolsIssue.closest('li')
    expect(symbolsRow).not.toBeNull()
    expect(
      within(symbolsRow as HTMLElement).queryByRole('button', { name: /dismiss/i }),
    ).not.toBeInTheDocument()

    const blockIssueRow = symbolsIssue.closest('li')
    expect(blockIssueRow).not.toBeNull()

    await user.click(
      within(blockIssueRow as HTMLElement).getByRole('button', {
        name: /go to issue: responses made only of symbols or numbers are not allowed/i,
      }),
    )

    await waitFor(() => {
      expect(
        screen.getByLabelText(/what are your general comments to the teacher\?/i),
      ).toHaveFocus()
    })
    fireEvent.change(screen.getByLabelText(/what are your general comments to the teacher\?/i), {
      target: {
        value: 'I think the eval',
      },
    })
    expect(screen.getByText('Some responses must be corrected before submitting.')).toBeVisible()
    expect(
      screen.getByText('Responses made only of symbols or numbers are not allowed.'),
    ).toBeVisible()
    expect(screen.getByText('Minimum 30 characters required')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Dismiss' })).toBeDisabled()

    fireEvent.change(screen.getByLabelText(/what are your general comments to the teacher\?/i), {
      target: {
        value: 'This was revised after the blocking review banner opened.',
      },
    })
    expect(screen.getByText('Some responses may need review before submitting.')).toBeVisible()
    expect(
      screen.queryByText('Responses made only of symbols or numbers are not allowed.'),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText('Please provide more specific, meaningful feedback.'),
    ).not.toBeInTheDocument()
    expect(
      screen.getByText('This evaluation was completed much faster than expected.'),
    ).toBeVisible()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Dismiss' })).toBeEnabled()
    })
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    await waitFor(() => {
      expect(
        screen.queryByText('Some responses must be corrected before submitting.'),
      ).not.toBeInTheDocument()
    })
    expect(
      screen.queryByText('Responses made only of symbols or numbers are not allowed.'),
    ).not.toBeInTheDocument()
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

  it('uses the shared review modal for blocked responses and disables submit anyway', async () => {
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

    const dialog = await screen.findByRole('dialog', { name: /review your responses/i })
    expect(within(dialog).getByText(/symbols or numbers are not allowed/i)).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Submit Anyway' })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Review Responses' })).toBeEnabled()

    await user.click(within(dialog).getByRole('button', { name: 'Review Responses' }))
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: /review your responses/i }),
      ).not.toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Next' })).toBeVisible()
  })
})
