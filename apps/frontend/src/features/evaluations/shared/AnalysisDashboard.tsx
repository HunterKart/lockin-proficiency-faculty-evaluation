import { useEffect, useState, useTransition, type JSX, type ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  ChartColumn,
  CheckCircle2,
  Info,
  LineChart,
  MessageSquareText,
  Users,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import type { EChartsOption } from 'echarts'
import type { CallbackDataParams } from 'echarts/types/dist/shared'

import type {
  AnalysisRunStatus,
  AnalysisDashboardTrendPoint,
  AnalysisResultPeriodRecordMetadata,
  DepartmentDashboardResponse,
  FacultyDashboardResponse,
  KeywordSummaryItem,
  SentimentDistributionItem,
  UniversityDashboardResponse,
} from '@/api/evaluations/analysis'
import MetricCard from '@/components/common/MetricCard'
import { OperationalDataEmptyState } from '@/components/common/OperationalDataEmptyState'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { SelectField, type SelectFieldOption } from '@/components/ui/select-field'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  AnalysisLoadingState,
  AnalysisSurfaceState,
  AnalysisWarningState,
} from '@/features/evaluations/shared/AnalysisSurfaceState'
import {
  dashboardAcademicYearFilterContainerClassName,
  dashboardControlBarContainerClassName,
  dashboardControlBarContentClassName,
  dashboardControlBarLeftGroupClassName,
  dashboardControlBarRightGroupClassName,
  dashboardEnabledTriggerClassName,
  dashboardFilterLabelClassName,
  dashboardPeriodFilterContainerClassName,
  dashboardSegmentedControlButtonClassName,
  dashboardSegmentedControlClassName,
  dashboardSemesterFilterContainerClassName,
  getDashboardTimeFilterTriggerClassName,
} from '@/features/evaluations/shared/dashboard-control-bar'
import {
  FEEDBACK_CLOUD_FILTER_OPTIONS,
  filterFeedbackCloudEntries,
  getFeedbackCloudAriaDescription,
  type FeedbackCloudFilter,
} from '@/features/evaluations/shared/feedback-cloud-filter'
import {
  formatAnalysisEmptyStateReason,
  formatAnalysisRunStatus,
  resolveAnalysisErrorMessage,
} from '@/features/evaluations/shared/analysis-contract'
import {
  buildTrendChartOption,
  computeWordCloudFontSize,
  formatDisplayedDashboardScore,
  WORD_CLOUD_MAX_SIZE,
  WORD_CLOUD_MIN_SIZE,
  type DashboardPalette,
  type TrendPoint,
  type WordCloudEntry,
} from '@/features/evaluations/shared/analysis-dashboard-visuals'
import ReactECharts from '@/lib/echarts/runtime'
import { loadWordCloudChart } from '@/lib/echarts/wordcloud'
import { cn } from '@/lib/utils'

type DashboardResponse =
  | FacultyDashboardResponse
  | DepartmentDashboardResponse
  | UniversityDashboardResponse

export type DashboardRoleVariant =
  | 'faculty'
  | 'department_self'
  | 'department_scope'
  | 'university'
  | 'university_department'

export type DashboardPeriodMode = 'current_period' | 'select_period'

export type DashboardPeriodControls = {
  mode: DashboardPeriodMode
  onModeChange: (value: DashboardPeriodMode) => void
  academicYearValue: string
  academicYearOptions: SelectFieldOption[]
  onAcademicYearChange: (value: string) => void
  semesterValue: string
  semesterOptions: SelectFieldOption[]
  onSemesterChange: (value: string) => void
  periodValue: string
  periodOptions: SelectFieldOption[]
  onPeriodChange: (value: string) => void
}

type AnalysisDashboardProps = {
  roleVariant: DashboardRoleVariant
  introDescription: string
  response?: DashboardResponse | null
  isLoading: boolean
  isError: boolean
  error: unknown
  showFilterMismatch: boolean
  emptyTitle: string
  errorTitle: string
  scopeControl?: ReactNode
  departmentControl?: ReactNode
  periodControls: DashboardPeriodControls
  warningAction?: ReactNode
  dividerTestId?: string
  neutralLegendTestId?: string
}

type SentimentItem = {
  label: string
  value: number
  tone: 'positive' | 'neutral' | 'negative'
}

const DEFAULT_PALETTE: DashboardPalette = {
  background: '#f5f7fb',
  card: '#ffffff',
  foreground: '#1f2937',
  muted: '#6b7280',
  border: '#d9e2f1',
  primary: '#365fb6',
  grid: '#e7edf5',
  positive: '#1f9d63',
  neutral: '#2563eb',
  negative: '#d2574a',
}

const DASHBOARD_SCORE_SCALE = 100

const WORD_CLOUD_LAYOUTS = [
  'left-[18%] top-[20%]',
  'left-[34%] top-[18%]',
  'left-[53%] top-[14%]',
  'left-[74%] top-[20%]',
  'left-[84%] top-[34%]',
  'left-[72%] top-[48%]',
  'left-[80%] top-[66%]',
  'left-[61%] top-[74%]',
  'left-[41%] top-[80%]',
  'left-[22%] top-[72%]',
  'left-[16%] top-[52%]',
  'left-[28%] top-[38%]',
  'left-[48%] top-[34%]',
  'left-[60%] top-[54%]',
  'left-[38%] top-[58%]',
  'left-[54%] top-[66%]',
  'left-[32%] top-[66%]',
  'left-[68%] top-[32%]',
  'left-[46%] top-[48%]',
  'left-[24%] top-[30%]',
]

