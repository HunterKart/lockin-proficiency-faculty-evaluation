import { useEffect, useState, useTransition, type JSX } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  ChartColumn,
  CheckCircle2,
  Info,
  LineChart,
  MessageSquareText,
  Users,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import type { EChartsOption } from 'echarts'
import ReactECharts from 'echarts-for-react'
import type { CallbackDataParams } from 'echarts/types/dist/shared'

import { PageSectionIntro } from '@/components/common/PageSectionIntro'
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
import { Button } from '@/components/ui/button'
import { SelectField, type SelectFieldOption } from '@/components/ui/select-field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'

type PeriodMode = 'current_period' | 'select_period'
type ChartView = 'performance_trends' | 'sentiment_breakdown'
type PeriodSelection = {
  academicYear: string
  semester: string
  period: string
}
type TrendPoint = {
  label: string
  score: number
  changeLabel: string
}
type SentimentItem = {
  label: string
  value: number
  tone: 'positive' | 'neutral' | 'negative'
}
type WordCloudEntry = {
  text: string
  value: number
  sentiment: 'positive' | 'neutral' | 'negative'
}
type TrendChartDatum = {
  name: string
  value: number
}
type SentimentChartDatum = {
  name: string
  value: number
  itemStyle: {
    color: string
    borderRadius: [number, number, number, number]
  }
}
type DashboardPalette = {
  background: string
  card: string
  foreground: string
  muted: string
  border: string
  primary: string
  grid: string
  positive: string
  neutral: string
  negative: string
}

const ACADEMIC_YEAR_OPTIONS: SelectFieldOption[] = [
  { value: 'ay-2025-2026', label: 'AY 2025-2026' },
  { value: 'ay-2024-2025', label: 'AY 2024-2025' },
  { value: 'ay-2023-2024', label: 'AY 2023-2024' },
  { value: 'ay-2022-2023', label: 'AY 2022-2023' },
]

const SEMESTER_OPTIONS: SelectFieldOption[] = [
  { value: 'second-semester', label: '2nd Semester' },
  { value: 'first-semester', label: '1st Semester' },
  { value: 'summer', label: 'Summer' },
]

const PERIOD_OPTIONS: SelectFieldOption[] = [
  { value: 'midterm', label: 'Midterm' },
  { value: 'final', label: 'Final' },
  { value: 'year-end', label: 'Year-End' },
]

const CURRENT_PERIOD_SELECTION: PeriodSelection = {
  academicYear: 'ay-2025-2026',
  semester: 'second-semester',
  period: 'midterm',
}

const PERFORMANCE_TRENDS: TrendPoint[] = [
  { label: '2020-21', score: 52.1, changeLabel: 'Baseline cycle' },
  { label: '2021-22', score: 58.6, changeLabel: '+12.5% vs previous cycle' },
  { label: '2022-23', score: 63.4, changeLabel: '+8.2% vs previous cycle' },
  { label: '2023-24', score: 67.1, changeLabel: '+5.8% vs previous cycle' },
  { label: '2024-25', score: 68.8, changeLabel: '+2.5% vs previous cycle' },
  { label: '2025-26', score: 70.5, changeLabel: '+2.4% vs previous cycle' },
]

const SENTIMENT_BREAKDOWN: SentimentItem[] = [
  { label: 'Positive', value: 824, tone: 'positive' },
  { label: 'Neutral', value: 311, tone: 'neutral' },
  { label: 'Negative', value: 113, tone: 'negative' },
]

const STRENGTHS = ['Course organization', 'Response time', 'Clarity of instruction']
const CONCERNS = ['Feedback delay', 'Accessibility', 'Instructional pacing']

const WORD_CLOUD_ENTRIES: WordCloudEntry[] = [
  { text: 'Engaging', value: 90, sentiment: 'positive' },
  { text: 'Inspiring', value: 74, sentiment: 'positive' },
  { text: 'Clear', value: 69, sentiment: 'positive' },
  { text: 'Helpful', value: 46, sentiment: 'positive' },
  { text: 'Organized', value: 34, sentiment: 'positive' },
  { text: 'Insightful', value: 28, sentiment: 'positive' },
  { text: 'Resourceful', value: 24, sentiment: 'positive' },
  { text: 'Demanding', value: 44, sentiment: 'neutral' },
  { text: 'Structured', value: 38, sentiment: 'neutral' },
  { text: 'Coursework', value: 22, sentiment: 'neutral' },
  { text: 'Pacing', value: 30, sentiment: 'negative' },
  { text: 'Late feedback', value: 36, sentiment: 'negative' },
]

