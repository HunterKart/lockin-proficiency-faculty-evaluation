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

type ScopeMode = 'self' | 'department'
type TimeMode = 'current_period' | 'specific_period'

type FilterSelection = {
  scope: ScopeMode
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
  summaryHeading: string
  strengthsHeading: string
  growthHeading: string
  confidenceScore: number
  responseCount: number
  summary: string
  keyTakeaway: string
  confidenceExplanation: string
  strengths: InsightItem[]
  growthAreas: InsightItem[]
  actionableSuggestions: SuggestionItem[]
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
  { value: 'strategic-management', label: 'Strategic Management' },
  { value: 'organizational-leadership', label: 'Organizational Leadership' },
  { value: 'research-methods', label: 'Research Methods' },
]

const DEFAULT_FILTERS: FilterSelection = {
  scope: 'department',
  timeMode: 'current_period',
  academicYear: 'all-academic-year',
  semester: 'all-semester',
  period: 'all-period',
  subject: 'overall',
}

const SELF_STRENGTHS: InsightItem[] = [
  {
    title: 'Teaching Effectiveness',
    body: 'Your ability to synthesize complex topics into digestible segments has led to stronger student comprehension and engagement.',
  },
  {
    title: 'Professionalism',
    body: 'Evaluation feedback consistently highlights your preparedness, clarity, and responsiveness in academic interactions.',
  },
  {
    title: 'Subject Mastery',
    body: 'Strong subject knowledge allows you to explain concepts with relevant examples and respond confidently to student questions.',
  },
]

const SELF_GROWTH_AREAS: InsightItem[] = [
  {
    title: 'Lecture Pacing',
    body: 'Some sessions appear to become rushed toward the end, reducing time for reflection, clarification, or questions.',
  },
  {
    title: 'Interactive Engagement',
    body: 'Student responses suggest there may be fewer opportunities for discussion, collaboration, or participatory learning moments.',
  },
  {
    title: 'Assessment Clarity',
    body: 'Some evaluation feedback indicates that rubric expectations or task examples could be made more explicit.',
  },
]

const SELF_ACTIONABLE_SUGGESTIONS: SuggestionItem[] = [
  {
    title: 'Add recap moments and quick polls',
    body: 'Introduce short pauses for recap questions or digital polls during lectures to improve participation and check student understanding.',
  },
  {
    title: 'Set explicit communication expectations',
    body: 'Clarify response timelines, consultation schedules, and feedback windows to better manage student expectations.',
  },
  {
    title: 'Incorporate peer-to-peer discussions',
    body: 'Create structured small-group activities so students can process difficult concepts before returning to whole-class instruction.',
  },
]

const DEPARTMENT_STRENGTHS: InsightItem[] = [
  {
    title: 'Consistent Instructional Clarity',
    body: 'Students across the department frequently report that lessons are understandable and course expectations are clearly communicated.',
  },
  {
    title: 'Strong Subject Expertise',
    body: 'Department-wide feedback suggests faculty are seen as knowledgeable and capable of explaining specialized material effectively.',
  },
  {
    title: 'Positive Classroom Structure',
    body: 'Many courses show strong organization, well-paced modules, and reliable delivery of academic content.',
  },
]

const DEPARTMENT_GROWTH_AREAS: InsightItem[] = [
  {
    title: 'Feedback Timeliness',
    body: 'Department-level responses suggest that students would benefit from more timely academic feedback on assessments and requirements.',
  },
  {
    title: 'Instructional Engagement',
    body: 'Across several courses, students report wanting more interactive or collaborative teaching approaches.',
  },
  {
    title: 'Assessment Transparency',
    body: 'Some department-wide feedback points to inconsistent clarity in instructions, grading criteria, or performance expectations.',
  },
]

const DEPARTMENT_ACTIONABLE_SUGGESTIONS: SuggestionItem[] = [
  {
    title: 'Run a department workshop on interactive teaching strategies',
    body: 'Organize a short faculty development session focused on active learning, discussion facilitation, and classroom participation techniques.',
  },
  {
    title: 'Standardize assessment clarity guidelines',
    body: 'Encourage shared departmental practices for rubrics, assignment instructions, and sample outputs to improve consistency across courses.',
  },
  {
    title: 'Improve feedback turnaround norms',
    body: 'Establish practical expectations for returning graded work and communicating performance feedback to students across the department.',
  },
]

