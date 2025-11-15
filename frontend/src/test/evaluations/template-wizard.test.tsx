import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TemplateWizard } from '@/features/evaluations/admin/TemplateWizard'

function renderWizard() {
  const onSubmit = vi.fn().mockResolvedValue(undefined)
  const onCancel = vi.fn()
  const user = userEvent.setup()
  render(
    <TemplateWizard
      mode="create"
      initialTemplate={undefined}
      isSubmitting={false}
      onSubmit={onSubmit}
      onCancel={onCancel}
    />,
  )
  return { onSubmit, onCancel, user }
}

describe('TemplateWizard draft behaviour', () => {
  it('allows saving a draft on the criteria step even when weights are incomplete', async () => {
    const { onSubmit, user } = renderWizard()

    await user.type(screen.getByLabelText(/template name/i), 'Draft criteria flow')
    await user.click(screen.getByRole('button', { name: /^next$/i }))

    const weightInputs = screen.getAllByLabelText(/weight %/i)
    await user.clear(weightInputs[0])
    await user.type(weightInputs[0], '70')

    expect(screen.getByRole('button', { name: /^next$/i })).toBeDisabled()

    const saveDraftButton = screen.getByRole('button', { name: /save as draft/i })
    expect(saveDraftButton).toBeEnabled()

    await user.click(saveDraftButton)

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1)
    })
    const payload = onSubmit.mock.calls[0][0]
    expect(payload.intent).toBe('save_draft')
    expect(payload.criteria[0].weight_pct).toBe(70)
  })

  it('allows saving a draft on the questions step even when likert counts are below minimums', async () => {
    const { onSubmit, user } = renderWizard()

    await user.type(screen.getByLabelText(/template name/i), 'Draft questions flow')
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    await user.click(screen.getByRole('button', { name: /^next$/i }))

    for (let i = 0; i < 2; i += 1) {
      const removeButtons = screen.getAllByRole('button', { name: /remove question/i })
      await user.click(removeButtons[0])
    }

    const saveDraftButton = screen.getByRole('button', { name: /save as draft/i })
    await user.click(saveDraftButton)

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1)
    })
    const payload = onSubmit.mock.calls[0][0]
    expect(payload.intent).toBe('save_draft')
  })
})

async function navigateToQuestionsStep(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/template name/i), 'Question step check')
  await user.click(screen.getByRole('button', { name: /^next$/i }))
  await user.click(screen.getByRole('button', { name: /^next$/i }))
}

async function navigateToPreviewStep(
  user: ReturnType<typeof userEvent.setup>,
  opts?: { likertScale?: '4_point' | '5_point' | '7_point' },
) {
  await user.type(screen.getByLabelText(/template name/i), 'Preview ready template')
  if (opts?.likertScale) {
    await user.selectOptions(screen.getByLabelText(/Likert scale/i), opts.likertScale)
  }
  await user.click(screen.getByRole('button', { name: /^next$/i }))
  await user.click(screen.getByRole('button', { name: /^next$/i }))
  await user.click(screen.getByRole('button', { name: /^next$/i }))
}

describe('TemplateWizard question step validation', () => {
  it('disables Next when any criterion has fewer than three Likert questions', async () => {
    const { user } = renderWizard()
    await navigateToQuestionsStep(user)

    const removeButtons = screen.getAllByRole('button', { name: /remove question/i })
    await user.click(removeButtons[0])

    expect(screen.getByText(/requires at least 3 rating questions/i)).toBeInTheDocument()
    const nextButton = screen.getByRole('button', { name: /^next$/i })
    expect(nextButton).toBeDisabled()

    const addButtons = screen.getAllByRole('button', { name: /^add question$/i })
    await user.click(addButtons[0])
    expect(nextButton).toBeEnabled()
  })

  it('lets admins toggle required flags for both Likert and open-ended questions', async () => {
    const { user } = renderWizard()
    await navigateToQuestionsStep(user)

    const likertSwitches = screen.getAllByRole('switch', { name: /required/i })
    expect(likertSwitches.length).toBeGreaterThan(0)
    expect(likertSwitches[0]).toHaveAttribute('aria-checked', 'true')
    await user.click(likertSwitches[0])
    expect(likertSwitches[0]).toHaveAttribute('aria-checked', 'false')

    const openRequired = screen.getByRole('checkbox', { name: /required/i })
    expect(openRequired).not.toBeChecked()
    await user.click(openRequired)
    expect(openRequired).toBeChecked()
  })
})

describe('TemplateWizard preview rendering', () => {
  it.each([
    { scale: '4_point', expected: 4 },
    { scale: '5_point', expected: 5 },
    { scale: '7_point', expected: 7 },
  ])('shows %s scale with $expected options', async ({ scale, expected }) => {
    const { user } = renderWizard()
    await navigateToPreviewStep(user, { likertScale: scale as '4_point' | '5_point' | '7_point' })

    const groups = screen.getAllByRole('radiogroup')
    expect(groups.length).toBeGreaterThan(0)
    const firstGroup = groups[0]
    const radios = within(firstGroup).getAllByRole('radio')
    expect(radios).toHaveLength(expected)
  })

  it('displays required indicators in the preview cards', async () => {
    const { user } = renderWizard()
    await navigateToPreviewStep(user)

    expect(screen.getAllByText(/required/i).length).toBeGreaterThan(0)
    expect(screen.getByText(/open-ended questions/i)).toBeInTheDocument()
  })
})
