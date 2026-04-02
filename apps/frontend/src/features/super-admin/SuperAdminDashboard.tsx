import { type JSX, useState } from 'react'

import type { EChartsOption } from 'echarts'
import { Building2, CheckCircle2, FileClock, Users } from 'lucide-react'

import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { Card } from '@/components/ui/card'
import SuperAdminMetricCard, {
  type SuperAdminMetricCardDefinition,
} from '@/features/super-admin/SuperAdminMetricCard'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import ReactECharts from '@/lib/echarts/super-admin-runtime'

type SnapshotRange = 'last_30_days' | 'quarter_to_date' | 'year_to_date'
type GrowthRange = 'last_6_months' | 'last_12_months' | 'this_year'
type MetricKey = 'partnered' | 'active' | 'pending' | 'users'
type GrowthPoint = {
  label: string
  value: number
}
type StatusTone = 'pending' | 'approved' | 'rejected' | 'under_review'
type StatusDatum = {
  label: string
  value: number
  tone: StatusTone
}
type RegionDatum = {
  label: string
  value: number
}
type MetricCardDefinition = Omit<SuperAdminMetricCardDefinition, 'value'> & {
  key: MetricKey
}

const SNAPSHOT_OPTIONS: Array<{ value: SnapshotRange; label: string }> = [
  { value: 'last_30_days', label: 'Last 30 Days' },
  { value: 'quarter_to_date', label: 'Quarter to Date' },
  { value: 'year_to_date', label: 'Year to Date' },
]

const GROWTH_RANGE_OPTIONS: Array<{ value: GrowthRange; label: string }> = [
  { value: 'last_6_months', label: 'Last 6 Months' },
  { value: 'last_12_months', label: 'Last 12 Months' },
  { value: 'this_year', label: 'This Year' },
]

const METRIC_CARDS: MetricCardDefinition[] = [
  {
    key: 'partnered',
    title: 'Total Partnered Universities',
    icon: Building2,
    accentClassName: 'bg-primary',
    iconContainerClassName: 'bg-primary/12',
    iconClassName: 'text-primary',
  },
  {
    key: 'active',
    title: 'Active Universities',
    icon: CheckCircle2,
    accentClassName: 'bg-emerald-500',
    iconContainerClassName: 'bg-emerald-500/12',
    iconClassName: 'text-emerald-600',
  },
  {
    key: 'pending',
    title: 'Pending Registrations',
    icon: FileClock,
    accentClassName: 'bg-amber-500',
    iconContainerClassName: 'bg-amber-500/14',
    iconClassName: 'text-amber-600',
  },
  {
    key: 'users',
    title: 'Total Platform Users',
    icon: Users,
    accentClassName: 'bg-yellow-500',
    iconContainerClassName: 'bg-yellow-500/14',
    iconClassName: 'text-yellow-700',
  },
]

const SNAPSHOT_METRICS: Record<SnapshotRange, Record<MetricKey, number>> = {
  last_30_days: {
    partnered: 1284,
    active: 1102,
    pending: 42,
    users: 12480,
  },
  quarter_to_date: {
    partnered: 1301,
    active: 1118,
    pending: 38,
    users: 12742,
  },
  year_to_date: {
    partnered: 1328,
    active: 1146,
    pending: 47,
    users: 13094,
  },
}

