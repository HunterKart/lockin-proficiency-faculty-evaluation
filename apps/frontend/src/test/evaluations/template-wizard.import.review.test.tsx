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

describe('TemplateWizard import review surfaces', { timeout: 90000 }, () => {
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
})
