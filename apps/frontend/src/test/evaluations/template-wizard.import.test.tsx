import { describe, expect, it } from 'vitest'

import {
  advanceImportWizardToReview,
  ensureImportCriteriaMinimums,
  ensureImportLikertMinimums,
  renderWizard,
  screen,
  vi,
  waitFor,
  within,
} from './template-wizard.helpers'

describe('TemplateWizard import mode', { timeout: 90000 }, () => {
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
    expect(
      screen.getByRole('heading', { name: /Import Template\s+—\s+Upload File/i }),
    ).toBeVisible()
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
    expect(
      screen.getByRole('heading', { name: /Import Template\s+—\s+Upload File/i }),
    ).toBeVisible()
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
      expect(
        screen.getByRole('heading', { name: /Import Template\s+—\s+Criteria/i }),
      ).toBeInTheDocument(),
    )
    expect(onSubmit).not.toHaveBeenCalled()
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
})
