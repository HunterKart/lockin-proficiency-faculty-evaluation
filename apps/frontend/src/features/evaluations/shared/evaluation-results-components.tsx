import type { JSX, ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  BookOpenText,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  MessageSquareText,
  Trophy,
  Users,
} from 'lucide-react'

import type {
  AnalysisDashboardComparison,
  AnalysisOverviewCriteriaBreakdown,
  AnalysisResultContextLabel,
  AnalysisResultUiEvaluatorSource,
  AnalysisSentimentLabel,
  AnalysisTemplateDetailSection,
  AnalysisTemplateDetailSummary,
  AnalysisTextResponseItem,
} from '@/api/evaluations/analysis'
import MetricCard from '@/components/common/MetricCard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS,
  type AnalysisResultUiEvaluatorSource as UiEvaluatorSource,
} from '@/features/evaluations/shared/analysis-contract'
import EvaluationBarChart from '@/features/evaluations/shared/EvaluationBarChart'
import { formatDisplayedDashboardScore } from '@/features/evaluations/shared/analysis-dashboard-visuals'
import {
  dashboardSegmentedControlButtonClassName,
  dashboardSegmentedControlClassName,
} from '@/features/evaluations/shared/dashboard-control-bar'
import {
  formatNormalizedResultsScore,
  formatResultsNativeScore,
} from '@/features/evaluations/shared/evaluation-results-utils'
import { cn } from '@/lib/utils'

const RESULTS_RATING_SCALE_LEGEND_ITEMS = [
  { label: 'Excellence', range: '4.20 - 5.00' },
  { label: 'Very Satisfactory', range: '3.40 - 4.19' },
  { label: 'Satisfactory', range: '2.60 - 3.39' },
  { label: 'Not Bad', range: '1.80 - 2.59' },
  { label: 'Need Improvement', range: '1.00 - 1.79' },
] as const

const FEEDBACK_PAGE_SIZE = 3

type SegmentedOption<T extends string> = {
  value: T
  label: string
  disabled?: boolean
}

type FeedbackBucketPages = {
  positive: number
  neutral: number
  negative: number
}

function formatCount(value: number | null | undefined): string {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return '0'
  }
  return new Intl.NumberFormat('en-US').format(value)
}

function toChartScore(value: number | null | undefined): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return 0
  }
  return Number((value * 100).toFixed(1))
}

function formatSentimentLabel(value: AnalysisSentimentLabel | null | undefined): string {
  if (!value) {
    return 'Not available'
  }

  return value.charAt(0).toUpperCase() + value.slice(1)
}

function formatEvaluatorRoleLabel(value: 'student' | 'department_head'): string {
  return value === 'department_head' ? 'Department Head' : 'Student'
}

function formatEvaluatorSourceLabel(value: AnalysisResultUiEvaluatorSource): string {
  return ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS.find((option) => option.value === value)?.label ?? value
}

function formatApiEvaluatorSourceLabel(
  value: AnalysisResultUiEvaluatorSource | 'student' | 'department_head' | 'combined',
): string {
  if (value === 'department_head') {
    return 'Department Head'
  }
  if (value === 'student') {
    return 'Students'
  }
  return formatEvaluatorSourceLabel(value as AnalysisResultUiEvaluatorSource)
}

function formatQuestionTypeLabel(value: string): string {
  return value
    .split('_')
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(' ')
}

function contextLabel(value: AnalysisResultContextLabel): string {
  return value === 'selected_subject' ? 'Selected subject' : 'Overall'
}

function getSentimentBadgeClassName(value: AnalysisSentimentLabel | null | undefined): string {
  if (value === 'positive') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200'
  }
  if (value === 'negative') {
    return 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200'
  }
  if (value === 'neutral') {
    return 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200'
  }
  return 'border-border bg-muted/40 text-muted-foreground'
}