const GROWTH_SERIES: Record<GrowthRange, { subtitle: string; points: GrowthPoint[] }> = {
  last_6_months: {
    subtitle: 'New institutional registrations over the selected six-month window',
    points: [
      { label: 'Jan', value: 132 },
      { label: 'Feb', value: 176 },
      { label: 'Mar', value: 161 },
      { label: 'Apr', value: 242 },
      { label: 'May', value: 281 },
      { label: 'Jun', value: 312 },
    ],
  },
  last_12_months: {
    subtitle: 'New institutional registrations over the selected twelve-month window',
    points: [
      { label: 'Jul', value: 108 },
      { label: 'Aug', value: 122 },
      { label: 'Sep', value: 136 },
      { label: 'Oct', value: 149 },
      { label: 'Nov', value: 158 },
      { label: 'Dec', value: 169 },
      { label: 'Jan', value: 182 },
      { label: 'Feb', value: 194 },
      { label: 'Mar', value: 208 },
      { label: 'Apr', value: 236 },
      { label: 'May', value: 274 },
      { label: 'Jun', value: 312 },
    ],
  },
  this_year: {
    subtitle: 'New institutional registrations since the start of the current year',
    points: [
      { label: 'Jan', value: 132 },
      { label: 'Feb', value: 176 },
      { label: 'Mar', value: 161 },
      { label: 'Apr', value: 242 },
      { label: 'May', value: 281 },
      { label: 'Jun', value: 312 },
      { label: 'Jul', value: 294 },
      { label: 'Aug', value: 288 },
      { label: 'Sep', value: 271 },
      { label: 'Oct', value: 264 },
      { label: 'Nov', value: 249 },
      { label: 'Dec', value: 238 },
    ],
  },
}

const REGISTRATION_STATUS: Record<SnapshotRange, StatusDatum[]> = {
  last_30_days: [
    { label: 'Pending', value: 42, tone: 'pending' },
    { label: 'Approved', value: 318, tone: 'approved' },
    { label: 'Rejected', value: 14, tone: 'rejected' },
    { label: 'Under Review', value: 27, tone: 'under_review' },
  ],
  quarter_to_date: [
    { label: 'Pending', value: 38, tone: 'pending' },
    { label: 'Approved', value: 346, tone: 'approved' },
    { label: 'Rejected', value: 19, tone: 'rejected' },
    { label: 'Under Review', value: 31, tone: 'under_review' },
  ],
  year_to_date: [
    { label: 'Pending', value: 47, tone: 'pending' },
    { label: 'Approved', value: 402, tone: 'approved' },
    { label: 'Rejected', value: 26, tone: 'rejected' },
    { label: 'Under Review', value: 34, tone: 'under_review' },
  ],
}

const REGION_DISTRIBUTION: Record<SnapshotRange, RegionDatum[]> = {
  last_30_days: [
    { label: 'NCR', value: 184 },
    { label: 'Calabarzon', value: 163 },
    { label: 'Central Luzon', value: 147 },
    { label: 'Central Visayas', value: 119 },
    { label: 'Davao Region', value: 88 },
  ],
  quarter_to_date: [
    { label: 'NCR', value: 191 },
    { label: 'Calabarzon', value: 171 },
    { label: 'Central Luzon', value: 154 },
    { label: 'Central Visayas', value: 126 },
    { label: 'Davao Region', value: 94 },
  ],
  year_to_date: [
    { label: 'NCR', value: 198 },
    { label: 'Calabarzon', value: 176 },
    { label: 'Central Luzon', value: 161 },
    { label: 'Central Visayas', value: 132 },
    { label: 'Davao Region', value: 101 },
  ],
}

const REGION_BAR_COLORS = ['#dbeafe', '#bfdbfe', '#93c5fd', '#60a5fa', '#2563eb']

function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(value)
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

function getStatusColor(tone: StatusTone): string {
  if (tone === 'approved') return '#16a34a'
  if (tone === 'rejected') return '#ef4444'
  if (tone === 'pending') return '#f59e0b'
  return '#2563eb'
}

