import type { FormEvent } from 'react'
import { useState } from 'react'

import type { TemplateDetail } from '@/api/evaluations/templates'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

type TemplatePreviewAndArchiveProps = {
  previewTemplate: TemplateDetail | null
  archiveTemplate: TemplateDetail | null
  previewOpen: boolean
  archiveOpen: boolean
  isArchiving?: boolean
  onClosePreview: () => void
  onCloseArchive: () => void
  onConfirmArchive: (templateId: number, confirmationPhrase: string) => Promise<void>
}

export function TemplatePreviewAndArchive({
  previewTemplate,
  archiveTemplate,
  previewOpen,
  archiveOpen,
  isArchiving = false,
  onClosePreview,
  onCloseArchive,
  onConfirmArchive,
}: TemplatePreviewAndArchiveProps) {
  const [confirmationPhrase, setConfirmationPhrase] = useState('')
  const canArchive = confirmationPhrase.trim().toUpperCase() === 'ARCHIVE TEMPLATE'

  async function handleArchive(event: FormEvent) {
    event.preventDefault()
    if (!archiveTemplate) return
    await onConfirmArchive(archiveTemplate.id, confirmationPhrase.trim())
    setConfirmationPhrase('')
  }

  return (
    <>
      <Dialog open={previewOpen} onOpenChange={(open) => !open && onClosePreview()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{previewTemplate?.name ?? 'Loading template…'}</DialogTitle>
          </DialogHeader>
          {previewTemplate ? (
            <div className="space-y-4 text-sm">
              <div className="rounded-lg border p-4">
                <dl className="grid gap-2 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs uppercase text-muted-foreground">Intended evaluator</dt>
                    <dd className="capitalize">
                      {previewTemplate.intended_evaluator.replace('_', ' ')}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase text-muted-foreground">Likert scale</dt>
                    <dd>{previewTemplate.likert_scale.replace('_', '-')}</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase text-muted-foreground">Status</dt>
                    <dd className="capitalize">{previewTemplate.status}</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase text-muted-foreground">Version</dt>
                    <dd>v{previewTemplate.version}</dd>
                  </div>
                </dl>
              </div>
              <div className="rounded-lg border p-4">
                <h4 className="text-base font-semibold">Criteria</h4>
                <ul className="mt-2 space-y-2">
                  {previewTemplate.criteria.map((criterion) => (
                    <li key={criterion.id} className="flex items-center justify-between text-sm">
                      <span>{criterion.title}</span>
                      <span className="text-muted-foreground">{criterion.weight_pct}%</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border p-4">
                <h4 className="text-base font-semibold">Questions</h4>
                <ul className="mt-2 space-y-3">
                  {previewTemplate.questions.map((question) => (
                    <li key={question.id}>
                      <p className="font-medium text-sm">
                        {question.type === 'likert' ? 'Rating' : 'Open-ended'} question
                      </p>
                      <p className="text-sm text-muted-foreground">{question.prompt}</p>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Loading template details…</p>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={archiveOpen}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmationPhrase('')
            onCloseArchive()
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archive template</DialogTitle>
          </DialogHeader>
          {archiveTemplate ? (
            <form onSubmit={handleArchive} className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Archiving <span className="font-medium">{archiveTemplate.name}</span> removes it
                from the Active tab and starts the 30-day soft-delete window.
              </p>
              <div>
                <Label htmlFor="archive-confirm">Type ARCHIVE TEMPLATE to confirm</Label>
                <Input
                  id="archive-confirm"
                  className="mt-2"
                  value={confirmationPhrase}
                  onChange={(event) => setConfirmationPhrase(event.target.value)}
                  placeholder="ARCHIVE TEMPLATE"
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={onCloseArchive}>
                  Cancel
                </Button>
                <Button type="submit" disabled={!canArchive || isArchiving}>
                  {isArchiving ? 'Archiving…' : 'Archive template'}
                </Button>
              </DialogFooter>
            </form>
          ) : (
            <p className="text-sm text-muted-foreground">Loading template details…</p>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
