import { createRef } from 'react'
import { AxiosError, type AxiosResponse } from 'axios'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  Router,
  RouterContextProvider,
  Route,
  createMemoryHistory,
  createRootRoute,
} from '@tanstack/react-router'
import { describe, expect, it, vi } from 'vitest'

import type { TemplateDetail } from '@/api/evaluations/templates'
import {
  TemplateWizard,
  type TemplateWizardHandle,
  type TemplateWizardProps,
} from '@/features/evaluations/admin/TemplateWizard'
import { selectOptionByLabel } from '@/test/utils'

vi.setConfig({ testTimeout: 45000 })

function renderWizard(overrides: Partial<TemplateWizardProps> = {}) {
  const { onSubmit: overrideOnSubmit, onCancel: overrideOnCancel, ...restOverrides } = overrides
  const onSubmit = overrideOnSubmit ?? vi.fn().mockResolvedValue(undefined)
  const onCancel = overrideOnCancel ?? vi.fn()
  const user = userEvent.setup()
  const wizardRef = createRef<TemplateWizardHandle>()
  const rootRoute = createRootRoute({
    component: () => null,
  })
  const wizardRoute = new Route({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => null,
  })
  const router = new Router({
    routeTree: rootRoute.addChildren([wizardRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  render(
    <RouterContextProvider router={router}>
      <div>
        <button type="button" onClick={() => wizardRef.current?.requestExit()}>
          Request exit
        </button>
        <TemplateWizard
          ref={wizardRef}
          mode="create"
          initialTemplate={undefined}
          isSubmitting={false}
          onSubmit={onSubmit}
          onCancel={onCancel}
          {...restOverrides}
        />
      </div>
    </RouterContextProvider>,
  )
  return { onSubmit, onCancel, user }
}

async function openUnsavedChangesDialog(user: ReturnType<(typeof userEvent)['setup']>) {
  await user.click(screen.getByRole('button', { name: /request exit/i }))
  return screen.findByRole('dialog', { name: /leave the template builder/i })
}

async function ensureImportCriteriaMinimums(user: ReturnType<(typeof userEvent)['setup']>) {
  if (!screen.queryByText(/criteria \(1\)/i)) {
    return
  }
  await user.click(screen.getByRole('button', { name: /add criterion/i }))
  const titleInputs = screen.getAllByLabelText(/^criterion \d+$/i)
  const newTitleInput = titleInputs[titleInputs.length - 1] as HTMLInputElement
  if (!newTitleInput.value.trim()) {
    await user.type(newTitleInput, 'Criterion 2')
  }
  const weightInputs = screen.getAllByLabelText(/weight %/i)
  await user.clear(weightInputs[0])
  await user.type(weightInputs[0], '50')
  const secondWeight = weightInputs[weightInputs.length - 1]
  await user.clear(secondWeight)
  await user.type(secondWeight, '50')
}

async function ensureImportLikertMinimums(user: ReturnType<(typeof userEvent)['setup']>) {
  await fillLikertPrompts(user)
  const nextButton = screen.getByRole('button', { name: /^next$/i })
  let attempts = 0
  while (nextButton.hasAttribute('disabled') && attempts < 4) {
    const addButtons = screen.getAllByRole('button', { name: /^add questions$/i })
    await user.click(addButtons[0])
    await fillLikertPrompts(user)
    attempts += 1
  }
}

async function advanceImportWizardToReview(user: ReturnType<(typeof userEvent)['setup']>) {
  const nextButton = screen.getByRole('button', { name: /^next$/i })
  await waitFor(() => expect(nextButton).toBeEnabled())
  await user.click(nextButton)
  await ensureImportCriteriaMinimums(user)
  await user.click(screen.getByRole('button', { name: /^next$/i }))
  await ensureImportLikertMinimums(user)
  await waitFor(() => expect(screen.getByRole('button', { name: /^next$/i })).toBeEnabled())
  await user.click(screen.getByRole('button', { name: /^next$/i }))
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

function createNameConflictAxiosError(message: string) {
  const response: AxiosResponse = {
    status: 409,
    statusText: 'Conflict',
    headers: {},
    config: {},
    data: { error: { code: 'TEMPLATE_NAME_CONFLICT', message } },
  }
  return new AxiosError('Name conflict', 'ERR_BAD_REQUEST', {}, {}, response)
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
  can_edit: true,
  can_archive: true,
  edit_lock_message: null,
  archive_lock_message: null,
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

const editableAssignedTemplateDetail: TemplateDetail = {
  id: 199,
  code: 'TPL-ASSIGNED',
  name: 'Assigned Template',
  intended_evaluator: 'shared',
  status: 'assigned',
  likert_scale: '5_point',
  version: 3,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  assigned_counts: { active: 0, scheduled: 2 },
  can_edit: true,
  can_archive: false,
  edit_lock_message: null,
  archive_lock_message: 'Archive unavailable while this template is in use.',
  criteria: [
    { id: 31, order_index: 0, title: 'Instruction Clarity', description: null, weight_pct: 50 },
    { id: 32, order_index: 1, title: 'Engagement', description: null, weight_pct: 50 },
  ],
  questions: [
    {
      id: 401,
      criterion_id: 31,
      type: 'likert',
      prompt: 'Explains objectives clearly',
      placeholder: null,
      is_required: true,
      order_index: 0,
    },
    {
      id: 402,
      criterion_id: 31,
      type: 'likert',
      prompt: 'Provides structured lessons',
      placeholder: null,
      is_required: true,
      order_index: 1,
    },
    {
      id: 403,
      criterion_id: 32,
      type: 'likert',
      prompt: 'Keeps sessions engaging',
      placeholder: null,
      is_required: true,
      order_index: 2,
    },
    {
      id: 404,
      criterion_id: 32,
      type: 'likert',
      prompt: 'Encourages participation',
      placeholder: null,
      is_required: true,
      order_index: 3,
    },
    {
      id: 405,
      criterion_id: null,
      type: 'open_ended',
      prompt: 'What helped most?',
      placeholder: 'Share an example.',
      is_required: false,
      order_index: 4,
    },
  ],
  activation_ready: true,
  activation_blockers: [],
}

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

async function navigateToQuestionsStep(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/template name/i), 'Question step check')
  await user.click(screen.getByRole('button', { name: /^next$/i }))
  await user.click(screen.getByRole('button', { name: /^next$/i }))
}

async function fillLikertPrompts(user: ReturnType<typeof userEvent.setup>) {
  const likertPrompts = screen.getAllByLabelText(/Likert question/i)
  for (const [index, field] of likertPrompts.entries()) {
    const node = field as HTMLTextAreaElement
    if (!node.value.trim()) {
      await user.type(field, `Likert prompt ${index + 1}`)
    }
  }
}

async function navigateToPreviewStep(
  user: ReturnType<typeof userEvent.setup>,
  opts?: { likertScale?: '4_point' | '5_point' | '7_point' },
) {
  await user.type(screen.getByLabelText(/template name/i), 'Preview ready template')
  if (opts?.likertScale) {
    const optionLabel = opts.likertScale.replace('_point', '-point')
    await selectOptionByLabel(user, /Likert scale/i, new RegExp(`^${optionLabel}$`, 'i'))
  }
  await user.click(screen.getByRole('button', { name: /^next$/i }))
  await user.click(screen.getByRole('button', { name: /^next$/i }))
  await fillLikertPrompts(user)
  await user.click(screen.getByRole('button', { name: /^next$/i }))
  await user.click(screen.getByRole('button', { name: /^next$/i }))
}

async function navigateExistingTemplateToReviewStep(user: ReturnType<typeof userEvent.setup>) {
  for (let step = 0; step < 4; step += 1) {
    const nextButton = screen.getByRole('button', { name: /^next$/i })
    await waitFor(() => expect(nextButton).toBeEnabled())
    await user.click(nextButton)
  }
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
    await waitFor(() => expect(nextAfterAnalysis).toBeEnabled())

    await user.click(nextAfterAnalysis)
    expect(screen.getByText(/criteria \(1\)/i)).toBeVisible()

    await ensureImportCriteriaMinimums(user)
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    await ensureImportLikertMinimums(user)

    const questionsNext = screen.getByRole('button', { name: /^next$/i })
    await waitFor(() => expect(questionsNext).toBeEnabled())
    await user.click(questionsNext)

    await user.click(screen.getByRole('button', { name: /^next$/i }))

    const submitButton = screen.getByRole('button', { name: /import template/i })
    expect(submitButton).toBeDisabled()

    await user.click(screen.getByLabelText(/reviewed these items/i))
    expect(submitButton).toBeEnabled()
  })

  it('treats analyzed imports as unsaved progress and offers draft actions', async () => {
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
        suggested_name: 'Import draft candidate',
        detected_intended_evaluator: 'student',
        detected_likert_scale: '5_point',
      },
    }
    const onImportPreview = vi.fn().mockResolvedValue(previewResponse)
    const { user } = renderWizard({
      mode: 'import',
      onImportPreview,
    })

    const fileInput = screen.getByTestId('dropzone-input')
    await user.upload(fileInput, new File(['question_text'], 'import.csv', { type: 'text/csv' }))
    await user.click(screen.getByRole('button', { name: /analyze file/i }))
    await waitFor(() => expect(onImportPreview).toHaveBeenCalled())

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /save as draft and exit/i })).toBeEnabled()
    })

    await user.click(screen.getByRole('button', { name: /request exit/i }))
    const dialog = await screen.findByRole('dialog', { name: /leave the template builder/i })
    expect(within(dialog).getByRole('button', { name: /save as draft/i })).toBeVisible()
  })

  it('does not show a structural warnings modal during import analysis', async () => {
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

    await screen.findByText(
      /Review the detected fields, adjust if needed, then continue to the next step\./i,
      {},
      { timeout: 5000 },
    )

    expect(
      screen.queryByRole('dialog', { name: /Import warnings detected/i }),
    ).not.toBeInTheDocument()

    const nextButton = screen.getByRole('button', { name: /^next$/i, hidden: true })
    await waitFor(() => expect(nextButton).toBeEnabled(), { timeout: 5000 })
  })

  it('keeps the import wizard on the upload step after analyzing a DOCX with structural warnings', async () => {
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

    expect(
      screen.queryByRole('dialog', { name: /Import warnings detected/i }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Upload Template/i })).toBeVisible()
  })

  it('keeps the import wizard on the upload step after analyzing a PDF with structural warnings', async () => {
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

    expect(
      screen.queryByRole('dialog', { name: /Import warnings detected/i }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Upload Template/i })).toBeVisible()
  })

  it('reminds admins to review General grouping when warnings mention it', async () => {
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
          'Some questions were not under a section heading, so they were grouped under "General".',
        ],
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

    expect(
      screen.queryByRole('dialog', { name: /Import warnings detected/i }),
    ).not.toBeInTheDocument()

    await advanceImportWizardToReview(user)
    const helper = await screen.findByTestId('general-warning-helper-review')
    expect(helper).toHaveTextContent(/grouped under/i)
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
    const nextButton = screen.getByRole('button', { name: /^next$/i })
    await waitFor(() => expect(nextButton).toBeEnabled())
    await user.click(nextButton)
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
    expect(screen.queryByText(/Import review/i)).not.toBeInTheDocument()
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
    const warningsHeading = await screen.findByText(/Import review/i)
    const warningsBlock = screen.getByRole('group', { name: /Import review/i })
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
    expect(helper).toHaveTextContent(/Open-ended questions/i)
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
    expect(screen.queryByText(/Import review/i)).not.toBeInTheDocument()
  })

  it('orders warnings by severity across the verification and review surfaces', async () => {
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

    expect(
      screen.queryByRole('dialog', { name: /Import warnings detected/i }),
    ).not.toBeInTheDocument()

    const warningGroup = screen.getByRole('group', { name: /Import review/i })
    const verifyDetailsToggle = within(warningGroup).getByRole('button', {
      name: /show details \(3\)/i,
    })
    await user.click(verifyDetailsToggle)
    const detailSection = within(warningGroup)
      .getByText(/Detailed notes/i)
      .closest('div') as HTMLElement
    const metadataItems = within(detailSection).getAllByRole('listitem')
    expect(metadataItems).toHaveLength(3)
    expect(metadataItems[0]).toHaveTextContent(/Imported weights add up to more than 100%/i)
    const metadataRemainder = metadataItems
      .slice(1)
      .map((item) => item.textContent ?? '')
      .join(' ')
    expect(metadataRemainder).toContain('could not confirm this file came from Proficiency')
    expect(metadataRemainder).toContain('normalized or split weights to reach 100%')
    expect(within(detailSection).queryByText(highWarning)).not.toBeInTheDocument()
    expect(within(detailSection).queryByText(mediumWarning)).not.toBeInTheDocument()
    expect(within(detailSection).queryByText(infoWarning)).not.toBeInTheDocument()

    const nextButton = screen.getByRole('button', { name: /^next$/i })
    await waitFor(() => expect(nextButton).toBeEnabled())
    await user.click(nextButton)
    await ensureImportCriteriaMinimums(user)
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    await ensureImportLikertMinimums(user)
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    await user.click(screen.getByRole('button', { name: /^next$/i }))
    const reviewGroup = screen.getByRole('group', { name: /Import review/i })
    const reviewDetailsToggle = within(reviewGroup).getByRole('button', {
      name: /show details \(3\)/i,
    })
    await user.click(reviewDetailsToggle)
    const reviewDetails = within(reviewGroup)
      .getByText(/Detailed notes/i)
      .closest('div') as HTMLElement
    const reviewItems = within(reviewDetails).getAllByRole('listitem')
    expect(reviewItems).toHaveLength(3)
    expect(reviewItems[0]).toHaveTextContent(/Imported weights add up to more than 100%/i)
    const reviewRemainder = reviewItems
      .slice(1)
      .map((item) => item.textContent ?? '')
      .join(' ')
    expect(reviewRemainder).toContain('could not confirm this file came from Proficiency')
    expect(reviewRemainder).toContain('normalized or split weights to reach 100%')
  })

  it('groups repeated heading warnings into one clear detail line', async () => {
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
          'Heading "Instruction Clarity" was inferred from formatting.',
          'Heading "Engagement" was inferred from formatting.',
          'Heading "Support" was inferred from formatting.',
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
      new File(['docx-bytes'], 'inferred-headings.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    )
    await user.click(screen.getByRole('button', { name: /analyze file/i }))
    await waitFor(() => expect(onImportPreview).toHaveBeenCalled())

    const warningGroup = await screen.findByRole('group', { name: /Import review/i })
    await user.click(
      await within(warningGroup).findByRole('button', { name: /show details \(1\)/i }),
    )

    const detailSection = within(warningGroup)
      .getByText(/Detailed notes/i)
      .closest('div') as HTMLElement
    const detailItems = within(detailSection).getAllByRole('listitem')
    expect(detailItems).toHaveLength(1)
    expect(detailItems[0]).toHaveTextContent(/3 section titles were gathered from formatting/i)
    expect(detailItems[0]).toHaveTextContent(
      /Examples: Instruction Clarity, Engagement, and 1 more/i,
    )
    expect(detailSection).not.toHaveTextContent(/Heading "Instruction Clarity" was inferred/i)
  })

  it('blocks import step one on duplicate names and resolves with suggested name', async () => {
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
        suggested_name: 'Student Faculty Evaluation',
      },
    }
    const onImportPreview = vi.fn().mockResolvedValue(previewResponse)
    const { user, onSubmit } = renderWizard({
      mode: 'import',
      onImportPreview,
    })

    const fileInput = screen.getByTestId('dropzone-input')
    await user.upload(fileInput, new File(['csv'], 'duplicate.csv', { type: 'text/csv' }))
    await user.click(screen.getByRole('button', { name: /analyze file/i }))
    await waitFor(() => expect(onImportPreview).toHaveBeenCalled())

    const resolveButton = await screen.findByRole('button', { name: /^resolve$/i })
    await waitFor(() => expect(resolveButton).toBeEnabled())
    await user.click(resolveButton)

    const dialog = await screen.findByRole('dialog', { name: /Template name already exists/i })
    await user.click(
      within(dialog).getByRole('button', { name: /Use suggested name and continue/i }),
    )

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Modify Criteria/i })).toBeInTheDocument(),
    )
    expect(onSubmit).not.toHaveBeenCalled()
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

  it('never shows column mapping controls during import', async () => {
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
    expect(screen.queryByRole('button', { name: /column mapping/i })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /remove selected file/i }))
    const xlsxInput = await screen.findByTestId('dropzone-input')
    await user.upload(
      xlsxInput,
      new File(['xlsx-bytes'], 'structure.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    )
    expect(screen.queryByRole('button', { name: /column mapping/i })).not.toBeInTheDocument()
  })

  it('sends an empty column_mapping when requesting an import preview', async () => {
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

    await user.click(screen.getByRole('button', { name: /analyze file/i }))

    await waitFor(() => expect(onImportPreview).toHaveBeenCalled())
    const payload = onImportPreview.mock.calls[0][0]
    expect(payload.column_mapping).toEqual({})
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

    const inlineAlert = await screen.findByRole('alert')
    expect(inlineAlert).toHaveTextContent(/could not read file/i)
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

  it('downloads example templates from the starting point overlay', async () => {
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

    await user.click(await screen.findByRole('button', { name: /looking for a starting point\?/i }))
    const csvOption = await screen.findByRole('button', { name: /download csv sample/i })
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
})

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
    const row = prompt.parentElement?.parentElement as HTMLElement
    expect(row).toBeTruthy()

    const scaleLabelsByExpected = {
      4: ['Strongly disagree', 'Disagree', 'Agree', 'Strongly agree'],
      5: ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'],
      7: [
        'Strongly disagree',
        'Disagree',
        'Somewhat disagree',
        'Neutral',
        'Somewhat agree',
        'Agree',
        'Strongly agree',
      ],
    } as const

    const expectedLabels = scaleLabelsByExpected[expected as 4 | 5 | 7]
    expectedLabels.forEach((label, index) => {
      expect(within(row).getByText(label)).toBeInTheDocument()
      expect(within(row).getByText(String(index + 1))).toBeInTheDocument()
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
  it('keeps save-as-draft unavailable and locks the intended evaluator for editable assigned templates', async () => {
    const { user } = renderWizard({
      mode: 'edit',
      initialTemplate: editableAssignedTemplateDetail,
    })

    expect(
      screen.queryByRole('button', { name: /save as draft and exit/i }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /intended evaluator/i })).toBeDisabled()
    expect(
      screen.getByText(/audience can't be changed after this template is assigned\./i),
    ).toBeVisible()

    await user.clear(screen.getByLabelText(/template name/i))
    await user.type(screen.getByLabelText(/template name/i), 'Assigned Template Revised')

    expect(
      screen.queryByRole('button', { name: /save as draft and exit/i }),
    ).not.toBeInTheDocument()
  })

  it('opens the linked-assignment cascade review and submits selected versioned targets', async () => {
    const onSubmit = vi.fn().mockResolvedValue({
      ...editableAssignedTemplateDetail,
      name: 'Assigned Template Revised',
      version: 4,
      updated_at: new Date().toISOString(),
    })
    const onLoadAssignmentUsage = vi.fn().mockResolvedValue({
      template_id: editableAssignedTemplateDetail.id,
      active_count: 1,
      scheduled_count: 1,
      periods: [
        {
          period_id: 501,
          period_version: 4,
          school_year_label: '2025-2026',
          semester: '1st Semester',
          modality_label: 'On-campus',
          assessment_period: 'midterm',
          state: 'scheduled',
          start_at: '2026-08-01T08:00:00+08:00',
          end_at: '2026-08-31T17:00:00+08:00',
          template_mode: 'shared',
          affected_roles: ['student', 'department_head'],
          pinned_template_version_id: 3001,
          pinned_template_version_number: 3,
          cascade_eligible: true,
          cascade_lock_message: null,
        },
        {
          period_id: 502,
          period_version: 7,
          school_year_label: '2025-2026',
          semester: '2nd Semester',
          modality_label: 'Online',
          assessment_period: 'final',
          state: 'active',
          start_at: '2026-10-01T08:00:00+08:00',
          end_at: '2026-10-31T17:00:00+08:00',
          template_mode: 'shared',
          affected_roles: ['student'],
          pinned_template_version_id: 3001,
          pinned_template_version_number: 3,
          cascade_eligible: false,
          cascade_lock_message: 'Active assignments keep using the current version.',
        },
      ],
      filter_context: {
        template_id: editableAssignedTemplateDetail.id,
      },
    })
    const { user } = renderWizard({
      mode: 'edit',
      initialTemplate: editableAssignedTemplateDetail,
      onSubmit,
      onLoadAssignmentUsage,
    })

    await user.clear(screen.getByLabelText(/template name/i))
    await user.type(screen.getByLabelText(/template name/i), 'Assigned Template Revised')
    await navigateExistingTemplateToReviewStep(user)
    await user.click(screen.getByRole('button', { name: /update template/i }))

    const dialog = await screen.findByRole('dialog', { name: /review linked assignments/i })
    expect(onLoadAssignmentUsage).toHaveBeenCalledWith(editableAssignedTemplateDetail.id)
    expect(within(dialog).getByText(/1 assignment can use the new version/i)).toBeVisible()

    await user.click(within(dialog).getByLabelText(/select assignment 501/i))
    await user.click(
      within(dialog).getByRole('button', { name: /save with selected assignments/i }),
    )

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit.mock.calls[0][0].assignment_cascade).toEqual({
      mode: 'cascade_selected',
      period_targets: [{ period_id: 501, version: 4 }],
    })
  })

  it('submits keep-existing cascade intent when no linked assignments are selected', async () => {
    const onSubmit = vi.fn().mockResolvedValue({
      ...editableAssignedTemplateDetail,
      name: 'Assigned Template Updated',
      version: 4,
      updated_at: new Date().toISOString(),
    })
    const onLoadAssignmentUsage = vi.fn().mockResolvedValue({
      template_id: editableAssignedTemplateDetail.id,
      active_count: 0,
      scheduled_count: 1,
      periods: [
        {
          period_id: 601,
          period_version: 9,
          school_year_label: '2026-2027',
          semester: '1st Semester',
          modality_label: 'Hybrid',
          assessment_period: 'final',
          state: 'scheduled',
          start_at: '2026-11-01T08:00:00+08:00',
          end_at: '2026-11-30T17:00:00+08:00',
          template_mode: 'shared',
          affected_roles: ['student', 'department_head'],
          pinned_template_version_id: 3001,
          pinned_template_version_number: 3,
          cascade_eligible: true,
          cascade_lock_message: null,
        },
      ],
      filter_context: {
        template_id: editableAssignedTemplateDetail.id,
      },
    })
    const { user } = renderWizard({
      mode: 'edit',
      initialTemplate: editableAssignedTemplateDetail,
      onSubmit,
      onLoadAssignmentUsage,
    })

    await user.clear(screen.getByLabelText(/template name/i))
    await user.type(screen.getByLabelText(/template name/i), 'Assigned Template Updated')
    await navigateExistingTemplateToReviewStep(user)
    await user.click(screen.getByRole('button', { name: /update template/i }))

    const dialog = await screen.findByRole('dialog', { name: /review linked assignments/i })
    await user.click(
      within(dialog).getByRole('button', { name: /save and keep current versions/i }),
    )

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit.mock.calls[0][0].assignment_cascade).toEqual({
      mode: 'keep_existing',
    })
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
beforeAll(() => {
  if (!window.URL.createObjectURL) {
    window.URL.createObjectURL = vi.fn(() => 'blob:example') as typeof window.URL.createObjectURL
  }
  if (!window.URL.revokeObjectURL) {
    window.URL.revokeObjectURL = vi.fn() as typeof window.URL.revokeObjectURL
  }
})