function buildGrowthChartOption(points: GrowthPoint[]): EChartsOption {
  const latestIndex = points.length - 1

  return {
    backgroundColor: 'transparent',
    animationDuration: 220,
    animationDurationUpdate: 220,
    aria: {
      enabled: true,
      description: 'University growth chart',
    },
    grid: {
      left: 12,
      right: 12,
      top: 20,
      bottom: 8,
      containLabel: true,
    },
    tooltip: {
      trigger: 'axis',
      axisPointer: {
        type: 'shadow',
      },
      backgroundColor: 'rgba(15, 23, 42, 0.92)',
      borderWidth: 0,
      textStyle: {
        color: '#f8fafc',
        fontFamily: 'Satoshi, sans-serif',
      },
    },
    xAxis: {
      type: 'category',
      data: points.map((point) => point.label),
      axisTick: { show: false },
      axisLine: {
        lineStyle: {
          color: '#d9e2f1',
        },
      },
      axisLabel: {
        color: '#64748b',
        margin: 12,
      },
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      splitLine: {
        lineStyle: {
          color: '#e7edf5',
        },
      },
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: '#94a3b8',
      },
    },
    series: [
      {
        type: 'bar',
        barWidth: points.length > 8 ? 22 : 30,
        data: points.map((point, index) => ({
          value: point.value,
          itemStyle: {
            color: index === latestIndex ? '#1d4ed8' : '#93c5fd',
            borderRadius: [10, 10, 0, 0],
          },
        })),
      },
    ],
  }
}

function buildStatusChartOption(items: StatusDatum[]): EChartsOption {
  const total = items.reduce((sum, item) => sum + item.value, 0)

  return {
    backgroundColor: 'transparent',
    animationDuration: 220,
    animationDurationUpdate: 220,
    aria: {
      enabled: true,
      description: 'Registration status overview chart',
    },
    tooltip: {
      trigger: 'item',
      backgroundColor: 'rgba(15, 23, 42, 0.92)',
      borderWidth: 0,
      textStyle: {
        color: '#f8fafc',
        fontFamily: 'Satoshi, sans-serif',
      },
    },
    graphic: [
      {
        type: 'text',
        left: 'center',
        top: '38%',
        style: {
          text: formatNumber(total),
          fill: '#0f172a',
          fontFamily: 'Satoshi, sans-serif',
          fontSize: 24,
          fontWeight: 700,
        },
      },
      {
        type: 'text',
        left: 'center',
        top: '53%',
        style: {
          text: 'Applications',
          fill: '#64748b',
          fontFamily: 'Satoshi, sans-serif',
          fontSize: 12,
          fontWeight: 500,
        },
      },
    ],
    series: [
      {
        type: 'pie',
        radius: ['62%', '78%'],
        center: ['50%', '50%'],
        avoidLabelOverlap: true,
        label: { show: false },
        labelLine: { show: false },
        itemStyle: {
          borderColor: '#ffffff',
          borderWidth: 4,
        },
        emphasis: {
          scale: false,
        },
        data: items.map((item) => ({
          name: item.label,
          value: item.value,
          itemStyle: {
            color: getStatusColor(item.tone),
          },
        })),
      },
    ],
  }
}

function buildRegionChartOption(items: RegionDatum[]): EChartsOption {
  return {
    backgroundColor: 'transparent',
    animationDuration: 220,
    animationDurationUpdate: 220,
    aria: {
      enabled: true,
      description: 'Universities by region chart',
    },
    grid: {
      left: 8,
      right: 24,
      top: 12,
      bottom: 4,
      containLabel: true,
    },
    tooltip: {
      trigger: 'axis',
      axisPointer: {
        type: 'shadow',
      },
      backgroundColor: 'rgba(15, 23, 42, 0.92)',
      borderWidth: 0,
      textStyle: {
        color: '#f8fafc',
        fontFamily: 'Satoshi, sans-serif',
      },
    },
    xAxis: {
      type: 'value',
      splitLine: {
        lineStyle: {
          color: '#e7edf5',
        },
      },
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: '#94a3b8',
      },
    },
    yAxis: {
      type: 'category',
      data: items.map((item) => item.label),
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: {
        color: '#475569',
      },
    },
    series: [
      {
        type: 'bar',
        barWidth: 16,
        data: items.map((item, index) => ({
          value: item.value,
          itemStyle: {
            color: REGION_BAR_COLORS[index] ?? '#2563eb',
            borderRadius: [0, 8, 8, 0],
          },
        })),
        label: {
          show: true,
          position: 'right',
          color: '#0f172a',
          fontWeight: 600,
        },
      },
    ],
  }
}

