import type { JSX } from 'react'
import {
  Archive,
  Download,
  LoaderCircle,
  Sparkles,
  Trash2,
  TrendingUp,
  UserRound,
  Users,
} from 'lucide-react'

import type { AISuggestionSavedRunDetail } from '@/api/evaluations/ai-suggestions'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import {
  formatAnalysisCount,
  formatAnalysisAssessmentPeriodLabel,
  formatAnalysisPeriodLine,
  formatAnalysisTimestamp,
} from '@/features/evaluations/shared/analysis-contract'

const CONFIDENCE_TONE = [
  { min: 90, adjective: 'dependable' },
  { min: 70, adjective: 'generally reliable' },
  { min: 50, adjective: 'moderately reliable' },
  { min: 0, adjective: 'limited in reliability' },
] as const

function confidenceAdjective(value: number): string {
  return CONFIDENCE_TONE.find((item) => value >= item.min)?.adjective ?? 'limited in reliability'
}

function humanizeEvaluatorSource(value: string): string {
  if (value === 'department_head') return 'Department Head'
  if (value === 'student') return 'Students'
  return 'Combined'
}

function buildAcademicTermLabel(detail: AISuggestionSavedRunDetail): string {
  const subjectLabel = detail.selected_subject
    ? detail.selected_subject.subject_code || detail.selected_subject.subject_name
    : 'Overall'

  return [
    detail.period.school_year_label,
    detail.period.semester,
    formatAnalysisAssessmentPeriodLabel(detail.period.assessment_period),
    subjectLabel,
  ]
    .filter(
      (segment): segment is string => typeof segment === 'string' && segment.trim().length > 0,
    )
    .map((segment) => segment.trim())
    .join(' · ')
}

function ResultListCard({
  title,
  items,
}: {
  title: string
  items: Array<{ title: string; description: string }>
}): JSX.Element {
  return (
    <article className="rounded-2xl border border-border bg-card p-6 shadow-sm">
      <div className="flex items-center gap-3 text-primary">
        <TrendingUp className="size-5" />
        <h3 className="text-lg font-semibold text-foreground">{title}</h3>
      </div>
      <ul className="mt-5 space-y-5">
        {items.map((item) => (
          <li key={item.title} className="space-y-1.5">
            <p className="text-sm font-semibold text-foreground">{item.title}</p>
            <p className="text-sm leading-6 text-muted-foreground">{item.description}</p>
          </li>
        ))}
      </ul>
    </article>
  )
}

export function AISuggestionsSavedRunDetailPanel({
  detail,
  onGenerateAnother,
  onExport,
  onArchive,
  onDelete,
  isExporting = false,
  isArchiving = false,
  isDeleting = false,
}: {
  detail: AISuggestionSavedRunDetail
  onGenerateAnother: () => void
  onExport: () => void
  onArchive: () => void
  onDelete: () => void
  isExporting?: boolean
  isArchiving?: boolean
  isDeleting?: boolean
}): JSX.Element {
  const suggestionResult = detail.suggestion_result
  const subjectLabel = detail.selected_subject
    ? detail.selected_subject.subject_code || detail.selected_subject.subject_name
    : 'Overall'
  const academicTermLabel = buildAcademicTermLabel(detail)

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">{detail.status === 'archived' ? 'Archived' : 'Saved'}</Badge>
            <span className="text-sm text-muted-foreground">
              Generated {formatAnalysisTimestamp(detail.generated_at)}
            </span>
          </div>
          <p className="truncate text-sm text-muted-foreground" title={academicTermLabel}>
            {academicTermLabel || formatAnalysisPeriodLine(detail.period)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onGenerateAnother}>
            <Sparkles className="size-4" aria-hidden="true" />
            Generate another
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onExport}
            disabled={isExporting}
          >
            {isExporting ? (
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="size-4" aria-hidden="true" />
            )}
            Export PDF
          </Button>
          {detail.can_archive ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onArchive}
              disabled={isArchiving}
            >
              {isArchiving ? (
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Archive className="size-4" aria-hidden="true" />
              )}
              Archive
            </Button>
          ) : null}
          {detail.can_delete ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={onDelete}
              disabled={isDeleting}
            >
              {isDeleting ? (
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="size-4" aria-hidden="true" />
              )}
              Delete permanently
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.8fr)_20rem]">
        <article className="rounded-2xl border border-border bg-card p-6 shadow-sm">
          <h3 className="text-xl font-semibold text-foreground">AI Evaluation Summary</h3>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {detail.filter_context_label}
          </p>
          <p className="mt-5 text-sm leading-7 text-foreground">{suggestionResult.summary}</p>
          <div className="mt-6 rounded-2xl border border-border bg-muted/30 p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              Key Takeaway
            </p>
            <p className="mt-2 text-sm leading-6 text-foreground">
              {suggestionResult.key_takeaway}
            </p>
          </div>
        </article>

        <article className="rounded-2xl border border-border bg-card p-6 shadow-sm">
          <div className="flex items-center gap-2 text-primary">
            <Users className="size-5" />
            <h3 className="text-lg font-semibold text-foreground">AI Confidence Meter</h3>
          </div>
          <div className="mt-4 space-y-2 text-sm text-muted-foreground">
            <div className="flex items-center gap-2">
              <UserRound className="size-4" />
              {formatAnalysisCount(detail.respondent_count)} respondents
            </div>
            <p>{humanizeEvaluatorSource(detail.evaluator_source.selected)}</p>
            <p>{subjectLabel}</p>
          </div>
          <div className="mt-6 flex items-end gap-2">
            <span className="text-4xl font-semibold tracking-tight text-foreground">
              {suggestionResult.confidence_percentage}
            </span>
            <span className="pb-1 text-sm font-medium text-muted-foreground">%</span>
          </div>
          <Progress
            value={suggestionResult.confidence_percentage}
            className="mt-4 h-2.5"
            aria-label="AI confidence percentage"
          />
          <p className="mt-4 text-sm leading-6 text-muted-foreground">
            Based on {detail.respondent_count} analyzed responses, this output is{' '}
            {confidenceAdjective(suggestionResult.confidence_percentage)}.
          </p>
        </article>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <ResultListCard title="Strengths" items={suggestionResult.strengths} />
        <ResultListCard title="Growth Areas" items={suggestionResult.growth_areas} />
        <ResultListCard title="Actionable Suggestions" items={suggestionResult.suggestions} />
      </div>
    </section>
  )
}