function readCssColor(variableName: string, fallback: string): string {
  if (typeof window === 'undefined') {
    return fallback
  }

  const value = window
    .getComputedStyle(document.documentElement)
    .getPropertyValue(variableName)
    .trim()
  return value || fallback
}

function buildChartPalette(): DashboardPalette {
  return {
    background: readCssColor('--background', DEFAULT_PALETTE.background),
    card: readCssColor('--card', DEFAULT_PALETTE.card),
    foreground: readCssColor('--foreground', DEFAULT_PALETTE.foreground),
    muted: readCssColor('--muted-foreground', DEFAULT_PALETTE.muted),
    border: readCssColor('--border', DEFAULT_PALETTE.border),
    primary: readCssColor('--primary', DEFAULT_PALETTE.primary),
    grid: readCssColor('--border', DEFAULT_PALETTE.grid),
    positive: DEFAULT_PALETTE.positive,
    neutral: DEFAULT_PALETTE.neutral,
    negative: DEFAULT_PALETTE.negative,
  }
}

function useDashboardPalette(): DashboardPalette {
  const [palette, setPalette] = useState<DashboardPalette>(DEFAULT_PALETTE)

  useEffect(() => {
    const updatePalette = () => {
      setPalette(buildChartPalette())
    }

    updatePalette()

    if (typeof MutationObserver === 'undefined') {
      return undefined
    }

    const observer = new MutationObserver(() => {
      updatePalette()
    })

    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    })

    return () => {
      observer.disconnect()
    }
  }, [])

  return palette
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(value)
}

function toDashboardScore(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return null
  }
  return value * DASHBOARD_SCORE_SCALE
}

function formatDashboardScore(value: number | null | undefined): string {
  const scaledValue = toDashboardScore(value)
  if (scaledValue === null) {
    return '--'
  }
  return scaledValue.toFixed(1).replace(/\.0$/, '')
}

function formatDashboardDelta(
  currentScore: number | null | undefined,
  previousScore: number | null | undefined,
  hasPreviousTerm: boolean,
): string {
  const scaledCurrent = toDashboardScore(currentScore)
  const scaledPrevious = toDashboardScore(previousScore)
  if (!hasPreviousTerm || scaledCurrent === null || scaledPrevious === null) {
    return 'No prior term'
  }

  const delta = scaledCurrent - scaledPrevious
  const formatted = Math.abs(delta).toFixed(1).replace(/\.0$/, '')
  return delta >= 0 ? `+${formatted}` : `-${formatted}`
}

function normalizeAssessmentPeriodLabel(value: string | null | undefined): string {
  if (!value) {
    return ''
  }

  const normalized = value.trim().toLowerCase()
  if (normalized === 'final' || normalized === 'finals') {
    return 'Finals'
  }
  if (normalized === 'midterm') {
    return 'Midterm'
  }
  return value.trim()
}

function shortenSchoolYearLabel(value: string | null | undefined): string {
  if (!value) {
    return 'Unknown'
  }
  const digits = value.match(/\d{4}/g)
  if (!digits || digits.length < 2) {
    return value.replace(/^AY\s+/i, '').trim()
  }
  return `${digits[0]}-${digits[1].slice(-2)}`
}

function shortenSemesterLabel(value: string | null | undefined): string {
  if (!value) {
    return 'Unknown'
  }
  if (/1st/i.test(value)) return '1st Sem'
  if (/2nd/i.test(value)) return '2nd Sem'
  if (/summer/i.test(value)) return 'Summer'
  return value
}

function formatTrendPointLabel(period: AnalysisResultPeriodRecordMetadata): string {
  return `${shortenSchoolYearLabel(period.school_year_label)} · ${shortenSemesterLabel(period.semester)}`
}

function formatTrendPointFullLabel(period: AnalysisResultPeriodRecordMetadata): string {
  const parts = [
    period.school_year_label,
    period.semester,
    period.assessment_period_label ?? normalizeAssessmentPeriodLabel(period.assessment_period),
  ].filter((value): value is string => Boolean(value && value.trim().length > 0))

  return parts.length > 0 ? parts.join(' · ') : 'Selected period'
}

function normalizeSentiments(items: SentimentDistributionItem[]): SentimentItem[] {
  const counts = new Map(items.map((item) => [item.label, item.count]))
  return [
    { label: 'Positive', value: counts.get('positive') ?? 0, tone: 'positive' as const },
    { label: 'Neutral', value: counts.get('neutral') ?? 0, tone: 'neutral' as const },
    { label: 'Negative', value: counts.get('negative') ?? 0, tone: 'negative' as const },
  ]
}

function resolveFeedbackTone(items: SentimentDistributionItem[]): string {
  const normalized = normalizeSentiments(items)
  const positive = normalized[0].value
  const neutral = normalized[1].value
  const negative = normalized[2].value
  const total = positive + neutral + negative

  if (total === 0) {
    return 'No feedback yet'
  }

  const positiveShare = positive / total
  const negativeShare = negative / total
  const largest = Math.max(positive, neutral, negative)
  const hasMajority = largest / total >= 0.5

  if (positiveShare >= 0.65) {
    return 'Dominantly Positive'
  }
  if (negativeShare >= 0.65) {
    return 'Mostly Negative'
  }
  if (positive === largest && positiveShare >= 0.5) {
    return 'Mixed, leaning positive'
  }
  if (negative === largest && negativeShare >= 0.5) {
    return 'Mixed, leaning negative'
  }
  if (neutral === largest || !hasMajority) {
    return 'Mostly Neutral'
  }
  return 'Mostly Neutral'
}