function getFeedbackHeadingAccentClassName(
  tone: keyof FeedbackBucketPages,
): { border: string; text: string } {
  if (tone === 'positive') {
    return {
      border: 'border-emerald-200 dark:border-emerald-500/30',
      text: 'text-emerald-700 dark:text-emerald-200',
    }
  }
  if (tone === 'negative') {
    return {
      border: 'border-rose-200 dark:border-rose-500/30',
      text: 'text-rose-700 dark:text-rose-200',
    }
  }
  return {
    border: 'border-sky-200 dark:border-sky-500/30',
    text: 'text-sky-700 dark:text-sky-200',
  }
}

function paginateBucket(
  items: AnalysisTextResponseItem[],
  page: number,
): {
  items: AnalysisTextResponseItem[]
  currentPage: number
  totalPages: number
} {
  if (items.length === 0) {
    return { items: [], currentPage: 0, totalPages: 0 }
  }

  const totalPages = Math.max(Math.ceil(items.length / FEEDBACK_PAGE_SIZE), 1)
  const currentPage = Math.min(Math.max(page, 0), totalPages - 1)
  const start = currentPage * FEEDBACK_PAGE_SIZE

  return {
    items: items.slice(start, start + FEEDBACK_PAGE_SIZE),
    currentPage,
    totalPages,
  }
}

function ResponseTextCard({
  response,
  showEvaluatorRole = false,
}: {
  response: AnalysisTextResponseItem
  showEvaluatorRole?: boolean
}): JSX.Element {
  return (
    <article className="rounded-xl border border-border/80 bg-background/75 px-4 py-4">
      <div className="flex flex-wrap items-center gap-2">
        {showEvaluatorRole ? (
          <Badge variant="outline" className="rounded-md px-2 py-0.5 text-[11px] font-semibold">
            {formatEvaluatorRoleLabel(response.evaluator_role)}
          </Badge>
        ) : null}
        {response.sentiment_label ? (
          <Badge
            variant="outline"
            className={cn('rounded-md px-2 py-0.5 text-[11px] font-semibold', getSentimentBadgeClassName(response.sentiment_label))}
          >
            {formatSentimentLabel(response.sentiment_label)}
          </Badge>
        ) : null}
        {response.low_confidence ? (
          <Badge variant="outline" className="rounded-md px-2 py-0.5 text-[11px] font-semibold">
            Low confidence
          </Badge>
        ) : null}
      </div>
      <p className="mt-3 whitespace-pre-line text-sm leading-7 text-foreground">{response.text}</p>
    </article>
  )
}

export function ResultsSegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
  buttonClassName,
}: {
  label: string
  value: T
  options: Array<SegmentedOption<T>>
  onChange: (value: T) => void
  className?: string
  buttonClassName?: string
}): JSX.Element {
  return (
    <div role="radiogroup" aria-label={label} className={cn(dashboardSegmentedControlClassName, className)}>
      {options.map((option) => {
        const isActive = option.value === value

        return (
          <Button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={isActive}
            variant="ghost"
            size="md"
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              dashboardSegmentedControlButtonClassName,
              isActive
                ? 'bg-primary text-primary-foreground hover:bg-primary/95'
                : 'text-muted-foreground hover:bg-background/85 hover:text-foreground',
              option.disabled &&
                'cursor-not-allowed bg-transparent text-muted-foreground/70 hover:bg-transparent hover:text-muted-foreground/70',
              buttonClassName,
            )}
          >
            {option.label}
          </Button>
        )
      })}
    </div>
  )
}

