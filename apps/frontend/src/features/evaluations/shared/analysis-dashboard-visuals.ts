import type { EChartsOption } from 'echarts'

export type TrendComparisonState = 'first_recorded' | 'hidden_previous' | 'comparable'

export type TrendPoint = {
  label: string
  fullLabel: string
  score: number
  deltaFromPreviousTermPp: number | null
  comparisonState: TrendComparisonState
}

export type WordCloudEntry = {
  text: string
  value: number
  sentiment: 'positive' | 'neutral' | 'negative'
}

export type DashboardPalette = {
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

export const WORD_CLOUD_MIN_SIZE = 16
export const WORD_CLOUD_MAX_SIZE = 64

export function formatDisplayedDashboardScore(value: number | null | undefined): string {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return '--'
  }
  return value.toFixed(1).replace(/\.0$/, '')
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function formatTrendDelta(delta: number): string {
  const formatted = Math.abs(delta).toFixed(1).replace(/\.0$/, '')
  return delta > 0 ? `+${formatted}` : `-${formatted}`
}

export function formatTrendTooltipMessage(trendPoint: TrendPoint): string {
  if (trendPoint.comparisonState === 'first_recorded') {
    return 'First recorded period - no prior term to compare'
  }

  if (trendPoint.comparisonState === 'hidden_previous') {
    return (
      'Earlier data exists outside the current view window - ' +
      'change from previous term unavailable'
    )
  }

  if (typeof trendPoint.deltaFromPreviousTermPp !== 'number') {
    return 'Change from previous term unavailable'
  }

  if (trendPoint.deltaFromPreviousTermPp === 0) {
    return 'No change from previous term'
  }

  return `${formatTrendDelta(trendPoint.deltaFromPreviousTermPp)} pp from previous term`
}

function resolveTrendTooltipMessageColor(
  palette: DashboardPalette,
  trendPoint: TrendPoint,
): string {
  if (
    trendPoint.comparisonState !== 'comparable' ||
    typeof trendPoint.deltaFromPreviousTermPp !== 'number' ||
    trendPoint.deltaFromPreviousTermPp === 0
  ) {
    return '#cbd5e1'
  }

  return trendPoint.deltaFromPreviousTermPp > 0 ? palette.positive : palette.negative
}

export function buildTrendChartOption(
  palette: DashboardPalette,
  trendPoints: TrendPoint[],
  ariaDescription: string,
): EChartsOption {
  const trendMap = new Map(trendPoints.map((item) => [item.label, item]))
  const lineData = trendPoints.map((point) => ({ name: point.label, value: point.score }))
  const isSinglePoint = trendPoints.length === 1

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
      axisPointer: {
        type: 'shadow',
      },
      backgroundColor: 'rgba(15, 23, 42, 0.92)',
      borderWidth: 0,
      padding: 12,
      textStyle: {
        color: '#f8fafc',
        fontFamily: 'Satoshi, sans-serif',
      },
      formatter: (params: unknown) => {
        const points = Array.isArray(params) ? params : [params]
        const point = points.find((item) => {
          const data = (item as { data?: { name?: string; value?: number } }).data
          return Boolean(data?.name && typeof data.value === 'number')
        }) as
          | { axisValueLabel?: string; name?: string; data?: { name?: string; value?: number } }
          | undefined
        const data = point?.data
        const pointLabel = point?.axisValueLabel ?? point?.name ?? data?.name
        if (!pointLabel || typeof data?.value !== 'number') {
          return ''
        }

        const trendPoint = trendMap.get(pointLabel)
        if (!trendPoint) {
          return ''
        }

        return [
          `<div style="font-weight:700; margin-bottom:4px;">${escapeHtml(trendPoint.fullLabel)}</div>`,
          `<div>Evaluation score: <strong>${formatDisplayedDashboardScore(data.value)}</strong></div>`,
          `<div style="margin-top:4px; color:${resolveTrendTooltipMessageColor(palette, trendPoint)};">${escapeHtml(formatTrendTooltipMessage(trendPoint))}</div>`,
        ].join('')
      },
    },
    xAxis: {
      type: 'category',
      data: trendPoints.map((point) => point.label),
      boundaryGap: true,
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
      min: 0,
      max: 100,
      interval: 20,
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
        type: 'bar',
        barWidth: 30,
        data: lineData.map((point) => ({ ...point })),
        itemStyle: {
          color: '#93c5fd',
          borderRadius: [10, 10, 0, 0] as [number, number, number, number],
        },
        z: 1,
      },
      {
        type: 'line',
        smooth: trendPoints.length > 2 ? 0.35 : 0,
        showSymbol: true,
        symbol: 'circle',
        symbolSize: isSinglePoint ? 12 : 10,
        data: lineData,
        lineStyle: {
          width: 3,
          color: palette.primary,
          opacity: isSinglePoint ? 0 : 1,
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
        areaStyle: isSinglePoint
          ? undefined
          : {
              color: 'rgba(54, 95, 182, 0.08)',
            },
        z: 2,
      },
    ],
  }
}

export function computeWordCloudFontSize(entries: WordCloudEntry[], value: number): number {
  const values = entries
    .map((entry) => entry.value)
    .filter((entryValue) => Number.isFinite(entryValue) && entryValue >= 0)

  if (values.length === 0 || !Number.isFinite(value) || value < 0) {
    return WORD_CLOUD_MIN_SIZE
  }

  const minValue = Math.min(...values)
  const maxValue = Math.max(...values)
  if (maxValue <= minValue) {
    return Math.round((WORD_CLOUD_MIN_SIZE + WORD_CLOUD_MAX_SIZE) / 2)
  }

  const sqrtMin = Math.sqrt(minValue)
  const sqrtMax = Math.sqrt(maxValue)
  const normalized =
    (Math.sqrt(Math.max(value, minValue)) - sqrtMin) / Math.max(sqrtMax - sqrtMin, 1)

  return Math.round(WORD_CLOUD_MIN_SIZE + normalized * (WORD_CLOUD_MAX_SIZE - WORD_CLOUD_MIN_SIZE))
}
