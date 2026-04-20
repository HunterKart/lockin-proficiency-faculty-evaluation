import { useState, type JSX, type ReactNode } from 'react'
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
  AnalysisOpenEndedResponsesPage,
  AnalysisOverviewCriteriaBreakdown,
  AnalysisResultContextLabel,
  AnalysisResultUiEvaluatorSource,
  AnalysisSentimentCountSummary,
  AnalysisSentimentLabel,
  AnalysisTemplateDetailSection,
  AnalysisTemplateDetailSummary,
  AnalysisTextResponseItem,
} from '@/api/evaluations/analysis'
import MetricCard from '@/components/common/MetricCard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import EvaluationBarChart from '@/features/evaluations/shared/EvaluationBarChart'
import { formatDisplayedDashboardScore } from '@/features/evaluations/shared/analysis-dashboard-visuals'
import {
  dashboardSegmentedControlButtonClassName,
  dashboardSegmentedControlClassName,
} from '@/features/evaluations/shared/dashboard-control-bar'
import {
  RESULTS_RATING_SCALE_LEGEND_ITEMS,
  type ResultsFeedbackPages,
  type ResultsFeedbackTabValue,
  formatResultsAssessmentPeriodLabel,
  formatNormalizedResultsScore,
  formatResultsNativeScore,
  formatResultsNativeScoreWithScale,
  formatResultsQualitativeScore,
  getResultsLegendItemStyles,
  getResultsVerdictLabelForNativeScore,
  getResultsVerdictLabelForNormalizedScore,
  getResultsVerdictTextClasses,
} from '@/features/evaluations/shared/evaluation-results-utils'
import {
  ResultsOpenEndedResponsesModal,
  type ResultsOpenEndedQuestionGroup,
} from '@/features/evaluations/shared/ResultsOpenEndedResponsesModal'
import { cn } from '@/lib/utils'

const FEEDBACK_PAGE_SIZE = 2

type SegmentedOption<T extends string> = {
  value: T
  label: string
  disabled?: boolean
}

type ResultsOpenEndedQuestionSummary = ResultsOpenEndedQuestionGroup & {
  averageQualitativeScore: number | null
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
  if (value === 'students') {
    return 'Students'
  }
  if (value === 'dept_head') {
    return 'Dept. Head'
  }
  return 'Combined'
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

function toRomanNumeral(value: number): string {
  const numerals: Array<[number, string]> = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ]

  let remaining = value
  let result = ''

  numerals.forEach(([numericValue, numeral]) => {
    while (remaining >= numericValue) {
      result += numeral
      remaining -= numericValue
    }
  })

  return result || String(value)
}

function formatCriterionWeight(value: number | null | undefined): string | null {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return null
  }

  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
  }).format(value)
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

function getSentimentTextClassName(value: AnalysisSentimentLabel | null | undefined): string {
  if (value === 'positive') {
    return 'text-emerald-700 dark:text-emerald-200'
  }
  if (value === 'negative') {
    return 'text-rose-700 dark:text-rose-200'
  }
  if (value === 'neutral') {
    return 'text-sky-700 dark:text-sky-200'
  }
  return 'text-foreground'
}

