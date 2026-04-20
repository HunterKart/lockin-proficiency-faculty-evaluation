import { useState, type JSX, type ReactNode } from 'react'
import { ChevronDown, FileSpreadsheet } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'

type GuidanceEntry = {
  label?: string
  content: ReactNode
}

type UniversitySetupImportGuidanceCardProps = {
  summary: ReactNode
  columnEntries: GuidanceEntry[]
  beforeUploadEntries: GuidanceEntry[]
}

function GuidanceList({ entries }: { entries: GuidanceEntry[] }): JSX.Element {
  return (
    <div className="space-y-2 text-sm text-muted-foreground">
      {entries.map((entry, index) => (
        <p key={`${entry.label ?? 'entry'}-${index}`}>
          {entry.label ? <span className="font-medium text-foreground">{entry.label}</span> : null}
          {entry.label ? ': ' : null}
          {entry.content}
        </p>
      ))}
    </div>
  )
}

export function UniversitySetupImportGuidanceCard({
  summary,
  columnEntries,
  beforeUploadEntries,
}: UniversitySetupImportGuidanceCardProps): JSX.Element {
  const [open, setOpen] = useState(false)

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="rounded-xl border border-border bg-card"
    >
      <div className="flex items-start justify-between gap-4 px-5 py-4">
        <div className="flex items-start gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <FileSpreadsheet className="size-5" />
          </div>
          <div className="space-y-1.5">
            <p className="font-medium text-foreground">CSV import format</p>
            <div className="text-sm text-muted-foreground">{summary}</div>
          </div>
        </div>
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 shrink-0 px-3 text-muted-foreground hover:text-foreground"
            aria-label={open ? 'Hide CSV import guidance' : 'Show CSV import guidance'}
          >
            {open ? 'Hide details' : 'Show details'}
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
        <div className="border-t border-border px-5 py-4">
          <div className="grid gap-4 rounded-lg border border-border bg-background p-4 md:grid-cols-2">
            <div className="space-y-3">
              <p className="font-medium text-foreground">What each column means</p>
              <GuidanceList entries={columnEntries} />
            </div>
            <div className="space-y-3">
              <p className="font-medium text-foreground">Before you upload</p>
              <GuidanceList entries={beforeUploadEntries} />
            </div>
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
