import { useEffect, useMemo, useState, type JSX } from 'react'
import {
  AlertCircle,
  Lightbulb,
  LoaderCircle,
  Sparkles,
  TrendingUp,
  TriangleAlert,
  UserRound,
  Users,
} from 'lucide-react'

import type {
  DepartmentHeadAISuggestionsGenerateResponse,
  DepartmentHeadAISuggestionScopeMode,
} from '@/api/evaluations/ai-suggestions'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { SelectField, type SelectFieldOption } from '@/components/ui/select-field'
import {
  ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS,
  resolveAnalysisErrorMessage,
  toAnalysisApiEvaluatorSource,
} from '@/features/evaluations/shared/analysis-contract'
import {
  dashboardControlBarContainerClassName,
  dashboardEnabledTriggerClassName,
  dashboardFilterLabelClassName,
  dashboardSegmentedControlButtonClassName,
  dashboardSegmentedControlClassName,
} from '@/features/evaluations/shared/dashboard-control-bar'
import { useDepartmentHeadAISuggestionFacultyOptions, useGenerateDepartmentHeadAISuggestions } from '@/hooks/useDepartmentHeadAISuggestions'
import { useDepartmentAnalysisRecords } from '@/hooks/useEvaluationAnalysis'
import { cn } from '@/lib/utils'

type EvaluatorSourceValue = 'combined' | 'students' | 'dept_head'

const CONFIDENCE_TONE = [
  { min: 90, adjective: 'dependable' },
  { min: 70, adjective: 'generally reliable' },
  { min: 50, adjective: 'moderately reliable' },
  { min: 0, adjective: 'limited in reliability' },
] as const

function buildEmptyStateMessage(
  result: DepartmentHeadAISuggestionsGenerateResponse | null,
  scope: DepartmentHeadAISuggestionScopeMode,
): string {
  const reason = result?.empty_state.reason
  if (reason === 'no_completed_run') {
    return 'No completed analysis run is available for the selected period yet.'
  }
  if (reason === 'no_results_for_filter') {
    return 'No analyzed comment evidence is available for the selected evaluator source yet.'
  }
  if (reason === 'no_scope_results') {
    return scope === 'faculty'
      ? 'The selected faculty member does not have analyzed comment results for this period yet.'
      : 'Your self scope does not have analyzed comment results for this period yet.'
  }
  return 'Select a period and generate AI Suggestions to see coaching-focused improvement guidance.'
}

function buildGenerationErrorMessage(error: unknown): string {
  return resolveAnalysisErrorMessage(
    error,
    'AI Suggestions could not be generated right now. Please try again later.',
  )
}

function confidenceAdjective(value: number): string {
  return CONFIDENCE_TONE.find((item) => value >= item.min)?.adjective ?? 'limited in reliability'
}

function formatAcademicYearLabel(label: string | null | undefined): string {
  if (!label) {
    return '—'
  }
  return label.replace(/(\d{4})\s*-\s*(\d{4})/, '$1 - $2')
}

function formatShortPeriodLabel(assessmentPeriod: string | null | undefined): string {
  const normalized = assessmentPeriod?.trim().toLowerCase()
  if (!normalized) {
    return '—'
  }
  return normalized.charAt(0).toUpperCase() + normalized.slice(1)
}

function buildAcademicYearOptions(
  records: Array<{ period: { school_year_label: string | null } }>,
): SelectFieldOption[] {
  return Array.from(new Set(records.map((record) => record.period.school_year_label).filter(Boolean)))
    .map((label) => ({
      value: label as string,
      label: formatAcademicYearLabel(label as string),
    }))
}

function buildSemesterOptions(
  records: Array<{ period: { school_year_label: string | null; semester: string | null } }>,
  academicYear: string,
): SelectFieldOption[] {
  return Array.from(
    new Set(
      records
        .filter((record) => !academicYear || record.period.school_year_label === academicYear)
        .map((record) => record.period.semester)
        .filter(Boolean),
    ),
  ).map((label) => ({ value: label as string, label: label as string }))
}

function buildPeriodOptions(
  records: Array<{
    period: {
      period_id: number
      school_year_label: string | null
      semester: string | null
      assessment_period: string | null
    }
  }>,
  academicYear: string,
  semester: string,
): SelectFieldOption[] {
  return records
    .filter((record) => !academicYear || record.period.school_year_label === academicYear)
    .filter((record) => !semester || record.period.semester === semester)
    .map((record) => ({
      value: String(record.period.period_id),
      label: formatShortPeriodLabel(record.period.assessment_period),
    }))
}

