import { useEffect, useState, type JSX, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

import type {
  ReportSummaryPreviewIdentity,
  ReportSummaryPreviewPeriod,
} from '@/api/evaluations/reports'
import { Button } from '@/components/ui/button'
import { AnalysisSurfaceState } from '@/features/evaluations/shared/AnalysisSurfaceState'
import {
  formatAnalysisEmptyStateReason,
  formatAnalysisRunStatus,
} from '@/features/evaluations/shared/analysis-contract'
import {
  ResultsLegendCard,
  ResultsReportControls,
  ResultsReportHeader,
  ResultsRespondentsMeta,
  ResultsTemplateSections,
  ResultsTemplateSummaryFooter,
  ResultsWarningBanner,
} from '@/features/evaluations/shared/evaluation-results-components'

function getWarningDescription(runStatus: string | null | undefined): string {
  const statusLabel = formatAnalysisRunStatus(runStatus as never)
  return `The selected period's analysis run is ${statusLabel.toLowerCase()}. Treat this report preview as advisory until the run is fully reviewed.`
}

export default function ReportCenterSummaryPreview({
  universityName,
  identity,
  periods,
  activePeriodIndex,
  onActivePeriodChange,
  controls,
  onBack,
  backButtonLabel,
}: {
  universityName: string
  identity: ReportSummaryPreviewIdentity
  periods: ReportSummaryPreviewPeriod[]
  activePeriodIndex: number
  onActivePeriodChange: (nextIndex: number) => void
  controls?: ReactNode
  onBack: () => void
  backButtonLabel: string
}): JSX.Element {
  const [legendExpanded, setLegendExpanded] = useState(true)
  const [sectionPage, setSectionPage] = useState(0)

  const normalizedPeriodIndex =
    periods.length === 0 ? 0 : Math.min(Math.max(activePeriodIndex, 0), periods.length - 1)
  const activePeriod = periods[normalizedPeriodIndex] ?? null

  useEffect(() => {
    setSectionPage(0)
  }, [normalizedPeriodIndex])

  if (!activePeriod) {
    return (
      <AnalysisSurfaceState
        title="No report preview available"
        description="No summary report periods matched the selected configuration."
      />
    )
  }

  if (activePeriod.template_detail.empty_state.is_empty) {
    return (
      <AnalysisSurfaceState
        title="No report preview available"
        description={formatAnalysisEmptyStateReason(
          activePeriod.template_detail.empty_state.reason,
        )}
      />
    )
  }

  const detail = activePeriod.template_detail

  return (
    <div className="space-y-6 rounded-[1.5rem] border border-primary/20 bg-background p-5 shadow-sm sm:p-6">
      <ResultsReportHeader
        universityName={universityName}
        termLine={activePeriod.title}
        backButtonLabel={backButtonLabel}
        onBack={onBack}
        identityLabel={identity.label}
        identityValue={identity.value}
        identitySubtext={identity.subtext ?? undefined}
        action={<ResultsRespondentsMeta count={detail.summary.respondents_count} />}
      />

      {controls ? <ResultsReportControls>{controls}</ResultsReportControls> : null}

      {periods.length > 1 ? (
        <div className="flex flex-wrap items-center justify-end gap-3 rounded-[1.25rem] border border-border bg-card px-4 py-3 text-sm text-muted-foreground shadow-sm">
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Show previous report period"
            disabled={normalizedPeriodIndex === 0}
            onClick={() => onActivePeriodChange(normalizedPeriodIndex - 1)}
            className="size-9 rounded-full"
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span>
            Period {normalizedPeriodIndex + 1} of {periods.length}
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Show next report period"
            disabled={normalizedPeriodIndex >= periods.length - 1}
            onClick={() => onActivePeriodChange(normalizedPeriodIndex + 1)}
            className="size-9 rounded-full"
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
      ) : null}

      {detail.incomplete_result_warning.has_warning ? (
        <ResultsWarningBanner
          description={getWarningDescription(detail.incomplete_result_warning.run_status)}
        />
      ) : null}

      <ResultsLegendCard
        expanded={legendExpanded}
        onToggle={() => setLegendExpanded((current) => !current)}
      />

      <ResultsTemplateSections
        sections={detail.collections.sections}
        templateMode={detail.summary.template_mode}
        pageIndex={sectionPage}
        onPageChange={setSectionPage}
        overallQualitativeScore={detail.summary.qualitative_score}
      />

      <ResultsTemplateSummaryFooter summary={detail.summary} />
    </div>
  )
}