function toTrendPoints(trendPoints: AnalysisDashboardTrendPoint[]): TrendPoint[] {
  return trendPoints
    .filter((item): item is AnalysisDashboardTrendPoint & { overall_score: number } => {
      return typeof item.overall_score === 'number'
    })
    .map((item) => ({
      label: formatTrendPointLabel(item.period),
      fullLabel: formatTrendPointFullLabel(item.period),
      score: toDashboardScore(item.overall_score) ?? 0,
      deltaFromPreviousTermPp: item.delta_from_previous_term_pp,
      comparisonState: item.comparison_state,
    }))
}

function toInsightItems(
  items: Array<{ criterion_title: string | null; criterion_id: number }>,
): string[] {
  return items.map((item) => item.criterion_title?.trim() || `Criterion ${item.criterion_id}`)
}

function toWordCloudEntries(items: KeywordSummaryItem[]): WordCloudEntry[] {
  return items.slice(0, 40).map((item) => ({
    text: item.normalized_keyphrase,
    value: item.frequency,
    sentiment:
      item.sentiment_label === 'positive' || item.sentiment_label === 'negative'
        ? item.sentiment_label
        : 'neutral',
  }))
}

function resolveWordColor(
  sentiment: WordCloudEntry['sentiment'],
  palette: DashboardPalette,
): string {
  if (sentiment === 'positive') return palette.positive
  if (sentiment === 'negative') return palette.negative
  return palette.neutral
}

function getWordToneClassName(sentiment: WordCloudEntry['sentiment']): string {
  if (sentiment === 'positive') return 'text-emerald-500 dark:text-emerald-300'
  if (sentiment === 'negative') return 'text-rose-500 dark:text-rose-300'
  return 'text-sky-500 dark:text-sky-300'
}

function getFeedbackCloudEmptyCopy(filter: FeedbackCloudFilter): {
  title: string
  description: string
} {
  if (filter === 'overall') {
    return {
      title: 'No feedback themes available yet',
      description: 'No meaningful recurring keywords are available for this selection.',
    }
  }

  return {
    title: `No ${filter} feedback themes available yet`,
    description: `No meaningful recurring ${filter} keywords are available for this selection.`,
  }
}

function isJsdomRuntime(): boolean {
  return typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes('jsdom')
}

function supportsChartRuntime(): boolean {
  if (typeof window === 'undefined') {
    return false
  }

  return !isJsdomRuntime()
}

function supportsWordCloudRuntime(): boolean {
  if (!supportsChartRuntime()) {
    return false
  }

  return typeof HTMLCanvasElement !== 'undefined' && 'getContext' in HTMLCanvasElement.prototype
}

function getNumericChartValue(params: CallbackDataParams): number | null {
  if (typeof params.value === 'number') {
    return params.value
  }

  if (Array.isArray(params.value)) {
    const numericValue = params.value.find((value) => typeof value === 'number')
    return typeof numericValue === 'number' ? numericValue : null
  }

  return null
}

function buildSentimentChartOption(
  palette: DashboardPalette,
  sentiments: SentimentItem[],
  ariaDescription: string,
): EChartsOption {
  return {
    backgroundColor: 'transparent',
    animationDuration: 220,
    animationDurationUpdate: 220,
    aria: {
      enabled: true,
      description: ariaDescription,
    },
    grid: {
      left: 18,
      right: 18,
      top: 24,
      bottom: 12,
      containLabel: true,
    },
    tooltip: {
      trigger: 'item',
      backgroundColor: 'rgba(15, 23, 42, 0.92)',
      borderWidth: 0,
      padding: 12,
      textStyle: {
        color: '#f8fafc',
        fontFamily: 'Satoshi, sans-serif',
      },
      formatter: (params: unknown) => {
        const data = (params as { data?: { name?: string; value?: number } }).data
        if (!data?.name || typeof data.value !== 'number') {
          return ''
        }
        return `<strong>${data.name}</strong><br />${formatNumber(data.value)} respondents`
      },
    },
    xAxis: {
      type: 'category',
      data: sentiments.map((item) => item.label),
      axisTick: {
        show: false,
      },
      axisLine: {
        lineStyle: {
          color: palette.border,
        },
      },
      axisLabel: {
        color: palette.muted,
        margin: 16,
        fontFamily: 'Satoshi, sans-serif',
      },
    },
    yAxis: {
      type: 'value',
      axisLine: {
        show: false,
      },
      axisTick: {
        show: false,
      },
      splitLine: {
        lineStyle: {
          color: palette.grid,
        },
      },
      axisLabel: {
        color: palette.muted,
        fontFamily: 'Satoshi, sans-serif',
      },
    },
    series: [
      {
        type: 'bar',
        barWidth: '34%',
        data: sentiments.map((item) => ({
          name: item.label,
          value: item.value,
          itemStyle: {
            color:
              item.tone === 'positive'
                ? palette.positive
                : item.tone === 'negative'
                  ? palette.negative
                  : palette.neutral,
            borderRadius: [12, 12, 0, 0] as [number, number, number, number],
          },
        })),
        label: {
          show: true,
          position: 'top',
          color: palette.foreground,
          fontFamily: 'Satoshi, sans-serif',
          formatter: (params: CallbackDataParams) => {
            const value = getNumericChartValue(params)
            return value === null ? '' : formatNumber(value)
          },
        },
      },
    ],
  }
}

