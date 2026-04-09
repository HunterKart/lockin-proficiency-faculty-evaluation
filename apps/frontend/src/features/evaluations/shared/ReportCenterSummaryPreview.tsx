import { type JSX, type ReactNode } from 'react'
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
import { formatResultsAssessmentPeriodLabel } from '@/features/evaluations/shared/evaluation-results-utils'

function getWarningDescription(runStatus: string | null | undefined): string {
  const statusLabel = formatAnalysisRunStatus(runStatus as never)
  return `The selected period's analysis run is ${statusLabel.toLowerCase()}. Treat this report preview as advisory until the run is fully reviewed.`
}

function getPreviewTermLine(period: ReportSummaryPreviewPeriod): string {
  const metadata = period.template_detail.period
  return [
    metadata.school_year_label,
    metadata.semester,
    formatResultsAssessmentPeriodLabel(metadata.assessment_period),
  ]
    .filter((segment): segment is string => typeof segment === 'string' && segment.trim().length > 0)
    .join(' - ')
}

export default function ReportCenterSummaryPreview({
  universityName,
  identity,
  periods,
  activePeriodIndex,
  onActivePeriodChange,
  controls,
}: {
  universityName: string
  identity: ReportSummaryPreviewIdentity
  periods: ReportSummaryPreviewPeriod[]
  activePeriodIndex: number
  onActivePeriodChange: (nextIndex: number) => void
  controls?: ReactNode
}): JSX.Element {
  const normalizedPeriodIndex =
    periods.length === 0 ? 0 : Math.min(Math.max(activePeriodIndex, 0), periods.length - 1)
  const activePeriod = periods[normalizedPeriodIndex] ?? null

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
  const controlsFooter =
    periods.length > 1 ? (
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
        <p>{activePeriod.title}</p>
        <div className="flex items-center gap-2">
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
            Template {normalizedPeriodIndex + 1} of {periods.length}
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
      </div>
    ) : null

  return (
    <div className="space-y-6 rounded-[1.5rem] border border-primary/20 bg-background p-5 shadow-sm sm:p-6">
      <ResultsReportHeader
        universityName={universityName}
        termLine={getPreviewTermLine(activePeriod)}
        showBackButton={false}
        identityLabel={identity.label}
        identityValue={identity.value}
        identitySubtext={identity.subtext ?? undefined}
        action={<ResultsRespondentsMeta count={detail.summary.respondents_count} />}
      />

      {controls ? (
        <ResultsReportControls contentClassName="w-full" footer={controlsFooter}>
          {controls}
        </ResultsReportControls>
      ) : null}

      {detail.incomplete_result_warning.has_warning ? (
        <ResultsWarningBanner
          description={getWarningDescription(detail.incomplete_result_warning.run_status)}
        />
      ) : null}

      <ResultsLegendCard
        expanded
        collapsible={false}
      />

      <ResultsTemplateSections
        sections={detail.collections.sections}
        templateMode={detail.summary.template_mode}
        pageIndex={0}
        onPageChange={() => {}}
        overallQualitativeScore={detail.summary.qualitative_score}
        paginateSeparateSections={false}
        showSectionBadges={false}
        showTemplateName={false}
        showDetailedCommentsAction={false}
        showOpenEndedTemplateLabels={false}
      />

      <ResultsTemplateSummaryFooter summary={detail.summary} />
    </div>
  )
}
