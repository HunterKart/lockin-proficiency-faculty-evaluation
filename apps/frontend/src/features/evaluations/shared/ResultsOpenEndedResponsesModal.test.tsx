import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import {
  ResultsOpenEndedResponsesModal,
  type ResultsOpenEndedQuestionGroup,
} from '@/features/evaluations/shared/ResultsOpenEndedResponsesModal'
import { renderWithQueryClient } from '@/test/utils'
import { selectOptionByLabel } from '@/test/utils'

function buildResponse(id: number) {
  return {
    analysis_response_id: id,
    template_question_id: 1,
    prompt: 'What worked well?',
    evaluator_role: 'student' as const,
    authored_by_current_user: false,
    text: `Response ${id}`,
    sentiment_label: 'positive' as const,
    qualitative_score: 4.5,
    analysis_source: 'primary' as const,
    low_confidence: false,
    truncated: false,
    skipped: false,
    skip_reason: null,
    keyphrases: [],
  }
}

describe('ResultsOpenEndedResponsesModal', () => {
  it('hides pagination when filters leave no visible responses', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    const questions: ResultsOpenEndedQuestionGroup[] = [
      {
        sectionLabel: 'Teaching',
        questionPrompt: 'What worked well?',
        responses: Array.from({ length: 6 }, (_, index) => buildResponse(index + 1)),
      },
    ]

    renderWithQueryClient(
      <ResultsOpenEndedResponsesModal open onOpenChange={() => undefined} questions={questions} />,
    )

    expect(screen.getByRole('button', { name: 'Go to next page' })).toBeInTheDocument()

    await selectOptionByLabel(user, /Sentiment/i, /^Negative$/i)

    expect(
      await screen.findByText(/No responses matched the selected sentiment filter\./i),
    ).toBeInTheDocument()
    expect(screen.queryByText('Rows per page')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Go to previous page' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Go to next page' })).not.toBeInTheDocument()
  })
})
