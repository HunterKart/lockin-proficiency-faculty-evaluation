import type { JSX } from 'react'

import type { EChartsOption } from 'echarts'

import type { UniversityGrowthPoint } from '@/api/admin/dashboard'
import SuperAdminReactECharts from '@/lib/echarts/super-admin-runtime'

const DEFAULT_HEIGHT = 320

function isJsdomRuntime(): boolean {
  return typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes('jsdom')
}

function supportsChartRuntime(): boolean {
  if (typeof window === 'undefined') {
    return false
  }

  return !isJsdomRuntime()
}

function calculateYAxis(points: UniversityGrowthPoint[]): { max: number; interval: number } {
  const highestValue = Math.max(0, ...points.map((point) => point.registrations))

  if (highestValue <= 6) {
    return { max: 6, interval: 1 }
  }

  const targetSteps = 6
  const rawStep = Math.max(1, highestValue / targetSteps)
  const magnitude = 10 ** Math.floor(Math.log10(rawStep))
  const normalized = rawStep / magnitude

  const stepMultiplier = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10
  const interval = stepMultiplier * magnitude
  const max = Math.max(interval * 2, Math.ceil(highestValue / interval) * interval)

  return { max, interval }
}

function buildChartOption(points: UniversityGrowthPoint[]): EChartsOption {
  const yAxis = calculateYAxis(points)
  const lastIndex = Math.max(points.length - 1, 0)

  return {
    backgroundColor: 'transparent',
    animationDuration: 260,
    animationDurationUpdate: 260,
    aria: {
      enabled: true,
      description:
        'Bar chart showing monthly university registration submissions for the selected window.',
    },
    grid: {
      left: 10,
      right: 10,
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
      formatter: (params: unknown) => {
        const first = Array.isArray(params) ? params[0] : params
        const data = first as { axisValue?: string; data?: { value?: number } }
        const label = data.axisValue ?? ''
        const value = data.data?.value ?? 0
        const formattedValue = new Intl.NumberFormat('en-US').format(Number(value))
        return [
          `<div style="font-weight:700; margin-bottom:4px;">${label}</div>`,
          `<div>Registrations: <strong>${formattedValue}</strong></div>`,
        ].join('')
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
        interval: 0,
      },
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: yAxis.max,
      interval: yAxis.interval,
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
        barWidth: 28,
        data: points.map((point, index) => ({
          value: point.registrations,
          itemStyle: {
            color: index === lastIndex ? '#1d4ed8' : '#93c5fd',
            borderRadius: [10, 10, 0, 0],
          },
        })),
      },
    ],
  }
}

function FallbackBarList({ points }: { points: UniversityGrowthPoint[] }): JSX.Element {
  const highestValue = Math.max(1, ...points.map((point) => point.registrations))

  return (
    <div
      aria-label="University growth chart"
      className="space-y-3"
      data-testid="university-growth-chart"
    >
      {points.map((point, index) => {
        const ratio = point.registrations / highestValue
        return (
          <div
            key={point.monthKey}
            className="space-y-1.5"
            data-testid="university-growth-fallback-row"
          >
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="font-medium text-foreground">{point.label}</span>
              <span className="text-muted-foreground">{point.registrations}</span>
            </div>
            <div className="h-2.5 rounded-full bg-muted/60">
              <div
                className="h-2.5 rounded-full"
                style={{
                  width: `${Math.max(point.registrations > 0 ? 12 : 0, ratio * 100)}%`,
                  backgroundColor: index === points.length - 1 ? '#1d4ed8' : '#93c5fd',
                }}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}

type SuperAdminUniversityGrowthChartProps = {
  points: UniversityGrowthPoint[]
}

export default function SuperAdminUniversityGrowthChart({
  points,
}: SuperAdminUniversityGrowthChartProps): JSX.Element {
  if (points.length === 0) {
    return (
      <div className="rounded-lg border border-border/70 bg-muted/20 p-4 text-sm text-muted-foreground">
        No university registration data for the selected window.
      </div>
    )
  }

  if (!supportsChartRuntime()) {
    return <FallbackBarList points={points} />
  }

  return (
    <SuperAdminReactECharts
      option={buildChartOption(points)}
      opts={{ renderer: 'svg' }}
      aria-label="University growth chart"
      data-testid="university-growth-chart"
      style={{ height: DEFAULT_HEIGHT, width: '100%' }}
    />
  )
}
