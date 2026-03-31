import { AxiosError, type AxiosResponse } from 'axios'
import { describe, expect, it } from 'vitest'

import {
  advanceImportWizardToReview,
  ensureImportCriteriaMinimums,
  ensureImportLikertMinimums,
  fireEvent,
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