function getOptionLabel(options: SelectFieldOption[], value: string): string {
  return options.find((option) => option.value === value)?.label ?? value
}

function buildAnalysisBasis(selection: FilterSelection): string {
  if (selection.timeMode === 'current_period') {
    return selection.scope === 'department'
      ? 'Using the current department evaluation period as the basis for this AI analysis.'
      : 'Using your current evaluation period as the basis for this AI analysis.'
  }

  const parts = [
    getOptionLabel(ACADEMIC_YEAR_OPTIONS, selection.academicYear),
    getOptionLabel(SEMESTER_OPTIONS, selection.semester),
    getOptionLabel(PERIOD_OPTIONS, selection.period),
  ]

  if (selection.scope === 'self') {
    parts.push(getOptionLabel(SUBJECT_OPTIONS, selection.subject))
  }

  const prefix = selection.scope === 'department' ? 'department data' : 'your evaluation data'
  return `Using ${prefix} for ${parts.join(' · ')} as the basis for this AI analysis.`
}

function buildGeneratedInsight(selection: FilterSelection): GeneratedInsight {
  if (selection.scope === 'department') {
    if (selection.timeMode === 'current_period') {
      return {
        summaryHeading: 'AI Evaluation Summary',
        strengthsHeading: 'Strengths',
        growthHeading: 'Growth Areas',
        confidenceScore: 95,
        responseCount: 684,
        summary:
          'Current-period department evaluation data shows strong instructional clarity, subject expertise, and classroom organization across most courses. The clearest collective opportunity is to improve how consistently faculty create interactive learning moments and return actionable feedback to students.',
        keyTakeaway:
          'Prioritize department-wide support for interactive teaching and faster feedback practices to improve the student experience across courses.',
        confidenceExplanation:
          'Based on 684 department-level responses from the current evaluation period, this analysis is highly reliable and reflects repeated feedback patterns across the department.',
        strengths: DEPARTMENT_STRENGTHS,
        growthAreas: DEPARTMENT_GROWTH_AREAS,
        actionableSuggestions: DEPARTMENT_ACTIONABLE_SUGGESTIONS,
      }
    }

    return {
      summaryHeading: 'AI Evaluation Summary',
      strengthsHeading: 'Strengths',
      growthHeading: 'Growth Areas',
      confidenceScore: 91,
      responseCount: 248,
      summary:
        'For the selected period, the department continues to perform well in instructional clarity and content organization. The most consistent improvement themes center on assessment transparency, feedback turnaround, and giving students more opportunities for active participation inside courses.',
      keyTakeaway:
        'Use the selected period as a planning checkpoint to tighten assessment guidance and encourage more engaging teaching approaches across the department.',
      confidenceExplanation:
        'Based on 248 department responses from the selected period, this analysis is dependable and highlights trends that appear across multiple courses.',
      strengths: DEPARTMENT_STRENGTHS,
      growthAreas: DEPARTMENT_GROWTH_AREAS,
      actionableSuggestions: DEPARTMENT_ACTIONABLE_SUGGESTIONS,
    }
  }

  if (selection.timeMode === 'current_period') {
    return {
      summaryHeading: 'Your AI Evaluation Summary',
      strengthsHeading: 'Your Strengths',
      growthHeading: 'Your Growth Areas',
      confidenceScore: 92,
      responseCount: 126,
      summary:
        'Your current-period evaluation data shows strong teaching effectiveness, professionalism, and subject clarity. The clearest improvement opportunity is to translate that strength into more visible student engagement throughout the full lecture period.',
      keyTakeaway:
        'Focus on classroom interaction techniques that help students process complex topics before the final stretch of each lesson.',
      confidenceExplanation:
        'Based on 126 personal evaluation responses from the current evaluation period, this analysis is highly reliable and reflects consistent feedback patterns.',
      strengths: SELF_STRENGTHS,
      growthAreas: SELF_GROWTH_AREAS,
      actionableSuggestions: SELF_ACTIONABLE_SUGGESTIONS,
    }
  }

  if (selection.subject !== 'overall') {
    return {
      summaryHeading: 'Your AI Evaluation Summary',
      strengthsHeading: 'Your Strengths',
      growthHeading: 'Your Growth Areas',
      confidenceScore: 87,
      responseCount: 48,
      summary:
        'This subject-specific view shows that students value your clarity, preparation, and command of the material. The strongest gains will come from slowing down dense sections and adding more checkpoints so students can confirm understanding before moving on.',
      keyTakeaway:
        'Use subject-level pacing adjustments and worked examples to make demanding lessons easier for students to absorb.',
      confidenceExplanation:
        'Based on 48 subject-specific evaluation responses, this analysis is reliable for targeted course-level improvement.',
      strengths: SELF_STRENGTHS,
      growthAreas: SELF_GROWTH_AREAS,
      actionableSuggestions: SELF_ACTIONABLE_SUGGESTIONS,
    }
  }

  return {
    summaryHeading: 'Your AI Evaluation Summary',
    strengthsHeading: 'Your Strengths',
    growthHeading: 'Your Growth Areas',
    confidenceScore: 89,
    responseCount: 74,
    summary:
      'This period-focused review shows that students continue to recognize your professionalism, preparedness, and clarity. The most repeated development theme is to make participation more active and reduce the feeling that later parts of the lesson move too quickly.',
    keyTakeaway:
      'Use the selected period to refine pacing and create more structured student interaction moments in class.',
    confidenceExplanation:
      'Based on 74 responses from the selected evaluation period, this analysis is dependable and highlights repeated personal feedback trends.',
    strengths: SELF_STRENGTHS,
    growthAreas: SELF_GROWTH_AREAS,
    actionableSuggestions: SELF_ACTIONABLE_SUGGESTIONS,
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
                {insight.summaryHeading}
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

export default function DepartmentHeadAISuggestionsPage(): JSX.Element {
  const [filters, setFilters] = useState<FilterSelection>(DEFAULT_FILTERS)
  const [generatedSelection, setGeneratedSelection] = useState<FilterSelection | null>(null)

  const hasResults = generatedSelection !== null
  const showSpecificPeriodFilters = filters.timeMode === 'specific_period'
  const showSubjectFilter = filters.scope === 'self' && showSpecificPeriodFilters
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
        description="Select evaluation data to generate AI-driven insights and actionable suggestions to improve teaching performance and evaluation outcomes."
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
        description="This screen is not wired to live analysis-pipeline suggestion endpoints in the current rollout. The scope and timeframe controls remain available for UI validation, and any generated cards below use illustrative preview content rather than backend AI output."
      />

      <section className={dashboardControlBarContainerClassName}>
        <div className="flex flex-col gap-3 min-[1280px]:flex-row min-[1280px]:items-center min-[1280px]:justify-between min-[1280px]:gap-6">
          <div className="flex flex-col gap-3 min-[1280px]:flex-row min-[1280px]:items-center min-[1280px]:gap-3">
            <div
              role="radiogroup"
              aria-label="Scope"
              className={dashboardSegmentedControlClassName}
            >
              {[
                { value: 'self', label: 'My Result' },
                { value: 'department', label: 'Department' },
              ].map((option) => {
                const isActive = filters.scope === option.value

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
                        scope: option.value as ScopeMode,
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
                  id="department-head-ai-suggestions-academic-year"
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
                  id="department-head-ai-suggestions-semester"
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
                  id="department-head-ai-suggestions-period"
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
                {showSubjectFilter ? (
                  <SelectField
                    id="department-head-ai-suggestions-subject"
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
                ) : null}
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
            <InsightListCard
              title={generatedInsight.strengthsHeading}
              icon={TrendingUp}
              items={generatedInsight.strengths}
            />
            <InsightListCard
              title={generatedInsight.growthHeading}
              icon={TriangleAlert}
              items={generatedInsight.growthAreas}
            />
          </section>

          <ActionableSuggestionsCard items={generatedInsight.actionableSuggestions} />
        </div>
      ) : (
        <EmptyState />
      )}
    </div>
  )
}