const WORD_CLOUD_LAYOUTS: Record<WordCloudEntry['text'], string> = {
  Engaging: 'left-[37%] top-[38%]',
  Inspiring: 'left-[73%] top-[40%]',
  Clear: 'left-[79%] top-[62%]',
  Helpful: 'left-[55%] top-[14%]',
  Organized: 'left-[78%] top-[16%]',
  Insightful: 'left-[58%] top-[28%]',
  Resourceful: 'left-[49%] top-[72%]',
  Demanding: 'left-[33%] top-[54%]',
  Structured: 'left-[55%] top-[84%]',
  Coursework: 'left-[68%] top-[77%]',
  Pacing: 'left-[24%] top-[22%]',
  'Late feedback': 'left-[28%] top-[78%]',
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

function getWordCloudEntries(filter: FeedbackCloudFilter): WordCloudEntry[] {
  return filterFeedbackCloudEntries(WORD_CLOUD_ENTRIES, filter)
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

function isJsdomRuntime(): boolean {
  return typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes('jsdom')
}

function supportsChartRuntime(): boolean {
  if (typeof window === 'undefined') {
    return false
  }

  if (isJsdomRuntime()) {
    return false
  }

  return true
}

function supportsWordCloudRuntime(): boolean {
  if (!supportsChartRuntime()) {
    return false
  }

  return typeof HTMLCanvasElement !== 'undefined' && 'getContext' in HTMLCanvasElement.prototype
}

function buildTrendChartOption(palette: DashboardPalette): EChartsOption {
  const trendsByLabel = new Map(PERFORMANCE_TRENDS.map((point) => [point.label, point]))

  return {
    backgroundColor: 'transparent',
    animationDuration: 220,
    animationDurationUpdate: 220,
    aria: {
      enabled: true,
      description: 'Line chart showing evaluation scores across six academic periods.',
    },
    grid: {
      left: 18,
      right: 20,
      top: 24,
      bottom: 12,
      containLabel: true,
    },
    tooltip: {
      trigger: 'axis',
      backgroundColor: 'rgba(15, 23, 42, 0.92)',
      borderWidth: 0,
      padding: 12,
      textStyle: {
        color: '#f8fafc',
        fontFamily: 'Satoshi, sans-serif',
      },
      formatter: (params: unknown) => {
        const point = Array.isArray(params) ? params[0] : params
        const data = (point as { data?: TrendChartDatum }).data
        if (!data) return ''

        const trendPoint = trendsByLabel.get(data.name)
        if (!trendPoint) return ''

        return [
          `<div style="font-weight:700; margin-bottom:4px;">${trendPoint.label}</div>`,
          `<div>Evaluation score: <strong>${data.value.toFixed(1)}</strong></div>`,
          `<div style="color:#bfdbfe; margin-top:2px;">${trendPoint.changeLabel}</div>`,
        ].join('')
      },
    },
    xAxis: {
      type: 'category',
      data: PERFORMANCE_TRENDS.map((point) => point.label),
      boundaryGap: false,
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
        margin: 14,
        fontFamily: 'Satoshi, sans-serif',
      },
    },
    yAxis: {
      type: 'value',
      min: 40,
      max: 80,
      interval: 10,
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
        formatter: '{value}',
        fontFamily: 'Satoshi, sans-serif',
      },
    },
    series: [
      {
        type: 'line',
        smooth: 0.35,
        showSymbol: true,
        symbol: 'circle',
        symbolSize: 10,
        data: PERFORMANCE_TRENDS.map((point) => ({ name: point.label, value: point.score })),
        lineStyle: {
          width: 3,
          color: palette.primary,
        },
        itemStyle: {
          color: palette.primary,
          borderColor: palette.card,
          borderWidth: 2,
        },
        emphasis: {
          scale: true,
          itemStyle: {
            shadowBlur: 12,
            shadowColor: `${palette.primary}55`,
          },
        },
        areaStyle: {
          color: 'rgba(54, 95, 182, 0.08)',
        },
      },
    ],
  }
}

