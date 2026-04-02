import type { JSX } from 'react'

import type { EChartsOption } from 'echarts'
import ReactECharts from '@/lib/echarts/runtime'

export type EvaluationBarPoint = {
  label: string
  value: number
  tooltipLabel?: string
  highlighted?: boolean
}

type EvaluationBarChartProps = {
  points: EvaluationBarPoint[]
  ariaLabel: string
  height: number
  max: number
  interval?: number
  barWidth?: number
  valueFormatter?: (value: number) => string
  yAxisFormatter?: (value: number) => string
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

function getNumericValue(value: unknown): number {
  if (typeof value === 'number') {
    return value
  }

  if (Array.isArray(value)) {
    const numericValue = value.find((item) => typeof item === 'number')
    return typeof numericValue === 'number' ? numericValue : 0
  }

  return 0
}

function buildBarChartOption({
  points,
  ariaLabel,
  max,
  interval = 1,
  barWidth = 30,
  valueFormatter = (value) => new Intl.NumberFormat('en-US').format(value),
  yAxisFormatter = (value) => new Intl.NumberFormat('en-US').format(value),
}: Omit<EvaluationBarChartProps, 'height'>): EChartsOption {
  return {
    backgroundColor: 'transparent',
    animationDuration: 220,
    animationDurationUpdate: 220,
    aria: {
      enabled: true,
      description: ariaLabel,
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
      formatter: (params: unknown) => {
        const point = Array.isArray(params) ? params[0] : params
        const data = (point as { data?: { value: number; name: string } }).data
        if (!data) {
          return ''
        }

        const matchingPoint =
          points.find((item) => item.label === data.name || item.tooltipLabel === data.name) ?? null
        const tooltipLabel = matchingPoint?.tooltipLabel ?? data.name

        return [
          `<div style="font-weight:700; margin-bottom:4px;">${tooltipLabel}</div>`,
          `<div>Score: <strong>${valueFormatter(data.value)}</strong></div>`,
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
      max,
      interval,
      splitLine: {
        lineStyle: {
          color: '#e7edf5',
        },
      },
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: '#94a3b8',
        formatter: (value: number) => yAxisFormatter(value),
      },
    },
    series: [
      {
        type: 'bar',
        barWidth,
        label: {
          show: true,
          position: 'top',
          distance: 12,
          color: '#1d4ed8',
          fontFamily: 'Satoshi, sans-serif',
          fontSize: 14,
          fontWeight: 700,
          formatter: (params) => valueFormatter(getNumericValue(params.value)),
        },
        data: points.map((point) => ({
          name: point.tooltipLabel ?? point.label,
          value: point.value,
          itemStyle: {
            color: point.highlighted ? '#1d4ed8' : '#93c5fd',
            borderRadius: [10, 10, 0, 0],
          },
        })),
      },
    ],
  }
}

function BarChartFallback({
  points,
  ariaLabel,
  max,
  valueFormatter = (value) => new Intl.NumberFormat('en-US').format(value),
}: Pick<EvaluationBarChartProps, 'points' | 'ariaLabel' | 'max' | 'valueFormatter'>): JSX.Element {
  return (
    <div aria-label={ariaLabel} className="space-y-4">
      {points.map((point) => (
        <div key={point.tooltipLabel ?? point.label} className="space-y-2">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="font-medium text-foreground">{point.label}</span>
            <span className="text-muted-foreground">{valueFormatter(point.value)}</span>
          </div>
          <div className="h-2 rounded-full bg-muted/50">
            <div
              className="h-2 rounded-full"
              style={{
                width: `${Math.max(14, (point.value / max) * 100)}%`,
                backgroundColor: point.highlighted ? '#1d4ed8' : '#93c5fd',
              }}
            />
          </div>
        </div>
      ))}
    </div>
  )
}

export default function EvaluationBarChart({
  points,
  ariaLabel,
  height,
  max,
  interval = 1,
  barWidth = 30,
  valueFormatter,
  yAxisFormatter,
}: EvaluationBarChartProps): JSX.Element {
  if (!supportsChartRuntime()) {
    return (
      <BarChartFallback
        points={points}
        ariaLabel={ariaLabel}
        max={max}
        valueFormatter={valueFormatter}
      />
    )
  }

  return (
    <ReactECharts
      option={buildBarChartOption({
        points,
        ariaLabel,
        max,
        interval,
        barWidth,
        valueFormatter,
        yAxisFormatter,
      })}
      opts={{ renderer: 'svg' }}
      style={{ height, width: '100%' }}
    />
  )
}
