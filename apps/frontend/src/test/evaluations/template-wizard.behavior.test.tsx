import { describe, expect, it } from 'vitest'

import {
  blockingTemplateDetail,
  createNameConflictAxiosError,
  createValidationAxiosError,
  editableAssignedTemplateDetail,
  fireEvent,
  fillLikertPrompts,
  navigateExistingTemplateToReviewStep,
  navigateToPreviewStep,
  navigateToQuestionsStep,
  openUnsavedChangesDialog,
  renderWizard,
  screen,
  selectOptionByLabel,
  vi,
  waitFor,
  within,
} from './template-wizard.helpers'

describe('TemplateWizard question step validation', () => {
  it('disables Next when any criterion has fewer than two Likert questions', async () => {
    const { user } = renderWizard()
    await navigateToQuestionsStep(user)
    await fillLikertPrompts(user)

    const removeButtons = screen.getAllByRole('button', { name: /remove question/i })
    await user.click(removeButtons[0])

    expect(screen.getByText(/requires at least 2 rating questions/i)).toBeInTheDocument()
    const nextButton = screen.getByRole('button', { name: /^next$/i })
    expect(nextButton).toBeDisabled()

    const addButtons = screen.getAllByRole('button', { name: /^add questions$/i })
    await user.click(addButtons[0])
    await fillLikertPrompts(user)
    await waitFor(() => {
      expect(nextButton).toBeEnabled()
    })
  })

  it('lets admins toggle required flags for both Likert and open-ended questions', async () => {
    const { user } = renderWizard()
    await navigateToQuestionsStep(user)
    await fillLikertPrompts(user)

    const likertSwitches = screen.getAllByRole('switch', { name: /required/i })
    expect(likertSwitches.length).toBeGreaterThan(0)

    const likertRequired = likertSwitches.find((toggle) =>
      toggle.getAttribute('id')?.startsWith('criterion-'),
    )
    expect(likertRequired).toBeTruthy()
    expect(likertRequired).toHaveAttribute('aria-checked', 'true')
    await user.click(likertRequired as HTMLElement)
    expect(likertRequired).toHaveAttribute('aria-checked', 'false')

    await user.click(screen.getByRole('button', { name: /^next$/i }))

    const openSwitches = screen.getAllByRole('switch', { name: /required/i })
    const openRequired = openSwitches.find((toggle) =>
      toggle.getAttribute('id')?.startsWith('open-'),
    )
    expect(openRequired).toBeTruthy()
    expect(openRequired).toHaveAttribute('aria-checked', 'false')
    await user.click(openRequired as HTMLElement)
    expect(openRequired).toHaveAttribute('aria-checked', 'true')
  })

  it('requires prompts before continuing past the questions step', async () => {
    const { user } = renderWizard()
    await navigateToQuestionsStep(user)

    const likertPrompts = screen.getAllByLabelText(/Likert question/i)
    await user.type(likertPrompts[0], 'Temporary prompt')
    await user.clear(likertPrompts[0])
    fireEvent.blur(likertPrompts[0])

    const nextButton = screen.getByRole('button', { name: /^next$/i })
    expect(nextButton).toBeDisabled()
    expect(screen.getByText(/question prompt is required/i)).toBeInTheDocument()
  })
})