function buildSentimentChartOption(palette: DashboardPalette): EChartsOption {
  return {
    backgroundColor: 'transparent',
    animationDuration: 220,
    animationDurationUpdate: 220,
    aria: {
      enabled: true,
      description:
        'Bar chart showing how many student comments were classified as positive, neutral, and negative.',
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
        const data = (params as { data?: SentimentChartDatum }).data
        if (!data || data.value === undefined) return ''
        return `<strong>${data.name}</strong><br />${formatNumber(data.value)} respondents`
      },
    },
    xAxis: {
      type: 'category',
      data: SENTIMENT_BREAKDOWN.map((item) => item.label),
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
        data: SENTIMENT_BREAKDOWN.map((item) => ({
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
        emphasis: {
          itemStyle: {
            shadowBlur: 12,
            shadowColor: 'rgba(15, 23, 42, 0.14)',
          },
        },
      },
    ],
  }
}

function buildWordCloudOption(
  palette: DashboardPalette,
  feedbackCloudFilter: FeedbackCloudFilter,
): EChartsOption {
  return {
    backgroundColor: 'transparent',
    animationDuration: 220,
    animationDurationUpdate: 220,
    aria: {
      enabled: true,
      description: getFeedbackCloudAriaDescription(feedbackCloudFilter, 'feedback themes'),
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
        if (!data?.name || !data.value) return ''
        return `<strong>${data.name}</strong><br />Theme frequency: ${data.value}`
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
        sizeRange: [16, 64],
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
        data: getWordCloudEntries(feedbackCloudFilter).map((entry) => ({
          name: entry.text,
          value: entry.value,
          textStyle: {
            color: resolveWordColor(entry.sentiment, palette),
          },
        })),
      },
    ],
  }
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

type StatCardProps = {
  title: string
  value: string
  context?: string
  icon: LucideIcon
  accentClassName: string
  badgeClassName: string
  valueClassName?: string
}

function StatCard({
  title,
  value,
  context,
  icon: Icon,
  accentClassName,
  badgeClassName,
  valueClassName,
}: StatCardProps): JSX.Element {
  return (
    <article
      className={cn(
        'rounded-2xl border border-border bg-card p-5 shadow-sm transition-transform duration-200 ease-out hover:-translate-y-0.5 hover:shadow-md',
        accentClassName,
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <p className="max-w-[14rem] text-sm font-semibold text-foreground">{title}</p>
        <span
          className={cn(
            'inline-flex size-11 shrink-0 items-center justify-center rounded-xl border',
            badgeClassName,
          )}
        >
          <Icon className="size-5" />
        </span>
      </div>
      <div className="mt-6 space-y-2">
        <p className={cn('text-4xl font-semibold tracking-tight text-foreground', valueClassName)}>
          {value}
        </p>
        {context ? <p className="text-sm text-muted-foreground">{context}</p> : null}
      </div>
    </article>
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
  feedbackCloudFilter,
}: {
  feedbackCloudFilter: FeedbackCloudFilter
}): JSX.Element {
  const entries = getWordCloudEntries(feedbackCloudFilter)

  return (
    <div
      aria-label={getFeedbackCloudAriaDescription(feedbackCloudFilter, 'feedback themes')}
      className="relative h-full w-full overflow-hidden rounded-[1rem]"
    >
      {entries.map((entry) => (
        <span
          key={entry.text}
          className={cn(
            'absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap font-semibold tracking-tight',
            WORD_CLOUD_LAYOUTS[entry.text],
            getWordToneClassName(entry.sentiment),
          )}
          style={{
            fontSize: `${14 + Math.round(entry.value / 2.2)}px`,
            lineHeight: 1,
          }}
        >
          {entry.text}
        </span>
      ))}
    </div>
  )
}

function PerformanceTrendFallback(): JSX.Element {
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
        {PERFORMANCE_TRENDS.map((point) => (
          <div key={point.label} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-3">
            <span className="text-sm text-muted-foreground">{point.label}</span>
            <div className="h-2 rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${Math.max(point.score, 8)}%` }}
              />
            </div>
            <span className="text-sm font-medium text-foreground">{point.score.toFixed(1)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function SentimentBreakdownFallback(): JSX.Element {
  return (
    <div
      aria-label="Sentiment breakdown fallback"
      className="grid h-full gap-3 rounded-[1rem] border border-dashed border-border/70 bg-background/70 p-4 sm:grid-cols-3"
    >
      {SENTIMENT_BREAKDOWN.map((item) => (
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

export default function FacultyEvaluationResultsDashboard(): JSX.Element {
  const palette = useDashboardPalette()
  const [periodMode, setPeriodMode] = useState<PeriodMode>('current_period')
  const [chartView, setChartView] = useState<ChartView>('performance_trends')
  const [feedbackCloudFilter, setFeedbackCloudFilter] = useState<FeedbackCloudFilter>('overall')
  const [selectedPeriod, setSelectedPeriod] = useState<PeriodSelection>(CURRENT_PERIOD_SELECTION)
  const [wordCloudReady, setWordCloudReady] = useState(false)
  const [, startChartTransition] = useTransition()
  const canRenderCharts = supportsChartRuntime()
  const isCurrentPeriod = periodMode === 'current_period'
  const activeSelection = isCurrentPeriod ? CURRENT_PERIOD_SELECTION : selectedPeriod

  const performanceLegend = <LegendDot colorClassName="bg-primary" label="Evaluation Score" />
  const sentimentLegend = (
    <div className="flex flex-wrap items-center gap-4">
      <LegendDot colorClassName="bg-emerald-500" label="Positive" />
      <LegendDot colorClassName="bg-sky-500" label="Neutral" />
      <LegendDot colorClassName="bg-rose-500" label="Negative" />
    </div>
  )

  const timeFilterTriggerClassName = getDashboardTimeFilterTriggerClassName(isCurrentPeriod)

  useEffect(() => {
    if (!supportsWordCloudRuntime()) {
      setWordCloudReady(false)
      return undefined
    }

    let cancelled = false

    void import('echarts-wordcloud')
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

  return (
    <div className="space-y-6 pb-8">
      <PageSectionIntro
        eyebrow="Dashboard"
        title="Evaluation Results"
        description="A concise overview of instructional performance, student feedback, and evaluation insights."
        titleClassName="text-3xl font-semibold tracking-tight sm:text-4xl"
        descriptionClassName="max-w-4xl text-base text-muted-foreground sm:text-lg"
        className="space-y-4"
      />

      <section className={dashboardControlBarContainerClassName}>
        <div className={dashboardControlBarContentClassName}>
          <div className={dashboardControlBarLeftGroupClassName}>
            <div
              role="radiogroup"
              aria-label="Period Mode"
              className={dashboardSegmentedControlClassName}
            >
              {[
                { value: 'current_period', label: 'Current Period' },
                { value: 'select_period', label: 'Select Period' },
              ].map((option) => {
                const isActive = periodMode === option.value

                return (
                  <Button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    variant="ghost"
                    size="md"
                    onClick={() => setPeriodMode(option.value as PeriodMode)}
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
            <SelectField
              id="faculty-dashboard-academic-year"
              label="Academic Year"
              value={activeSelection.academicYear}
              onValueChange={(value) =>
                setSelectedPeriod((current) => ({ ...current, academicYear: value }))
              }
              options={ACADEMIC_YEAR_OPTIONS}
              placeholder="Select Academic Year"
              disabled={isCurrentPeriod}
              containerClassName={dashboardAcademicYearFilterContainerClassName}
              labelClassName={dashboardFilterLabelClassName}
              triggerClassName={timeFilterTriggerClassName}
            />
            <SelectField
              id="faculty-dashboard-semester"
              label="Semester"
              value={activeSelection.semester}
              onValueChange={(value) =>
                setSelectedPeriod((current) => ({ ...current, semester: value }))
              }
              options={SEMESTER_OPTIONS}
              placeholder="Select Semester"
              disabled={isCurrentPeriod}
              containerClassName={dashboardSemesterFilterContainerClassName}
              labelClassName={dashboardFilterLabelClassName}
              triggerClassName={timeFilterTriggerClassName}
            />
            <SelectField
              id="faculty-dashboard-period"
              label="Period"
              value={activeSelection.period}
              onValueChange={(value) =>
                setSelectedPeriod((current) => ({ ...current, period: value }))
              }
              options={PERIOD_OPTIONS}
              placeholder="Select Period"
              disabled={isCurrentPeriod}
              containerClassName={dashboardPeriodFilterContainerClassName}
              labelClassName={dashboardFilterLabelClassName}
              triggerClassName={timeFilterTriggerClassName}
            />
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Overall Evaluation Score"
          value="70.5"
          icon={Info}
          accentClassName="border-t-4 border-t-primary"
          badgeClassName="border-primary/15 bg-primary/10 text-primary dark:border-primary/20 dark:bg-primary/15 dark:text-primary"
          valueClassName="text-[2.8rem]"
        />
        <StatCard
          title="Change from Previous Term"
          value="+2.4%"
          icon={ArrowUpRight}
          accentClassName="border-t-4 border-t-emerald-500"
          badgeClassName="border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/25 dark:bg-emerald-500/12 dark:text-emerald-200"
          valueClassName="text-emerald-700 dark:text-emerald-200"
        />
        <StatCard
          title="Feedback Tone"
          value="Mixed, leaning positive"
          icon={MessageSquareText}
          accentClassName="border-t-4 border-t-amber-500"
          badgeClassName="border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/25 dark:bg-amber-500/12 dark:text-amber-200"
          valueClassName="text-[2rem] leading-tight"
        />
        <StatCard
          title="Response Count"
          value={formatNumber(1248)}
          icon={Users}
          accentClassName="border-t-4 border-t-sky-500"
          badgeClassName="border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/25 dark:bg-sky-500/12 dark:text-sky-200"
          valueClassName="text-[2.8rem]"
        />
      </section>

      <section className="rounded-[1.75rem] border border-border bg-card p-5 shadow-sm sm:p-6">
        <Tabs
          value={chartView}
          onValueChange={(value) => {
            startChartTransition(() => {
              setChartView(value as ChartView)
            })
          }}
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-4">
                <h3 className="text-2xl font-semibold tracking-tight text-foreground">
                  {chartView === 'performance_trends'
                    ? 'Performance Trends'
                    : 'Sentiment Distribution'}
                </h3>
                {chartView === 'performance_trends' ? performanceLegend : sentimentLegend}
              </div>
              <p className="text-sm text-muted-foreground">
                {chartView === 'performance_trends'
                  ? 'Track how your evaluation score changed across academic periods.'
                  : 'Review the balance of positive, neutral, and negative student feedback.'}
              </p>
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
                    option={buildTrendChartOption(palette)}
                    opts={{ renderer: 'svg' }}
                    style={{ height: '100%', width: '100%' }}
                  />
                ) : (
                  <PerformanceTrendFallback />
                )}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="sentiment_breakdown" className="mt-6">
            <div className="rounded-[1.25rem] border border-border/80 bg-background/60 p-3 sm:p-4">
              <div className="h-[300px] sm:h-[360px] lg:h-[420px]">
                {canRenderCharts ? (
                  <ReactECharts
                    option={buildSentimentChartOption(palette)}
                    opts={{ renderer: 'svg' }}
                    style={{ height: '100%', width: '100%' }}
                  />
                ) : (
                  <SentimentBreakdownFallback />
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
            <InsightCard title="Strengths" items={STRENGTHS} icon={CheckCircle2} tone="positive" />
            <InsightCard title="Concerns" items={CONCERNS} icon={AlertTriangle} tone="negative" />
          </div>

          <div
            data-testid="insights-divider"
            className="border-t border-border pt-6 xl:border-t-0 xl:border-l xl:pl-6 xl:pt-0"
          >
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-4">
                  <h3 className="text-2xl font-semibold tracking-tight text-foreground">
                    Feedback Cloud
                  </h3>
                  <div
                    data-testid="feedback-cloud-legend"
                    className="flex flex-wrap items-center gap-4"
                  >
                    <LegendDot colorClassName="bg-emerald-500" label="Positive" />
                    <LegendDot
                      colorClassName="bg-sky-500"
                      label="Neutral"
                      testId="feedback-neutral-legend"
                    />
                    <LegendDot colorClassName="bg-rose-500" label="Negative" />
                  </div>
                </div>
                <p className="text-sm text-muted-foreground">Thematic keyword cluster analysis</p>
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
                {wordCloudReady ? (
                  <ReactECharts
                    option={buildWordCloudOption(palette, feedbackCloudFilter)}
                    style={{ height: '100%', width: '100%' }}
                  />
                ) : (
                  <WordCloudFallback feedbackCloudFilter={feedbackCloudFilter} />
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