function buildWordCloudOption(
  palette: DashboardPalette,
  entries: WordCloudEntry[],
  filter: FeedbackCloudFilter,
  subject: string,
): EChartsOption {
  const filteredEntries = filterFeedbackCloudEntries(entries, filter)

  return {
    backgroundColor: 'transparent',
    animationDuration: 220,
    animationDurationUpdate: 220,
    aria: {
      enabled: true,
      description: getFeedbackCloudAriaDescription(filter, subject),
    },
    tooltip: {
      trigger: 'item',
      backgroundColor: 'rgba(15, 23, 42, 0.92)',
      borderWidth: 0,
      padding: 12,
      textStyle: {
        color: '#f8fafc',
        fontFamily: 'Satoshi, sans-serif',
      },
      formatter: (params: unknown) => {
        const data = (params as { data?: { name?: string; value?: number } }).data
        if (!data?.name || typeof data.value !== 'number') {
          return ''
        }
        return `<strong>${data.name}</strong><br />Theme frequency: ${formatNumber(data.value)}`
      },
    },
    series: [
      {
        type: 'wordCloud',
        shape: 'circle',
        left: 'center',
        top: 'center',
        width: '95%',
        height: '95%',
        sizeRange: [WORD_CLOUD_MIN_SIZE, WORD_CLOUD_MAX_SIZE],
        rotationRange: [0, 0],
        rotationStep: 45,
        gridSize: 18,
        drawOutOfBound: false,
        textStyle: {
          fontFamily: 'Satoshi, sans-serif',
          fontWeight: '700',
        },
        emphasis: {
          focus: 'self',
          textStyle: {
            textShadowBlur: 12,
            textShadowColor: `${palette.primary}55`,
          },
        },
        data: filteredEntries.map((entry) => ({
          name: entry.text,
          value: entry.value,
          textStyle: {
            color: resolveWordColor(entry.sentiment, palette),
            fontSize: computeWordCloudFontSize(filteredEntries, entry.value),
          },
        })),
      },
    ] as EChartsOption['series'],
  }
}

function getOverallMetricTitle(roleVariant: DashboardRoleVariant): string {
  if (roleVariant === 'department_scope' || roleVariant === 'university_department') {
    return 'Overall Department Rating'
  }
  if (roleVariant === 'university') {
    return 'Overall University Rating'
  }
  return 'Overall Evaluation Score'
}

function getPerformanceLegendLabel(roleVariant: DashboardRoleVariant): string {
  if (roleVariant === 'department_scope' || roleVariant === 'university_department') {
    return 'Department Rating'
  }
  if (roleVariant === 'university') {
    return 'University Rating'
  }
  return 'Evaluation Score'
}

function getAnalyticsTitle(
  roleVariant: DashboardRoleVariant,
  chartView: 'performance_trends' | 'sentiment_breakdown',
): string {
  if (chartView === 'performance_trends') {
    if (roleVariant === 'department_scope' || roleVariant === 'university_department') {
      return 'Department Performance Trends'
    }
    if (roleVariant === 'university') {
      return 'University Performance Trends'
    }
    return 'Performance Trends'
  }

  if (roleVariant === 'department_scope' || roleVariant === 'university_department') {
    return 'Department Sentiment Distribution'
  }
  if (roleVariant === 'university') {
    return 'University Sentiment Distribution'
  }
  return 'Sentiment Distribution'
}

function getAnalyticsDescription(
  roleVariant: DashboardRoleVariant,
  chartView: 'performance_trends' | 'sentiment_breakdown',
): string {
  if (chartView === 'performance_trends') {
    if (roleVariant === 'department_scope' || roleVariant === 'university_department') {
      return "Track how the department's aggregated rating changed across academic periods."
    }
    if (roleVariant === 'university') {
      return 'Track how the institutional rating changed across academic periods.'
    }
    return 'Track how your evaluation score changed across academic periods.'
  }

  if (roleVariant === 'department_scope' || roleVariant === 'university_department') {
    return 'Review how department feedback is distributed across positive, neutral, and negative sentiment.'
  }
  if (roleVariant === 'university') {
    return 'Review how institutional feedback is distributed across positive, neutral, and negative sentiment.'
  }
  return 'Review how your feedback is distributed across positive, neutral, and negative sentiment.'
}

function getWordCloudSubject(roleVariant: DashboardRoleVariant): string {
  if (roleVariant === 'department_scope' || roleVariant === 'university_department') {
    return 'department feedback themes'
  }
  if (roleVariant === 'university') {
    return 'university feedback themes'
  }
  if (roleVariant === 'department_self') {
    return 'personal feedback themes'
  }
  return 'feedback themes'
}

function getTrendAriaDescription(roleVariant: DashboardRoleVariant): string {
  if (roleVariant === 'department_scope' || roleVariant === 'university_department') {
    return 'Bar and line chart showing department ratings across academic periods.'
  }
  if (roleVariant === 'university') {
    return 'Bar and line chart showing university ratings across academic periods.'
  }
  return 'Bar and line chart showing evaluation scores across academic periods.'
}

function getSentimentAriaDescription(roleVariant: DashboardRoleVariant): string {
  if (roleVariant === 'department_scope' || roleVariant === 'university_department') {
    return 'Bar chart showing department sentiment distribution.'
  }
  if (roleVariant === 'university') {
    return 'Bar chart showing university sentiment distribution.'
  }
  return 'Bar chart showing personal sentiment distribution.'
}

