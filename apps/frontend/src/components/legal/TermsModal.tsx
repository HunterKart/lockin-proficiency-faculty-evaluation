import type { JSX } from 'react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { termsSections } from '@/content/terms'

type TermsModalProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function TermsModal({ open, onOpenChange }: TermsModalProps): JSX.Element {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[80vh] overflow-y-auto border border-border bg-background/95 p-0 sm:max-w-3xl">
        <div className="flex h-full flex-col gap-6 px-5 py-6 sm:px-8">
          <DialogHeader className="space-y-3 text-left">
            <p className="text-sm font-semibold uppercase tracking-[0.08em] text-primary">
              Proficiency visitor terms
            </p>
            <DialogTitle className="text-2xl sm:text-3xl">Terms &amp; Conditions</DialogTitle>
            <DialogDescription className="text-sm sm:text-base">
              These guidelines explain how prospective institutions may explore the Proficiency
              public experience and share contact details for demos or onboarding conversations.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-6 pb-2 pr-1">
            {termsSections.map((section) => (
              <article key={section.id} className="space-y-3">
                <h3 className="text-base font-semibold text-foreground sm:text-lg">
                  {section.title}
                </h3>
                {section.paragraphs.map((paragraph, index) => (
                  <p key={index} className="text-sm leading-relaxed text-muted-foreground">
                    {paragraph}
                  </p>
                ))}
              </article>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