describe('TemplateWizard removal confirmations', () => {
  it('uses an in-app dialog instead of window.confirm when removing criteria', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockImplementation(() => true)
    const { user } = renderWizard()

    await user.type(screen.getByLabelText(/template name/i), 'Removal confirmation')
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    await user.click(screen.getByRole('button', { name: /add criterion/i }))

    await user.click(screen.getAllByRole('button', { name: /^remove$/i })[0])

    expect(confirmSpy).not.toHaveBeenCalled()

    const dialog = await screen.findByRole('dialog', { name: /delete criterion/i })
    expect(within(dialog).getByText(/2 rating question/i)).toBeInTheDocument()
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
  it('shows draft actions only after name is provided', async () => {
    const { user } = renderWizard()

    expect(
      screen.queryByRole('button', { name: /save as draft and exit/i }),
    ).not.toBeInTheDocument()

    await selectOptionByLabel(user, /Intended evaluator/i, /Department Heads/i)

    const dialogWithoutName = await openUnsavedChangesDialog(user)
    expect(
      within(dialogWithoutName).queryByRole('button', { name: /save as draft/i }),
    ).not.toBeInTheDocument()
    await user.click(within(dialogWithoutName).getByRole('button', { name: /continue editing/i }))

    await user.type(screen.getByLabelText(/template name/i), 'Draft ready template')
    expect(screen.getByRole('button', { name: /save as draft and exit/i })).toBeEnabled()

    const dialogWithName = await openUnsavedChangesDialog(user)
    expect(within(dialogWithName).getByRole('button', { name: /save as draft/i })).toBeEnabled()
  })

  it('prompts before exiting and allows leaving without saving', async () => {
    const { user, onCancel, onSubmit } = renderWizard()

    await user.type(screen.getByLabelText(/template name/i), 'Unsaved template')
    await waitFor(() => {
      expect(screen.getByLabelText(/template name/i)).toHaveValue('Unsaved template')
    })

    const dialog = await openUnsavedChangesDialog(user)
    expect(dialog).toBeVisible()

    await user.click(within(dialog).getByRole('button', { name: /discard changes/i }))

    await waitFor(() => {
      expect(onCancel).toHaveBeenCalledTimes(1)
    })
    expect(onSubmit).not.toHaveBeenCalled()
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: /leave the template builder/i }),
      ).not.toBeInTheDocument()
    })
  })

  it('supports saving as draft from the unsaved changes prompt', async () => {
    const { user, onCancel, onSubmit } = renderWizard()

    await user.type(screen.getByLabelText(/template name/i), 'Draft via dialog')
    await waitFor(() => {
      expect(screen.getByLabelText(/template name/i)).toHaveValue('Draft via dialog')
    })

    const dialog = await openUnsavedChangesDialog(user)

    await user.click(within(dialog).getByRole('button', { name: /save as draft/i }))
    const blankPromptDialog = await screen.findByRole('dialog', {
      name: /remove blank question entries/i,
    })
    await user.click(
      within(blankPromptDialog).getByRole('button', { name: /remove blank entries and continue/i }),
    )

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1)
    })
    expect(onSubmit.mock.calls[0][0].intent).toBe('save_draft')

    await waitFor(() => {
      expect(onCancel).toHaveBeenCalledTimes(1)
    })
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: /leave the template builder/i }),
      ).not.toBeInTheDocument()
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

    const firstCriterion = screen.getByRole('region', { name: /Criterion 1/i })
    const prompt = within(firstCriterion).getByText(/Likert prompt 1/i)
    expect(prompt).toBeVisible()

    const scaleLabelsByExpected = {
      4: ['Strongly Disagree', 'Disagree', 'Agree', 'Strongly Agree'],
      5: ['Strongly Disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly Agree'],
      7: [
        'Strongly Disagree',
        'Disagree',
        'Somewhat Disagree',
        'Neutral',
        'Somewhat Agree',
        'Agree',
        'Strongly Agree',
      ],
    } as const

    const expectedLabels = scaleLabelsByExpected[expected as 4 | 5 | 7]
    expectedLabels.forEach((label, index) => {
      expect(within(firstCriterion).getByText(label)).toBeInTheDocument()
      expect(
        within(firstCriterion).getByLabelText(
          new RegExp(`${index + 1} - ${label} for Likert prompt 1`, 'i'),
        ),
      ).toBeInTheDocument()
    })
  })

  it('displays required indicators in the preview cards', async () => {
    const { user } = renderWizard()
    await navigateToPreviewStep(user)

    const requiredPrompt = screen.getByText(/Likert prompt 1/i)
    expect(within(requiredPrompt).getByText('*')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /open-ended questions/i })).toBeInTheDocument()
  })

  it('shows duplicate name warnings on details and review steps', async () => {
    const { user } = renderWizard()
    await user.type(screen.getByLabelText(/template name/i), 'Student Faculty Evaluation')

    const firstWarning = await screen.findByRole('group', {
      name: /Review before saving/i,
    })
    expect(within(firstWarning).getByText(/Template name already exists/i)).toBeVisible()

    const nextButton = screen.getByRole('button', { name: /^next$/i })
    await waitFor(() => expect(nextButton).toBeEnabled())
    await user.click(nextButton)
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    await fillLikertPrompts(user)
    await waitFor(() => expect(screen.getByRole('button', { name: /^next$/i })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    await user.click(screen.getByRole('button', { name: /^next$/i }))

    const reviewWarning = await screen.findByRole('group', {
      name: /Review before saving/i,
    })
    expect(within(reviewWarning).getByText(/Template name already exists/i)).toBeVisible()
  })

  it('allows jumping to available steps from the step navigator', async () => {
    const { user } = renderWizard()
    await user.type(screen.getByLabelText(/template name/i), 'Jumpable Template')

    const navigation = screen.getByRole('navigation', { name: /template steps/i })
    const criteriaButton = within(navigation).getByRole('button', {
      name: /go to criteria step/i,
    })
    const reviewButton = within(navigation).getByRole('button', {
      name: /go to review step/i,
    })

    expect(criteriaButton).toBeEnabled()
    expect(reviewButton).toBeDisabled()

    await user.click(criteriaButton)
    expect(
      screen.getByRole('heading', { name: /Create evaluation template\s+—\s+Criteria/i }),
    ).toBeInTheDocument()
  })
})

