import { useEffect, useState, useTransition, type JSX } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  ChartColumn,
  CheckCircle2,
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
  dashboardDepartmentFilterContainerClassName,
  dashboardEnabledTriggerClassName,
  dashboardFilterLabelClassName,
  dashboardPeriodFilterContainerClassName,
  dashboardSegmentedControlButtonClassName,
  dashboardSegmentedControlClassName,
  dashboardSemesterFilterContainerClassName,
  getDashboardTimeFilterTriggerClassName,
} from '@/features/evaluations/shared/dashboard-control-bar'
import { UNIVERSITY_DEPARTMENT_DEFINITIONS } from '@/features/evaluations/shared/department-directory'
import { DepartmentFilterDropdown } from '@/features/evaluations/shared/DepartmentFilterDropdown'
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

type DashboardScope = 'university' | 'department'
type DepartmentKey = (typeof UNIVERSITY_DEPARTMENT_DEFINITIONS)[number]['value']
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
  positionClassName: string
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
type DashboardData = {
  overallScoreTitle: string
  overallScoreValue: string
  changeValue: string
  feedbackTone: string
  responseCount: number
  strengths: string[]
  concerns: string[]
  trends: TrendPoint[]
  sentiments: SentimentItem[]
  words: WordCloudEntry[]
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

const UNIVERSITY_SCOPE_DATA: DashboardData = {
  overallScoreTitle: 'Overall University Rating',
  overallScoreValue: '91.3',
  changeValue: '+4.1%',
  feedbackTone: 'Broadly positive',
  responseCount: 18642,
  strengths: [
    'Strong institution-wide course organization',
    'High evaluation participation',
    'Clear assessment communication',
  ],
  concerns: [
    'Feedback turnaround consistency',
    'Cross-program workload pacing',
    'Accessibility variance across colleges',
  ],
  trends: [
    { label: '2020-21', score: 74.2, changeLabel: 'University baseline cycle' },
    { label: '2021-22', score: 78.5, changeLabel: '+5.8% vs previous cycle' },
    { label: '2022-23', score: 82.1, changeLabel: '+4.6% vs previous cycle' },
    { label: '2023-24', score: 86.4, changeLabel: '+5.2% vs previous cycle' },
    { label: '2024-25', score: 88.7, changeLabel: '+2.7% vs previous cycle' },
    { label: '2025-26', score: 91.3, changeLabel: '+4.1% vs previous cycle' },
  ],
  sentiments: [
    { label: 'Positive', value: 12428, tone: 'positive' },
    { label: 'Neutral', value: 4416, tone: 'neutral' },
    { label: 'Negative', value: 1798, tone: 'negative' },
  ],
  words: [
    {
      text: 'Supportive',
      value: 84,
      sentiment: 'positive',
      positionClassName: 'left-[48%] top-[34%]',
    },
    {
      text: 'Organized',
      value: 72,
      sentiment: 'positive',
      positionClassName: 'left-[74%] top-[30%]',
    },
    { text: 'Clear', value: 68, sentiment: 'positive', positionClassName: 'left-[74%] top-[58%]' },
    {
      text: 'Engaging',
      value: 60,
      sentiment: 'positive',
      positionClassName: 'left-[26%] top-[50%]',
    },
    {
      text: 'Responsive',
      value: 42,
      sentiment: 'positive',
      positionClassName: 'left-[54%] top-[16%]',
    },
    {
      text: 'Insightful',
      value: 36,
      sentiment: 'positive',
      positionClassName: 'left-[55%] top-[72%]',
    },
    {
      text: 'Structured',
      value: 44,
      sentiment: 'neutral',
      positionClassName: 'left-[31%] top-[76%]',
    },
    {
      text: 'Rigorous',
      value: 34,
      sentiment: 'neutral',
      positionClassName: 'left-[18%] top-[22%]',
    },
    {
      text: 'Coursework',
      value: 26,
      sentiment: 'neutral',
      positionClassName: 'left-[62%] top-[82%]',
    },
    { text: 'Pacing', value: 32, sentiment: 'negative', positionClassName: 'left-[84%] top-[76%]' },
    {
      text: 'Workload',
      value: 30,
      sentiment: 'negative',
      positionClassName: 'left-[18%] top-[64%]',
    },
    {
      text: 'Late feedback',
      value: 28,
      sentiment: 'negative',
      positionClassName: 'left-[82%] top-[16%]',
    },
  ],
}

const BASE_DEPARTMENT_SCOPE_DATA = {
  ENG: {
    overallScoreTitle: 'Overall Department Rating',
    overallScoreValue: '89.4',
    changeValue: '+3.2%',
    feedbackTone: 'Positive, with rigorous themes',
    responseCount: 4216,
    strengths: [
      'Strong laboratory organization',
      'Clear technical instruction',
      'Consistent academic advising',
    ],
    concerns: ['Heavy project pacing', 'Feedback turnaround', 'Scheduling pressure'],
    trends: [
      { label: '2020-21', score: 70.3, changeLabel: 'Department baseline cycle' },
      { label: '2021-22', score: 74.1, changeLabel: '+5.4% vs previous cycle' },
      { label: '2022-23', score: 77.8, changeLabel: '+5.0% vs previous cycle' },
      { label: '2023-24', score: 82.6, changeLabel: '+6.2% vs previous cycle' },
      { label: '2024-25', score: 86.2, changeLabel: '+4.4% vs previous cycle' },
      { label: '2025-26', score: 89.4, changeLabel: '+3.2% vs previous cycle' },
    ],
    sentiments: [
      { label: 'Positive', value: 2814, tone: 'positive' },
      { label: 'Neutral', value: 1010, tone: 'neutral' },
      { label: 'Negative', value: 392, tone: 'negative' },
    ],
    words: [
      {
        text: 'Rigorous',
        value: 74,
        sentiment: 'positive',
        positionClassName: 'left-[48%] top-[36%]',
      },
      {
        text: 'Innovative',
        value: 64,
        sentiment: 'positive',
        positionClassName: 'left-[73%] top-[32%]',
      },
      {
        text: 'Clear',
        value: 58,
        sentiment: 'positive',
        positionClassName: 'left-[72%] top-[58%]',
      },
      {
        text: 'Organized',
        value: 42,
        sentiment: 'positive',
        positionClassName: 'left-[57%] top-[14%]',
      },
      {
        text: 'Responsive',
        value: 34,
        sentiment: 'positive',
        positionClassName: 'left-[54%] top-[76%]',
      },
      {
        text: 'Demanding',
        value: 46,
        sentiment: 'neutral',
        positionClassName: 'left-[28%] top-[78%]',
      },
      {
        text: 'Structured',
        value: 32,
        sentiment: 'neutral',
        positionClassName: 'left-[18%] top-[24%]',
      },
      {
        text: 'Pacing',
        value: 30,
        sentiment: 'negative',
        positionClassName: 'left-[82%] top-[78%]',
      },
      {
        text: 'Workload',
        value: 28,
        sentiment: 'negative',
        positionClassName: 'left-[19%] top-[62%]',
      },
      {
        text: 'Feedback delay',
        value: 24,
        sentiment: 'negative',
        positionClassName: 'left-[80%] top-[18%]',
      },
    ],
  },
  NURSING: {
    overallScoreTitle: 'Overall Department Rating',
    overallScoreValue: '92.1',
    changeValue: '+4.6%',
    feedbackTone: 'Strongly positive',
    responseCount: 3688,
    strengths: [
      'Clinical instruction clarity',
      'Supportive mentoring',
      'Strong practice readiness',
    ],
    concerns: ['Rotation scheduling clarity', 'Documentation load', 'Feedback consistency'],
    trends: [
      { label: '2020-21', score: 73.4, changeLabel: 'Department baseline cycle' },
      { label: '2021-22', score: 77.9, changeLabel: '+6.1% vs previous cycle' },
      { label: '2022-23', score: 82.7, changeLabel: '+6.2% vs previous cycle' },
      { label: '2023-24', score: 86.9, changeLabel: '+5.1% vs previous cycle' },
      { label: '2024-25', score: 89.3, changeLabel: '+2.8% vs previous cycle' },
      { label: '2025-26', score: 92.1, changeLabel: '+4.6% vs previous cycle' },
    ],
    sentiments: [
      { label: 'Positive', value: 2634, tone: 'positive' },
      { label: 'Neutral', value: 768, tone: 'neutral' },
      { label: 'Negative', value: 286, tone: 'negative' },
    ],
    words: [
      {
        text: 'Compassionate',
        value: 82,
        sentiment: 'positive',
        positionClassName: 'left-[47%] top-[34%]',
      },
      {
        text: 'Prepared',
        value: 62,
        sentiment: 'positive',
        positionClassName: 'left-[72%] top-[30%]',
      },
      {
        text: 'Supportive',
        value: 56,
        sentiment: 'positive',
        positionClassName: 'left-[72%] top-[56%]',
      },
      {
        text: 'Helpful',
        value: 42,
        sentiment: 'positive',
        positionClassName: 'left-[56%] top-[16%]',
      },
      {
        text: 'Clinical',
        value: 34,
        sentiment: 'positive',
        positionClassName: 'left-[56%] top-[76%]',
      },
      {
        text: 'Structured',
        value: 42,
        sentiment: 'neutral',
        positionClassName: 'left-[28%] top-[76%]',
      },
      {
        text: 'Demanding',
        value: 32,
        sentiment: 'neutral',
        positionClassName: 'left-[19%] top-[24%]',
      },
      {
        text: 'Scheduling',
        value: 28,
        sentiment: 'negative',
        positionClassName: 'left-[82%] top-[76%]',
      },
      {
        text: 'Documentation',
        value: 24,
        sentiment: 'negative',
        positionClassName: 'left-[19%] top-[62%]',
      },
      {
        text: 'Delays',
        value: 22,
        sentiment: 'negative',
        positionClassName: 'left-[80%] top-[18%]',
      },
    ],
  },
  CTE: {
    overallScoreTitle: 'Overall Department Rating',
    overallScoreValue: '87.8',
    changeValue: '+2.4%',
    feedbackTone: 'Mixed, leaning positive',
    responseCount: 2940,
    strengths: [
      'Accessible instructional examples',
      'Supportive classroom climate',
      'Clear practicum preparation',
    ],
    concerns: ['Assessment pacing', 'Feedback lag', 'Coursework balancing'],
    trends: [
      { label: '2020-21', score: 69.2, changeLabel: 'Department baseline cycle' },
      { label: '2021-22', score: 72.8, changeLabel: '+5.2% vs previous cycle' },
      { label: '2022-23', score: 76.5, changeLabel: '+5.1% vs previous cycle' },
      { label: '2023-24', score: 80.1, changeLabel: '+4.7% vs previous cycle' },
      { label: '2024-25', score: 85.4, changeLabel: '+6.6% vs previous cycle' },
      { label: '2025-26', score: 87.8, changeLabel: '+2.4% vs previous cycle' },
    ],
    sentiments: [
      { label: 'Positive', value: 1978, tone: 'positive' },
      { label: 'Neutral', value: 706, tone: 'neutral' },
      { label: 'Negative', value: 256, tone: 'negative' },
    ],
    words: [
      {
        text: 'Supportive',
        value: 78,
        sentiment: 'positive',
        positionClassName: 'left-[47%] top-[36%]',
      },
      {
        text: 'Accessible',
        value: 62,
        sentiment: 'positive',
        positionClassName: 'left-[73%] top-[32%]',
      },
      {
        text: 'Clear',
        value: 56,
        sentiment: 'positive',
        positionClassName: 'left-[72%] top-[58%]',
      },
      {
        text: 'Insightful',
        value: 34,
        sentiment: 'positive',
        positionClassName: 'left-[56%] top-[16%]',
      },
      {
        text: 'Organized',
        value: 32,
        sentiment: 'positive',
        positionClassName: 'left-[55%] top-[76%]',
      },
      {
        text: 'Structured',
        value: 40,
        sentiment: 'neutral',
        positionClassName: 'left-[29%] top-[78%]',
      },
      {
        text: 'Demanding',
        value: 30,
        sentiment: 'neutral',
        positionClassName: 'left-[18%] top-[24%]',
      },
      {
        text: 'Pacing',
        value: 26,
        sentiment: 'negative',
        positionClassName: 'left-[82%] top-[76%]',
      },
      {
        text: 'Feedback lag',
        value: 24,
        sentiment: 'negative',
        positionClassName: 'left-[20%] top-[63%]',
      },
      {
        text: 'Coursework',
        value: 22,
        sentiment: 'negative',
        positionClassName: 'left-[80%] top-[18%]',
      },
    ],
  },
} satisfies Record<'ENG' | 'NURSING' | 'CTE', DashboardData>

function clampDashboardScore(value: number): number {
  return Math.min(99.9, Math.max(60, value))
}

function formatDashboardScore(value: number): string {
  return clampDashboardScore(value).toFixed(1)
}

function parsePercentageValue(value: string): number {
  return Number.parseFloat(value.replace('%', ''))
}

function formatPercentageValue(value: number): string {
  const normalized = value >= 0 ? `+${value.toFixed(1)}` : value.toFixed(1)
  return `${normalized}%`
}

function createDepartmentDashboardData(template: DashboardData, delta: number): DashboardData {
  return {
    ...template,
    overallScoreValue: formatDashboardScore(
      Number.parseFloat(template.overallScoreValue) + delta * 10,
    ),
    changeValue: formatPercentageValue(parsePercentageValue(template.changeValue) + delta * 5),
    responseCount: Math.max(720, Math.round(template.responseCount + delta * 2400)),
    trends: template.trends.map((trend) => ({
      ...trend,
      score: clampDashboardScore(trend.score + delta * 10),
    })),
    sentiments: template.sentiments.map((sentiment, index) => ({
      ...sentiment,
      value: Math.max(
        80,
        Math.round(sentiment.value + delta * (index === 0 ? 420 : index === 1 ? 150 : 70)),
      ),
    })),
    words: template.words.map((word, index) => ({
      ...word,
      value: Math.max(12, Math.round(word.value + delta * (index < 4 ? 10 : 6))),
    })),
  }
}

const DEPARTMENT_SCOPE_DATA: Record<DepartmentKey, DashboardData> =
  UNIVERSITY_DEPARTMENT_DEFINITIONS.reduce<Record<DepartmentKey, DashboardData>>(
    (accumulator, department, index) => {
      const template =
        department.code === 'ENG'
          ? BASE_DEPARTMENT_SCOPE_DATA.ENG
          : department.code === 'NURSING'
            ? BASE_DEPARTMENT_SCOPE_DATA.NURSING
            : department.code === 'CTE'
              ? BASE_DEPARTMENT_SCOPE_DATA.CTE
              : index % 3 === 0
                ? BASE_DEPARTMENT_SCOPE_DATA.ENG
                : index % 3 === 1
                  ? BASE_DEPARTMENT_SCOPE_DATA.NURSING
                  : BASE_DEPARTMENT_SCOPE_DATA.CTE

      accumulator[department.value] = createDepartmentDashboardData(template, department.delta)
      return accumulator
    },
    {} as Record<DepartmentKey, DashboardData>,
  )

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

function getWordCloudEntries(
  words: WordCloudEntry[],
  filter: FeedbackCloudFilter,
): WordCloudEntry[] {
  return filterFeedbackCloudEntries(words, filter)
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

function buildTrendChartOption(
  palette: DashboardPalette,
  trends: TrendPoint[],
  ariaDescription: string,
): EChartsOption {
  const trendsByLabel = new Map(trends.map((point) => [point.label, point]))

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
          `<div>Rating: <strong>${data.value.toFixed(1)}</strong></div>`,
          `<div style="color:#bfdbfe; margin-top:2px;">${trendPoint.changeLabel}</div>`,
        ].join('')
      },
    },
    xAxis: {
      type: 'category',
      data: trends.map((point) => point.label),
      boundaryGap: false,
      axisTick: { show: false },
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
      max: 96,
      interval: 10,
      axisLine: { show: false },
      axisTick: { show: false },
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
        data: trends.map((point) => ({ name: point.label, value: point.score })),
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
        const data = (params as { data?: SentimentChartDatum }).data
        if (!data || data.value === undefined) return ''
        return `<strong>${data.name}</strong><br />${formatNumber(data.value)} respondents`
      },
    },
    xAxis: {
      type: 'category',
      data: sentiments.map((item) => item.label),
      axisTick: { show: false },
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
      axisLine: { show: false },
      axisTick: { show: false },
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
  words: WordCloudEntry[],
  feedbackCloudFilter: FeedbackCloudFilter,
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
        data: getWordCloudEntries(words, feedbackCloudFilter).map((entry) => ({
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

type StatCardProps = {
  title: string
  value: string
  icon: LucideIcon
  accentClassName: string
  badgeClassName: string
  valueClassName?: string
}

function StatCard({
  title,
  value,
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
      <div className="mt-6">
        <p className={cn('text-4xl font-semibold tracking-tight text-foreground', valueClassName)}>
          {value}
        </p>
      </div>
    </article>
  )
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
  words,
  feedbackCloudFilter,
  ariaDescription,
}: {
  words: WordCloudEntry[]
  feedbackCloudFilter: FeedbackCloudFilter
  ariaDescription: string
}): JSX.Element {
  return (
    <div
      aria-label={ariaDescription}
      className="relative h-full w-full overflow-hidden rounded-[1rem]"
    >
      {getWordCloudEntries(words, feedbackCloudFilter).map((entry) => (
        <span
          key={entry.text}
          className={cn(
            'absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap font-semibold tracking-tight',
            entry.positionClassName,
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

function PerformanceTrendFallback({ trends }: { trends: TrendPoint[] }): JSX.Element {
  return (
    <div
      aria-label="Performance trends fallback"
      className="flex h-full flex-col justify-between gap-4 rounded-[1rem] border border-dashed border-border/70 bg-background/70 p-4"
    >
      <div className="space-y-2">
        <p className="text-sm font-medium text-foreground">Trend summary</p>
        <p className="text-sm text-muted-foreground">
          Chart rendering is unavailable in this environment, so the recent rating history is shown
          as a compact list.
        </p>
      </div>
      <div className="space-y-3">
        {trends.map((point) => (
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

function getDepartmentLabel(department: DepartmentKey): string {
  const match = UNIVERSITY_DEPARTMENT_DEFINITIONS.find((option) => option.value === department)
  return match?.label ?? 'Selected department'
}

function getAnalyticsTitle(scope: DashboardScope, chartView: ChartView): string {
  if (chartView === 'performance_trends') {
    return scope === 'university'
      ? 'University Performance Trends'
      : 'Department Performance Trends'
  }

  return scope === 'university'
    ? 'University Sentiment Distribution'
    : 'Department Sentiment Distribution'
}

function getAnalyticsDescription(
  scope: DashboardScope,
  chartView: ChartView,
  departmentLabel: string,
): string {
  if (chartView === 'performance_trends') {
    return scope === 'university'
      ? 'Track how the university-wide rating changed across academic periods.'
      : `Track how ${departmentLabel} changed across academic periods.`
  }

  return scope === 'university'
    ? 'Review how institutional feedback is distributed across positive, neutral, and negative sentiment.'
    : `Review how ${departmentLabel} feedback is distributed across positive, neutral, and negative sentiment.`
}

export default function UniversityAdminEvaluationResultsDashboard(): JSX.Element {
  const palette = useDashboardPalette()
  const [scope, setScope] = useState<DashboardScope>('university')
  const [selectedDepartment, setSelectedDepartment] = useState<DepartmentKey>('ENG')
  const [periodMode, setPeriodMode] = useState<PeriodMode>('current_period')
  const [chartView, setChartView] = useState<ChartView>('performance_trends')
  const [feedbackCloudFilter, setFeedbackCloudFilter] = useState<FeedbackCloudFilter>('overall')
  const [selectedPeriod, setSelectedPeriod] = useState<PeriodSelection>(CURRENT_PERIOD_SELECTION)
  const [wordCloudReady, setWordCloudReady] = useState(false)
  const [, startChartTransition] = useTransition()

  const canRenderCharts = supportsChartRuntime()
  const isCurrentPeriod = periodMode === 'current_period'
  const isDepartmentScope = scope === 'department'
  const activeSelection = isCurrentPeriod ? CURRENT_PERIOD_SELECTION : selectedPeriod
  const activeData = isDepartmentScope
    ? DEPARTMENT_SCOPE_DATA[selectedDepartment]
    : UNIVERSITY_SCOPE_DATA
  const departmentLabel = getDepartmentLabel(selectedDepartment)

  const showDepartmentFilter = isDepartmentScope
  const timeFilterTriggerClassName = getDashboardTimeFilterTriggerClassName(isCurrentPeriod)
  const feedbackCloudAriaDescription = getFeedbackCloudAriaDescription(
    feedbackCloudFilter,
    scope === 'university' ? 'university feedback themes' : 'department feedback themes',
  )

  const performanceLegend = (
    <LegendDot
      colorClassName="bg-primary"
      label={isDepartmentScope ? 'Department Rating' : 'University Rating'}
    />
  )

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
        description="A concise overview of institutional performance, student feedback, and evaluation insights."
        titleClassName="text-3xl font-semibold tracking-tight sm:text-4xl"
        descriptionClassName="max-w-4xl text-base text-muted-foreground sm:text-lg"
        className="space-y-4"
      />

      <section className={dashboardControlBarContainerClassName}>
        <div className={dashboardControlBarContentClassName}>
          <div className={dashboardControlBarLeftGroupClassName}>
            <div
              role="radiogroup"
              aria-label="Scope"
              className={dashboardSegmentedControlClassName}
            >
              {[
                { value: 'university', label: 'University' },
                { value: 'department', label: 'Department' },
              ].map((option) => {
                const isActive = scope === option.value

                return (
                  <Button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    variant="ghost"
                    size="md"
                    onClick={() => setScope(option.value as DashboardScope)}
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
            {showDepartmentFilter ? (
              <DepartmentFilterDropdown
                id="university-admin-dashboard-department"
                label="Select Department"
                value={selectedDepartment}
                onValueChange={(value) => {
                  if (value) {
                    setSelectedDepartment(value as DepartmentKey)
                  }
                }}
                options={UNIVERSITY_DEPARTMENT_DEFINITIONS}
                placeholder="Select Department"
                allowClear={false}
                containerClassName={dashboardDepartmentFilterContainerClassName}
                labelClassName={dashboardFilterLabelClassName}
                triggerClassName={dashboardEnabledTriggerClassName}
              />
            ) : null}

            <SelectField
              id="university-admin-dashboard-academic-year"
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
              id="university-admin-dashboard-semester"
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
              id="university-admin-dashboard-period"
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
          title={activeData.overallScoreTitle}
          value={activeData.overallScoreValue}
          icon={Building2}
          accentClassName="border-t-4 border-t-primary"
          badgeClassName="border-primary/15 bg-primary/10 text-primary dark:border-primary/20 dark:bg-primary/15 dark:text-primary"
          valueClassName="text-[2.8rem]"
        />
        <StatCard
          title="Change from Previous Term"
          value={activeData.changeValue}
          icon={ArrowUpRight}
          accentClassName="border-t-4 border-t-emerald-500"
          badgeClassName="border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/25 dark:bg-emerald-500/12 dark:text-emerald-200"
          valueClassName="text-emerald-700 dark:text-emerald-200"
        />
        <StatCard
          title="Feedback Tone"
          value={activeData.feedbackTone}
          icon={MessageSquareText}
          accentClassName="border-t-4 border-t-amber-500"
          badgeClassName="border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/25 dark:bg-amber-500/12 dark:text-amber-200"
          valueClassName="text-[2rem] leading-tight"
        />
        <StatCard
          title="Response Count"
          value={formatNumber(activeData.responseCount)}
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
                  {getAnalyticsTitle(scope, chartView)}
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
                {getAnalyticsDescription(scope, chartView, departmentLabel)}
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
                    option={buildTrendChartOption(
                      palette,
                      activeData.trends,
                      scope === 'university'
                        ? 'Line chart showing university ratings across academic periods.'
                        : 'Line chart showing department ratings across academic periods.',
                    )}
                    opts={{ renderer: 'svg' }}
                    style={{ height: '100%', width: '100%' }}
                  />
                ) : (
                  <PerformanceTrendFallback trends={activeData.trends} />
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
                      activeData.sentiments,
                      scope === 'university'
                        ? 'Bar chart showing university sentiment distribution.'
                        : 'Bar chart showing department sentiment distribution.',
                    )}
                    opts={{ renderer: 'svg' }}
                    style={{ height: '100%', width: '100%' }}
                  />
                ) : (
                  <SentimentBreakdownFallback sentiments={activeData.sentiments} />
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
              items={activeData.strengths}
              icon={CheckCircle2}
              tone="positive"
            />
            <InsightCard
              title="Concerns"
              items={activeData.concerns}
              icon={AlertTriangle}
              tone="negative"
            />
          </div>

          <div
            data-testid="university-admin-insights-divider"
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
                      testId="university-admin-neutral-legend"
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
                    option={buildWordCloudOption(
                      palette,
                      activeData.words,
                      feedbackCloudFilter,
                      feedbackCloudAriaDescription,
                    )}
                    style={{ height: '100%', width: '100%' }}
                  />
                ) : (
                  <WordCloudFallback
                    words={activeData.words}
                    feedbackCloudFilter={feedbackCloudFilter}
                    ariaDescription={feedbackCloudAriaDescription}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
