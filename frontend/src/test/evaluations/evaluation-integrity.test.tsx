import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import {
  detectEvaluationIntegrityIssues,
  type EvaluationIntegrityIssueCode,
} from '@/features/evaluations/components/evaluation-integrity'
import EvaluateFacultyForm from '@/features/student-dashboard/EvaluateFacultyForm'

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

    render(
      <EvaluateFacultyForm
        facultyName="Dr. Alexander Y. Bucol"
        edpCode="44760"
        courseCode="IT-CPSTONE40"
        onBack={() => {}}
        onSubmit={() => {}}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Next' }))

    expect(
      screen.getByText(/complete all required rating criteria before proceeding/i),
    ).toBeVisible()
    expect(screen.queryByText(/open-ended questions/i)).not.toBeInTheDocument()
  })

  it('blocks submit with inline validation when the required open-ended response is invalid', async () => {
    const user = userEvent.setup()

    render(
      <EvaluateFacultyForm
        facultyName="Dr. Alexander Y. Bucol"
        edpCode="44760"
        courseCode="IT-CPSTONE40"
        onBack={() => {}}
        onSubmit={() => {}}
      />,
    )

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
    expect(
      screen.getByText(`${30 - shortAnswer.length} more characters required`),
    ).toBeVisible()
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

    render(
      <EvaluateFacultyForm
        facultyName="Dr. Alexander Y. Bucol"
        edpCode="44760"
        courseCode="IT-CPSTONE40"
        onBack={() => {}}
        onSubmit={() => {}}
      />,
    )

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

    render(
      <EvaluateFacultyForm
        facultyName="Dr. Alexander Y. Bucol"
        edpCode="44760"
        courseCode="IT-CPSTONE40"
        onBack={() => {}}
        onSubmit={vi.fn()}
      />,
    )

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

    render(
      <EvaluateFacultyForm
        facultyName="Dr. Alexander Y. Bucol"
        edpCode="44760"
        courseCode="IT-CPSTONE40"
        onBack={() => {}}
        onSubmit={() => {}}
      />,
    )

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

    render(
      <EvaluateFacultyForm
        facultyName="Dr. Alexander Y. Bucol"
        edpCode="44760"
        courseCode="IT-CPSTONE40"
        onBack={() => {}}
        onSubmit={() => {}}
      />,
    )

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
