import { render, screen, waitFor, within } from '@testing-library/react'
import { AxiosError, type AxiosResponse } from 'axios'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { TemplateDetail } from '@/api/evaluations/templates'
import {
  TemplateWizard,
  type TemplateWizardProps,
} from '@/features/evaluations/admin/TemplateWizard'

function renderWizard(overrides: Partial<TemplateWizardProps> = {}) {
  const { onSubmit: overrideOnSubmit, onCancel: overrideOnCancel, ...restOverrides } = overrides
  const onSubmit = overrideOnSubmit ?? vi.fn().mockResolvedValue(undefined)
  const onCancel = overrideOnCancel ?? vi.fn()
  const user = userEvent.setup()
  render(
    <TemplateWizard
      mode="create"
      initialTemplate={undefined}
      isSubmitting={false}
      onSubmit={onSubmit}
      onCancel={onCancel}
      {...restOverrides}
    />,
  )
  return { onSubmit, onCancel, user }
}

function createValidationAxiosError(message: string) {
  const response: AxiosResponse = {
    status: 422,
    statusText: 'Unprocessable Entity',
    headers: {},
    config: {},
    data: { error: { code: 'TEMPLATE_VALIDATION_ERROR', message } },
  }
  return new AxiosError('Validation failed', 'ERR_BAD_REQUEST', {}, {}, response)
}

const blockingTemplateDetail: TemplateDetail = {
  id: 99,
  code: 'TPL-BLOCK',
  name: 'Blocking Template',
  intended_evaluator: 'student',
  status: 'draft',
  likert_scale: '5_point',
  version: 1,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  assigned_counts: { active: 0, scheduled: 0 },
  criteria: [
    { id: 10, order_index: 0, title: 'Instruction Clarity', description: null, weight_pct: 100 },
  ],
  questions: [
    {
      id: 201,
      criterion_id: 10,
      type: 'likert',
      prompt: 'Explains objectives clearly',
      placeholder: null,
      is_required: true,
      order_index: 0,
    },
    {
      id: 202,
      criterion_id: 10,
      type: 'likert',
      prompt: 'Provides structured lessons',
      placeholder: null,
      is_required: true,
      order_index: 1,
    },
    {
      id: 203,
      criterion_id: 10,
      type: 'likert',
      prompt: 'Offers helpful examples',
      placeholder: null,
      is_required: true,
      order_index: 2,
    },
  ],
  activation_ready: false,
  activation_blockers: ['Criterion "Instruction Clarity" requires additional rating questions.'],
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
    const likertPrompts = screen.getAllByLabelText(/Likert question/i)
    for (const field of likertPrompts) {
      const node = field as HTMLTextAreaElement
      if (!node.value.trim()) {
        await user.type(field, 'Restored question prompt')
      }
    }
    await waitFor(() => {
      expect(nextButton).toBeEnabled()
    })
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

  it('requires prompts before continuing past the questions step', async () => {
    const { user } = renderWizard()
    await navigateToQuestionsStep(user)

    const likertPrompts = screen.getAllByLabelText(/Likert question/i)
    await user.clear(likertPrompts[0])

    const nextButton = screen.getByRole('button', { name: /^next$/i })
    expect(nextButton).toBeDisabled()
    expect(screen.getAllByText(/question prompt is required/i).length).toBeGreaterThan(0)
  })
})

describe('TemplateWizard removal confirmations', () => {
  it('uses an in-app dialog instead of window.confirm when removing criteria', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockImplementation(() => true)
    const { user } = renderWizard()

    await user.type(screen.getByLabelText(/template name/i), 'Removal confirmation')
    await user.click(screen.getByRole('button', { name: /^next$/i }))

    await user.click(screen.getAllByRole('button', { name: /^remove$/i })[0])

    expect(confirmSpy).not.toHaveBeenCalled()

    const dialog = await screen.findByRole('dialog', { name: /delete criterion/i })
    expect(within(dialog).getByText(/3 rating question/i)).toBeInTheDocument()
    expect(within(dialog).getByText(/This action cannot be undone/i)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: /^cancel$/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /delete criterion/i })).not.toBeInTheDocument()
    })

    await user.click(screen.getAllByRole('button', { name: /^remove$/i })[0])
    await user.click(screen.getByRole('button', { name: /delete criterion/i }))

    await waitFor(() => {
      expect(screen.getByText(/criteria \(2\)/i)).toBeInTheDocument()
    })

    confirmSpy.mockRestore()
  })
})

describe('TemplateWizard unsaved changes guard', () => {
  it('prompts before exiting and allows leaving without saving', async () => {
    const { user, onCancel, onSubmit } = renderWizard()

    await user.type(screen.getByLabelText(/template name/i), 'Unsaved template')

    await user.click(screen.getByRole('button', { name: /^cancel$/i }))

    const dialog = await screen.findByRole('dialog', { name: /leave the template builder/i })
    expect(dialog).toBeVisible()

    await user.click(within(dialog).getByRole('button', { name: /leave without saving/i }))

    await waitFor(() => {
      expect(onCancel).toHaveBeenCalledTimes(1)
    })
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('supports saving as draft from the unsaved changes prompt', async () => {
    const { user, onCancel, onSubmit } = renderWizard()

    await user.type(screen.getByLabelText(/template name/i), 'Draft via dialog')

    await user.click(screen.getByRole('button', { name: /^cancel$/i }))
    const dialog = await screen.findByRole('dialog', { name: /leave the template builder/i })

    await user.click(within(dialog).getByRole('button', { name: /save as draft and leave/i }))

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1)
    })
    expect(onSubmit.mock.calls[0][0].intent).toBe('save_draft')

    await waitFor(() => {
      expect(onCancel).toHaveBeenCalledTimes(1)
    })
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

describe('TemplateWizard backend validation handling', () => {
  it('shows criteria validation errors from the server', async () => {
    const validationError = createValidationAxiosError('Criterion weights must total 100%.')
    const onSubmit = vi.fn().mockRejectedValue(validationError)
    const { user } = renderWizard({ onSubmit })

    await navigateToPreviewStep(user)
    await user.click(screen.getByRole('button', { name: /save template/i }))

    const messages = await screen.findAllByText(/Criterion weights must total 100%/i)
    expect(messages.length).toBeGreaterThan(0)
    expect(
      screen.getByRole('heading', { name: /Create evaluation template\s+—\s+Criteria/i }),
    ).toBeInTheDocument()
  })

  it('shows question validation errors from the server', async () => {
    const validationError = createValidationAxiosError('Question prompt is required.')
    const onSubmit = vi.fn().mockRejectedValue(validationError)
    const { user } = renderWizard({ onSubmit })

    await navigateToPreviewStep(user)
    await user.click(screen.getByRole('button', { name: /save template/i }))

    const messages = await screen.findAllByText(/Question prompt is required/i)
    expect(messages.length).toBeGreaterThan(0)
    expect(
      screen.getByRole('heading', { name: /Create evaluation template\s+—\s+Questions/i }),
    ).toBeInTheDocument()
  })

  it('surfaces activation blockers when activation keeps the template in draft', async () => {
    const onSubmit = vi.fn().mockResolvedValue(blockingTemplateDetail)
    const { user } = renderWizard({ onSubmit })

    await navigateToPreviewStep(user)
    await user.click(screen.getByRole('button', { name: /save template/i }))

    await screen.findByText(/Resolve these items to activate/i)
    expect(
      screen.getByText(/Criterion "Instruction Clarity" requires additional rating questions./i),
    ).toBeInTheDocument()
  })
})
