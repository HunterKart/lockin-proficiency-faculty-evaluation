import { useEffect, useMemo, useState, type JSX } from 'react'
import { useQuery } from '@tanstack/react-query'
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

import type { FacultyAISuggestionsGenerateResponse } from '@/api/evaluations/ai-suggestions'
import type {
  AnalysisResultEvaluatorSource,
  FacultyRecordItem,
} from '@/api/evaluations/analysis'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { SelectField, type SelectFieldOption } from '@/components/ui/select-field'
import { resolveAnalysisErrorMessage } from '@/features/evaluations/shared/analysis-contract'
import {
  dashboardControlBarContainerClassName,
  dashboardEnabledTriggerClassName,
  dashboardFilterLabelClassName,
  dashboardSegmentedControlButtonClassName,
  dashboardSegmentedControlClassName,
} from '@/features/evaluations/shared/dashboard-control-bar'
import { useGenerateFacultyAISuggestions } from '@/hooks/useFacultyAISuggestions'
import {
  facultyAnalysisTemplateDetailQueryOptions,
  useFacultyAnalysisRecords,
} from '@/hooks/useEvaluationAnalysis'
import { cn } from '@/lib/utils'

type TimeMode = 'current_period' | 'specific_period'
type EvaluatorSourceValue = 'combined' | 'student' | 'department_head'

const OVERALL_SUBJECT_VALUE = 'overall'
const CONFIDENCE_TONE = [
  { min: 90, adjective: 'dependable' },
  { min: 70, adjective: 'generally reliable' },
  { min: 50, adjective: 'moderately reliable' },
  { min: 0, adjective: 'limited in reliability' },
] as const

function confidenceAdjective(value: number): string {
  return CONFIDENCE_TONE.find((item) => value >= item.min)?.adjective ?? 'limited in reliability'
}