function getFeedbackHeadingAccentClassName(tone: Exclude<ResultsFeedbackTabValue, 'all'>): {
  border: string
  text: string
} {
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

function paginateItems<T>(
  items: T[],
  page: number,
  pageSize: number,
): {
  items: T[]
  currentPage: number
  totalPages: number
} {
  if (items.length === 0) {
    return { items: [], currentPage: 0, totalPages: 0 }
  }

  const totalPages = Math.max(Math.ceil(items.length / pageSize), 1)
  const currentPage = Math.min(Math.max(page, 0), totalPages - 1)
  const start = currentPage * pageSize

  return {
    items: items.slice(start, start + pageSize),
    currentPage,
    totalPages,
  }
}

function buildFeedbackGroups(buckets: {
  positive: AnalysisTextResponseItem[]
  neutral: AnalysisTextResponseItem[]
  negative: AnalysisTextResponseItem[]
}): Record<ResultsFeedbackTabValue, AnalysisTextResponseItem[]> {
  return {
    all: [...buckets.positive, ...buckets.neutral, ...buckets.negative],
    positive: buckets.positive,
    neutral: buckets.neutral,
    negative: buckets.negative,
  }
}

function buildSentimentCounts(
  responses: AnalysisTextResponseItem[],
): Record<Exclude<ResultsFeedbackTabValue, 'all'>, number> {
  return {
    positive: responses.filter((response) => response.sentiment_label === 'positive').length,
    neutral: responses.filter((response) => response.sentiment_label === 'neutral').length,
    negative: responses.filter((response) => response.sentiment_label === 'negative').length,
  }
}

function toSentimentCountSummary(
  counts: AnalysisSentimentCountSummary | null | undefined,
): AnalysisSentimentCountSummary {
  return {
    positive: counts?.positive ?? 0,
    neutral: counts?.neutral ?? 0,
    negative: counts?.negative ?? 0,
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
            className={cn(
              'rounded-md px-2 py-0.5 text-[11px] font-semibold',
              getSentimentBadgeClassName(response.sentiment_label),
            )}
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

export function ResultsRespondentsMeta({ count }: { count: number }): JSX.Element {
  return (
    <div className="flex items-baseline gap-2 self-start text-sm lg:self-center">
      <span className="font-medium text-muted-foreground">Respondents</span>
      <span className="text-lg font-semibold tracking-tight text-foreground">
        {formatCount(count)}
      </span>
    </div>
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
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(dashboardSegmentedControlClassName, className)}
    >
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
  schoolYearLabel,
  semesterLabel,
  assessmentPeriodLabel,
  respondentsCount,
  overallScore,
}: {
  schoolYearLabel: string
  semesterLabel: string | null | undefined
  assessmentPeriodLabel: string | null | undefined
  respondentsCount: number
  overallScore: number | null
}): JSX.Element {
  const termLine = [semesterLabel, assessmentPeriodLabel]
    .map((value, index) => {
      if (typeof value !== 'string') {
        return ''
      }
      return index === 1 ? formatResultsAssessmentPeriodLabel(value) : value.trim()
    })
    .filter((value) => value.length > 0)
    .join(' • ')

  return (
    <section className="grid gap-4 lg:grid-cols-3">
      <article className="relative flex h-full flex-col overflow-hidden rounded-2xl border border-border/80 bg-card shadow-sm">
        <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-primary" />
        <div className="flex h-full items-start justify-between gap-4 px-5 py-5">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-2">
              <p className="text-sm font-semibold text-foreground/80">Academic Term</p>
              <p className="text-2xl font-semibold tracking-tight text-foreground sm:text-[2.05rem]">
                {schoolYearLabel || '—'}
              </p>
              <p className="text-sm leading-6 text-muted-foreground">{termLine || '—'}</p>
            </div>
          </div>
          <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/12">
            <CalendarDays className="size-5 text-primary" />
          </span>
        </div>
      </article>

      <MetricCard
        title="Total Participants"
        value={formatCount(respondentsCount)}
        icon={<Users className="size-5 text-emerald-600" />}
        accentClassName="bg-emerald-500"
        iconContainerClassName="bg-emerald-500/12"
        valueClassName="text-2xl sm:text-[2.05rem]"
        className="h-full"
        bodyClassName="h-full justify-between"
      />

      <MetricCard
        title="Overall Evaluation Score"
        value={formatNormalizedResultsScore(overallScore)}
        icon={<Trophy className="size-5 text-amber-600" />}
        accentClassName="bg-amber-500"
        iconContainerClassName="bg-amber-500/14"
        valueClassName="text-2xl sm:text-[2.05rem]"
        className="h-full"
        bodyClassName="h-full justify-between"
      />
    </section>
  )
}

export function ResultsComparisonCard({
  title,
  comparison,
  note,
  fullWidth = false,
  chartScrollable = false,
  className,
}: {
  title: string
  comparison: AnalysisDashboardComparison
  note?: ReactNode
  fullWidth?: boolean
  chartScrollable?: boolean
  className?: string
}): JSX.Element {
  const items = comparison.items ?? []
  const chartMinWidth = Math.max(items.length * 96, 420)

  return (
    <article
      className={cn(
        'rounded-[1.5rem] border border-border bg-card p-6 shadow-sm',
        fullWidth && 'xl:col-span-full',
        className,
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
        <div className="mt-8 space-y-5">
          <div className="rounded-[1.25rem] border border-border/80 bg-background/60 p-4">
            <div className={cn(chartScrollable && 'overflow-x-auto')}>
              <div style={chartScrollable ? { minWidth: `${chartMinWidth}px` } : undefined}>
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
            </div>
          </div>

          {comparison.is_single_member_scope ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-4 text-sm leading-6 text-amber-800 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-100">
              This period has a single evaluated member in scope, so the highlighted value and the
              comparison value are intentionally the same aggregate.
            </div>
          ) : null}
        </div>
      )}
    </article>
  )
}

export function ResultsCriteriaBreakdownCard({
  breakdown,
  className,
}: {
  breakdown: AnalysisOverviewCriteriaBreakdown
  className?: string
}): JSX.Element {
  const sections = breakdown.combined_sections

  return (
    <article
      className={cn('rounded-[1.5rem] border border-border bg-card p-6 shadow-sm', className)}
    >
      <div className="flex items-start gap-3">
        <BookOpenText className="mt-0.5 size-5 text-primary" />
        <div className="space-y-1">
          <h3 className="text-2xl font-semibold tracking-tight text-foreground">
            Criteria Breakdown
          </h3>
          <p className="text-sm leading-6 text-muted-foreground">
            {breakdown.template_mode === 'separate'
              ? 'Combined view keeps the original template groups together so the summary stays holistic without extra source switching.'
              : 'This summary always shows the merged criteria view for the selected period.'}
          </p>
        </div>
      </div>

      {sections.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-border bg-background/60 px-5 py-10 text-sm text-muted-foreground">
          No combined criteria data is available for this period yet.
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {sections.map((section, sectionIndex) => (
            <section
              key={`${section.label}-${section.evaluator_source}`}
              className="space-y-4 rounded-xl border border-border/80 bg-background/65 px-4 py-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-foreground">{section.label}</p>
                  <p className="text-xs font-medium text-muted-foreground">
                    {formatApiEvaluatorSourceLabel(section.evaluator_source)}
                  </p>
                </div>
                {breakdown.template_mode === 'separate' ? (
                  <Badge
                    variant="outline"
                    className="rounded-md px-2.5 py-1 text-[11px] font-semibold"
                  >
                    Template Group {sectionIndex + 1}
                  </Badge>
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
                      value={
                        typeof criterion.average_score === 'number'
                          ? (criterion.average_score / 5) * 100
                          : 0
                      }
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
  activeTab,
  onTabChange,
  pages,
  onPageChange,
  emptyMessage,
  showEvaluatorRole = false,
  className,
}: {
  title: string
  subtitle: string
  buckets: {
    positive: AnalysisTextResponseItem[]
    neutral: AnalysisTextResponseItem[]
    negative: AnalysisTextResponseItem[]
  }
  activeTab: ResultsFeedbackTabValue
  onTabChange: (value: ResultsFeedbackTabValue) => void
  pages: ResultsFeedbackPages
  onPageChange: (tone: ResultsFeedbackTabValue, nextPage: number) => void
  emptyMessage: string
  showEvaluatorRole?: boolean
  className?: string
}): JSX.Element {
  const groups = buildFeedbackGroups(buckets)
  const totalCount = groups.all.length
  const activeItems = groups[activeTab]
  const page = paginateItems(activeItems, pages[activeTab], FEEDBACK_PAGE_SIZE)
  const activeAccent = activeTab === 'all' ? null : getFeedbackHeadingAccentClassName(activeTab)

  return (
    <article className={cn('rounded-[1.5rem] border border-border bg-card shadow-sm', className)}>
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
        <Tabs
          value={activeTab}
          onValueChange={(value) => onTabChange(value as ResultsFeedbackTabValue)}
        >
          <div className="px-6 pt-5">
            <TabsList className="h-auto w-full justify-start rounded-xl border border-border bg-muted/40 p-1">
              {(['all', 'positive', 'neutral', 'negative'] as const).map((tone) => (
                <TabsTrigger
                  key={tone}
                  value={tone}
                  className="rounded-lg px-3 py-1.5 text-sm data-[state=active]:text-primary"
                >
                  {tone === 'all' ? 'All' : formatSentimentLabel(tone)}
                  <span className="ml-2 text-xs text-muted-foreground">{groups[tone].length}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </div>

          <div className="space-y-4 px-6 py-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {activeTab === 'all' ? (
                  <Badge variant="outline" className="rounded-md px-2.5 py-1 text-xs font-semibold">
                    All feedback
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className={cn(
                      'rounded-md px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.08em]',
                      activeAccent?.border,
                      activeAccent?.text,
                    )}
                  >
                    {activeTab}
                  </Badge>
                )}
                <span className="text-sm text-muted-foreground">{activeItems.length} items</span>
              </div>

              {page.totalPages > 1 ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    disabled={page.currentPage === 0}
                    onClick={() => onPageChange(activeTab, page.currentPage - 1)}
                    aria-label={`Show previous ${activeTab} feedback page`}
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
                    onClick={() => onPageChange(activeTab, page.currentPage + 1)}
                    aria-label={`Show next ${activeTab} feedback page`}
                    className="size-9 rounded-full"
                  >
                    <ChevronRight className="size-4" />
                  </Button>
                </div>
              ) : null}
            </div>

            {page.items.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-background/60 px-4 py-6 text-sm text-muted-foreground">
                No {activeTab === 'all' ? 'feedback' : activeTab} feedback is available for this
                period.
              </div>
            ) : (
              <div className="space-y-3">
                {page.items.map((item) => (
                  <ResponseTextCard
                    key={`${activeTab}-${item.analysis_response_id}`}
                    response={item}
                    showEvaluatorRole={showEvaluatorRole}
                  />
                ))}
              </div>
            )}
          </div>
        </Tabs>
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
  className,
}: {
  title: string
  subtitle: string
  remarks: AnalysisTextResponseItem[]
  page: number
  onPageChange: (page: number) => void
  emptyMessage: string
  className?: string
}): JSX.Element {
  const totalPages = remarks.length === 0 ? 0 : Math.ceil(remarks.length / 1)
  const currentPage = totalPages === 0 ? 0 : Math.min(Math.max(page, 0), totalPages - 1)
  const activeRemark = remarks[currentPage] ?? null

  return (
    <article className={cn('rounded-[1.5rem] border border-border bg-card shadow-sm', className)}>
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
  showBackButton = true,
  identityLabel,
  identityValue,
  identitySubtext,
  action,
}: {
  universityName: string
  termLine: string
  backButtonLabel?: string
  onBack?: () => void
  showBackButton?: boolean
  identityLabel: string
  identityValue: string
  identitySubtext?: string
  action?: ReactNode
}): JSX.Element {
  const showIdentitySubtext = Boolean(identitySubtext?.trim())

  return (
    <header className="space-y-8">
      <div className="flex flex-col gap-5 sm:relative sm:items-center sm:justify-center">
        {showBackButton && backButtonLabel && onBack ? (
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
        ) : null}

        <div className={cn('space-y-3 text-center', showBackButton && 'sm:px-16 lg:px-12')}>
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

      <div
        className={cn(
          'border-t border-border pt-6',
          showIdentitySubtext && 'border-b border-border pb-4',
        )}
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <p className="text-sm font-medium text-muted-foreground">{identityLabel}</p>
            <h3 className="text-[1.9rem] font-semibold tracking-tight text-foreground sm:text-[2.05rem]">
              {identityValue}
            </h3>
            {showIdentitySubtext ? (
              <p className="text-sm text-muted-foreground">{identitySubtext}</p>
            ) : null}
          </div>
          {action ? <div className="shrink-0 self-start lg:self-center">{action}</div> : null}
        </div>
      </div>
    </header>
  )
}

export function ResultsReportControls({
  children,
  className,
  contentClassName,
  footer,
}: {
  children: ReactNode
  className?: string
  contentClassName?: string
  footer?: ReactNode
}): JSX.Element {
  return (
    <section
      className={cn(
        'mt-8 rounded-[1.25rem] border border-border bg-card px-5 py-5 shadow-sm',
        className,
      )}
    >
      <div className={cn('flex flex-wrap items-end justify-start gap-4', contentClassName)}>
        {children}
      </div>
      {footer ? <div className="mt-4 border-t border-border pt-3">{footer}</div> : null}
    </section>
  )
}

export function ResultsLegendCard({
  expanded,
  onToggle,
  collapsible = true,
}: {
  expanded: boolean
  onToggle?: () => void
  collapsible?: boolean
}): JSX.Element {
  return (
    <section className="overflow-hidden rounded-[1.25rem] border border-border bg-card shadow-sm">
      {collapsible && onToggle ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="flex w-full items-center justify-between gap-4 bg-primary/8 px-5 py-4 text-left"
        >
          <span className="text-xl font-semibold tracking-tight text-foreground">
            Rating Scale Legend
          </span>
          <ChevronRight
            className={cn('size-5 text-foreground transition-transform', expanded && 'rotate-90')}
          />
        </button>
      ) : (
        <div className="bg-primary/8 px-5 py-4">
          <span className="text-xl font-semibold tracking-tight text-foreground">
            Rating Scale Legend
          </span>
        </div>
      )}
      {expanded ? (
        <div className="grid gap-4 px-5 py-5 sm:grid-cols-2 xl:grid-cols-5">
          {RESULTS_RATING_SCALE_LEGEND_ITEMS.map((item) => (
            <div
              key={item.label}
              className={cn(
                'rounded-xl border px-4 py-3 text-center',
                getResultsLegendItemStyles(item.label).card,
              )}
            >
              <div className="flex items-center justify-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn(
                    'size-2.5 rounded-full',
                    getResultsLegendItemStyles(item.label).swatch,
                  )}
                />
                <p
                  className={cn(
                    'text-sm font-semibold',
                    getResultsLegendItemStyles(item.label).label,
                  )}
                >
                  {item.label}
                </p>
              </div>
              <p
                className={cn(
                  'mt-1 text-xl font-semibold',
                  getResultsLegendItemStyles(item.label).range,
                )}
              >
                {item.range}
              </p>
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
  overallQualitativeScore,
  paginateSeparateSections = true,
  showSectionBadges = true,
  showTemplateName = true,
  showDetailedCommentsAction = true,
  showOpenEndedTemplateLabels = true,
  openEndedResponsesQueryKeyBase,
  loadOpenEndedResponses,
}: {
  sections: AnalysisTemplateDetailSection[]
  templateMode: 'shared' | 'separate' | null
  pageIndex: number
  onPageChange: (pageIndex: number) => void
  overallQualitativeScore: number | null
  paginateSeparateSections?: boolean
  showSectionBadges?: boolean
  showTemplateName?: boolean
  showDetailedCommentsAction?: boolean
  showOpenEndedTemplateLabels?: boolean
  openEndedResponsesQueryKeyBase?: readonly unknown[]
  loadOpenEndedResponses?: (params: {
    templateQuestionId?: number
    sentiment?: AnalysisSentimentLabel
    page: number
    pageSize: number
  }) => Promise<AnalysisOpenEndedResponsesPage>
}): JSX.Element {
  const [openDetailedComments, setOpenDetailedComments] = useState(false)
  const usesSectionPager =
    paginateSeparateSections && templateMode === 'separate' && sections.length > 1
  const normalizedPage =
    sections.length === 0 ? 0 : Math.min(Math.max(pageIndex, 0), sections.length - 1)
  const visibleSections = usesSectionPager
    ? sections[normalizedPage]
      ? [sections[normalizedPage]]
      : []
    : sections
  const openEndedQuestions: ResultsOpenEndedQuestionSummary[] = visibleSections.flatMap((section) =>
    section.open_ended_questions.map((question) => ({
      templateQuestionId: question.template_question_id,
      sectionLabel: section.label,
      questionPrompt: question.prompt,
      responseCount: question.response_count ?? question.responses?.length ?? 0,
      sentimentCounts: question.sentiment_counts ?? toSentimentCountSummary(undefined),
      responses: question.responses,
      averageQualitativeScore: question.average_qualitative_score,
    })),
  )
  const showTemplateLabel =
    new Set(openEndedQuestions.map((question) => question.sectionLabel)).size > 1
  const overallQualitativeVerdict =
    getResultsVerdictLabelForNormalizedScore(overallQualitativeScore)
  const totalOpenEndedResponses = openEndedQuestions.reduce(
    (total, question) => total + question.responseCount,
    0,
  )
  const totalSentimentCounts = openEndedQuestions.reduce(
    (totals, question) => {
      const counts = question.sentimentCounts ?? buildSentimentCounts(question.responses ?? [])

      return {
        positive: totals.positive + counts.positive,
        neutral: totals.neutral + counts.neutral,
        negative: totals.negative + counts.negative,
      }
    },
    { positive: 0, neutral: 0, negative: 0 },
  )

  if (visibleSections.length === 0) {
    return (
      <section className="rounded-[1.25rem] border border-dashed border-border bg-background/60 px-5 py-10 text-sm text-muted-foreground">
        No template-based section data is available for the selected filters.
      </section>
    )
  }

  return (
    <>
      <div className="space-y-6">
        <div className="space-y-5">
          {visibleSections.map((section) => (
            <article
              key={`${section.label}-${section.template_id ?? 'template'}-${section.evaluator_source}`}
              className="overflow-hidden rounded-[1.25rem] border border-border bg-card shadow-sm"
            >
              <div className="flex flex-col gap-4 border-b border-border bg-primary/6 px-5 py-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-xl font-semibold tracking-tight text-foreground">
                      {section.label}
                    </h3>
                    {showSectionBadges ? (
                      <>
                        <Badge
                          variant="outline"
                          className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                        >
                          {formatApiEvaluatorSourceLabel(section.evaluator_source)}
                        </Badge>
                        <Badge
                          variant="outline"
                          className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                        >
                          {contextLabel(section.context_label)}
                        </Badge>
                      </>
                    ) : null}
                  </div>
                  {showTemplateName && section.template_name ? (
                    <p className="text-sm leading-6 text-muted-foreground">
                      {section.template_name}
                    </p>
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
                      Template {normalizedPage + 1} of {sections.length}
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
                {section.criteria.map((criterion, criterionIndex) => {
                  const criterionWeight = formatCriterionWeight(criterion.weight_pct)
                  const criterionVerdict = getResultsVerdictLabelForNativeScore(
                    criterion.average_score,
                    section.scale_max,
                  )

                  return (
                    <section
                      key={`${section.label}-${criterion.criterion_id}`}
                      className="rounded-xl border border-border/80 bg-background/70"
                    >
                      <div className="border-b border-border px-4 py-4">
                        <h4 className="text-lg font-semibold text-foreground">
                          {toRomanNumeral(criterionIndex + 1)}. {criterion.title}
                          {criterionWeight ? ` (${criterionWeight}%)` : ''}
                        </h4>
                      </div>

                      <div className="overflow-x-auto">
                        <Table>
                          <TableHeader className="bg-background/90">
                            <TableRow className="hover:bg-transparent">
                              <TableHead className="min-w-[24rem] px-4 py-3">Question</TableHead>
                              <TableHead className="w-[11rem] px-4 py-3 text-right">
                                Score
                              </TableHead>
                              <TableHead className="w-[12rem] px-4 py-3 text-right">
                                Rating
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {criterion.questions.map((question, questionIndex) => {
                              const questionVerdict = getResultsVerdictLabelForNativeScore(
                                question.average_score,
                                section.scale_max,
                              )

                              return (
                                <TableRow
                                  key={`${criterion.criterion_id}-${question.template_question_id ?? question.prompt}`}
                                >
                                  <TableCell className="px-4 py-4 text-sm leading-6 text-foreground">
                                    {questionIndex + 1}. {question.prompt}
                                  </TableCell>
                                  <TableCell className="px-4 py-4 text-right">
                                    <p className="text-sm font-semibold text-foreground">
                                      {formatResultsNativeScoreWithScale(
                                        question.average_score,
                                        section.scale_max,
                                      )}
                                    </p>
                                  </TableCell>
                                  <TableCell className="px-4 py-4 text-right">
                                    <p
                                      className={cn(
                                        'text-sm font-semibold',
                                        getResultsVerdictTextClasses(questionVerdict),
                                      )}
                                    >
                                      {questionVerdict ?? 'Not available'}
                                    </p>
                                  </TableCell>
                                </TableRow>
                              )
                            })}
                            <TableRow className="bg-primary/5 hover:bg-primary/5">
                              <TableCell className="px-4 py-4 text-right text-sm font-semibold text-foreground">
                                Section Rating Average
                              </TableCell>
                              <TableCell className="px-4 py-4 text-right">
                                <p className="text-sm font-semibold text-primary">
                                  {formatResultsNativeScoreWithScale(
                                    criterion.average_score,
                                    section.scale_max,
                                  )}
                                </p>
                              </TableCell>
                              <TableCell className="px-4 py-4 text-right">
                                <p
                                  className={cn(
                                    'text-sm font-semibold',
                                    getResultsVerdictTextClasses(criterionVerdict),
                                  )}
                                >
                                  {criterionVerdict ?? 'Not available'}
                                </p>
                              </TableCell>
                            </TableRow>
                          </TableBody>
                        </Table>
                      </div>
                    </section>
                  )
                })}
              </div>
            </article>
          ))}
        </div>

        <section className="overflow-hidden rounded-[1.25rem] border border-border bg-card shadow-sm">
          <div className="flex flex-col gap-3 border-b border-border bg-primary/8 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <h4 className="text-xl font-semibold tracking-tight text-foreground">
              Open-Ended Questions
            </h4>
            {showDetailedCommentsAction ? (
              <Button
                type="button"
                variant="ghost"
                size="md"
                onClick={() => setOpenDetailedComments(true)}
                disabled={totalOpenEndedResponses === 0}
                className="justify-start px-0 text-primary hover:bg-transparent hover:text-primary/90 disabled:bg-transparent"
              >
                View Detailed Comments
                <ChevronRight className="ml-1 size-4" />
              </Button>
            ) : null}
          </div>

          {openEndedQuestions.length === 0 ? (
            <div className="px-5 py-10 text-sm leading-7 text-muted-foreground">
              No open-ended questions are available for the current report view.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full border-collapse">
                <thead>
                  <tr className="border-b border-border bg-primary/5">
                    <th className="px-5 py-3 text-left text-sm font-semibold text-primary">
                      Comments
                    </th>
                    <th className="px-5 py-3 text-center text-sm font-semibold text-primary">
                      Positive
                    </th>
                    <th className="px-5 py-3 text-center text-sm font-semibold text-primary">
                      Neutral
                    </th>
                    <th className="px-5 py-3 text-center text-sm font-semibold text-primary">
                      Negative
                    </th>
                    <th className="px-5 py-3 text-center text-sm font-semibold text-primary">
                      Score
                    </th>
                    <th className="px-5 py-3 text-center text-sm font-semibold text-primary">
                      Result
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {openEndedQuestions.map((question, index) => {
                    const qualitativeVerdict = getResultsVerdictLabelForNormalizedScore(
                      question.averageQualitativeScore,
                    )
                    const counts =
                      question.sentimentCounts ?? buildSentimentCounts(question.responses ?? [])

                    return (
                      <tr
                        key={`${question.sectionLabel}-${question.questionPrompt}-${index}`}
                        className="border-t border-border align-top"
                      >
                        <td className="px-5 py-4 text-sm leading-7 text-foreground">
                          <div className="space-y-1.5">
                            {showTemplateLabel && showOpenEndedTemplateLabels ? (
                              <p className="text-xs font-medium text-muted-foreground">
                                Template: {question.sectionLabel}
                              </p>
                            ) : null}
                            <p>{question.questionPrompt}</p>
                          </div>
                        </td>
                        <td className="px-5 py-4 text-center text-sm font-semibold text-foreground">
                          {counts.positive}
                        </td>
                        <td className="px-5 py-4 text-center text-sm font-semibold text-foreground">
                          {counts.neutral}
                        </td>
                        <td className="px-5 py-4 text-center text-sm font-semibold text-foreground">
                          {counts.negative}
                        </td>
                        <td className="px-5 py-4 text-center text-sm font-semibold text-foreground">
                          {formatResultsQualitativeScore(question.averageQualitativeScore)}
                        </td>
                        <td
                          className={cn(
                            'px-5 py-4 text-center text-sm font-semibold',
                            getResultsVerdictTextClasses(qualitativeVerdict),
                          )}
                        >
                          {qualitativeVerdict ?? 'Not available'}
                        </td>
                      </tr>
                    )
                  })}
                  <tr className="border-t border-border bg-background/70">
                    <td className="px-5 py-4 text-right text-sm font-semibold text-foreground">
                      Comment Rating Average
                    </td>
                    <td className="px-5 py-4 text-center text-sm font-semibold text-foreground">
                      {totalSentimentCounts.positive}
                    </td>
                    <td className="px-5 py-4 text-center text-sm font-semibold text-foreground">
                      {totalSentimentCounts.neutral}
                    </td>
                    <td className="px-5 py-4 text-center text-sm font-semibold text-foreground">
                      {totalSentimentCounts.negative}
                    </td>
                    <td className="px-5 py-4 text-center text-base font-semibold text-primary">
                      {formatResultsQualitativeScore(overallQualitativeScore)}
                    </td>
                    <td
                      className={cn(
                        'px-5 py-4 text-center text-sm font-semibold',
                        getResultsVerdictTextClasses(overallQualitativeVerdict),
                      )}
                    >
                      {overallQualitativeVerdict ?? 'Not available'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {showDetailedCommentsAction && openDetailedComments ? (
        <ResultsOpenEndedResponsesModal
          open={openDetailedComments}
          onOpenChange={setOpenDetailedComments}
          questions={openEndedQuestions}
          queryKeyBase={openEndedResponsesQueryKeyBase}
          loadResponses={loadOpenEndedResponses}
        />
      ) : null}
    </>
  )
}

export function ResultsTemplateSummaryFooter({
  summary,
}: {
  summary: AnalysisTemplateDetailSummary
}): JSX.Element {
  const rows = [
    {
      title: `Overall Quantitative Score (${Math.round(summary.numerical_weight * 100)}%)`,
      score: formatNormalizedResultsScore(summary.overall_numerical_score),
      verdict: getResultsVerdictLabelForNormalizedScore(summary.overall_numerical_score),
      context: null,
      highlighted: false,
    },
    {
      title: `Overall Qualitative Score (${Math.round(summary.qualitative_weight * 100)}%)`,
      score: formatResultsQualitativeScore(summary.qualitative_score),
      verdict: getResultsVerdictLabelForNormalizedScore(summary.qualitative_score),
      context: (
        <span>
          Dominant sentiment:{' '}
          <span
            className={cn('font-semibold', getSentimentTextClassName(summary.dominant_sentiment))}
          >
            {formatSentimentLabel(summary.dominant_sentiment)}
          </span>
        </span>
      ),
      highlighted: false,
    },
    {
      title: 'Overall Evaluation Score',
      score: formatNormalizedResultsScore(summary.overall_evaluation_score),
      verdict: getResultsVerdictLabelForNormalizedScore(summary.overall_evaluation_score),
      context: null,
      highlighted: true,
    },
  ] as const

  return (
    <section className="overflow-hidden rounded-[1.25rem] border border-primary/25 bg-card shadow-sm">
      <div className="overflow-x-auto">
        <table className="min-w-full table-fixed border-collapse">
          <colgroup>
            <col />
            <col className="w-[10rem]" />
            <col className="w-[14rem]" />
          </colgroup>
          <thead>
            <tr className="border-b border-primary/15 bg-primary/6">
              <th className="px-5 py-4 text-left text-xl font-semibold tracking-tight text-primary">
                Evaluation Result
              </th>
              <th className="px-5 py-4 text-center text-sm font-semibold text-primary">Score</th>
              <th className="px-5 py-4 text-left text-sm font-semibold text-primary">Rating</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.title}
                className={cn(
                  'border-b border-border last:border-b-0',
                  row.highlighted && 'bg-primary text-primary-foreground',
                )}
              >
                <td className={cn('px-5 py-4', row.highlighted && 'text-right')}>
                  <div className="space-y-1">
                    <p
                      className={cn(
                        'text-sm font-semibold',
                        row.highlighted ? 'text-primary-foreground' : 'text-foreground',
                      )}
                    >
                      {row.title}
                    </p>
                    {row.context ? (
                      <p
                        className={cn(
                          'text-sm leading-6',
                          row.highlighted ? 'text-primary-foreground/85' : 'text-muted-foreground',
                        )}
                      >
                        {row.context}
                      </p>
                    ) : null}
                  </div>
                </td>
                <td
                  className={cn(
                    'px-5 py-4 text-center text-base font-semibold',
                    row.highlighted ? 'text-primary-foreground' : 'text-foreground',
                  )}
                >
                  {row.score}
                </td>
                <td className="px-5 py-4 text-sm font-semibold">
                  <span
                    className={cn(
                      row.highlighted
                        ? 'text-primary-foreground'
                        : getResultsVerdictTextClasses(row.verdict),
                    )}
                  >
                    {row.verdict ?? 'Not available'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
