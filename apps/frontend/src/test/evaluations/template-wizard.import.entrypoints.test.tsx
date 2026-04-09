import { AxiosError, type AxiosResponse } from 'axios'
import { describe, expect, it } from 'vitest'

import { fireEvent, renderWizard, screen, vi, waitFor, within } from './template-wizard.helpers'

describe('TemplateWizard import entrypoints and file controls', { timeout: 90000 }, () => {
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