function GrowthFallback({ points }: { points: GrowthPoint[] }): JSX.Element {
  const max = Math.max(...points.map((point) => point.value))

  return (
    <div aria-label="University growth fallback" className="space-y-4">
      {points.map((point) => (
        <div key={point.label} className="space-y-2">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="font-medium text-foreground">{point.label}</span>
            <span className="text-muted-foreground">{formatNumber(point.value)}</span>
          </div>
          <div className="h-2 rounded-full bg-muted/50">
            <div
              className="h-2 rounded-full bg-primary"
              style={{ width: `${Math.max(14, (point.value / max) * 100)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  )
}

function StatusFallback({ items }: { items: StatusDatum[] }): JSX.Element {
  const total = items.reduce((sum, item) => sum + item.value, 0)

  return (
    <div aria-label="Registration status overview fallback" className="space-y-4">
      {items.map((item) => {
        const width = total === 0 ? 0 : (item.value / total) * 100

        return (
          <div key={item.label} className="space-y-2">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="font-medium text-foreground">{item.label}</span>
              <span className="text-muted-foreground">{formatNumber(item.value)}</span>
            </div>
            <div className="h-2 rounded-full bg-muted/50">
              <div
                className="h-2 rounded-full"
                style={{
                  width: `${Math.max(10, width)}%`,
                  backgroundColor: getStatusColor(item.tone),
                }}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}

function RegionFallback({ items }: { items: RegionDatum[] }): JSX.Element {
  const max = Math.max(...items.map((item) => item.value))

  return (
    <div aria-label="Universities by region fallback" className="space-y-4">
      {items.map((item, index) => (
        <div key={item.label} className="space-y-2">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="font-medium text-foreground">{item.label}</span>
            <span className="text-muted-foreground">{formatNumber(item.value)}</span>
          </div>
          <div className="h-2 rounded-full bg-muted/50">
            <div
              className="h-2 rounded-full"
              style={{
                width: `${Math.max(12, (item.value / max) * 100)}%`,
                backgroundColor: REGION_BAR_COLORS[index] ?? '#2563eb',
              }}
            />
          </div>
        </div>
      ))}
    </div>
  )
}

export default function SuperAdminDashboard(): JSX.Element {
  const [snapshotRange, setSnapshotRange] = useState<SnapshotRange>('last_30_days')
  const [growthRange, setGrowthRange] = useState<GrowthRange>('last_6_months')

  const summaryMetrics = SNAPSHOT_METRICS[snapshotRange]
  const growthSeries = GROWTH_SERIES[growthRange]
  const registrationStatus = REGISTRATION_STATUS[snapshotRange]
  const regionDistribution = REGION_DISTRIBUTION[snapshotRange]
  const canRenderCharts = supportsChartRuntime()
  const registrationTotal = registrationStatus.reduce((sum, item) => sum + item.value, 0)

  return (
    <section className="space-y-6 lg:space-y-7">
      <PageSectionIntro
        title="Dashboard"
        description="Welcome back, Platform Admin. Here is your platform operations overview."
        actions={
          <div className="min-w-0 sm:min-w-[13rem]">
            <label htmlFor="platform-admin-dashboard-range" className="sr-only">
              Dashboard date range
            </label>
            <Select
              value={snapshotRange}
              onValueChange={(value) => setSnapshotRange(value as SnapshotRange)}
            >
              <SelectTrigger id="platform-admin-dashboard-range" className="w-full bg-background">
                <SelectValue placeholder="Select date range" />
              </SelectTrigger>
              <SelectContent>
                {SNAPSHOT_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        }
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {METRIC_CARDS.map((card) => (
          <SuperAdminMetricCard
            key={card.key}
            definition={{ ...card, value: summaryMetrics[card.key] }}
          />
        ))}
      </div>

      <Card className="gap-0 border-border/80 py-0 shadow-sm">
        <div className="flex flex-col gap-4 border-b border-border/70 px-5 py-5 sm:px-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-1">
            <h3 className="text-xl font-semibold tracking-tight text-foreground">
              University Growth
            </h3>
            <p className="text-sm leading-6 text-muted-foreground">{growthSeries.subtitle}</p>
          </div>
          <div className="min-w-0 sm:min-w-[11.5rem]">
            <label htmlFor="platform-admin-growth-range" className="sr-only">
              University growth time range
            </label>
            <Select
              value={growthRange}
              onValueChange={(value) => setGrowthRange(value as GrowthRange)}
            >
              <SelectTrigger id="platform-admin-growth-range" className="w-full bg-background">
                <SelectValue placeholder="Select growth range" />
              </SelectTrigger>
              <SelectContent>
                {GROWTH_RANGE_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="px-4 py-4 sm:px-6 sm:py-6">
          {canRenderCharts ? (
            <ReactECharts
              option={buildGrowthChartOption(growthSeries.points)}
              opts={{ renderer: 'svg' }}
              style={{ height: growthSeries.points.length > 8 ? 380 : 340, width: '100%' }}
            />
          ) : (
            <GrowthFallback points={growthSeries.points} />
          )}
        </div>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="gap-5 border-border/80 py-5 shadow-sm">
          <div className="space-y-1 px-5 sm:px-6">
            <h3 className="text-lg font-semibold tracking-tight text-foreground">
              Registration Status Overview
            </h3>
            <p className="text-sm leading-6 text-muted-foreground">
              {formatNumber(registrationTotal)} applications are active in the current review cycle.
            </p>
          </div>
          <div className="grid gap-6 px-5 sm:px-6 md:grid-cols-[15rem_minmax(0,1fr)]">
            <div className="mx-auto w-full max-w-[15rem]">
              {canRenderCharts ? (
                <ReactECharts
                  option={buildStatusChartOption(registrationStatus)}
                  opts={{ renderer: 'svg' }}
                  style={{ height: 240, width: '100%' }}
                />
              ) : (
                <StatusFallback items={registrationStatus} />
              )}
            </div>
            <div className="space-y-4">
              {registrationStatus.map((item) => {
                const width = registrationTotal === 0 ? 0 : (item.value / registrationTotal) * 100

                return (
                  <div key={item.label} className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="size-2.5 rounded-full"
                          style={{ backgroundColor: getStatusColor(item.tone) }}
                        />
                        <span className="text-sm font-medium text-foreground">{item.label}</span>
                      </div>
                      <span className="text-sm text-muted-foreground">
                        {formatNumber(item.value)}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-muted/50">
                      <div
                        className="h-2 rounded-full"
                        style={{
                          width: `${Math.max(8, width)}%`,
                          backgroundColor: getStatusColor(item.tone),
                        }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </Card>

        <Card className="gap-5 border-border/80 py-5 shadow-sm">
          <div className="space-y-1 px-5 sm:px-6">
            <h3 className="text-lg font-semibold tracking-tight text-foreground">
              Universities by Region
            </h3>
            <p className="text-sm leading-6 text-muted-foreground">
              Top partnered regions based on the current platform snapshot.
            </p>
          </div>
          <div className="px-5 sm:px-6">
            {canRenderCharts ? (
              <ReactECharts
                option={buildRegionChartOption(regionDistribution)}
                opts={{ renderer: 'svg' }}
                style={{ height: 270, width: '100%' }}
              />
            ) : (
              <RegionFallback items={regionDistribution} />
            )}
          </div>
        </Card>
      </div>
    </section>
  )
}
