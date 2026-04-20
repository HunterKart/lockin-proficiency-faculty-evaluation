import { useMemo, useState, type JSX } from 'react'
import { AlertCircle, ChevronDown, TriangleAlert } from 'lucide-react'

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
  totalRows?: number
  limit?: number
}

export const UNIVERSITY_SETUP_IMPORT_ISSUE_SUMMARY_LIMIT = 25

export function UniversitySetupImportIssueSummary({
  rows,
  totalRows,
  limit = UNIVERSITY_SETUP_IMPORT_ISSUE_SUMMARY_LIMIT,
}: UniversitySetupImportIssueSummaryProps): JSX.Element | null {
  const [open, setOpen] = useState(false)
  const sortedRows = useMemo(
    () =>
      [...rows].sort((left, right) => {
        if (left.status !== right.status) {
          return left.status === 'error' ? -1 : 1
        }
        return left.rowNumber - right.rowNumber
      }),
    [rows],
  )
  const visibleRows = sortedRows.slice(0, limit)
  const totalIssueRows = Math.max(totalRows ?? sortedRows.length, sortedRows.length)
  const hiddenCount = Math.max(totalIssueRows - visibleRows.length, 0)
  const errorCount = sortedRows.filter((row) => row.status === 'error').length
  const warningCount = sortedRows.filter((row) => row.status === 'warning').length

  if (sortedRows.length === 0) {
    return null
  }

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="rounded-xl border border-border bg-card"
    >
      <div className="flex items-start justify-between gap-4 px-4 py-3.5">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 text-foreground">
            {errorCount > 0 ? (
              <AlertCircle className="size-4 text-destructive" />
            ) : (
              <TriangleAlert className="size-4 text-amber-700 dark:text-amber-300" />
            )}
          </div>
          <div className="space-y-1">
            <p className="font-medium text-foreground">Issue summary</p>
            <p className="text-sm text-muted-foreground">
              {errorCount > 0
                ? `${errorCount} error row${errorCount === 1 ? '' : 's'}`
                : 'No errors'}
              {' · '}
              {warningCount} warning row{warningCount === 1 ? '' : 's'}. Review affected rows here
              before checking full table.
            </p>
          </div>
        </div>
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 shrink-0 px-3 text-muted-foreground hover:text-foreground"
            aria-label={open ? 'Hide import issue summary' : 'Show import issue summary'}
          >
            {open ? 'Hide rows' : `Show ${totalIssueRows} rows`}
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
        <div className="border-t border-border px-4 py-3">
          <div className="space-y-2">
            {visibleRows.map((row) => (
              <div
                key={`${row.status}-${row.rowNumber}-${row.messages.join('|')}`}
                className={cn(
                  'rounded-md border bg-background px-3 py-2.5',
                  row.status === 'error' ? 'border-destructive/15' : 'border-amber-500/20',
                )}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      'inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold',
                      row.status === 'error'
                        ? 'bg-destructive/10 text-destructive'
                        : 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
                    )}
                  >
                    {row.status === 'error' ? 'Error' : 'Warning'}
                  </span>
                  <p className="font-medium text-foreground">Row {row.rowNumber}</p>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {summarizeMessages(row.messages)}
                </p>
              </div>
            ))}
          </div>
          {hiddenCount > 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">
              {hiddenCount} more issue row{hiddenCount === 1 ? '' : 's'} remain in full review
              table.
            </p>
          ) : null}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

function summarizeMessages(messages: string[]): string {
  const [firstMessage, ...rest] = messages
  const summary = (firstMessage ?? '').trim()
  if (summary.length === 0) {
    return 'Review this row in full table for more detail.'
  }
  if (rest.length === 0) {
    return summary
  }
  return `${summary} +${rest.length} more`
}
