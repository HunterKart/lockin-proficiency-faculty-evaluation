import { describe, expect, it } from 'vitest'

import {
  fillLikertPrompts,
  openUnsavedChangesDialog,
  renderWizard,
  screen,
  vi,
  waitFor,
  within,
} from './template-wizard.helpers'

describe('TemplateWizard draft behaviour', () => {
  it('allows saving a draft on the criteria step even when weights are incomplete', async () => {
    const { onSubmit, user } = renderWizard()

    await user.type(screen.getByLabelText(/template name/i), 'Draft criteria flow')
    await user.click(screen.getByRole('button', { name: /^next$/i }))

    const weightInputs = screen.getAllByLabelText(/weight %/i)
    await user.clear(weightInputs[0])
    await user.type(weightInputs[0], '70')
    await waitFor(() => {
      expect(weightInputs[0]).toHaveValue(70)
    })

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^next$/i })).toBeDisabled()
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
    const payload = onSubmit.mock.calls[0][0]
    expect(payload.intent).toBe('save_draft')
    expect(payload.criteria[0].weight_pct).toBe(70)
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: /leave the template builder/i }),
      ).not.toBeInTheDocument()
    })
  })

  it('prefills intended evaluator and likert scale using detected metadata', async () => {
    const previewResponse = {
      data: {
        criteria: [
          {
            id: -1,
            title: 'Imported Criterion',
            description: null,
            weight_pct: 100,
            order_index: 0,
          },
        ],
        questions: [
          {
            id: -11,
            criterion_id: -1,
            type: 'likert',
            prompt: 'Imported rating question 1',
            placeholder: null,
            is_required: true,
            order_index: 0,
          },
          {
            id: -12,
            criterion_id: -1,
            type: 'likert',
            prompt: 'Imported rating question 2',
            placeholder: null,
            is_required: true,
            order_index: 1,
          },
          {
            id: -13,
            criterion_id: -1,
            type: 'likert',
            prompt: 'Imported rating question 3',
            placeholder: null,
            is_required: true,
            order_index: 2,
          },
        ],
        warnings: [],
        suggested_name: 'Metadata Template',
        detected_intended_evaluator: 'department_head',
        detected_likert_scale: '7_point',
      },
    }
    const onImportPreview = vi.fn().mockResolvedValue(previewResponse)
    const onImportMetadata = vi.fn().mockResolvedValue({
      data: {
        suggested_name: 'Metadata Template',
        detected_intended_evaluator: 'department_head',
        detected_likert_scale: '7_point',
        warnings: [],
      },
    })
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview,
      onImportMetadata,
    })

    const fileInput = screen.getByTestId('dropzone-input')
    await user.upload(fileInput, new File(['question_text'], 'import.xlsx'))
    await waitFor(() => expect(onImportMetadata).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: /analyze file/i }))

    await waitFor(() => expect(onImportPreview).toHaveBeenCalled())

    const evaluatorSelect = screen.getByRole('combobox', { name: /intended evaluator/i })
    const likertSelect = screen.getByRole('combobox', { name: /likert scale/i })
    expect(evaluatorSelect).toHaveTextContent(/department heads/i)
    expect(likertSelect).toHaveTextContent(/^7$/)
  })

  it('prompts before exit when metadata suggests a name before analysis', async () => {
    const onImportMetadata = vi.fn().mockResolvedValue({
      data: {
        suggested_name: 'Metadata Template',
        detected_intended_evaluator: 'student',
        detected_likert_scale: '5_point',
        warnings: [],
      },
    })
    const onCancel = vi.fn()
    const { user } = renderWizard({
      mode: 'import',
      onImportMetadata,
      onCancel,
    })

    const fileInput = screen.getByTestId('dropzone-input')
    await user.upload(fileInput, new File(['question_text'], 'import.xlsx'))
    await waitFor(() => expect(onImportMetadata).toHaveBeenCalled())

    expect(
      screen.queryByRole('button', { name: /save as draft and exit/i }),
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /request exit/i }))
    const dialog = await screen.findByRole('dialog', { name: /leave the template builder/i })
    expect(onCancel).not.toHaveBeenCalled()
    expect(within(dialog).getByRole('button', { name: /discard changes/i })).toBeVisible()
  })

  it('allows saving a draft on the questions step even when likert counts are below minimums', async () => {
    const { onSubmit, user } = renderWizard()

    await user.type(screen.getByLabelText(/template name/i), 'Draft questions flow')
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    await fillLikertPrompts(user)

    for (let i = 0; i < 2; i += 1) {
      const removeButtons = screen.getAllByRole('button', { name: /remove question/i })
      await user.click(removeButtons[0])
    }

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
    const payload = onSubmit.mock.calls[0][0]
    expect(payload.intent).toBe('save_draft')
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: /leave the template builder/i }),
      ).not.toBeInTheDocument()
    })
  })
})
