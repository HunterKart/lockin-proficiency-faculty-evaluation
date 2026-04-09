import { useState, type JSX } from 'react'
import {
  FileText,
  Info,
  Lightbulb,
  RefreshCcw,
  Sparkles,
  TrendingUp,
  TriangleAlert,
  Users,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { SelectField, type SelectFieldOption } from '@/components/ui/select-field'
import { AnalysisWarningState } from '@/features/evaluations/shared/AnalysisSurfaceState'
import {
  dashboardControlBarContainerClassName,
  dashboardEnabledTriggerClassName,
  dashboardFilterLabelClassName,
  dashboardSegmentedControlButtonClassName,
  dashboardSegmentedControlClassName,
} from '@/features/evaluations/shared/dashboard-control-bar'
import { cn } from '@/lib/utils'

type TimeMode = 'current_period' | 'specific_period'

type FilterSelection = {
  timeMode: TimeMode
  academicYear: string
  semester: string
  period: string
  subject: string
}

type InsightItem = {
  title: string
  body: string
}

type SuggestionItem = {
  title: string
  body: string
}

type GeneratedInsight = {
  confidenceScore: number
  responseCount: number
  summary: string
  keyTakeaway: string
  confidenceExplanation: string
}

const ACADEMIC_YEAR_OPTIONS: SelectFieldOption[] = [
  { value: 'all-academic-year', label: 'All Academic Year' },
  { value: 'ay-2025-2026', label: 'AY 2025-2026' },
  { value: 'ay-2024-2025', label: 'AY 2024-2025' },
]

const SEMESTER_OPTIONS: SelectFieldOption[] = [
  { value: 'all-semester', label: 'All Semester' },
  { value: 'first-semester', label: '1st Semester' },
  { value: 'second-semester', label: '2nd Semester' },
  { value: 'summer', label: 'Summer' },
]

const PERIOD_OPTIONS: SelectFieldOption[] = [
  { value: 'all-period', label: 'All Period' },
  { value: 'preliminary', label: 'Preliminary' },
  { value: 'midterm', label: 'Midterm' },
  { value: 'final', label: 'Final' },
]

const SUBJECT_OPTIONS: SelectFieldOption[] = [
  { value: 'overall', label: 'Overall' },
  { value: 'mathematics-101', label: 'Mathematics 101' },
  { value: 'physics-202', label: 'Physics 202' },
  { value: 'programming-1', label: 'Programming 1' },
]

const DEFAULT_FILTERS: FilterSelection = {
  timeMode: 'current_period',
  academicYear: 'all-academic-year',
  semester: 'all-semester',
  period: 'all-period',
  subject: 'overall',
}

const STRENGTHS: InsightItem[] = [
  {
    title: 'Teaching Effectiveness',
    body: 'Your ability to synthesize complex topics into digestible segments has led to a 15% increase in student comprehension scores this term.',
  },
  {
    title: 'Professionalism',
    body: 'Peer reviews consistently highlight your punctuality and proactive contribution to department-wide curriculum development initiatives.',
  },
  {
    title: 'Subject Mastery',
    body: 'Deep technical knowledge allows you to answer spontaneous student questions with historical context and real-world application examples.',
  },
]

const GROWTH_AREAS: InsightItem[] = [
  {
    title: 'Lecture Pacing',
    body: 'Analysis of session logs suggests the final 15 minutes of lectures are often rushed, potentially limiting time for Q&A.',
  },
  {
    title: 'Interactive Engagement',
    body: 'While lecture content is strong, there is a lower frequency of student-led discussion compared to peer benchmarks.',
  },
  {
    title: 'Assessment Clarity',
    body: 'Rubric expectations for mid-term projects were flagged by 12% of students as needing more specific examples.',
  },
]

const ACTIONABLE_SUGGESTIONS: SuggestionItem[] = [
  {
    title: 'Add recap moments and quick polls',
    body: 'Introduce 5-minute pauses every 20 minutes to ask questions or use digital polling tools to ensure class comprehension and increase active participation.',
  },
  {
    title: 'Set explicit communication expectations',
    body: 'Define specific hours for email replies in the syllabus (for example, allow 24-48 hours for responses during weekdays) to manage student expectations regarding responsiveness.',
  },
  {
    title: 'Incorporate peer-to-peer discussions',
    body: 'Dedicate time for small group activities where students can discuss complex topics before returning to the main lecture, reducing the one-directional feel.',
  },
]

function getOptionLabel(options: SelectFieldOption[], value: string): string {
  return options.find((option) => option.value === value)?.label ?? value
}

function buildAnalysisBasis(selection: FilterSelection): string {
  if (selection.timeMode === 'current_period') {
    return 'Using your current evaluation period as the basis for this AI analysis.'
  }

  const parts = [
    getOptionLabel(ACADEMIC_YEAR_OPTIONS, selection.academicYear),
    getOptionLabel(SEMESTER_OPTIONS, selection.semester),
    getOptionLabel(PERIOD_OPTIONS, selection.period),
    getOptionLabel(SUBJECT_OPTIONS, selection.subject),
  ]

  return `Using ${parts.join(' · ')} as the basis for this AI analysis.`
}

function buildGeneratedInsight(selection: FilterSelection): GeneratedInsight {
  if (selection.timeMode === 'current_period') {
    return {
      confidenceScore: 94,
      responseCount: 142,
      summary:
        'Your current-period evaluation data shows strong teaching effectiveness, professionalism, and subject clarity. The most consistent opportunity is to translate that expertise into more interactive class moments so students stay engaged through the full session.',
      keyTakeaway:
        'Focus on interactive learning techniques to bridge the gap between high subject knowledge and sustained student participation.',
      confidenceExplanation:
        'Based on 142 student responses from the current evaluation period, this analysis is highly reliable and reflects consistent feedback patterns.',
    }
  }

  if (selection.subject !== 'overall') {
    return {
      confidenceScore: 88,
      responseCount: 58,
      summary:
        'This subject-specific analysis shows that students value your clarity and preparedness, but they need more pause points and worked examples during dense lessons. The strongest gains will come from pacing refinement and clearer transitions between concepts.',
      keyTakeaway:
        'Use more structured checkpoints inside each lesson so students can absorb complex material before moving forward.',
      confidenceExplanation:
        'Based on 58 subject-specific responses, this analysis is reliable for targeted course-level improvements.',
    }
  }

  return {
    confidenceScore: 91,
    responseCount: 86,
    summary:
      'This period-focused review shows that your communication, preparedness, and classroom professionalism remain strong. The clearest growth opportunity is to create more visible opportunities for dialogue and reinforce expectations around feedback timelines.',
    keyTakeaway:
      'Prioritize mid-lesson engagement and clearer response-time expectations to improve the student experience in the selected period.',
    confidenceExplanation:
      'Based on 86 responses from the selected evaluation period, this analysis is dependable and highlights repeated trends.',
  }
}

function EmptyState(): JSX.Element {
  return (
    <section
      aria-label="AI suggestions empty state"
      className="rounded-[1.75rem] border border-dashed border-border/80 bg-background/60 px-6 py-16 shadow-sm sm:px-10 sm:py-24"
    >
      <div className="mx-auto flex max-w-2xl flex-col items-center text-center">
        <div className="inline-flex size-24 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Sparkles className="size-12" />
        </div>
        <h3 className="mt-8 text-3xl font-semibold tracking-tight text-foreground">
          No AI suggestions generated yet
        </h3>
        <p className="mt-4 max-w-xl text-base leading-8 text-muted-foreground">
          Use the filters above and generate a preview to inspect the planned suggestion layout. Any
          cards shown on this screen remain illustrative until live suggestion endpoints are wired.
        </p>
      </div>
    </section>
  )
}

function InsightListCard({
  title,
  icon: Icon,
  items,
}: {
  title: string
  icon: LucideIcon
  items: InsightItem[]
}): JSX.Element {
  return (
    <article className="rounded-[1.75rem] border border-border bg-card p-6 shadow-sm">
      <div className="flex items-center gap-3 text-primary">
        <Icon className="size-7" />
        <h3 className="text-[1.8rem] font-semibold tracking-tight text-primary">{title}</h3>
      </div>

      <ul className="mt-6 space-y-5">
        {items.map((item) => (
          <li key={item.title} className="space-y-2 text-foreground">
            <div className="flex items-start gap-3">
              <span aria-hidden="true" className="mt-3 size-1.5 rounded-full bg-foreground" />
              <div className="space-y-1.5">
                <p className="text-[1.15rem] font-semibold leading-7">{item.title}</p>
                <p className="text-base leading-8 text-muted-foreground">{item.body}</p>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </article>
  )
}

function SummaryCard({
  basisLabel,
  insight,
}: {
  basisLabel: string
  insight: GeneratedInsight
}): JSX.Element {
  return (
    <section className="rounded-[1.75rem] border border-primary/20 bg-card p-6 shadow-sm sm:p-7">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.75fr)_20rem]">
        <div className="space-y-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-primary">
            <Sparkles className="size-4" />
            Generated by Gemini
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <h3 className="text-[2rem] font-semibold tracking-tight text-foreground">
                Your AI Evaluation Summary
              </h3>
              <p className="text-sm font-medium text-muted-foreground">{basisLabel}</p>
            </div>
            <p className="max-w-4xl text-lg leading-9 text-foreground/90">{insight.summary}</p>
          </div>

          <div className="rounded-2xl border border-primary/20 bg-primary/5 p-5">
            <p className="text-sm font-semibold uppercase tracking-[0.12em] text-primary">
              Key Takeaway
            </p>
            <p className="mt-3 text-lg leading-8 text-foreground/90">{insight.keyTakeaway}</p>
          </div>
        </div>

        <aside className="rounded-[1.5rem] border border-border bg-background/70 p-5 lg:border-l lg:border-l-primary/20">
          <div className="flex items-center justify-between gap-3">
            <h4 className="text-[1.05rem] font-semibold tracking-tight text-primary">
              AI Confidence Meter
            </h4>
            <span className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-card px-3 py-1.5 text-sm text-foreground">
              <Users className="size-4 text-primary" />
              {insight.responseCount}
            </span>
          </div>

          <div className="mt-6 space-y-4">
            <div className="flex items-end justify-between gap-4">
              <Progress value={insight.confidenceScore} className="h-2.5 bg-primary/15" />
              <span className="text-[2.2rem] font-semibold tracking-tight text-primary">
                {insight.confidenceScore}%
              </span>
            </div>

            <div className="rounded-2xl border border-primary/20 bg-card p-4">
              <div className="flex items-start gap-3">
                <Info className="mt-0.5 size-5 text-primary" />
                <p className="text-sm leading-7 text-muted-foreground">
                  {insight.confidenceExplanation}
                </p>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </section>
  )
}

function ActionableSuggestionsCard({ items }: { items: SuggestionItem[] }): JSX.Element {
  return (
    <section className="rounded-[1.75rem] border border-border bg-card p-6 shadow-sm sm:p-7">
      <div className="flex items-center gap-3 text-primary">
        <Lightbulb className="size-7" />
        <h3 className="text-[1.9rem] font-semibold tracking-tight text-primary">
          Actionable Suggestions
        </h3>
      </div>

      <ol className="mt-7 space-y-5">
        {items.map((item, index) => (
          <li
            key={item.title}
            className="rounded-2xl border border-primary/20 bg-primary/5 p-5 transition-colors duration-200 hover:bg-primary/[0.08]"
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <span className="inline-flex size-16 shrink-0 items-center justify-center rounded-full bg-primary text-3xl font-semibold text-primary-foreground shadow-sm">
                {index + 1}
              </span>
              <div className="space-y-2">
                <h4 className="text-[1.25rem] font-semibold tracking-tight text-foreground">
                  {item.title}
                </h4>
                <p className="text-lg leading-8 text-muted-foreground">{item.body}</p>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

export default function FacultyAISuggestionsPage(): JSX.Element {
  const [filters, setFilters] = useState<FilterSelection>(DEFAULT_FILTERS)
  const [generatedSelection, setGeneratedSelection] = useState<FilterSelection | null>(null)

  const hasResults = generatedSelection !== null
  const showSpecificPeriodFilters = filters.timeMode === 'specific_period'
  const generatedInsight = generatedSelection ? buildGeneratedInsight(generatedSelection) : null
  const generatedBasisLabel = generatedSelection ? buildAnalysisBasis(generatedSelection) : null
  const primaryActionLabel = hasResults ? 'Regenerate Preview' : 'Generate Preview'

  const academicYearContainerClassName =
    'w-full min-w-0 min-[1280px]:space-y-0 min-[1280px]:w-[10.625rem]'
  const semesterContainerClassName =
    'w-full min-w-0 min-[1280px]:space-y-0 min-[1280px]:w-[9.375rem]'
  const periodContainerClassName = 'w-full min-w-0 min-[1280px]:space-y-0 min-[1280px]:w-[8.125rem]'
  const subjectContainerClassName =
    'w-full min-w-0 min-[1280px]:space-y-0 min-[1280px]:w-[11.25rem]'

  return (
    <div className="space-y-6 pb-8">
      <PageSectionIntro
        eyebrow="Evaluation Analytics"
        title="AI Suggestions"
        description="Select evaluation data to generate AI-driven insights and actionable suggestions to improve your courses and teaching methodologies."
        titleClassName="text-3xl font-semibold tracking-tight sm:text-4xl"
        descriptionClassName="max-w-5xl text-base text-muted-foreground sm:text-lg"
        className="space-y-2"
        actions={
          hasResults ? (
            <Button
              type="button"
              size="lg"
              className="h-12 rounded-xl px-5"
              aria-label="Preview Report"
            >
              <FileText className="mr-2 size-5" />
              Preview Report
            </Button>
          ) : null
        }
      />

      <AnalysisWarningState
        title="Preview-only AI suggestions"
        description="This screen is not wired to live analysis-pipeline suggestion endpoints in the current rollout. The filters remain available for UI validation, and any generated cards below use illustrative preview content rather than backend AI output."
      />

      <section className={dashboardControlBarContainerClassName}>
        <div className="flex flex-col gap-3 min-[1280px]:flex-row min-[1280px]:items-center min-[1280px]:justify-between min-[1280px]:gap-6">
          <div className="flex flex-col gap-3 min-[1280px]:flex-row min-[1280px]:items-center min-[1280px]:gap-3">
            <div
              role="radiogroup"
              aria-label="Time Mode"
              className={dashboardSegmentedControlClassName}
            >
              {[
                { value: 'current_period', label: 'Current Period' },
                { value: 'specific_period', label: 'Specific Period' },
              ].map((option) => {
                const isActive = filters.timeMode === option.value

                return (
                  <Button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    variant="ghost"
                    size="md"
                    onClick={() =>
                      setFilters((current) => ({
                        ...current,
                        timeMode: option.value as TimeMode,
                      }))
                    }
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

            {showSpecificPeriodFilters ? (
              <div className="grid w-full gap-3 sm:grid-cols-2 min-[1280px]:flex min-[1280px]:w-auto min-[1280px]:flex-nowrap min-[1280px]:items-center">
                <SelectField
                  id="faculty-ai-suggestions-academic-year"
                  label="Academic Year"
                  value={filters.academicYear}
                  onValueChange={(value) =>
                    setFilters((current) => ({ ...current, academicYear: value }))
                  }
                  options={ACADEMIC_YEAR_OPTIONS}
                  placeholder="All Academic Year"
                  containerClassName={academicYearContainerClassName}
                  labelClassName={dashboardFilterLabelClassName}
                  triggerClassName={dashboardEnabledTriggerClassName}
                />
                <SelectField
                  id="faculty-ai-suggestions-semester"
                  label="Semester"
                  value={filters.semester}
                  onValueChange={(value) =>
                    setFilters((current) => ({ ...current, semester: value }))
                  }
                  options={SEMESTER_OPTIONS}
                  placeholder="All Semester"
                  containerClassName={semesterContainerClassName}
                  labelClassName={dashboardFilterLabelClassName}
                  triggerClassName={dashboardEnabledTriggerClassName}
                />
                <SelectField
                  id="faculty-ai-suggestions-period"
                  label="Period"
                  value={filters.period}
                  onValueChange={(value) =>
                    setFilters((current) => ({ ...current, period: value }))
                  }
                  options={PERIOD_OPTIONS}
                  placeholder="All Period"
                  containerClassName={periodContainerClassName}
                  labelClassName={dashboardFilterLabelClassName}
                  triggerClassName={dashboardEnabledTriggerClassName}
                />
                <SelectField
                  id="faculty-ai-suggestions-subject"
                  label="Subject"
                  value={filters.subject}
                  onValueChange={(value) =>
                    setFilters((current) => ({ ...current, subject: value }))
                  }
                  options={SUBJECT_OPTIONS}
                  placeholder="Select Subject"
                  containerClassName={subjectContainerClassName}
                  labelClassName={dashboardFilterLabelClassName}
                  triggerClassName={dashboardEnabledTriggerClassName}
                />
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-3 min-[1280px]:flex-row min-[1280px]:items-center">
            <div aria-hidden="true" className="hidden h-11 w-px bg-border/80 min-[1280px]:block" />
            <Button
              type="button"
              size="lg"
              onClick={() => setGeneratedSelection({ ...filters })}
              className="h-11 rounded-xl px-5"
            >
              {hasResults ? (
                <RefreshCcw className="mr-2 size-5" />
              ) : (
                <Sparkles className="mr-2 size-5" />
              )}
              {primaryActionLabel}
            </Button>
          </div>
        </div>
      </section>

      {hasResults && generatedInsight && generatedBasisLabel ? (
        <div className="space-y-6">
          <SummaryCard basisLabel={generatedBasisLabel} insight={generatedInsight} />

          <section className="grid gap-6 xl:grid-cols-2">
            <InsightListCard title="Your Strengths" icon={TrendingUp} items={STRENGTHS} />
            <InsightListCard title="Your Growth Areas" icon={TriangleAlert} items={GROWTH_AREAS} />
          </section>

          <ActionableSuggestionsCard items={ACTIONABLE_SUGGESTIONS} />
        </div>
      ) : (
        <EmptyState />
      )}
    </div>
  )
}
