import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { TemplateDetail } from '@/api/evaluations/templates'
import { TemplatePreviewAndArchive } from '@/features/evaluations/admin/TemplatePreviewAndArchive'

const baseTemplate: TemplateDetail = {
  id: 1,
  code: 'TPL-2CE7AH',
  name: 'Form with 1-criteria only',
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
    {
      id: 11,
      order_index: 0,
      title: 'Criterion A',
      description: null,
      weight_pct: 100,
    },
  ],
  questions: [
    {
      id: 100,
      criterion_id: 11,
      type: 'likert',
      prompt: 'Question prompt',
      placeholder: null,
      is_required: true,
      order_index: 0,
    },
  ],
  activation_ready: true,
  activation_blockers: [],
}

describe('TemplatePreviewAndArchive', () => {
  it('renders a wide preview dialog with grouped sections matching the wizard layout', async () => {
    const user = userEvent.setup()

    render(
      <TemplatePreviewAndArchive
        previewTemplate={baseTemplate}
        archiveTemplate={null}
        unarchiveTemplate={null}
        previewOpen
        archiveOpen={false}
        unarchiveOpen={false}
        isArchiving={false}
        isUnarchiving={false}
        onClosePreview={() => undefined}
        onCloseArchive={() => undefined}
        onCloseUnarchive={() => undefined}
        onConfirmArchive={vi.fn()}
        onConfirmUnarchive={vi.fn()}
      />,
    )

    const dialog = screen.getByRole('dialog', { name: baseTemplate.name })
    expect(dialog.className).toContain('sm:max-w-6xl')
    expect(dialog.className).toContain('max-h-[90vh]')
    expect(screen.getByText(/intended evaluator/i)).toBeVisible()
    expect(screen.getByText(/\(100%\)/i)).toBeVisible()
    expect(screen.getByText(/open-ended questions/i)).toBeVisible()

    await user.hover(screen.getByLabelText(/1 - Strongly disagree for Question prompt/i))
    expect(await screen.findByRole('tooltip')).toHaveTextContent('1 - Strongly disagree')
  })

  it('requires typing the dynamic code-name confirmation phrase before archiving', async () => {
    const onConfirmArchive = vi.fn().mockResolvedValue(undefined)
    const user = userEvent.setup()
    const confirmationPhrase = `${baseTemplate.code}-Archive-Confirm`

    render(
      <TemplatePreviewAndArchive
        previewTemplate={null}
        archiveTemplate={baseTemplate}
        unarchiveTemplate={null}
        previewOpen={false}
        archiveOpen
        unarchiveOpen={false}
        isArchiving={false}
        isUnarchiving={false}
        onClosePreview={() => undefined}
        onCloseArchive={() => undefined}
        onCloseUnarchive={() => undefined}
        onConfirmArchive={onConfirmArchive}
        onConfirmUnarchive={vi.fn()}
      />,
    )

    const input = screen.getByLabelText(new RegExp(confirmationPhrase))
    const submitButton = screen.getByRole('button', { name: /archive template/i })

    expect(submitButton).toBeDisabled()

    await user.type(input, confirmationPhrase)
    expect(submitButton).toBeEnabled()

    await user.click(submitButton)

    expect(onConfirmArchive).toHaveBeenCalledWith(baseTemplate.id, confirmationPhrase)
  })

  it('confirms before unarchiving a template', async () => {
    const onConfirmUnarchive = vi.fn().mockResolvedValue(undefined)
    const user = userEvent.setup()

    render(
      <TemplatePreviewAndArchive
        previewTemplate={null}
        archiveTemplate={null}
        unarchiveTemplate={{ ...baseTemplate, status: 'archived' }}
        previewOpen={false}
        archiveOpen={false}
        unarchiveOpen
        isArchiving={false}
        isUnarchiving={false}
        onClosePreview={() => undefined}
        onCloseArchive={() => undefined}
        onCloseUnarchive={() => undefined}
        onConfirmArchive={vi.fn()}
        onConfirmUnarchive={onConfirmUnarchive}
      />,
    )

    const dialog = screen.getByRole('dialog', { name: /unarchive template/i })
    expect(dialog).toBeVisible()

    await user.click(screen.getByRole('button', { name: /unarchive template/i }))

    expect(onConfirmUnarchive).toHaveBeenCalledWith(baseTemplate.id)
  })
})