function toApiEvaluatorSource(value: EvaluatorSourceValue): AnalysisResultEvaluatorSource {
  return value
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

function buildAcademicYearOptions(records: FacultyRecordItem[]): SelectFieldOption[] {
  return Array.from(
    new Set(records.map((record) => record.period.school_year_label).filter(Boolean)),
  ).map((label) => ({ value: label as string, label: label as string }))
}

function buildSemesterOptions(
  records: FacultyRecordItem[],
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

function buildAssessmentPeriodOptions(
  records: FacultyRecordItem[],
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

function buildErrorMessage(error: unknown): string {
  return resolveAnalysisErrorMessage(
    error,
    'AI Suggestions could not be generated right now. Please try again later.',
  )
}

function buildEmptyStateMessage(
  result: FacultyAISuggestionsGenerateResponse | null,
  timeMode: TimeMode,
): string {
  const reason = result?.empty_state.reason
  if (reason === 'no_completed_run') {
    return 'No completed analysis run is available for the selected period yet.'
  }
  if (reason === 'no_results_for_filter') {
    return 'No analyzed comment evidence is available for the selected evaluator source or subject yet.'
  }
  if (reason === 'no_scope_results') {
    return timeMode === 'current_period'
      ? 'Your current period does not have analyzed comment results available yet.'
      : 'The selected period or subject does not have analyzed comment results available yet.'
  }
  return 'Select a period, subject, and evaluation source, then generate AI Suggestions to see coaching-focused improvement guidance.'
}

function EmptyState({ title, message }: { title: string; message: string }): JSX.Element {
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
  result: FacultyAISuggestionsGenerateResponse
}): JSX.Element {
  const suggestionResult = result.suggestion_result
  if (!suggestionResult) {
    return <></>
  }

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
          Based on {result.respondent_count} responses from the selected faculty evaluation evidence,
          this analysis is {confidenceAdjective(suggestionResult.confidence_percentage)} and
          highlights trends that appear across the available analyzed comments.
        </p>
      </article>
    </section>
  )
}

export default function FacultyAISuggestionsPage(): JSX.Element {
  const [timeMode, setTimeMode] = useState<TimeMode>('current_period')
  const [academicYear, setAcademicYear] = useState('')
  const [semester, setSemester] = useState('')
  const [specificPeriodId, setSpecificPeriodId] = useState('')
  const [subjectValue, setSubjectValue] = useState(OVERALL_SUBJECT_VALUE)
  const [evaluatorSource, setEvaluatorSource] = useState<EvaluatorSourceValue>('combined')
  const [activeResult, setActiveResult] = useState<FacultyAISuggestionsGenerateResponse | null>(
    null,
  )

  const recordsQuery = useFacultyAnalysisRecords()
  const generateMutation = useGenerateFacultyAISuggestions()
  const {
    error: generateError,
    isError: isGenerateError,
    isPending: isGenerating,
    mutateAsync: generateSuggestions,
    reset: resetGeneration,
  } = generateMutation

  const records = useMemo(() => recordsQuery.data?.records ?? [], [recordsQuery.data?.records])
  const latestRecord = records[0] ?? null
  const activePeriodId =
    timeMode === 'current_period'
      ? latestRecord?.period.period_id ?? null
      : specificPeriodId
        ? Number(specificPeriodId)
        : null

  const templateDetailQuery = useQuery({
    ...facultyAnalysisTemplateDetailQueryOptions({
      periodId: activePeriodId ?? 0,
      evaluatorSource: evaluatorSource,
      subjectId: subjectValue === OVERALL_SUBJECT_VALUE ? undefined : Number(subjectValue),
    }),
    enabled: activePeriodId != null,
  })

  const academicYearOptions = useMemo(() => buildAcademicYearOptions(records), [records])
  const semesterOptions = useMemo(
    () => buildSemesterOptions(records, academicYear),
    [records, academicYear],
  )
  const periodOptions = useMemo(
    () => buildAssessmentPeriodOptions(records, academicYear, semester),
    [records, academicYear, semester],
  )
  const subjectOptions = useMemo<SelectFieldOption[]>(
    () => [
      { value: OVERALL_SUBJECT_VALUE, label: 'Overall' },
      ...((templateDetailQuery.data?.subject_options ?? []).map((subject) => ({
        value: String(subject.subject_id),
        label: subject.subject_code
          ? `${subject.subject_code} • ${subject.subject_name}`
          : subject.subject_name,
      })) satisfies SelectFieldOption[]),
    ],
    [templateDetailQuery.data?.subject_options],
  )
  const evaluatorSourceOptions = useMemo<SelectFieldOption[]>(
    () => [
      { value: 'combined', label: 'Combined' },
      { value: 'student', label: 'Students' },
      { value: 'department_head', label: 'Dept. Head' },
    ],
    [],
  )

  useEffect(() => {
    setActiveResult(null)
    resetGeneration()
  }, [timeMode, academicYear, semester, specificPeriodId, subjectValue, evaluatorSource, resetGeneration])

  useEffect(() => {
    const validValues = new Set(subjectOptions.map((option) => option.value))
    if (!validValues.has(subjectValue)) {
      setSubjectValue(OVERALL_SUBJECT_VALUE)
    }
  }, [subjectOptions, subjectValue])

  const noAnalysisPeriods = records.length === 0
  const canGenerate =
    !isGenerating &&
    !noAnalysisPeriods &&
    activePeriodId != null &&
    (timeMode === 'current_period' || specificPeriodId.length > 0)

  async function handleGenerate(): Promise<void> {
    if (!canGenerate || activePeriodId == null) {
      return
    }
    const response = await generateSuggestions({
      period_id: activePeriodId,
      subject_id: subjectValue === OVERALL_SUBJECT_VALUE ? undefined : Number(subjectValue),
      evaluator_source: toApiEvaluatorSource(evaluatorSource),
    })
    setActiveResult(response)
  }

  const resultArea = (() => {
    if (isGenerating) {
      return <LoadingState />
    }
    if (isGenerateError) {
      return <ErrorState message={buildErrorMessage(generateError)} />
    }
    if (!activeResult) {
      if (noAnalysisPeriods) {
        return (
          <EmptyState
            title="No analyzed periods available"
            message="Faculty AI Suggestions becomes available after an analysis run is completed for at least one evaluation period."
          />
        )
      }
      return (
        <EmptyState
          title="No AI suggestions generated yet"
          message="Select your faculty evaluation scope, then generate AI Suggestions to see anonymous coaching guidance based on analyzed evaluation comments."
        />
      )
    }
    if (activeResult.empty_state.is_empty || !activeResult.suggestion_result) {
      return (
        <EmptyState
          title="No suggestions available for this selection"
          message={buildEmptyStateMessage(activeResult, timeMode)}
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
        description="Generate anonymous, coaching-focused suggestions for teaching improvement using your analyzed evaluation comments and existing analysis results."
      />

      <section className={dashboardControlBarContainerClassName}>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 min-[1280px]:flex-row min-[1280px]:items-center min-[1280px]:justify-between">
            <div
              role="radiogroup"
              aria-label="Time Mode"
              className={dashboardSegmentedControlClassName}
            >
              {[
                { value: 'current_period', label: 'Current Period' },
                { value: 'specific_period', label: 'Specific Period' },
              ].map((option) => {
                const isActive = timeMode === option.value
                return (
                  <Button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    variant="ghost"
                    size="md"
                    onClick={() => setTimeMode(option.value as TimeMode)}
                    disabled={isGenerating}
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

            <Button
              type="button"
              size="lg"
              onClick={handleGenerate}
              disabled={!canGenerate}
              className="h-11 rounded-xl px-5"
            >
              <Sparkles className="mr-2 size-5" />
              Generate Suggestions
            </Button>
          </div>

          <div className="grid gap-3 lg:grid-cols-5">
            {timeMode === 'specific_period' ? (
              <>
                <SelectField
                  id="faculty-ai-suggestions-academic-year"
                  label="Academic Year"
                  value={academicYear}
                  onValueChange={(value) => {
                    setAcademicYear(value)
                    setSemester('')
                    setSpecificPeriodId('')
                  }}
                  options={academicYearOptions}
                  placeholder="Academic Year"
                  containerClassName="w-full"
                  labelClassName={dashboardFilterLabelClassName}
                  triggerClassName={dashboardEnabledTriggerClassName}
                  disabled={isGenerating}
                />
                <SelectField
                  id="faculty-ai-suggestions-semester"
                  label="Semester"
                  value={semester}
                  onValueChange={(value) => {
                    setSemester(value)
                    setSpecificPeriodId('')
                  }}
                  options={semesterOptions}
                  placeholder="Semester"
                  containerClassName="w-full"
                  labelClassName={dashboardFilterLabelClassName}
                  triggerClassName={dashboardEnabledTriggerClassName}
                  disabled={isGenerating}
                />
                <SelectField
                  id="faculty-ai-suggestions-period"
                  label="Period"
                  value={specificPeriodId}
                  onValueChange={setSpecificPeriodId}
                  options={periodOptions}
                  placeholder="Select period"
                  containerClassName="w-full"
                  labelClassName={dashboardFilterLabelClassName}
                  triggerClassName={dashboardEnabledTriggerClassName}
                  disabled={isGenerating}
                />
              </>
            ) : (
              <div className="grid gap-3 lg:col-span-3 lg:grid-cols-3">
                <div className="rounded-xl border border-border bg-muted/20 px-4 py-3">
                  <p className={dashboardFilterLabelClassName}>Academic Year</p>
                  <p className="mt-1 text-sm text-foreground">
                    {latestRecord
                      ? formatAcademicYearLabel(latestRecord.period.school_year_label)
                      : 'No analyzed periods available'}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-muted/20 px-4 py-3">
                  <p className={dashboardFilterLabelClassName}>Semester</p>
                  <p className="mt-1 text-sm text-foreground">
                    {latestRecord?.period.semester ?? '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-muted/20 px-4 py-3">
                  <p className={dashboardFilterLabelClassName}>Period</p>
                  <p className="mt-1 text-sm text-foreground">
                    {latestRecord
                      ? formatShortPeriodLabel(latestRecord.period.assessment_period)
                      : '—'}
                  </p>
                </div>
              </div>
            )}

            <SelectField
              id="faculty-ai-suggestions-subject"
              label="Subject"
              value={subjectValue}
              onValueChange={setSubjectValue}
              options={subjectOptions}
              placeholder="Overall"
              containerClassName="w-full"
              labelClassName={dashboardFilterLabelClassName}
              triggerClassName={dashboardEnabledTriggerClassName}
              disabled={isGenerating || activePeriodId == null}
            />
            <SelectField
              id="faculty-ai-suggestions-source"
              label="Evaluation Source"
              value={evaluatorSource}
              onValueChange={(value) => setEvaluatorSource(value as EvaluatorSourceValue)}
              options={evaluatorSourceOptions}
              placeholder="Combined"
              containerClassName="w-full"
              labelClassName={dashboardFilterLabelClassName}
              triggerClassName={dashboardEnabledTriggerClassName}
              disabled={isGenerating}
            />
          </div>
        </div>
      </section>

      {resultArea}
    </div>
  )
}
