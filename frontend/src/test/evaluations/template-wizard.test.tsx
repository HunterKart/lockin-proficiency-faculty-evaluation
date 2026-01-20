import { AxiosError, type AxiosResponse } from 'axios'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

async function advanceImportWizardToReview(user: ReturnType<(typeof userEvent)['setup']>) {
  await user.click(screen.getByRole('button', { name: /verify & adjust/i }))
  await user.click(screen.getByRole('button', { name: /^next$/i }))
  await user.click(screen.getByRole('button', { name: /^next$/i }))
  const addButtons = screen.getAllByRole('button', { name: /^add question$/i })
  const primaryAddButton = addButtons[0]
  await user.click(primaryAddButton)
  await user.click(primaryAddButton)
  const likertPrompts = screen.getAllByLabelText(/Likert question/i)
  for (const prompt of likertPrompts) {
    const element = prompt as HTMLTextAreaElement
    if (!element.value.trim()) {
      await user.type(element, 'Auto prompt')
    }
  }
  await user.click(screen.getByRole('button', { name: /^next$/i }))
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

    const evaluatorSelect = screen.getByLabelText(/intended evaluator/i) as HTMLSelectElement
    const likertSelect = screen.getByLabelText(/likert scale/i) as HTMLSelectElement
    expect(evaluatorSelect.value).toBe('department_head')
    expect(likertSelect.value).toBe('7_point')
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

describe('TemplateWizard import mode', () => {
  it('requires a preview before advancing and enforces warning acknowledgement', async () => {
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
        warnings: ['Weights normalized to 100%.'],
        suggested_name: 'Imported from file',
        detected_intended_evaluator: 'department_head',
        detected_likert_scale: '4_point',
      },
    }
    const onImportPreview = vi.fn().mockResolvedValue(previewResponse)
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview,
    })

    const nextButton = screen.getByRole('button', { name: /^next$/i, hidden: true })
    expect(nextButton).toBeDisabled()

    const fileInput = screen.getByTestId('dropzone-input')
    await user.upload(fileInput, new File(['question_text'], 'import.csv', { type: 'text/csv' }))

    await user.click(screen.getByRole('button', { name: /analyze file/i }))

    await waitFor(() => expect(onImportPreview).toHaveBeenCalled())

    const nextAfterAnalysis = screen.getByRole('button', { name: /^next$/i })
    expect(nextAfterAnalysis).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /verify & adjust/i }))
    expect(nextAfterAnalysis).toBeEnabled()

    await user.click(nextAfterAnalysis)
    expect(screen.getByText(/criteria \(1\)/i)).toBeVisible()

    await user.click(screen.getByRole('button', { name: /^next$/i }))

    const addQuestionButtons = screen.getAllByRole('button', { name: /^add question$/i })
    await user.click(addQuestionButtons[0])
    await user.click(addQuestionButtons[0])

    const likertPrompts = screen.getAllByLabelText(/likert question/i)
    for (const prompt of likertPrompts) {
      if (!(prompt as HTMLTextAreaElement).value.trim()) {
        await user.type(prompt, 'Additional imported prompt')
      }
    }

    const questionsNext = screen.getByRole('button', { name: /^next$/i })
    await waitFor(() => expect(questionsNext).toBeEnabled())
    await user.click(questionsNext)

    const submitButton = screen.getByRole('button', { name: /import template/i })
    expect(submitButton).toBeDisabled()

    await user.click(screen.getByLabelText(/reviewed these warnings/i))
    expect(submitButton).toBeEnabled()
  })

  it('shows import warnings dialog when structural issues are present', async () => {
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
            prompt: 'Imported rating question',
            placeholder: null,
            is_required: true,
            order_index: 0,
          },
        ],
        warnings: ['All questions were grouped under General.'],
        structural_warnings: ['All questions were grouped under "General".'],
      },
    }
    const onImportPreview = vi.fn().mockResolvedValue(previewResponse)
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview,
    })

    const fileInput = screen.getByTestId('dropzone-input')
    await user.upload(
      fileInput,
      new File(['question_text'], 'import.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    )

    await user.click(screen.getByRole('button', { name: /analyze file/i }))
    await waitFor(() => expect(onImportPreview).toHaveBeenCalled())

    const dialog = await screen.findByRole('dialog', { name: /Import warnings detected/i })
    expect(dialog).toBeVisible()
    expect(within(dialog).getByTestId('general-warning-helper-modal')).toBeVisible()

    const nextButton = screen.getByRole('button', { name: /^next$/i, hidden: true })
    expect(nextButton).toBeDisabled()
    const templateNameInput = screen.getByLabelText(/template name/i)
    expect(templateNameInput).toBeVisible()
    expect(templateNameInput).toBeDisabled()

    await user.click(within(dialog).getByRole('button', { name: /continue to preview/i }))
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: /Import warnings detected/i }),
      ).not.toBeInTheDocument(),
    )
    const stepHeading = screen.getByRole('heading', { name: /Import evaluation template/i })
    expect(stepHeading).toHaveTextContent(/Upload$/i)
    expect(nextButton).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /verify & adjust/i }))
    expect(nextButton).toBeEnabled()
    expect(templateNameInput).toBeVisible()
  })

  it('keeps the import wizard on the upload step after acknowledging DOCX structural warnings', async () => {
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
            prompt: 'Imported rating question',
            placeholder: null,
            is_required: true,
            order_index: 0,
          },
        ],
        warnings: [],
        structural_warnings: ['DOCX import: Sections were missing, review General grouping.'],
      },
    }
    const onImportPreview = vi.fn().mockResolvedValue(previewResponse)
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview,
    })

    const fileInput = screen.getByTestId('dropzone-input')
    await user.upload(
      fileInput,
      new File(['question_text'], 'import.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    )
    await user.click(screen.getByRole('button', { name: /analyze file/i }))
    await waitFor(() => expect(onImportPreview).toHaveBeenCalled())

    const dialog = await screen.findByRole('dialog', { name: /Import warnings detected/i })
    await user.click(within(dialog).getByRole('button', { name: /continue to preview/i }))
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: /Import warnings detected/i }),
      ).not.toBeInTheDocument(),
    )
    const stepHeading = screen.getByRole('heading', { name: /Import evaluation template/i })
    expect(stepHeading).toHaveTextContent(/Upload$/i)
  })

  it('keeps the import wizard on the upload step after acknowledging PDF structural warnings', async () => {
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
            prompt: 'Imported rating question',
            placeholder: null,
            is_required: true,
            order_index: 0,
          },
        ],
        warnings: [],
        structural_warnings: [
          'This PDF does not match the current system-generated export format. Parsing used best-effort heuristics; review sections and questions carefully.',
        ],
      },
    }
    const onImportPreview = vi.fn().mockResolvedValue(previewResponse)
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview,
    })

    const fileInput = screen.getByTestId('dropzone-input')
    await user.upload(
      fileInput,
      new File(['%PDF-1.5'], 'import.pdf', {
        type: 'application/pdf',
      }),
    )
    await user.click(screen.getByRole('button', { name: /analyze file/i }))
    await waitFor(() => expect(onImportPreview).toHaveBeenCalled())

    const dialog = await screen.findByRole('dialog', { name: /Import warnings detected/i })
    await user.click(within(dialog).getByRole('button', { name: /continue to preview/i }))
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: /Import warnings detected/i }),
      ).not.toBeInTheDocument(),
    )
    const stepHeading = screen.getByRole('heading', { name: /Import evaluation template/i })
    expect(stepHeading).toHaveTextContent(/Upload$/i)
  })

  it('reminds admins to review General grouping after structural warnings', async () => {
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
            prompt: 'Imported rating question',
            placeholder: null,
            is_required: true,
            order_index: 0,
          },
        ],
        warnings: [],
        structural_warnings: [
          'Some questions were not under a section heading, so they were grouped under "General".',
        ],
      },
    }
    const onImportPreview = vi.fn().mockResolvedValue(previewResponse)
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview,
    })

    const fileInput = screen.getByTestId('dropzone-input')
    await user.upload(
      fileInput,
      new File(['question_text'], 'import.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    )
    await user.click(screen.getByRole('button', { name: /analyze file/i }))
    await waitFor(() => expect(onImportPreview).toHaveBeenCalled())

    const dialog = await screen.findByRole('dialog', { name: /Import warnings detected/i })
    expect(within(dialog).getByTestId('general-warning-helper-modal')).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: /continue to preview/i }))
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: /Import warnings detected/i }),
      ).not.toBeInTheDocument(),
    )

    await advanceImportWizardToReview(user)
    const helper = await screen.findByTestId('general-warning-helper-review')
    expect(helper).toHaveTextContent(/questions grouped under "General"/i)
  })

  it('does not show the warnings modal if there are no structural warnings', async () => {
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
            prompt: 'Imported rating question',
            placeholder: null,
            is_required: true,
            order_index: 0,
          },
        ],
        warnings: [
          'This file does not include an export_format_version marker. It may come from an older export or external source, so parsing used best-effort heuristics.',
        ],
        structural_warnings: [],
      },
    }
    const onImportPreview = vi.fn().mockResolvedValue(previewResponse)
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview,
    })

    const fileInput = screen.getByTestId('dropzone-input')
    await user.upload(fileInput, new File(['question_text'], 'import.xlsx', { type: 'text/csv' }))
    await user.click(screen.getByRole('button', { name: /analyze file/i }))
    await waitFor(() => expect(onImportPreview).toHaveBeenCalled())
    expect(
      screen.queryByRole('dialog', { name: /Import warnings detected/i }),
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /verify & adjust/i }))
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    expect(screen.getByText(/criteria \(1\)/i)).toBeVisible()
  })

  it('does not show warning block in review step when import warnings are empty', async () => {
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
            prompt: 'Imported rating question',
            placeholder: null,
            is_required: true,
            order_index: 0,
          },
        ],
        warnings: [],
        structural_warnings: [],
      },
    }
    const onImportPreview = vi.fn().mockResolvedValue(previewResponse)
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview,
    })

    const fileInput = screen.getByTestId('dropzone-input')
    await user.upload(
      fileInput,
      new File(['data'], 'example.xlsx', { type: 'application/vnd.ms-excel' }),
    )
    await user.click(screen.getByRole('button', { name: /analyze file/i }))
    await waitFor(() => expect(onImportPreview).toHaveBeenCalled())

    await advanceImportWizardToReview(user)
    expect(screen.getByRole('heading', { name: /Template summary/i })).toBeVisible()
    expect(screen.queryByText(/Import warnings/i)).not.toBeInTheDocument()
  })

  it('shows warning block after summary in the review step', async () => {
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
            prompt: 'Imported rating question',
            placeholder: null,
            is_required: true,
            order_index: 0,
          },
        ],
        warnings: [
          'This file does not include an export_format_version marker. It may come from an older export or external source, so parsing used best-effort heuristics.',
        ],
        structural_warnings: [],
      },
    }
    const onImportPreview = vi.fn().mockResolvedValue(previewResponse)
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview,
    })

    const fileInput = screen.getByTestId('dropzone-input')
    await user.upload(
      fileInput,
      new File(['data'], 'example.xlsx', { type: 'application/vnd.ms-excel' }),
    )
    await user.click(screen.getByRole('button', { name: /analyze file/i }))
    await waitFor(() => expect(onImportPreview).toHaveBeenCalled())

    await advanceImportWizardToReview(user)
    const summaryHeading = await screen.findByRole('heading', { name: /Template summary/i })
    const warningsHeading = await screen.findByText(/Import warnings/i)
    const warningsBlock = screen.getByRole('group', { name: /Import warnings/i })
    const relation = summaryHeading.compareDocumentPosition(warningsHeading)
    expect(relation & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const severityLabel = within(warningsBlock).getByText(/^Warning$/i)
    expect(severityLabel).toBeVisible()
  })

  it('prompts admins to review open-ended questions when warnings mention them', async () => {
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
            prompt: 'Imported rating question',
            placeholder: null,
            is_required: true,
            order_index: 0,
          },
        ],
        warnings: ['Some potential open-ended questions could not be classified.'],
        structural_warnings: [],
      },
    }
    const onImportPreview = vi.fn().mockResolvedValue(previewResponse)
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview,
    })

    const fileInput = screen.getByTestId('dropzone-input')
    await user.upload(
      fileInput,
      new File(['data'], 'example.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    )
    await user.click(screen.getByRole('button', { name: /analyze file/i }))
    await waitFor(() => expect(onImportPreview).toHaveBeenCalled())

    await advanceImportWizardToReview(user)
    const helper = await screen.findByTestId('open-ended-warning-helper')
    expect(helper).toHaveTextContent(/Review the "Open-ended questions" section/i)
  })

  it('hides the review warnings block when the preview is clean', async () => {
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
            prompt: 'Imported rating question',
            placeholder: null,
            is_required: true,
            order_index: 0,
          },
        ],
        warnings: [],
        structural_warnings: [],
      },
    }
    const onImportPreview = vi.fn().mockResolvedValue(previewResponse)
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview,
    })

    const fileInput = screen.getByTestId('dropzone-input')
    await user.upload(
      fileInput,
      new File(['data'], 'example.xlsx', { type: 'application/vnd.ms-excel' }),
    )
    await user.click(screen.getByRole('button', { name: /analyze file/i }))
    await waitFor(() => expect(onImportPreview).toHaveBeenCalled())

    await advanceImportWizardToReview(user)
    expect(screen.getByRole('heading', { name: /Template summary/i })).toBeVisible()
    expect(screen.queryByText(/Import warnings/i)).not.toBeInTheDocument()
  })

  it('orders warnings by severity across metadata, modal, and review surfaces', async () => {
    const highWarning = 'Weights from the source sum to more than 100% so General was set to 0%.'
    const mediumWarning =
      'This file does not include an export_format_version marker. Legacy heuristics applied.'
    const infoWarning = 'Weights normalized to 100% for import consistency.'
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
        warnings: [infoWarning, highWarning, mediumWarning],
        structural_warnings: [highWarning],
      },
    }
    const onImportPreview = vi.fn().mockResolvedValue(previewResponse)
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview,
    })

    const fileInput = screen.getByTestId('dropzone-input')
    await user.upload(
      fileInput,
      new File(['pdf-bytes'], 'ordered.pdf', { type: 'application/pdf' }),
    )
    await user.click(screen.getByRole('button', { name: /analyze file/i }))
    await waitFor(() => expect(onImportPreview).toHaveBeenCalled())

    const dialog = await screen.findByRole('dialog', { name: /Import warnings detected/i })
    const otherNotesSection = within(dialog)
      .getByText(/Other notes/i)
      .closest('div') as HTMLElement
    const modalItems = within(otherNotesSection).getAllByRole('listitem')
    expect(modalItems[0].textContent).toContain(highWarning)
    expect(modalItems[1].textContent).toContain(mediumWarning)
    expect(modalItems[2].textContent).toContain(infoWarning)
    await user.click(within(dialog).getByRole('button', { name: /continue to preview/i }))

    await user.click(screen.getByRole('button', { name: /verify & adjust/i }))
    const warningPanel = await screen.findByText(/Import Warning & Mapping/i)
    const warningSection = warningPanel.closest('div') as HTMLElement
    const metadataItems = within(warningSection).getAllByRole('listitem')
    expect(metadataItems).toHaveLength(3)
    expect(metadataItems[0].textContent).toContain(highWarning)
    expect(metadataItems[1].textContent).toContain(mediumWarning)
    expect(metadataItems[2].textContent).toContain(infoWarning)

    await user.click(screen.getByRole('button', { name: /^next$/i }))
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    const reviewGroup = screen.getByRole('group', { name: /Import warnings/i })
    const reviewItems = within(reviewGroup).getAllByRole('listitem')
    expect(reviewItems[0].textContent).toContain(highWarning)
    expect(reviewItems[1].textContent).toContain(mediumWarning)
    expect(reviewItems[2].textContent).toContain(infoWarning)
  })

  it('keeps all format guidance inside the guidelines modal', async () => {
    const { user } = renderWizard({ mode: 'import' })

    expect(screen.queryByText(/Format guidance/i)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /importing guidelines & tips/i }))
    const dialog = await screen.findByRole('dialog', { name: /Importing Guidelines & Tips/i })
    expect(within(dialog).getByText(/Recommended/i)).toBeVisible()
    expect(within(dialog).getByText((content) => content.includes('Prefer'))).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: /got it/i }))
  })

  it('only offers column mapping for CSV/XLSX files', async () => {
    const { user } = renderWizard({ mode: 'import' })

    const fileInput = screen.getByTestId('dropzone-input')
    await user.upload(
      fileInput,
      new File(['docx-bytes'], 'structure.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    )
    expect(screen.queryByRole('button', { name: /column mapping/i })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /remove selected file/i }))
    const csvInput = await screen.findByTestId('dropzone-input')

    await user.upload(csvInput, new File(['csv-bytes'], 'structure.csv', { type: 'text/csv' }))
    expect(screen.getByRole('button', { name: /column mapping \(optional\)/i })).toBeVisible()
  })

  it('sends column mappings when requesting an import preview', async () => {
    const previewResponse = {
      data: {
        criteria: [
          {
            id: -1,
            title: 'Imported Criterion',
            description: null,
            weight_pct: 50,
            order_index: 0,
          },
          {
            id: -2,
            title: 'Second Criterion',
            description: null,
            weight_pct: 50,
            order_index: 1,
          },
        ],
        questions: [],
        warnings: [],
        suggested_name: 'Mapped Template',
      },
    }
    const onImportPreview = vi.fn().mockResolvedValue(previewResponse)
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview,
    })

    const fileInput = screen.getByTestId('dropzone-input')
    await user.upload(
      fileInput,
      new File(['criterion_label,weight_pct'], 'mapping.xlsx', {
        type: 'application/vnd.ms-excel',
      }),
    )

    await user.click(screen.getByRole('button', { name: /column mapping \(optional\)/i }))

    await user.type(screen.getByLabelText(/criterion label header/i), 'Crit')
    await user.type(screen.getByLabelText(/weight % header/i), 'Weight')

    await user.click(screen.getByRole('button', { name: /analyze file/i }))

    await waitFor(() => expect(onImportPreview).toHaveBeenCalled())
    const payload = onImportPreview.mock.calls[0][0]
    expect(payload.column_mapping).toEqual({
      Crit: 'criterion_label',
      Weight: 'weight_pct',
    })
  })

  it('validates dropzone file selections before previewing', async () => {
    const previewResponse = {
      data: { criteria: [], questions: [], warnings: [], suggested_name: null },
    }
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview: vi.fn().mockResolvedValue(previewResponse),
    })
    const dropzone = screen.getByRole('button', { name: /upload a form file/i })
    const dropzoneInput = screen.getByTestId('dropzone-input')
    fireEvent.drop(dropzone, {
      dataTransfer: {
        files: [new File(['bad'], 'notes.txt', { type: 'text/plain' })],
        items: [],
        types: ['Files'],
      },
    })
    const error = await screen.findByRole('alert')
    expect(error).toHaveTextContent(/unsupported file type/i)
    expect(error).toHaveAttribute('role', 'alert')
    expect(error).toHaveAttribute('aria-live', 'assertive')
    await user.upload(
      dropzoneInput,
      new File(['data'], 'template.csv', { type: 'text/csv', lastModified: Date.now() }),
    )
    expect(screen.queryByText(/unsupported file type/i)).not.toBeInTheDocument()
    expect(
      within(screen.getByRole('group', { name: /selected file/i })).getByText('template.csv'),
    ).toBeVisible()
  })

  it('supports keyboard and mouse activation of the dropzone trigger', async () => {
    const previewResponse = {
      data: { criteria: [], questions: [], warnings: [], suggested_name: null },
    }
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click')
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview: vi.fn().mockResolvedValue(previewResponse),
    })
    const dropzone = screen.getByRole('button', { name: /upload a form file/i })
    expect(dropzone).toHaveAttribute('aria-disabled', 'false')

    dropzone.focus()
    await user.keyboard('{Enter}')
    expect(clickSpy).toHaveBeenCalled()
    clickSpy.mockClear()

    await user.click(dropzone)
    expect(clickSpy).toHaveBeenCalled()
    clickSpy.mockRestore()
  })

  it('allows drag-and-drop file selection and enables preview generation', async () => {
    const previewResponse = {
      data: { criteria: [], questions: [], warnings: [], suggested_name: null },
    }
    const onImportPreview = vi.fn().mockResolvedValue(previewResponse)
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview,
    })

    const dropzone = screen.getByRole('button', { name: /upload a form file/i })
    const file = new File(['drag'], 'dragged.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    fireEvent.drop(dropzone, {
      dataTransfer: {
        files: [file],
        items: [],
        types: ['Files'],
      },
    })

    expect(
      within(screen.getByRole('group', { name: /selected file/i })).getByText('dragged.xlsx'),
    ).toBeVisible()
    const generateButton = screen.getByRole('button', { name: /analyze file/i })
    expect(generateButton).toBeEnabled()

    await user.click(generateButton)
    await waitFor(() => expect(onImportPreview).toHaveBeenCalled())
  })

  it('shows parse errors from import preview failures and surfaces a modal', async () => {
    const error = new AxiosError('Parse failed', 'ERR_BAD_REQUEST', {}, {}, {
      status: 400,
      statusText: 'Bad Request',
      headers: {},
      config: {},
      data: { error: { code: 'IMPORT_PARSE_ERROR', message: 'Could not read file' } },
    } as AxiosResponse)
    const onImportPreview = vi.fn().mockRejectedValue(error)
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview,
    })

    const fileInput = screen.getByTestId('dropzone-input')
    await user.upload(fileInput, new File(['bad'], 'bad.pdf', { type: 'application/pdf' }))
    await user.click(screen.getByRole('button', { name: /analyze file/i }))

    const inlineErrors = await screen.findAllByText(/could not read file/i)
    expect(inlineErrors[0]).toBeVisible()
    const errorDialog = await screen.findByRole('dialog', { name: /Unable to generate preview/i })
    expect(within(errorDialog).getByText(/could not read file/i)).toBeVisible()
    const closeButtons = within(errorDialog).getAllByRole('button', { name: /close/i })
    const primaryClose =
      closeButtons.find((button) => button.textContent?.trim() === 'Close') ?? closeButtons[0]
    await user.click(primaryClose)
    const nextButton = screen.getByRole('button', { name: /^next$/i })
    expect(nextButton).toBeDisabled()
  })

  it('keeps import dropzone single-file and copy reinforces one-file uploads', async () => {
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview: vi.fn(),
    })

    const dropzoneInput = screen.getByTestId('dropzone-input')
    expect(dropzoneInput.getAttribute('multiple')).toBeNull()
    expect(screen.getAllByLabelText(/upload a form file/i)[0]).toBeVisible()
    expect(screen.getByText(/template file/i)).toBeVisible()

    const files = [
      new File(['first'], 'one.csv', { type: 'text/csv' }),
      new File(['second'], 'two.csv', { type: 'text/csv' }),
    ]
    await user.upload(dropzoneInput, files)

    const selectedFileRegion = await screen.findByRole('group', { name: /selected file/i })
    expect(within(selectedFileRegion).getByText(/one\.csv/)).toBeVisible()
  })

  it('offers download sample actions for multiple formats', async () => {
    const previewResponse = {
      data: {
        criteria: [],
        questions: [],
        warnings: [],
        suggested_name: null,
      },
    }
    const downloadSpy = vi.fn().mockResolvedValue({
      blob: new Blob(['example']),
      filename: 'evaluation-template-example.csv',
    })
    const createUrlSpy = vi.spyOn(window.URL, 'createObjectURL').mockReturnValue('blob:example')
    const revokeSpy = vi.spyOn(window.URL, 'revokeObjectURL').mockImplementation(() => {})
    const appendSpy = vi.spyOn(document.body, 'appendChild')
    const removeSpy = vi.spyOn(document.body, 'removeChild')
    const originalCreate = document.createElement.bind(document)
    let anchorNode: HTMLAnchorElement | null = null
    const createElementSpy = vi
      .spyOn(document, 'createElement')
      .mockImplementation((tagName: Parameters<typeof document.createElement>[0]) => {
        const element = originalCreate(tagName)
        if (tagName === 'a') {
          anchorNode = element as HTMLAnchorElement
        }
        return element
      })
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview: vi.fn().mockResolvedValue(previewResponse),
      onDownloadExample: downloadSpy,
    })

    await user.click(
      await screen.findByRole('button', { name: /looking for a starting point\?/i }),
    )
    const downloadTrigger = await screen.findByRole('button', { name: /download file/i })
    await user.click(downloadTrigger)
    const csvOption = await screen.findByRole('menuitem', { name: /download csv sample/i })
    await user.click(csvOption)

    await waitFor(() => {
      expect(downloadSpy).toHaveBeenCalledWith('csv')
      expect(createUrlSpy).toHaveBeenCalled()
      expect(clickSpy).toHaveBeenCalled()
    })
    expect(anchorNode?.href).toBe('blob:example')
    expect(anchorNode?.download).toBe('evaluation-template-example.csv')
    expect(appendSpy).toHaveBeenCalledWith(anchorNode)
    expect(removeSpy).toHaveBeenCalledWith(anchorNode)

    createUrlSpy.mockRestore()
    revokeSpy.mockRestore()
    appendSpy.mockRestore()
    removeSpy.mockRestore()
    createElementSpy.mockRestore()
    clickSpy.mockRestore()
  })

  it('renders the example layout dialog with table and evaluator preview', async () => {
    const previewResponse = {
      data: {
        criteria: [],
        questions: [],
        warnings: [],
        suggested_name: null,
      },
    }
    const examplePreview = {
      criteria: [
        {
          id: 1,
          title: 'Example Criterion',
          description: 'Shows how Likert sections render.',
          weight_pct: 40,
          order_index: 0,
        },
      ],
      questions: [
        {
          id: 10,
          criterion_id: 1,
          type: 'likert' as const,
          prompt: 'How clear were the lectures?',
          placeholder: null,
          is_required: true,
          order_index: 0,
        },
        {
          id: 11,
          criterion_id: null,
          type: 'open_ended' as const,
          prompt: 'Share improvement ideas',
          placeholder: 'Optional suggestions',
          is_required: false,
          order_index: 1,
        },
      ],
      warnings: [],
      suggested_name: 'Example evaluation template',
    }
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview: vi.fn().mockResolvedValue(previewResponse),
      onFetchExamplePreview: vi.fn().mockResolvedValue(examplePreview),
    })

    await user.click(
      await screen.findByRole('button', { name: /looking for a starting point\?/i }),
    )
    const viewExampleButton = await screen.findByRole('button', { name: /view example layout/i })
    await user.click(viewExampleButton)

    expect(await screen.findByRole('tab', { name: /csv\/xlsx/i })).toHaveAttribute(
      'data-state',
      'active',
    )
    expect(screen.getByText(/criterion code/i)).toBeInTheDocument()
    expect(screen.getByText(/question prompt/i)).toBeInTheDocument()
    expect(screen.getAllByText(/How clear were the lectures/i).length).toBeGreaterThan(0)
    expect(await screen.findByText(/Evaluator preview/i)).toBeInTheDocument()
  })

  it('switches example layout formats within the dialog', async () => {
    const previewResponse = {
      data: { criteria: [], questions: [], warnings: [], suggested_name: null },
    }
    const examplePreview = {
      criteria: [
        {
          id: 1,
          title: 'Instruction Clarity',
          description: null,
          weight_pct: 40,
          order_index: 0,
        },
      ],
      questions: [
        {
          id: 1,
          criterion_id: 1,
          type: 'likert' as const,
          prompt: 'Explains objectives clearly.',
          placeholder: null,
          is_required: true,
          order_index: 0,
        },
      ],
      warnings: [],
      suggested_name: 'Student Evaluation Template',
    }
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview: vi.fn().mockResolvedValue(previewResponse),
      onFetchExamplePreview: vi.fn().mockResolvedValue(examplePreview),
    })

    await user.click(
      await screen.findByRole('button', { name: /looking for a starting point\?/i }),
    )
    await user.click(await screen.findByRole('button', { name: /view example layout/i }))
    const docxTab = await screen.findByRole('tab', { name: /docx/i })
    await user.click(docxTab)
    expect(
      await screen.findByText((content) => content.includes('DOCX exports render headings')),
    ).toBeInTheDocument()

    const pdfTab = await screen.findByRole('tab', { name: /pdf/i })
    await user.click(pdfTab)
    await waitFor(() => {
      expect(pdfTab).toHaveAttribute('data-state', 'active')
    })
    await waitFor(() => {
      const pdfPanel = screen
        .getAllByRole('tabpanel')
        .find((panel) => panel.textContent?.includes('PDFs mirror the same headings'))
      expect(pdfPanel).toBeDefined()
    })
  })
})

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
beforeAll(() => {
  if (!window.URL.createObjectURL) {
    window.URL.createObjectURL = vi.fn(() => 'blob:example') as typeof window.URL.createObjectURL
  }
  if (!window.URL.revokeObjectURL) {
    window.URL.revokeObjectURL = vi.fn() as typeof window.URL.revokeObjectURL
  }
})
