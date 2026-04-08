import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TooltipProvider } from '@/components/ui/tooltip'
import {
  EvaluationLikertChoiceGrid,
  type EvaluationLikertOption,
} from '@/features/evaluations/components/EvaluationLikertMatrix'

const options: EvaluationLikertOption[] = [
  { value: 1, label: 'Strongly disagree' },
  { value: 2, label: 'Disagree' },
  { value: 3, label: 'Neutral' },
  { value: 4, label: 'Agree' },
  { value: 5, label: 'Strongly agree' },
]

describe('EvaluationLikertChoiceGrid', () => {
  it('shows hover tooltip text for interactive choices', async () => {
    const user = userEvent.setup()
    const handleValueChange = vi.fn()

    render(
      <TooltipProvider delayDuration={0} skipDelayDuration={0}>
        <EvaluationLikertChoiceGrid
          mode="interactive"
          options={options}
          criterionId="criterion-1"
          name="criterion-1"
          questionText="Question prompt"
          selectedValue={4}
          onValueChange={handleValueChange}
        />
      </TooltipProvider>,
    )

    const firstChoice = screen
      .getByLabelText(/1 - Strongly disagree for Question prompt/i)
      .closest('label') as HTMLElement

    await user.hover(firstChoice)

    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip).toHaveTextContent('1 - Strongly disagree')
  })

  it('shows hover tooltip text for read-only choices', async () => {
    const user = userEvent.setup()

    render(
      <TooltipProvider delayDuration={0} skipDelayDuration={0}>
        <EvaluationLikertChoiceGrid
          mode="readonly"
          options={options}
          questionText="Question prompt"
          selectedValue={4}
        />
      </TooltipProvider>,
    )

    const firstChoice = screen.getByLabelText(/1 - Strongly disagree for Question prompt/i)
    await user.tab()

    expect(firstChoice).toHaveFocus()
    expect(await screen.findByRole('tooltip')).toHaveTextContent('1 - Strongly disagree')
  })
})