describe('TemplateWizard assigned-template flow', () => {
  it('keeps save-as-draft unavailable and locks the intended evaluator and likert scale for editable assigned templates', async () => {
    const { user } = renderWizard({
      mode: 'edit',
      initialTemplate: editableAssignedTemplateDetail,
    })

    expect(
      screen.queryByRole('button', { name: /save as draft and exit/i }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /intended evaluator/i })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: /likert scale/i })).toBeDisabled()
    expect(
      screen.getByText(/audience can't be changed after this template is assigned\./i),
    ).toBeVisible()
    expect(
      screen.getByText(/likert scale can't be changed after this template is assigned\./i),
    ).toBeVisible()

    await user.clear(screen.getByLabelText(/template name/i))
    await user.type(screen.getByLabelText(/template name/i), 'Assigned Template Revised')

    expect(
      screen.queryByRole('button', { name: /save as draft and exit/i }),
    ).not.toBeInTheDocument()
  })

  it('submits assigned-template edits directly without cascade metadata', async () => {
    const onSubmit = vi.fn().mockResolvedValue({
      ...editableAssignedTemplateDetail,
      name: 'Assigned Template Revised',
      version: 4,
      updated_at: new Date().toISOString(),
    })
    const { user } = renderWizard({
      mode: 'edit',
      initialTemplate: editableAssignedTemplateDetail,
      onSubmit,
    })

    await user.clear(screen.getByLabelText(/template name/i))
    await user.type(screen.getByLabelText(/template name/i), 'Assigned Template Revised')
    await navigateExistingTemplateToReviewStep(user)
    await user.click(screen.getByRole('button', { name: /update template/i }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('dialog', { name: /review linked assignments/i })).toBeNull()
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('assignment_cascade')
  })
})

describe('TemplateWizard backend validation handling', () => {
  it('shows criteria validation errors from the server', async () => {
    const validationError = createValidationAxiosError('Criterion weights must total 100%.')
    const onSubmit = vi.fn().mockRejectedValue(validationError)
    const { user } = renderWizard({ onSubmit })

    await navigateToPreviewStep(user)
    await user.click(screen.getByRole('button', { name: /save template/i }))
    const blankPromptDialog = await screen.findByRole('dialog', {
      name: /remove blank question entries/i,
    })
    await user.click(
      within(blankPromptDialog).getByRole('button', { name: /remove blank entries and continue/i }),
    )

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
    const blankPromptDialog = await screen.findByRole('dialog', {
      name: /remove blank question entries/i,
    })
    await user.click(
      within(blankPromptDialog).getByRole('button', { name: /remove blank entries and continue/i }),
    )

    const messages = await screen.findAllByText(/Question prompt is required/i)
    expect(messages.length).toBeGreaterThan(0)
    expect(
      screen.getByRole('heading', { name: /Create evaluation template\s+—\s+Likert Questions/i }),
    ).toBeInTheDocument()
  })

  it('offers auto-rename when the template name already exists', async () => {
    const conflictError = createNameConflictAxiosError('Template name already exists.')
    const onSubmit = vi.fn().mockRejectedValueOnce(conflictError).mockResolvedValueOnce(undefined)
    const { user } = renderWizard({ onSubmit })

    await user.type(screen.getByLabelText(/template name/i), 'Faculty Evaluation')
    await user.click(screen.getByRole('button', { name: /save as draft and exit/i }))
    const blankPromptDialog = await screen.findByRole('dialog', {
      name: /remove blank question entries/i,
    })
    await user.click(
      within(blankPromptDialog).getByRole('button', { name: /remove blank entries and continue/i }),
    )

    const dialog = await screen.findByRole('dialog', { name: /Template name already exists/i })
    expect(dialog).toBeVisible()

    await user.click(within(dialog).getByRole('button', { name: /Use suggested name/i }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2))
    const secondPayload = onSubmit.mock.calls[1][0]
    expect(secondPayload.name).toMatch(/Faculty Evaluation \(2\)/)
  })

  it('surfaces activation blockers when activation keeps the template in draft', async () => {
    const onSubmit = vi.fn().mockResolvedValue(blockingTemplateDetail)
    const { user } = renderWizard({ onSubmit })

    await navigateToPreviewStep(user)
    await user.click(screen.getByRole('button', { name: /save template/i }))
    const blankPromptDialog = await screen.findByRole('dialog', {
      name: /remove blank question entries/i,
    })
    await user.click(
      within(blankPromptDialog).getByRole('button', { name: /remove blank entries and continue/i }),
    )

    await screen.findByText(/Resolve these items to activate/i)
    expect(
      screen.getByText(/Criterion "Instruction Clarity" requires additional rating questions./i),
    ).toBeInTheDocument()
  })
})