function getWarningDescription(runStatus: AnalysisRunStatus | null | undefined): string {
  const statusLabel = formatAnalysisRunStatus(runStatus)
  return `The selected period's analysis run is ${statusLabel.toLowerCase()}. Treat these dashboard results as advisory until the run is fully reviewed.`
}

function formatDashboardEmptyDescription(reason: string | null | undefined): string {
  if (reason === 'no_results_for_filter') {
    return 'No dashboard results match the selected time filters.'
  }
  return formatAnalysisEmptyStateReason(reason as never)
}

type InsightCardProps = {
  title: string
  items: string[]
  icon: LucideIcon
  tone: 'positive' | 'negative'
}

function InsightCard({ title, items, icon: Icon, tone }: InsightCardProps): JSX.Element {
  const isPositive = tone === 'positive'

  return (
    <div
      className={cn(
        'rounded-2xl border p-5 shadow-sm',
        isPositive
          ? 'border-emerald-200 bg-emerald-50/80 dark:border-emerald-500/25 dark:bg-emerald-500/10'
          : 'border-rose-200 bg-rose-50/80 dark:border-rose-500/25 dark:bg-rose-500/10',
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <p
            className={cn(
              'text-xs font-semibold uppercase tracking-[0.14em]',
              isPositive
                ? 'text-emerald-700 dark:text-emerald-300'
                : 'text-rose-700 dark:text-rose-300',
            )}
          >
            {title}
          </p>
        </div>
        <span
          className={cn(
            'inline-flex size-9 items-center justify-center rounded-full border',
            isPositive
              ? 'border-emerald-200 bg-white text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-200'
              : 'border-rose-200 bg-white text-rose-700 dark:border-rose-400/20 dark:bg-rose-400/10 dark:text-rose-200',
          )}
        >
          <Icon className="size-4" />
        </span>
      </div>
      <ul className="mt-4 space-y-2.5 text-sm text-foreground">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className={cn(
                'mt-2 size-1.5 rounded-full',
                isPositive ? 'bg-emerald-500' : 'bg-rose-500',
              )}
            />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function LegendDot({
  colorClassName,
  label,
  testId,
}: {
  colorClassName: string
  label: string
  testId?: string
}): JSX.Element {
  return (
    <span
      data-testid={testId}
      className="inline-flex items-center gap-2 text-xs font-medium tracking-[0.08em] text-muted-foreground uppercase"
    >
      <span aria-hidden="true" className={cn('size-2.5 rounded-full', colorClassName)} />
      {label}
    </span>
  )
}

function WordCloudFallback({
  entries,
  filter,
  subject,
}: {
  entries: WordCloudEntry[]
  filter: FeedbackCloudFilter
  subject: string
}): JSX.Element {
  const filteredEntries = filterFeedbackCloudEntries(entries, filter)
  const emptyCopy = getFeedbackCloudEmptyCopy(filter)

  if (filteredEntries.length === 0) {
    return (
      <div
        aria-label={getFeedbackCloudAriaDescription(filter, subject)}
        className="flex h-full w-full items-center justify-center rounded-[1rem]"
      >
        <OperationalDataEmptyState
          title={emptyCopy.title}
          description={emptyCopy.description}
          icon={<MessageSquareText className="size-5" aria-hidden="true" />}
          className="max-w-lg gap-2 px-6 py-8"
        />
      </div>
    )
  }

  return (
    <div
      aria-label={getFeedbackCloudAriaDescription(filter, subject)}
      className="relative h-full w-full overflow-hidden rounded-[1rem]"
    >
      {filteredEntries.map((entry, index) => (
        <span
          key={`${entry.text}-${index}`}
          className={cn(
            'absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap font-semibold tracking-tight',
            WORD_CLOUD_LAYOUTS[index % WORD_CLOUD_LAYOUTS.length],
            getWordToneClassName(entry.sentiment),
          )}
          style={{
            fontSize: `${computeWordCloudFontSize(filteredEntries, entry.value)}px`,
            lineHeight: 1,
          }}
        >
          {entry.text}
        </span>
      ))}
    </div>
  )
}

function PerformanceTrendFallback({ trendPoints }: { trendPoints: TrendPoint[] }): JSX.Element {
  return (
    <div
      aria-label="Performance trends fallback"
      className="flex h-full flex-col justify-between gap-4 rounded-[1rem] border border-dashed border-border/70 bg-background/70 p-4"
    >
      <div className="space-y-2">
        <p className="text-sm font-medium text-foreground">Trend summary</p>
        <p className="text-sm text-muted-foreground">
          Chart rendering is unavailable in this environment, so the recent score history is shown
          as a compact list.
        </p>
      </div>
      <div className="space-y-3">
        {trendPoints.map((point) => (
          <div
            key={point.fullLabel}
            className="grid grid-cols-[8.5rem_1fr_auto] items-center gap-3"
          >
            <span className="text-sm text-muted-foreground">{point.label}</span>
            <div className="h-2 rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${Math.max(point.score, 6)}%` }}
              />
            </div>
            <span className="text-sm font-medium text-foreground">
              {formatDisplayedDashboardScore(point.score)}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function SentimentBreakdownFallback({ sentiments }: { sentiments: SentimentItem[] }): JSX.Element {
  return (
    <div
      aria-label="Sentiment breakdown fallback"
      className="grid h-full gap-3 rounded-[1rem] border border-dashed border-border/70 bg-background/70 p-4 sm:grid-cols-3"
    >
      {sentiments.map((item) => (
        <div
          key={item.label}
          className="flex flex-col justify-between rounded-2xl border border-border/70 bg-card/90 p-4"
        >
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">{item.label}</p>
            <p className="text-xs text-muted-foreground">Respondent count</p>
          </div>
          <p
            className={cn(
              'mt-6 text-3xl font-semibold tracking-tight',
              item.tone === 'positive'
                ? 'text-emerald-600 dark:text-emerald-300'
                : item.tone === 'negative'
                  ? 'text-rose-600 dark:text-rose-300'
                  : 'text-sky-600 dark:text-sky-300',
            )}
          >
            {formatNumber(item.value)}
          </p>
        </div>
      ))}
    </div>
  )
}

export function AnalysisDashboard({
  roleVariant,
  introDescription,
  response,
  isLoading,
  isError,
  error,
  showFilterMismatch,
  emptyTitle,
  errorTitle,
  scopeControl,
  departmentControl,
  periodControls,
  warningAction,
  dividerTestId,
  neutralLegendTestId,
}: AnalysisDashboardProps): JSX.Element {
  const palette = useDashboardPalette()
  const [chartView, setChartView] = useState<'performance_trends' | 'sentiment_breakdown'>(
    'performance_trends',
  )
  const [feedbackCloudFilter, setFeedbackCloudFilter] = useState<FeedbackCloudFilter>('overall')
  const [wordCloudReady, setWordCloudReady] = useState(false)
  const [trendNoticeOpen, setTrendNoticeOpen] = useState(false)
  const [, startChartTransition] = useTransition()

  const canRenderCharts = supportsChartRuntime()
  const isCurrentPeriod = periodControls.mode === 'current_period'
  const hasAvailablePeriods = periodControls.academicYearOptions.length > 0
  const academicYearDisabled = isCurrentPeriod || !hasAvailablePeriods
  const semesterDisabled = isCurrentPeriod || periodControls.semesterOptions.length === 0
  const periodDisabled = isCurrentPeriod || periodControls.periodOptions.length === 0
  const academicYearTriggerClassName = getDashboardTimeFilterTriggerClassName(academicYearDisabled)
  const semesterTriggerClassName = getDashboardTimeFilterTriggerClassName(semesterDisabled)
  const periodTriggerClassName = getDashboardTimeFilterTriggerClassName(periodDisabled)
  const academicYearPlaceholder = hasAvailablePeriods
    ? 'Select Academic Year'
    : 'No Academic Years Available'
  const semesterPlaceholder =
    periodControls.semesterOptions.length > 0 ? 'Select Semester' : 'No Semesters Available'
  const periodPlaceholder =
    periodControls.periodOptions.length > 0 ? 'Select Period' : 'No Periods Available'

  useEffect(() => {
    if (!supportsWordCloudRuntime()) {
      setWordCloudReady(false)
      return undefined
    }

    let cancelled = false

    void loadWordCloudChart()
      .then(() => {
        if (!cancelled) {
          setWordCloudReady(true)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setWordCloudReady(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  const trendPoints = toTrendPoints(response?.collections.trend_points ?? [])
  const sentiments = normalizeSentiments(response?.collections.sentiment_distribution ?? [])
  const strengths = toInsightItems(response?.collections.strengths ?? [])
  const concerns = toInsightItems(response?.collections.concerns ?? [])
  const wordCloudEntries = toWordCloudEntries(response?.collections.keyword_summary ?? [])
  const filteredWordCloudEntries = filterFeedbackCloudEntries(wordCloudEntries, feedbackCloudFilter)
  const feedbackSubject = getWordCloudSubject(roleVariant)
  const shouldShowWarning =
    response?.period.run_status != null && response.period.run_status !== 'completed'
  const metricCardBodyClassName = 'gap-3 py-4'

  useEffect(() => {
    setTrendNoticeOpen(trendPoints.length === 1)
  }, [response?.period.period_id, trendPoints.length])

  const performanceLegend = (
    <LegendDot colorClassName="bg-primary" label={getPerformanceLegendLabel(roleVariant)} />
  )

  return (
    <div className="space-y-6 pb-8">
      <PageSectionIntro
        eyebrow="Dashboard"
        title="Evaluation Results"
        description={introDescription}
        titleClassName="text-3xl font-semibold tracking-tight sm:text-4xl"
        descriptionClassName="max-w-4xl text-base text-muted-foreground sm:text-lg"
        className="space-y-4"
      />

      <section className={dashboardControlBarContainerClassName}>
        <div className={dashboardControlBarContentClassName}>
          <div className={dashboardControlBarLeftGroupClassName}>
            {scopeControl}

            <div
              role="radiogroup"
              aria-label="Period Mode"
              className={dashboardSegmentedControlClassName}
            >
              {[
                { value: 'current_period', label: 'Current Period' },
                { value: 'select_period', label: 'Select Period' },
              ].map((option) => {
                const isActive = periodControls.mode === option.value

                return (
                  <Button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    variant="ghost"
                    size="md"
                    onClick={() => periodControls.onModeChange(option.value as DashboardPeriodMode)}
                    className={cn(
                      dashboardSegmentedControlButtonClassName,
                      isActive
                        ? 'bg-primary text-primary-foreground hover:bg-primary/95'
                        : 'text-muted-foreground hover:bg-background/85 hover:text-foreground',
                    )}
                  >
                    {option.label}
                  </Button>
                )
              })}
            </div>
          </div>

          <div className={dashboardControlBarRightGroupClassName}>
            {departmentControl}

            <SelectField
              id="dashboard-academic-year"
              label="Academic Year"
              value={periodControls.academicYearValue}
              onValueChange={periodControls.onAcademicYearChange}
              options={periodControls.academicYearOptions}
              placeholder={academicYearPlaceholder}
              disabled={academicYearDisabled}
              containerClassName={dashboardAcademicYearFilterContainerClassName}
              labelClassName={dashboardFilterLabelClassName}
              triggerClassName={academicYearTriggerClassName}
            />
            <SelectField
              id="dashboard-semester"
              label="Semester"
              value={periodControls.semesterValue}
              onValueChange={periodControls.onSemesterChange}
              options={periodControls.semesterOptions}
              placeholder={semesterPlaceholder}
              disabled={semesterDisabled}
              containerClassName={dashboardSemesterFilterContainerClassName}
              labelClassName={dashboardFilterLabelClassName}
              triggerClassName={semesterTriggerClassName}
            />
            <SelectField
              id="dashboard-period"
              label="Period"
              value={periodControls.periodValue}
              onValueChange={periodControls.onPeriodChange}
              options={periodControls.periodOptions}
              placeholder={periodPlaceholder}
              disabled={periodDisabled}
              containerClassName={dashboardPeriodFilterContainerClassName}
              labelClassName={dashboardFilterLabelClassName}
              triggerClassName={periodTriggerClassName}
            />
          </div>
        </div>
      </section>

      {isLoading && !response ? (
        <AnalysisLoadingState label="Loading the evaluation dashboard." />
      ) : null}

      {isError ? (
        <AnalysisSurfaceState
          title={errorTitle}
          description={resolveAnalysisErrorMessage(
            error,
            'Try again after confirming the analysis pipeline is enabled for your environment.',
          )}
          tone="error"
        />
      ) : null}

      {shouldShowWarning && response ? (
        <AnalysisWarningState
          title="These results may be incomplete"
          description={getWarningDescription(response.period.run_status)}
          action={warningAction}
        />
      ) : null}

      {showFilterMismatch ? (
        <AnalysisSurfaceState
          title="No dashboard results match this period selection"
          description="Adjust the academic year, semester, or assessment period filters to load an available dashboard snapshot."
        />
      ) : null}

      {response?.empty_state.is_empty ? (
        <AnalysisSurfaceState
          title={emptyTitle}
          description={formatDashboardEmptyDescription(response.empty_state.reason)}
        />
      ) : null}

      {response && !response.empty_state.is_empty && !showFilterMismatch ? (
        <>
          <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              title={getOverallMetricTitle(roleVariant)}
              value={formatDashboardScore(response.summary.overall_score)}
              icon={
                roleVariant === 'faculty' || roleVariant === 'department_self' ? (
                  <Info className="size-5 text-primary" />
                ) : (
                  <Building2 className="size-5 text-primary" />
                )
              }
              accentClassName="bg-primary"
              iconContainerClassName="bg-primary/12"
              valueClassName="text-[2.35rem] leading-none sm:text-[2.5rem]"
              bodyClassName={metricCardBodyClassName}
            />
            <MetricCard
              title="Change from Previous Term"
              value={formatDashboardDelta(
                response.summary.overall_score,
                response.summary.previous_term_overall_score,
                response.summary.has_previous_term,
              )}
              icon={<ArrowUpRight className="size-5 text-emerald-600" />}
              accentClassName="bg-emerald-500"
              iconContainerClassName="bg-emerald-500/12"
              valueClassName="text-[2.1rem] leading-none text-emerald-700 dark:text-emerald-200 sm:text-[2.25rem]"
              bodyClassName={metricCardBodyClassName}
            />
            <MetricCard
              title="Feedback Tone"
              value={resolveFeedbackTone(response.collections.sentiment_distribution)}
              icon={<MessageSquareText className="size-5 text-amber-600" />}
              accentClassName="bg-amber-500"
              iconContainerClassName="bg-amber-500/14"
              valueClassName="text-[1.7rem] leading-tight sm:text-[1.85rem]"
              bodyClassName={metricCardBodyClassName}
            />
            <MetricCard
              title="Response Count"
              value={formatNumber(response.summary.response_count)}
              icon={<Users className="size-5 text-sky-600" />}
              accentClassName="bg-sky-500"
              iconContainerClassName="bg-sky-500/14"
              valueClassName="text-[2.35rem] leading-none sm:text-[2.5rem]"
              bodyClassName={metricCardBodyClassName}
            />
          </section>

          <section className="rounded-[1.75rem] border border-border bg-card p-5 shadow-sm sm:p-6">
            <Tabs
              value={chartView}
              onValueChange={(value) => {
                startChartTransition(() => {
                  setChartView(value as 'performance_trends' | 'sentiment_breakdown')
                })
              }}
            >
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-4">
                    <h3 className="text-2xl font-semibold tracking-tight text-foreground">
                      {getAnalyticsTitle(roleVariant, chartView)}
                    </h3>
                    {chartView === 'performance_trends' ? (
                      performanceLegend
                    ) : (
                      <div className="flex flex-wrap items-center gap-4">
                        <LegendDot colorClassName="bg-emerald-500" label="Positive" />
                        <LegendDot colorClassName="bg-sky-500" label="Neutral" />
                        <LegendDot colorClassName="bg-rose-500" label="Negative" />
                      </div>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {getAnalyticsDescription(roleVariant, chartView)}
                  </p>
                  {chartView === 'performance_trends' && trendPoints.length === 1 ? (
                    <Collapsible
                      open={trendNoticeOpen}
                      onOpenChange={setTrendNoticeOpen}
                      className="flex flex-wrap items-start gap-3"
                    >
                      {trendNoticeOpen ? (
                        <div className="inline-flex max-w-xl items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-sm text-amber-950 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-100">
                          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                          <span>Not enough history to show a reliable trend yet.</span>
                        </div>
                      ) : null}
                      <CollapsibleTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2 text-xs font-semibold text-muted-foreground"
                        >
                          {trendNoticeOpen ? 'Hide notice' : 'Show notice'}
                        </Button>
                      </CollapsibleTrigger>
                    </Collapsible>
                  ) : null}
                </div>

                <TabsList className="w-full rounded-full border border-border bg-muted/40 p-1 lg:w-auto">
                  <TabsTrigger
                    value="performance_trends"
                    className="rounded-full px-4 py-2 data-[state=active]:text-primary"
                  >
                    <LineChart className="mr-2 size-4" />
                    Performance Trends
                  </TabsTrigger>
                  <TabsTrigger
                    value="sentiment_breakdown"
                    className="rounded-full px-4 py-2 data-[state=active]:text-primary"
                  >
                    <ChartColumn className="mr-2 size-4" />
                    Sentiment Breakdown
                  </TabsTrigger>
                </TabsList>
              </div>

              <TabsContent value="performance_trends" className="mt-6">
                <div className="rounded-[1.25rem] border border-border/80 bg-background/60 p-3 sm:p-4">
                  <div className="h-[300px] sm:h-[360px] lg:h-[420px]">
                    {canRenderCharts ? (
                      <ReactECharts
                        option={buildTrendChartOption(
                          palette,
                          trendPoints,
                          getTrendAriaDescription(roleVariant),
                        )}
                        opts={{ renderer: 'svg' }}
                        style={{ height: '100%', width: '100%' }}
                      />
                    ) : (
                      <PerformanceTrendFallback trendPoints={trendPoints} />
                    )}
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="sentiment_breakdown" className="mt-6">
                <div className="rounded-[1.25rem] border border-border/80 bg-background/60 p-3 sm:p-4">
                  <div className="h-[300px] sm:h-[360px] lg:h-[420px]">
                    {canRenderCharts ? (
                      <ReactECharts
                        option={buildSentimentChartOption(
                          palette,
                          sentiments,
                          getSentimentAriaDescription(roleVariant),
                        )}
                        opts={{ renderer: 'svg' }}
                        style={{ height: '100%', width: '100%' }}
                      />
                    ) : (
                      <SentimentBreakdownFallback sentiments={sentiments} />
                    )}
                  </div>
                </div>
              </TabsContent>
            </Tabs>
          </section>

          <section className="rounded-[1.75rem] border border-border bg-card p-5 shadow-sm sm:p-6">
            <div className="grid gap-6 xl:grid-cols-[minmax(0,0.82fr)_minmax(0,1.45fr)]">
              <div className="space-y-4">
                <div>
                  <h3 className="text-2xl font-semibold tracking-tight text-foreground">
                    Strength &amp; Concerns
                  </h3>
                  <p className="text-sm text-muted-foreground">Critical performance highlights</p>
                </div>
                <InsightCard
                  title="Strengths"
                  items={strengths}
                  icon={CheckCircle2}
                  tone="positive"
                />
                <InsightCard
                  title="Concerns"
                  items={concerns}
                  icon={AlertTriangle}
                  tone="negative"
                />
              </div>

              <div
                data-testid={dividerTestId}
                className="border-t border-border pt-6 xl:border-t-0 xl:border-l xl:pl-6 xl:pt-0"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-4">
                      <h3 className="text-2xl font-semibold tracking-tight text-foreground">
                        Feedback Cloud
                      </h3>
                      <div className="flex flex-wrap items-center gap-4">
                        <LegendDot colorClassName="bg-emerald-500" label="Positive" />
                        <LegendDot
                          colorClassName="bg-sky-500"
                          label="Neutral"
                          testId={neutralLegendTestId}
                        />
                        <LegendDot colorClassName="bg-rose-500" label="Negative" />
                      </div>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Thematic keyword cluster analysis
                    </p>
                  </div>

                  <Select
                    value={feedbackCloudFilter}
                    onValueChange={(value) => setFeedbackCloudFilter(value as FeedbackCloudFilter)}
                  >
                    <SelectTrigger
                      aria-label="Feedback Cloud Filter"
                      className={cn(
                        'w-full min-w-[10rem] shadow-sm lg:w-auto',
                        dashboardEnabledTriggerClassName,
                      )}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper" align="end">
                      {FEEDBACK_CLOUD_FILTER_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="mt-6 rounded-[1.25rem] border border-border/80 bg-background/60 p-3 sm:p-4">
                  <div className="h-[300px] sm:h-[340px] lg:h-[380px]">
                    {wordCloudReady && filteredWordCloudEntries.length > 0 ? (
                      <ReactECharts
                        option={buildWordCloudOption(
                          palette,
                          wordCloudEntries,
                          feedbackCloudFilter,
                          feedbackSubject,
                        )}
                        opts={{ renderer: 'svg' }}
                        style={{ height: '100%', width: '100%' }}
                      />
                    ) : (
                      <WordCloudFallback
                        entries={wordCloudEntries}
                        filter={feedbackCloudFilter}
                        subject={feedbackSubject}
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>
        </>
      ) : null}
    </div>
  )
}
