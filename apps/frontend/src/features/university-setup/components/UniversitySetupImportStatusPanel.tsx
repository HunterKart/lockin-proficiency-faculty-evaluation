import type { JSX } from 'react'
import { AlertCircle, Clock3, Loader2 } from 'lucide-react'

import type { UniversitySetupImportStatus } from '@/api/university-admin/university-setup-imports'

type UniversitySetupImportStatusPanelProps = {
  status?: UniversitySetupImportStatus | null
  isLoading?: boolean
  isError?: boolean
  errorMessage?: string | null
}

export function UniversitySetupImportStatusPanel({
  status,
  isLoading = false,
  isError = false,
  errorMessage,
}: UniversitySetupImportStatusPanelProps): JSX.Element | null {
  if (isLoading || status == null) {
    return (
      <div
        role="status"
        className="flex min-h-64 items-center justify-center rounded-xl border border-border bg-card px-6 py-10"
      >
        <div className="flex max-w-sm flex-col items-center gap-3 text-center">
          <Loader2 className="size-5 animate-spin text-primary" />
          <div className="space-y-1">
            <p className="font-medium text-foreground">Preparing import review</p>
            <p className="text-sm text-muted-foreground">
              Import session is loading. This dialog updates automatically when review data is
              ready.
            </p>
          </div>
        </div>
      </div>
    )
  }

  if (isError) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-destructive/30 bg-destructive/10 px-5 py-4"
      >
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 size-5 shrink-0 text-destructive" />
          <div className="space-y-1">
            <p className="font-medium text-foreground">Unable to load import status</p>
            <p className="text-sm text-destructive">
              {errorMessage ?? 'Import status could not be refreshed right now.'}
            </p>
          </div>
        </div>
      </div>
    )
  }

  if (status === 'analysis_queued' || status === 'analyzing') {
    return (
      <div
        role="status"
        className="flex min-h-64 items-center justify-center rounded-xl border border-border bg-card px-6 py-10"
      >
        <div className="flex max-w-sm flex-col items-center gap-3 text-center">
          <Loader2 className="size-5 animate-spin text-primary" />
          <div className="space-y-1">
            <p className="font-medium text-foreground">Analyzing import file</p>
            <p className="text-sm text-muted-foreground">
              Uploaded file is being validated in background. Review table appears once parsed rows
              are ready.
            </p>
          </div>
        </div>
      </div>
    )
  }

  if (status === 'apply_queued' || status === 'applying') {
    return (
      <div
        role="status"
        className="flex min-h-56 items-center justify-center rounded-xl border border-border bg-card px-6 py-10"
      >
        <div className="flex max-w-sm flex-col items-center gap-3 text-center">
          <Loader2 className="size-5 animate-spin text-primary" />
          <div className="space-y-1">
            <p className="font-medium text-foreground">Import in progress</p>
            <p className="text-sm text-muted-foreground">
              Import is still running. Keep dialog open to watch status or check University Setup
              Overview.
            </p>
          </div>
        </div>
      </div>
    )
  }

  if (status === 'analysis_failed' || status === 'apply_failed') {
    return (
      <div
        role="alert"
        className="rounded-xl border border-destructive/30 bg-destructive/10 px-5 py-4"
      >
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 size-5 shrink-0 text-destructive" />
          <div className="space-y-1">
            <p className="font-medium text-foreground">
              {status === 'analysis_failed' ? 'Import analysis failed' : 'Import failed'}
            </p>
            <p className="text-sm text-destructive">
              {errorMessage ??
                'Import could not continue. Go back, adjust file or settings, then try again.'}
            </p>
          </div>
        </div>
      </div>
    )
  }

  if (status === 'expired') {
    return (
      <div role="alert" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-5 py-4">
        <div className="flex items-start gap-3">
          <Clock3 className="mt-0.5 size-5 shrink-0 text-amber-700 dark:text-amber-300" />
          <div className="space-y-1">
            <p className="font-medium text-foreground">Import session expired</p>
            <p className="text-sm text-amber-800 dark:text-amber-200">
              Review session expired before import finished. Upload file again to continue.
            </p>
          </div>
        </div>
      </div>
    )
  }

  return null
}
