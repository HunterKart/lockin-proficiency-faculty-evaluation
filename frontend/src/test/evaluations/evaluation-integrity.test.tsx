import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import {
  detectEvaluationIntegrityIssues,
  type EvaluationIntegrityIssueCode,
} from '@/features/evaluations/components/evaluation-integrity'
import EvaluateFacultyForm from '@/features/student-dashboard/EvaluateFacultyForm'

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

  it('shows warning modal and still allows submit anyway', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()

    render(
      <EvaluateFacultyForm
        facultyName="Dr. Alexander Y. Bucol"
        edpCode="44760"
        courseCode="IT-CPSTONE40"
        onBack={() => {}}
        onSubmit={onSubmit}
      />,
    )

    const ratingOneButtons = screen.getAllByRole('button', { name: '1' })
    await user.click(ratingOneButtons[0])
    await user.click(ratingOneButtons[1])
    await user.click(ratingOneButtons[2])

    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.type(
      screen.getAllByPlaceholderText(/feel free to share your thoughts or experiences/i)[0],
      'Great faculty, very effective and excellent.',
    )

    await user.click(screen.getByRole('button', { name: 'Submit' }))

    const dialog = await screen.findByRole('dialog', { name: /review your evaluation/i })
    expect(within(dialog).getByText('Evaluation completed very quickly')).toBeVisible()
    expect(within(dialog).getByText('Same rating selected for all questions')).toBeVisible()
    expect(within(dialog).getByText('Comments may not match the numerical ratings')).toBeVisible()

    await user.click(within(dialog).getByRole('button', { name: 'Review My Answers' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /review your evaluation/i })).not.toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Submit' }))
    const dialogAgain = await screen.findByRole('dialog', { name: /review your evaluation/i })
    await user.click(within(dialogAgain).getByRole('button', { name: 'Submit Anyway' }))

    await screen.findByRole('heading', { name: /evaluation submitted successfully/i }, { timeout: 5000 })
  })
})
