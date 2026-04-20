import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { AnalysisDashboard } from '@/features/evaluations/shared/AnalysisDashboard'
import {
  buildTrendChartOption,
  computeWordCloudFontSize,
} from '@/features/evaluations/shared/analysis-dashboard-visuals'
import { createFacultyDashboardResponse } from '@/test/evaluations/analysis-pages.helpers'

const DASHBOARD_PALETTE = {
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

function renderTrendTooltip(
  option: ReturnType<typeof buildTrendChartOption>,
  pointIndex = 0,
): string {
  const tooltip = option.tooltip as {
    formatter?: (
      params: Array<{
        axisValueLabel: string
        data: {
          name: string
          value: number
        }
      }>,
    ) => string
  }
  const series = Array.isArray(option.series) ? option.series : []
  const barSeries = series[0] as {
    data: Array<{
      name: string
      value: number
    }>
  }

  return (
    tooltip.formatter?.([
      {
        axisValueLabel: barSeries.data[pointIndex].name,
        data: barSeries.data[pointIndex],
      },
    ]) ?? ''
  )
}

describe('AnalysisDashboard', () => {
  it('uses the approved evaluation-results bar geometry in the performance trend chart', () => {
    const option = buildTrendChartOption(
      DASHBOARD_PALETTE,
      [
        {
          label: '2025-26 · 1st Sem',
          fullLabel: 'AY 2025 - 2026 · 1st Semester · Midterm',
          score: 84.2,
          deltaFromPreviousTermPp: null,
          comparisonState: 'first_recorded',
        },
        {
          label: '2025-26 · 2nd Sem',
          fullLabel: 'AY 2025 - 2026 · 2nd Semester · Midterm',
          score: 79.8,
          deltaFromPreviousTermPp: -4.4,
          comparisonState: 'comparable',
        },
      ],
      'Trend chart test',
    )

    const series = Array.isArray(option.series) ? option.series : []
    const barSeries = series[0] as {
      type: string
      barWidth: number
      itemStyle: { borderRadius: number[]; color: string }
    }
    const lineSeries = series[1] as { type: string }

    expect(barSeries.type).toBe('bar')
    expect(barSeries.barWidth).toBe(30)
    expect(barSeries.itemStyle.borderRadius).toEqual([10, 10, 0, 0])
    expect(barSeries.itemStyle.color).toBe('#93c5fd')
    expect(lineSeries.type).toBe('line')
  })

  it('renders the first-recorded tooltip message when no prior term exists', () => {
    const option = buildTrendChartOption(
      DASHBOARD_PALETTE,
      [
        {
          label: '2024-25 · 2nd Sem',
          fullLabel: 'AY 2024 - 2025 · 2nd Semester · Finals',
          score: 79.4,
          deltaFromPreviousTermPp: null,
          comparisonState: 'first_recorded',
        },
      ],
      'Trend chart test',
    )

    expect(renderTrendTooltip(option)).toContain('First recorded period - no prior term to compare')
  })

  it('renders the hidden-history tooltip message when earlier data is outside the current window', () => {
    const option = buildTrendChartOption(
      DASHBOARD_PALETTE,
      [
        {
          label: '2024-25 · 2nd Sem',
          fullLabel: 'AY 2024 - 2025 · 2nd Semester · Finals',
          score: 79.4,
          deltaFromPreviousTermPp: null,
          comparisonState: 'hidden_previous',
        },
      ],
      'Trend chart test',
    )

    expect(renderTrendTooltip(option)).toContain(
      'Earlier data exists outside the current view window - change from previous term unavailable',
    )
  })

  it('renders signed comparison text for comparable points, including zero-change states', () => {
    const option = buildTrendChartOption(
      DASHBOARD_PALETTE,
      [
        {
          label: '2024-25 · 2nd Sem',
          fullLabel: 'AY 2024 - 2025 · 2nd Semester · Finals',
          score: 79.4,
          deltaFromPreviousTermPp: null,
          comparisonState: 'first_recorded',
        },
        {
          label: '2025-26 · 1st Sem',
          fullLabel: 'AY 2025 - 2026 · 1st Semester · Midterm',
          score: 83.6,
          deltaFromPreviousTermPp: 4.2,
          comparisonState: 'comparable',
        },
        {
          label: '2025-26 · 2nd Sem',
          fullLabel: 'AY 2025 - 2026 · 2nd Semester · Finals',
          score: 83.6,
          deltaFromPreviousTermPp: 0,
          comparisonState: 'comparable',
        },
      ],
      'Trend chart test',
    )

    expect(renderTrendTooltip(option, 1)).toContain('+4.2 pp from previous term')
    expect(renderTrendTooltip(option, 2)).toContain('No change from previous term')
  })

  it('scales higher-frequency word-cloud entries to a larger font size', () => {
    const entries = [
      { text: 'clarity', value: 2, sentiment: 'positive' as const },
      { text: 'paced guidance', value: 7, sentiment: 'neutral' as const },
    ]

    expect(computeWordCloudFontSize(entries, 7)).toBeGreaterThan(
      computeWordCloudFontSize(entries, 2),
    )
  })

  it('lets the user hide and restore the one-point trend notice', async () => {
    const user = userEvent.setup()
    const response = createFacultyDashboardResponse({
      collections: {
        ...createFacultyDashboardResponse().collections,
        trend_points: [createFacultyDashboardResponse().collections.trend_points[0]],
      },
    })

    render(
      <AnalysisDashboard
        roleVariant="faculty"
        introDescription="Dashboard test"
        response={response}
        isLoading={false}
        isError={false}
        error={null}
        showFilterMismatch={false}
        emptyTitle="No data"
        errorTitle="Error"
        periodControls={{
          mode: 'current_period',
          onModeChange: () => undefined,
          academicYearValue: 'AY 2025-2026',
          academicYearOptions: [],
          onAcademicYearChange: () => undefined,
          semesterValue: '1st Semester',
          semesterOptions: [],
          onSemesterChange: () => undefined,
          periodValue: 'midterm',
          periodOptions: [],
          onPeriodChange: () => undefined,
        }}
      />,
    )

    expect(screen.getByText('Not enough history to show a reliable trend yet.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Hide notice' }))

    expect(
      screen.queryByText('Not enough history to show a reliable trend yet.'),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show notice' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Show notice' }))

    expect(screen.getByText('Not enough history to show a reliable trend yet.')).toBeInTheDocument()
  })

  it('shows an explicit empty state when no feedback keywords are available', () => {
    const response = createFacultyDashboardResponse({
      collections: {
        ...createFacultyDashboardResponse().collections,
        keyword_summary: [],
      },
    })

    render(
      <AnalysisDashboard
        roleVariant="faculty"
        introDescription="Dashboard test"
        response={response}
        isLoading={false}
        isError={false}
        error={null}
        showFilterMismatch={false}
        emptyTitle="No data"
        errorTitle="Error"
        periodControls={{
          mode: 'current_period',
          onModeChange: () => undefined,
          academicYearValue: 'AY 2025-2026',
          academicYearOptions: [],
          onAcademicYearChange: () => undefined,
          semesterValue: '1st Semester',
          semesterOptions: [],
          onSemesterChange: () => undefined,
          periodValue: 'midterm',
          periodOptions: [],
          onPeriodChange: () => undefined,
        }}
      />,
    )

    expect(screen.getByText('No feedback themes available yet')).toBeInTheDocument()
    expect(
      screen.getByText('No meaningful recurring keywords are available for this selection.'),
    ).toBeInTheDocument()
  })

  it('shows an explicit empty state when the selected keyword category has no themes', async () => {
    const user = userEvent.setup()
    const response = createFacultyDashboardResponse({
      collections: {
        ...createFacultyDashboardResponse().collections,
        keyword_summary: [
          {
            normalized_keyphrase: 'clear explanation',
            frequency: 4,
            sentiment_label: 'positive',
          },
        ],
      },
    })

    render(
      <AnalysisDashboard
        roleVariant="faculty"
        introDescription="Dashboard test"
        response={response}
        isLoading={false}
        isError={false}
        error={null}
        showFilterMismatch={false}
        emptyTitle="No data"
        errorTitle="Error"
        periodControls={{
          mode: 'current_period',
          onModeChange: () => undefined,
          academicYearValue: 'AY 2025-2026',
          academicYearOptions: [],
          onAcademicYearChange: () => undefined,
          semesterValue: '1st Semester',
          semesterOptions: [],
          onSemesterChange: () => undefined,
          periodValue: 'midterm',
          periodOptions: [],
          onPeriodChange: () => undefined,
        }}
      />,
    )

    await user.click(screen.getByRole('combobox', { name: 'Feedback Cloud Filter' }))
    await user.click(screen.getByRole('option', { name: 'Neutral' }))

    expect(screen.getByText('No neutral feedback themes available yet')).toBeInTheDocument()
    expect(
      screen.getByText(
        'No meaningful recurring neutral keywords are available for this selection.',
      ),
    ).toBeInTheDocument()
  })
})
