import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { EvaluationPageHeader } from '@/features/evaluations/components/evaluation-list-shared'

describe('EvaluationPageHeader', () => {
  it('keeps progress summary while omitting subtitle copy', () => {
    render(
      <EvaluationPageHeader
        title="Evaluation Faculty"
        subtitle="This subtitle should not render."
        completedCount={3}
        totalRequired={5}
      />,
    )

    expect(
      screen.getByRole('heading', { name: 'Evaluation Faculty', level: 1 }),
    ).toBeInTheDocument()
    expect(screen.queryByText('This subtitle should not render.')).not.toBeInTheDocument()
    expect(screen.getByText('Evaluations Completed')).toBeInTheDocument()
    expect(screen.getByText('3/5')).toBeInTheDocument()
  })
})