function EmptyState({
  title,
  message,
}: {
  title: string
  message: string
}): JSX.Element {
  return (
    <section className="rounded-[1.5rem] border border-dashed border-border bg-background/60 px-6 py-14 text-center shadow-sm sm:px-8">
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="mx-auto inline-flex size-16 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Sparkles className="size-8" />
        </div>
        <h3 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h3>
        <p className="text-base leading-7 text-muted-foreground">{message}</p>
      </div>
    </section>
  )
}

function ErrorState({ message }: { message: string }): JSX.Element {
  return (
    <section className="rounded-[1.5rem] border border-destructive/30 bg-destructive/5 px-6 py-6 shadow-sm">
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 size-5 text-destructive" />
        <div className="space-y-1">
          <h3 className="text-lg font-semibold text-foreground">Generation failed</h3>
          <p className="text-sm leading-6 text-muted-foreground">{message}</p>
        </div>
      </div>
    </section>
  )
}

function LoadingState(): JSX.Element {
  return (
    <section className="rounded-[1.5rem] border border-border bg-card px-6 py-10 shadow-sm">
      <div className="flex items-center gap-3 text-muted-foreground">
        <LoaderCircle className="size-5 animate-spin" />
        <p className="text-sm font-medium">Generating coaching suggestions from analyzed feedback…</p>
      </div>
    </section>
  )
}

function ResultListCard({
  title,
  icon: Icon,
  items,
}: {
  title: string
  icon: typeof TrendingUp
  items: Array<{ title: string; description: string }>
}): JSX.Element {
  return (
    <article className="rounded-[1.5rem] border border-border bg-card p-6 shadow-sm">
      <div className="flex items-center gap-3 text-primary">
        <Icon className="size-6" />
        <h3 className="text-xl font-semibold tracking-tight text-foreground">{title}</h3>
      </div>
      <ul className="mt-5 space-y-5">
        {items.map((item) => (
          <li key={item.title} className="space-y-1.5">
            <p className="text-sm font-semibold text-foreground">{item.title}</p>
            <p className="text-sm leading-6 text-muted-foreground">{item.description}</p>
          </li>
        ))}
      </ul>
    </article>
  )
}

function SummaryCard({
  result,
}: {
  result: DepartmentHeadAISuggestionsGenerateResponse
}): JSX.Element {
  const suggestionResult = result.suggestion_result
  if (!suggestionResult) {
    return <></>
  }

  const scopeLabel = result.scope.mode === 'self' ? 'self' : 'faculty'
  return (
    <section className="grid gap-6 lg:grid-cols-[minmax(0,1.8fr)_20rem]">
      <article className="rounded-[1.5rem] border border-primary/20 bg-card p-6 shadow-sm">
        <div className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.12em] text-primary">
          <Sparkles className="size-3.5" />
          AI-generated coaching summary
        </div>
        <h3 className="mt-4 text-2xl font-semibold tracking-tight text-foreground">
          AI Evaluation Summary
        </h3>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Using {result.filter_context_label} as the basis for this AI analysis.
        </p>
        <p className="mt-5 text-sm leading-7 text-foreground">{suggestionResult.summary}</p>
        <div className="mt-6 rounded-2xl border border-border bg-muted/30 p-4">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            Key Takeaway
          </p>
          <p className="mt-2 text-sm leading-6 text-foreground">
            {suggestionResult.key_takeaway}
          </p>
        </div>
      </article>

      <article className="rounded-[1.5rem] border border-border bg-card p-6 shadow-sm">
        <div className="flex items-center gap-2 text-primary">
          <Users className="size-5" />
          <h3 className="text-lg font-semibold text-foreground">AI Confidence Meter</h3>
        </div>
        <div className="mt-5 flex items-center gap-2 rounded-full bg-muted/40 px-3 py-1.5 text-sm text-muted-foreground">
          <UserRound className="size-4" />
          {result.respondent_count} respondents
        </div>
        <div className="mt-6 flex items-end gap-2">
          <span className="text-4xl font-semibold tracking-tight text-foreground">
            {suggestionResult.confidence_percentage}
          </span>
          <span className="pb-1 text-sm font-medium text-muted-foreground">%</span>
        </div>
        <Progress
          value={suggestionResult.confidence_percentage}
          className="mt-4 h-2.5"
          aria-label="AI confidence percentage"
        />
        <p className="mt-4 text-sm leading-6 text-muted-foreground">
          Based on {result.respondent_count} {scopeLabel} responses from the selected period, this
          analysis is {confidenceAdjective(suggestionResult.confidence_percentage)} and highlights
          trends that appear across the available evaluation evidence.
        </p>
      </article>
    </section>
  )
}

