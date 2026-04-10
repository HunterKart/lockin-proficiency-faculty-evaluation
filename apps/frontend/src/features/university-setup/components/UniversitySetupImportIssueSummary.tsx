import { useMemo, useState, type JSX } from 'react'
import { AlertCircle, ChevronDown } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'

export type UniversitySetupImportIssueRow = {
  rowNumber: number
  status: 'warning' | 'error'
  messages: string[]
}

type UniversitySetupImportIssueSummaryProps = {
  rows: UniversitySetupImportIssueRow[]
  limit?: number
}

export function UniversitySetupImportIssueSummary({
  rows,
  limit = 25,
}: UniversitySetupImportIssueSummaryProps): JSX.Element | null {
  const [open, setOpen] = useState(false)
  const sortedRows = useMemo(
    () => [...rows].sort((left, right) => left.rowNumber - right.rowNumber),
    [rows],
  )
  const visibleRows = sortedRows.slice(0, limit)
  const hiddenCount = Math.max(sortedRows.length - visibleRows.length, 0)

  if (sortedRows.length === 0) {
    return null
  }

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="rounded-xl border border-destructive/30 bg-destructive/5"
    >
      <div className="flex items-start justify-between gap-4 px-4 py-3.5">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 text-destructive">
            <AlertCircle className="size-4" />
          </div>
          <div className="space-y-1">
            <p className="font-medium text-foreground">Rows with errors</p>
            <p className="text-sm text-muted-foreground">
              Review the first {visibleRows.length} errored row
              {visibleRows.length === 1 ? '' : 's'} here before checking the full table.
            </p>
          </div>
        </div>
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 shrink-0 px-3 text-muted-foreground hover:text-foreground"
            aria-label={open ? 'Hide errored rows summary' : 'Show errored rows summary'}
          >
            {open ? 'Hide rows' : `Show ${sortedRows.length} rows`}
            <ChevronDown
              className={cn(
                'ml-2 size-4 transition-transform duration-150 ease-out',
                open ? 'rotate-180' : undefined,
              )}
            />
          </Button>
        </CollapsibleTrigger>
      </div>

      <CollapsibleContent>
        <div className="border-t border-destructive/20 px-4 py-3">
          <div className="space-y-2">
            {visibleRows.map((row) => (
              <div
                key={`${row.rowNumber}-${row.messages.join('|')}`}
                className="rounded-md border border-destructive/15 bg-background px-3 py-2.5"
              >
                <p className="font-medium text-foreground">Row {row.rowNumber}</p>
                <p className="mt-1 text-sm text-muted-foreground">{row.messages.join(' ')}</p>
              </div>
            ))}
          </div>
          {hiddenCount > 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">
              {hiddenCount} more errored row{hiddenCount === 1 ? '' : 's'} remain in the full review
              table.
            </p>
          ) : null}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