export function ResultsMetricCards({
  academicTermLabel,
  respondentsCount,
  overallScore,
}: {
  academicTermLabel: string
  respondentsCount: number
  overallScore: number | null
}): JSX.Element {
  return (
    <section className="grid gap-4 lg:grid-cols-3">
      <MetricCard
        title="Academic Term"
        value={academicTermLabel || '—'}
        icon={<CalendarDays className="size-5 text-primary" />}
        accentClassName="bg-primary"
        iconContainerClassName="bg-primary/12"
        valueClassName="text-lg sm:text-xl"
      />
      <MetricCard
        title="Total Participants"
        value={formatCount(respondentsCount)}
        icon={<Users className="size-5 text-emerald-600" />}
        accentClassName="bg-emerald-500"
        iconContainerClassName="bg-emerald-500/12"
        valueClassName="text-lg sm:text-xl"
      />
      <MetricCard
        title="Overall Evaluation Score"
        value={formatNormalizedResultsScore(overallScore)}
        icon={<Trophy className="size-5 text-amber-600" />}
        accentClassName="bg-amber-500"
        iconContainerClassName="bg-amber-500/14"
        valueClassName="text-lg sm:text-xl"
      />
    </section>
  )
}

export function ResultsComparisonCard({
  title,
  comparison,
  note,
  fullWidth = false,
}: {
  title: string
  comparison: AnalysisDashboardComparison
  note?: ReactNode
  fullWidth?: boolean
}): JSX.Element {
  const items = comparison.items ?? []

  return (
    <article
      className={cn(
        'rounded-[1.5rem] border border-border bg-card p-6 shadow-sm',
        fullWidth && 'xl:col-span-full',
      )}
    >
      <div className="flex items-start gap-3">
        <BookOpenText className="mt-0.5 size-5 text-primary" />
        <div className="space-y-1">
          <h3 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h3>
          {note ? <p className="text-sm leading-6 text-muted-foreground">{note}</p> : null}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-border bg-background/60 px-5 py-10 text-sm text-muted-foreground">
          No comparison data is available for the selected period.
        </div>
      ) : (
        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.95fr)] lg:items-center">
          <div className="rounded-[1.25rem] border border-border/80 bg-background/60 p-4">
            <EvaluationBarChart
              points={items.map((item) => ({
                label: item.label,
                value: toChartScore(item.overall_score),
                highlighted: item.highlighted,
              }))}
              ariaLabel={`${title} chart`}
              height={280}
              max={100}
              interval={20}
              barWidth={42}
              valueFormatter={(value: number) => formatDisplayedDashboardScore(value)}
              yAxisFormatter={(value: number) => `${value}`}
            />
          </div>

          <div className="space-y-5">
            <div className={cn('grid gap-4', items.length > 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-2')}>
              {items.map((item) => (
                <div key={item.label} className="rounded-[1.25rem] border border-border bg-background/70 p-4">
                  <p className="text-sm text-muted-foreground">{item.label}</p>
                  <p
                    className={cn(
                      'mt-2 text-3xl font-semibold tracking-tight',
                      item.highlighted
                        ? 'text-emerald-600 dark:text-emerald-300'
                        : 'text-foreground',
                    )}
                  >
                    {formatNormalizedResultsScore(item.overall_score)}
                  </p>
                </div>
              ))}
            </div>

            {comparison.is_single_member_scope ? (
              <>
                <Separator />
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-4 text-sm leading-6 text-amber-800 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-100">
                  This period has a single evaluated member in scope, so the highlighted value and
                  the comparison value are intentionally the same aggregate.
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}
    </article>
  )
}

export function ResultsCriteriaBreakdownCard({
  breakdown,
  source,
  onSourceChange,
  pageIndex,
  onPageChange,
}: {
  breakdown: AnalysisOverviewCriteriaBreakdown
  source: UiEvaluatorSource
  onSourceChange: (value: UiEvaluatorSource) => void
  pageIndex: number
  onPageChange: (pageIndex: number) => void
}): JSX.Element {
  const sections =
    source === 'combined'
      ? breakdown.combined_sections
      : source === 'students'
        ? breakdown.student_sections
        : breakdown.department_head_sections
  const usesSectionPager = breakdown.template_mode === 'separate' && source === 'combined'
  const normalizedPage = sections.length === 0 ? 0 : Math.min(pageIndex, sections.length - 1)
  const visibleSections = usesSectionPager
    ? sections[normalizedPage]
      ? [sections[normalizedPage]]
      : []
    : sections

  return (
    <article className="rounded-[1.5rem] border border-border bg-card p-6 shadow-sm">
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <BookOpenText className="mt-0.5 size-5 text-primary" />
          <div className="space-y-1">
            <h3 className="text-2xl font-semibold tracking-tight text-foreground">
              Criteria Breakdown
            </h3>
            <p className="text-sm leading-6 text-muted-foreground">
              {breakdown.template_mode === 'separate'
                ? 'Separate-form periods keep student and department-head criteria in distinct sections.'
                : 'Filter the current period criteria by evaluator source without changing the screen context.'}
            </p>
          </div>
        </div>

        <ResultsSegmentedControl
          label="Criteria source"
          value={source}
          options={ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS}
          onChange={onSourceChange}
        />
      </div>

      {visibleSections.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-border bg-background/60 px-5 py-10 text-sm text-muted-foreground">
          No criteria data is available for this evaluator source yet.
        </div>
      ) : (
        <div className="mt-6 space-y-5">
          {visibleSections.map((section) => (
            <section key={`${section.label}-${section.evaluator_source}`} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-foreground">{section.label}</p>
                  <p className="text-xs font-medium text-muted-foreground">
                    {formatApiEvaluatorSourceLabel(section.evaluator_source)}
                  </p>
                </div>
                {usesSectionPager && sections.length > 1 ? (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      disabled={normalizedPage === 0}
                      onClick={() => onPageChange(normalizedPage - 1)}
                      aria-label="Show previous criteria section"
                      className="size-9 rounded-full"
                    >
                      <ChevronLeft className="size-4" />
                    </Button>
                    <span>
                      Section {normalizedPage + 1} of {sections.length}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      disabled={normalizedPage >= sections.length - 1}
                      onClick={() => onPageChange(normalizedPage + 1)}
                      aria-label="Show next criteria section"
                      className="size-9 rounded-full"
                    >
                      <ChevronRight className="size-4" />
                    </Button>
                  </div>
                ) : null}
              </div>

              <div className="space-y-4">
                {section.criteria.map((criterion) => (
                  <div key={`${section.label}-${criterion.criterion_id}`} className="space-y-2.5">
                    <div className="flex items-center justify-between gap-4">
                      <p className="text-sm font-semibold text-foreground">
                        {criterion.criterion_title ?? 'Untitled criterion'}
                      </p>
                      <span className="text-sm font-semibold text-emerald-600 dark:text-emerald-300">
                        {formatResultsNativeScore(criterion.average_score)}
                      </span>
                    </div>
                    <Progress
                      value={typeof criterion.average_score === 'number' ? (criterion.average_score / 5) * 100 : 0}
                      className="h-2.5 bg-primary/12"
                    />
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </article>
  )
}

export function ResultsFeedbackBucketsCard({
  title,
  subtitle,
  buckets,
  pages,
  onPageChange,
  emptyMessage,
  showEvaluatorRole = false,
}: {
  title: string
  subtitle: string
  buckets: {
    positive: AnalysisTextResponseItem[]
    neutral: AnalysisTextResponseItem[]
    negative: AnalysisTextResponseItem[]
  }
  pages: FeedbackBucketPages
  onPageChange: (tone: keyof FeedbackBucketPages, nextPage: number) => void
  emptyMessage: string
  showEvaluatorRole?: boolean
}): JSX.Element {
  const totalCount = buckets.positive.length + buckets.neutral.length + buckets.negative.length

  return (
    <article className="rounded-[1.5rem] border border-border bg-card shadow-sm">
      <div className="flex items-start gap-3 border-b border-border px-6 py-5">
        <MessageSquareText className="mt-0.5 size-5 text-primary" />
        <div>
          <h3 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h3>
          <p className="text-sm leading-6 text-muted-foreground">{subtitle}</p>
        </div>
      </div>

      {totalCount === 0 ? (
        <div className="px-6 py-12 text-sm leading-7 text-muted-foreground">{emptyMessage}</div>
      ) : (
        <div className="space-y-5 px-6 py-6">
          {(['positive', 'neutral', 'negative'] as const).map((tone) => {
            const page = paginateBucket(buckets[tone], pages[tone])
            const accent = getFeedbackHeadingAccentClassName(tone)

            return (
              <section key={tone} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Badge
                      variant="outline"
                      className={cn(
                        'rounded-md px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.08em]',
                        accent.border,
                        accent.text,
                      )}
                    >
                      {tone}
                    </Badge>
                    <span className="text-sm text-muted-foreground">{buckets[tone].length} items</span>
                  </div>
                  {page.totalPages > 1 ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        disabled={page.currentPage === 0}
                        onClick={() => onPageChange(tone, page.currentPage - 1)}
                        aria-label={`Show previous ${tone} feedback page`}
                        className="size-9 rounded-full"
                      >
                        <ChevronLeft className="size-4" />
                      </Button>
                      <span>
                        {page.currentPage + 1} / {page.totalPages}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        disabled={page.currentPage >= page.totalPages - 1}
                        onClick={() => onPageChange(tone, page.currentPage + 1)}
                        aria-label={`Show next ${tone} feedback page`}
                        className="size-9 rounded-full"
                      >
                        <ChevronRight className="size-4" />
                      </Button>
                    </div>
                  ) : null}
                </div>

                {page.items.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border bg-background/60 px-4 py-6 text-sm text-muted-foreground">
                    No {tone} feedback is available for this period.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {page.items.map((item) => (
                      <ResponseTextCard
                        key={`${tone}-${item.analysis_response_id}`}
                        response={item}
                        showEvaluatorRole={showEvaluatorRole}
                      />
                    ))}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}
    </article>
  )
}

export function ResultsRemarksCard({
  title,
  subtitle,
  remarks,
  page,
  onPageChange,
  emptyMessage,
}: {
  title: string
  subtitle: string
  remarks: AnalysisTextResponseItem[]
  page: number
  onPageChange: (page: number) => void
  emptyMessage: string
}): JSX.Element {
  const totalPages = remarks.length === 0 ? 0 : Math.ceil(remarks.length / 1)
  const currentPage = totalPages === 0 ? 0 : Math.min(Math.max(page, 0), totalPages - 1)
  const activeRemark = remarks[currentPage] ?? null

  return (
    <article className="rounded-[1.5rem] border border-border bg-card shadow-sm">
      <div className="flex items-start gap-3 border-b border-border px-6 py-5">
        <Users className="mt-0.5 size-5 text-primary" />
        <div>
          <h3 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h3>
          <p className="text-sm leading-6 text-muted-foreground">{subtitle}</p>
        </div>
      </div>

      {!activeRemark ? (
        <div className="px-6 py-12 text-sm leading-7 text-muted-foreground">{emptyMessage}</div>
      ) : (
        <div className="space-y-4 px-6 py-6">
          {totalPages > 1 ? (
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-muted-foreground">
                Remark {currentPage + 1} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  disabled={currentPage === 0}
                  onClick={() => onPageChange(currentPage - 1)}
                  aria-label="Show previous remark"
                  className="size-9 rounded-full"
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  disabled={currentPage >= totalPages - 1}
                  onClick={() => onPageChange(currentPage + 1)}
                  aria-label="Show next remark"
                  className="size-9 rounded-full"
                >
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            </div>
          ) : null}

          <ResponseTextCard response={activeRemark} />
        </div>
      )}
    </article>
  )
}

export function ResultsWarningBanner({
  description,
  action,
}: {
  description: string
  action?: ReactNode
}): JSX.Element {
  return (
    <section className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-5 shadow-sm dark:border-amber-500/25 dark:bg-amber-500/10">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 size-5 text-amber-700 dark:text-amber-200" />
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-foreground">
              This period reflects an incomplete analysis run
            </h3>
            <p className="text-sm leading-6 text-muted-foreground">{description}</p>
          </div>
        </div>
        {action ? <div>{action}</div> : null}
      </div>
    </section>
  )
}

export function ResultsReportHeader({
  universityName,
  termLine,
  backButtonLabel,
  onBack,
  identityLabel,
  identityValue,
  identitySubtext,
  action,
}: {
  universityName: string
  termLine: string
  backButtonLabel: string
  onBack: () => void
  identityLabel: string
  identityValue: string
  identitySubtext?: string
  action?: ReactNode
}): JSX.Element {
  return (
    <header className="space-y-8">
      <div className="flex flex-col gap-5 sm:relative sm:items-center sm:justify-center">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={backButtonLabel}
          onClick={onBack}
          className="size-14 self-start rounded-full border-primary/20 text-primary hover:bg-primary/5 sm:absolute sm:left-0 sm:top-1/2 sm:-translate-y-1/2"
        >
          <ArrowLeft className="size-7" />
        </Button>

        <div className="space-y-3 text-center sm:px-16 lg:px-12">
          <h2 className="text-[2.15rem] font-semibold leading-[1.05] tracking-[-0.04em] text-primary sm:text-[2.35rem] lg:whitespace-nowrap lg:text-[2.55rem]">
            {universityName.toUpperCase()}
          </h2>
          <p className="text-xl font-semibold text-foreground">{termLine}</p>
          <div className="mx-auto h-1 w-28 rounded-full bg-primary/75" />
          <h3 className="text-3xl font-semibold tracking-tight text-foreground">
            Evaluation Report
          </h3>
        </div>
      </div>

      <div className="border-t border-border pt-6">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold tracking-[0.14em] text-primary uppercase">
            {identityLabel}
          </p>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
            <h3 className="text-[1.95rem] font-semibold tracking-tight text-foreground sm:text-[2.1rem]">
              {identityValue}
            </h3>
            {action ? <div className="shrink-0 self-start lg:self-center">{action}</div> : null}
          </div>
          {identitySubtext ? <p className="text-base text-muted-foreground">{identitySubtext}</p> : null}
        </div>
      </div>
    </header>
  )
}

export function ResultsLegendCard({
  expanded,
  onToggle,
}: {
  expanded: boolean
  onToggle: () => void
}): JSX.Element {
  return (
    <section className="overflow-hidden rounded-[1.25rem] border border-border bg-card shadow-sm">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-4 bg-primary/8 px-5 py-4 text-left"
      >
        <span className="text-xl font-semibold tracking-tight text-foreground">
          Rating Scale Legend
        </span>
        <ChevronRight className={cn('size-5 text-foreground transition-transform', expanded && 'rotate-90')} />
      </button>
      {expanded ? (
        <div className="grid gap-4 px-5 py-5 sm:grid-cols-2 xl:grid-cols-5">
          {RESULTS_RATING_SCALE_LEGEND_ITEMS.map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-border bg-background/70 px-4 py-3 text-center"
            >
              <p className="text-sm font-semibold text-muted-foreground">{item.label}</p>
              <p className="mt-1 text-xl font-semibold text-primary">{item.range}</p>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  )
}

export function ResultsTemplateSections({
  sections,
  templateMode,
  pageIndex,
  onPageChange,
}: {
  sections: AnalysisTemplateDetailSection[]
  templateMode: 'shared' | 'separate' | null
  pageIndex: number
  onPageChange: (pageIndex: number) => void
}): JSX.Element {
  const usesSectionPager = templateMode === 'separate' && sections.length > 1
  const normalizedPage = sections.length === 0 ? 0 : Math.min(Math.max(pageIndex, 0), sections.length - 1)
  const visibleSections = usesSectionPager ? (sections[normalizedPage] ? [sections[normalizedPage]] : []) : sections

  if (visibleSections.length === 0) {
    return (
      <section className="rounded-[1.25rem] border border-dashed border-border bg-background/60 px-5 py-10 text-sm text-muted-foreground">
        No template-based section data is available for the selected filters.
      </section>
    )
  }

  return (
    <div className="space-y-5">
      {visibleSections.map((section) => (
        <article
          key={`${section.label}-${section.template_id ?? 'template'}-${section.evaluator_source}`}
          className="overflow-hidden rounded-[1.25rem] border border-border bg-card shadow-sm"
        >
          <div className="flex flex-col gap-4 border-b border-border bg-primary/6 px-5 py-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-xl font-semibold tracking-tight text-foreground">{section.label}</h3>
                <Badge variant="outline" className="rounded-md px-2 py-0.5 text-[11px] font-semibold">
                  {formatApiEvaluatorSourceLabel(section.evaluator_source)}
                </Badge>
                <Badge variant="outline" className="rounded-md px-2 py-0.5 text-[11px] font-semibold">
                  {contextLabel(section.context_label)}
                </Badge>
              </div>
              {section.template_name ? (
                <p className="text-sm leading-6 text-muted-foreground">{section.template_name}</p>
              ) : null}
            </div>

            {usesSectionPager && sections.length > 1 ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  disabled={normalizedPage === 0}
                  onClick={() => onPageChange(normalizedPage - 1)}
                  aria-label="Show previous template section"
                  className="size-9 rounded-full"
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <span>
                  Section {normalizedPage + 1} of {sections.length}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  disabled={normalizedPage >= sections.length - 1}
                  onClick={() => onPageChange(normalizedPage + 1)}
                  aria-label="Show next template section"
                  className="size-9 rounded-full"
                >
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            ) : null}
          </div>

          <div className="space-y-5 px-5 py-5">
            {section.criteria.map((criterion) => (
              <section key={`${section.label}-${criterion.criterion_id}`} className="rounded-xl border border-border/80 bg-background/70">
                <div className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <h4 className="text-lg font-semibold text-foreground">{criterion.title}</h4>
                    {criterion.description ? (
                      <p className="text-sm leading-6 text-muted-foreground">{criterion.description}</p>
                    ) : null}
                  </div>
                  <Badge variant="outline" className="rounded-md px-3 py-1 text-sm font-semibold">
                    Avg {formatResultsNativeScore(criterion.average_score)}
                  </Badge>
                </div>

                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader className="bg-background/90">
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="px-4 py-3">Question</TableHead>
                        <TableHead className="px-4 py-3">Type</TableHead>
                        <TableHead className="px-4 py-3 text-right">Average</TableHead>
                        <TableHead className="px-4 py-3 text-right">Responses</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {criterion.questions.map((question) => (
                        <TableRow key={`${criterion.criterion_id}-${question.template_question_id ?? question.prompt}`}>
                          <TableCell className="px-4 py-4 text-sm leading-6 text-foreground">
                            {question.prompt}
                          </TableCell>
                          <TableCell className="px-4 py-4 text-sm text-muted-foreground">
                            {formatQuestionTypeLabel(question.question_type)}
                          </TableCell>
                          <TableCell className="px-4 py-4 text-right text-sm font-semibold text-foreground">
                            {formatResultsNativeScore(question.average_score)}
                          </TableCell>
                          <TableCell className="px-4 py-4 text-right text-sm text-muted-foreground">
                            {formatCount(question.response_count)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </section>
            ))}

            <section className="rounded-xl border border-border/80 bg-background/70">
              <div className="border-b border-border px-4 py-4">
                <h4 className="text-lg font-semibold text-foreground">Open-Ended Questions</h4>
              </div>

              {section.open_ended_questions.length === 0 ? (
                <div className="px-4 py-8 text-sm leading-7 text-muted-foreground">
                  No open-ended responses are available for this template section.
                </div>
              ) : (
                <div className="space-y-5 px-4 py-4">
                  {section.open_ended_questions.map((question) => (
                    <article key={`${section.label}-${question.template_question_id ?? question.prompt}`} className="space-y-3 rounded-xl border border-border bg-card/70 px-4 py-4">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="space-y-1">
                          <h5 className="text-base font-semibold text-foreground">{question.prompt}</h5>
                          <p className="text-sm text-muted-foreground">
                            {formatCount(question.responses.length)} responses
                          </p>
                        </div>
                        <Badge variant="outline" className="rounded-md px-3 py-1 text-sm font-semibold">
                          Avg {formatResultsNativeScore(question.average_qualitative_score)}
                        </Badge>
                      </div>

                      <div className="space-y-3">
                        {question.responses.length === 0 ? (
                          <div className="rounded-lg border border-dashed border-border bg-background/70 px-4 py-6 text-sm text-muted-foreground">
                            No text responses are available for this question.
                          </div>
                        ) : (
                          question.responses.map((response) => (
                            <ResponseTextCard
                              key={`${question.template_question_id ?? question.prompt}-${response.analysis_response_id}`}
                              response={response}
                              showEvaluatorRole
                            />
                          ))
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        </article>
      ))}
    </div>
  )
}

export function ResultsTemplateSummaryFooter({
  summary,
}: {
  summary: AnalysisTemplateDetailSummary
}): JSX.Element {
  const sentimentSummary =
    summary.sentiment_distribution.length === 0
      ? 'No sentiment distribution is available for this selection.'
      : summary.sentiment_distribution
          .map(
            (item) =>
              `${formatSentimentLabel(item.label)} ${formatCount(item.count)} (${item.percentage.toFixed(1)}%)`,
          )
          .join(' • ')

  return (
    <section className="grid gap-4 lg:grid-cols-3">
      <article className="rounded-[1.25rem] border border-primary/25 bg-card p-5 shadow-sm">
        <p className="text-sm font-semibold text-primary">Overall Numerical Score</p>
        <p className="mt-3 text-4xl font-semibold tracking-tight text-foreground">
          {formatNormalizedResultsScore(summary.overall_numerical_score)}
        </p>
        <Badge variant="outline" className="mt-4 rounded-md px-2.5 py-1 text-[11px] font-semibold">
          {contextLabel(summary.overall_numerical_score_context)}
        </Badge>
      </article>

      <article className="rounded-[1.25rem] border border-primary/25 bg-card p-5 shadow-sm">
        <p className="text-sm font-semibold text-primary">Qualitative Summary</p>
        <p className="mt-3 text-4xl font-semibold tracking-tight text-foreground">
          {formatNormalizedResultsScore(summary.qualitative_score)}
        </p>
        <div className="mt-4 space-y-2 text-sm leading-6 text-muted-foreground">
          <p>
            Dominant sentiment:{' '}
            <span className="font-semibold text-foreground">
              {formatSentimentLabel(summary.dominant_sentiment)}
            </span>
          </p>
          <p>{sentimentSummary}</p>
          <Badge variant="outline" className="rounded-md px-2.5 py-1 text-[11px] font-semibold">
            {contextLabel(summary.qualitative_score_context)}
          </Badge>
        </div>
      </article>

      <article className="rounded-[1.25rem] border border-primary/25 bg-card p-5 shadow-sm">
        <p className="text-sm font-semibold text-primary">Overall Evaluation Score</p>
        <p className="mt-3 text-4xl font-semibold tracking-tight text-foreground">
          {formatNormalizedResultsScore(summary.overall_evaluation_score)}
        </p>
        <Badge variant="outline" className="mt-4 rounded-md px-2.5 py-1 text-[11px] font-semibold">
          {contextLabel(summary.overall_evaluation_score_context)}
        </Badge>
      </article>
    </section>
  )
}
