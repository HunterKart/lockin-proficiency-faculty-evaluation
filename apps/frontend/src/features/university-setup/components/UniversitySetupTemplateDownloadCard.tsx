import type { JSX, ReactNode } from 'react'
import { Download } from 'lucide-react'

import { Button } from '@/components/ui/button'

type UniversitySetupTemplateDownloadCardProps = {
  description: ReactNode
  onClick: () => void
  disabled?: boolean
  ariaLabel?: string
}

export function UniversitySetupTemplateDownloadCard({
  description,
  onClick,
  disabled = false,
  ariaLabel = 'Download import template',
}: UniversitySetupTemplateDownloadCardProps): JSX.Element {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-semibold text-foreground">Need a template?</p>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-11 shrink-0 rounded-full"
          onClick={onClick}
          disabled={disabled}
          aria-label={ariaLabel}
          title={ariaLabel}
        >
          <Download className="size-5" aria-hidden="true" />
        </Button>
      </div>
    </div>
  )
}
