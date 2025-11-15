import { render, screen, waitFor } from '@testing-library/react'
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