export default function DepartmentHeadAISuggestionsPage(): JSX.Element {
  const [scope, setScope] = useState<DepartmentHeadAISuggestionScopeMode>('self')
  const [academicYear, setAcademicYear] = useState('')
  const [semester, setSemester] = useState('')
  const [selectedPeriodId, setSelectedPeriodId] = useState('')
  const [selectedFacultyId, setSelectedFacultyId] = useState('')
  const [evaluatorSource, setEvaluatorSource] = useState<EvaluatorSourceValue>('combined')
  const [activeResult, setActiveResult] = useState<DepartmentHeadAISuggestionsGenerateResponse | null>(
    null,
  )

  const recordsQuery = useDepartmentAnalysisRecords()
  const facultyOptionsQuery = useDepartmentHeadAISuggestionFacultyOptions()
  const generateMutation = useGenerateDepartmentHeadAISuggestions()
  const {
    error: generateError,
    isError: isGenerateError,
    isPending: isGenerating,
    mutateAsync: generateSuggestions,
    reset: resetGeneration,
  } = generateMutation

  const records = useMemo(() => recordsQuery.data?.records ?? [], [recordsQuery.data?.records])
  const academicYearOptions = useMemo(() => buildAcademicYearOptions(records), [records])
  const semesterOptions = useMemo(
    () => buildSemesterOptions(records, academicYear),
    [records, academicYear],
  )
  const periodOptions = useMemo(
    () => buildPeriodOptions(records, academicYear, semester),
    [records, academicYear, semester],
  )
  const facultyOptions = useMemo<SelectFieldOption[]>(
    () =>
      (facultyOptionsQuery.data?.items ?? []).map((item) => ({
        value: String(item.faculty_id),
        label: item.faculty_name,
      })),
    [facultyOptionsQuery.data?.items],
  )
  const evaluatorSourceOptions = useMemo<SelectFieldOption[]>(
    () =>
      ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS.map((option) => ({
        value: option.value,
        label: option.label,
      })),
    [],
  )

  useEffect(() => {
    setActiveResult(null)
    resetGeneration()
  }, [scope, academicYear, semester, selectedPeriodId, selectedFacultyId, evaluatorSource, resetGeneration])

  const noAnalysisPeriods = records.length === 0
  const canGenerate =
    !isGenerating &&
    selectedPeriodId.length > 0 &&
    (scope === 'self' || selectedFacultyId.length > 0)

  async function handleGenerate(): Promise<void> {
    if (!canGenerate) {
      return
    }
    const response = await generateSuggestions({
      scope,
      period_id: Number(selectedPeriodId),
      faculty_id: scope === 'faculty' ? Number(selectedFacultyId) : undefined,
      evaluator_source: toAnalysisApiEvaluatorSource(evaluatorSource),
    })
    setActiveResult(response)
  }

  const resultArea = (() => {
    if (isGenerating) {
      return <LoadingState />
    }
    if (isGenerateError) {
      return <ErrorState message={buildGenerationErrorMessage(generateError)} />
    }
    if (!activeResult) {
      if (noAnalysisPeriods) {
        return (
          <EmptyState
            title="No analyzed periods available"
            message="Department head AI Suggestions becomes available after an analysis run is completed for at least one evaluation period."
          />
        )
      }
      return (
        <EmptyState
          title="No AI suggestions generated yet"
          message="Select a scope, period, and evaluator source, then generate AI Suggestions to see anonymous coaching guidance based on analyzed evaluation comments."
        />
      )
    }
    if (activeResult.empty_state.is_empty || !activeResult.suggestion_result) {
      return (
        <EmptyState
          title="No suggestions available for this selection"
          message={buildEmptyStateMessage(activeResult, scope)}
        />
      )
    }
    return (
      <div className="space-y-6">
        <SummaryCard result={activeResult} />
        <div className="grid gap-6 lg:grid-cols-2">
          <ResultListCard
            title="Strengths"
            icon={TrendingUp}
            items={activeResult.suggestion_result.strengths}
          />
          <ResultListCard
            title="Growth Areas"
            icon={TriangleAlert}
            items={activeResult.suggestion_result.growth_areas}
          />
        </div>
        <article className="rounded-[1.5rem] border border-border bg-card p-6 shadow-sm">
          <div className="flex items-center gap-3 text-primary">
            <Lightbulb className="size-6" />
            <h3 className="text-xl font-semibold tracking-tight text-foreground">
              Actionable Suggestions
            </h3>
          </div>
          <ol className="mt-5 space-y-5">
            {activeResult.suggestion_result.suggestions.map((item, index) => (
              <li key={item.title} className="flex gap-4">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                  {index + 1}
                </div>
                <div className="space-y-1.5">
                  <p className="text-sm font-semibold text-foreground">{item.title}</p>
                  <p className="text-sm leading-6 text-muted-foreground">{item.description}</p>
                </div>
              </li>
            ))}
          </ol>
        </article>
      </div>
    )
  })()

  return (
    <div className="space-y-8">
      <PageSectionIntro
        eyebrow="Evaluation Analytics"
        title="AI Suggestions"
        description="Generate anonymous, coaching-focused suggestions for teaching improvement using analyzed evaluation comments and existing analysis results."
      />

      <section className="space-y-4 rounded-[1.5rem] border border-border bg-card p-5 shadow-sm">
        <div className="rounded-[1.25rem] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 size-4.5 shrink-0" />
            <p>
              Evaluator identity remains anonymous. This page shows only improvement suggestions
              and does not expose raw comments or evaluator details.
            </p>
          </div>
        </div>

        <div className={cn(dashboardControlBarContainerClassName, 'grid gap-4 lg:grid-cols-4')}>
          <div className="space-y-2 lg:col-span-4">
            <p className={dashboardFilterLabelClassName}>Scope</p>
            <div className={cn(dashboardSegmentedControlClassName, 'inline-flex')}>
              {(['self', 'faculty'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={scope === value}
                  disabled={isGenerating}
                  className={cn(
                    dashboardSegmentedControlButtonClassName,
                    scope === value && dashboardEnabledTriggerClassName,
                  )}
                  onClick={() => {
                    setScope(value)
                    if (value === 'self') {
                      setSelectedFacultyId('')
                    }
                  }}
                >
                  {value === 'self' ? 'Self' : 'Faculty'}
                </button>
              ))}
            </div>
          </div>

          <SelectField
            id="department-head-ai-suggestions-academic-year"
            label="Academic Year"
            value={academicYear}
            options={academicYearOptions}
            onValueChange={(value) => {
              setAcademicYear(value)
              setSemester('')
              setSelectedPeriodId('')
            }}
            placeholder={
              records.length === 0 ? 'No analyzed periods available' : 'Academic Year'
            }
            disabled={isGenerating || records.length === 0}
            labelClassName={dashboardFilterLabelClassName}
          />

          <SelectField
            id="department-head-ai-suggestions-semester"
            label="Semester"
            value={semester}
            options={semesterOptions}
            onValueChange={(value) => {
              setSemester(value)
              setSelectedPeriodId('')
            }}
            placeholder="Semester"
            disabled={isGenerating || records.length === 0 || academicYear.length === 0}
            labelClassName={dashboardFilterLabelClassName}
          />

          <SelectField
            id="department-head-ai-suggestions-period"
            label="Period"
            value={selectedPeriodId}
            options={periodOptions}
            onValueChange={setSelectedPeriodId}
            placeholder={records.length === 0 ? 'No analyzed periods available' : 'Period'}
            disabled={isGenerating || records.length === 0 || semester.length === 0}
            labelClassName={dashboardFilterLabelClassName}
          />

          {scope === 'faculty' ? (
            <SelectField
              id="department-head-ai-suggestions-faculty"
              label="Faculty"
              value={selectedFacultyId}
              options={facultyOptions}
              onValueChange={setSelectedFacultyId}
              placeholder="Select faculty"
              disabled={isGenerating || facultyOptionsQuery.isLoading}
              labelClassName={dashboardFilterLabelClassName}
            />
          ) : null}

          <SelectField
            id="department-head-ai-suggestions-source"
            label="Evaluation Source"
            value={evaluatorSource}
            options={evaluatorSourceOptions}
            onValueChange={(value) => setEvaluatorSource(value as EvaluatorSourceValue)}
            placeholder="Select evaluator source"
            disabled={isGenerating}
            labelClassName={dashboardFilterLabelClassName}
          />

          <div className="flex items-end">
            <Button
              type="button"
              className="w-full sm:w-auto"
              disabled={!canGenerate}
              onClick={() => {
                void handleGenerate()
              }}
            >
              {isGenerating ? (
                <>
                  <LoaderCircle className="mr-2 size-4 animate-spin" />
                  Generating…
                </>
              ) : (
                'Generate Insights'
              )}
            </Button>
          </div>
        </div>
      </section>

      {resultArea}
    </div>
  )
}
