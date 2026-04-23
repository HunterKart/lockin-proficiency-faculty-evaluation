import { isAxiosError } from 'axios'
import { useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  BookOpen,
  Building2,
  CalendarRange,
  CheckCircle2,
  ChevronRight,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  LoaderCircle,
  type LucideIcon,
} from 'lucide-react'

import { type RoleName } from '@/api/auth'
import {
  generateEvaluationReport,
  type GenerateReportPayload,
  type ReportAssessmentPeriod,
  type ReportAvailableDepartmentsResponse,
  type ReportAvailableSourcesResponse,
  type ReportAvailableSubjectsResponse,
  type ReportEvaluationSource,
  type ReportOption,
  type ReportScope,
  type ReportSemester,
  type ReportSummaryPreviewRequest,
  type ReportTimeframeMap,
  type ReportType,
} from '@/api/evaluations/reports'
import type { FacultyDirectoryResolvedReportContext } from '@/api/evaluations/faculty-directory'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { SelectField, type SelectFieldOption } from '@/components/ui/select-field'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { triggerBlobDownload } from '@/features/evaluations/admin/download-utils'
import {
  AnalysisLoadingState,
  AnalysisSurfaceState,
} from '@/features/evaluations/shared/AnalysisSurfaceState'
import ReportCenterSummaryPreview from '@/features/evaluations/shared/ReportCenterSummaryPreview'
import { resolveAnalysisErrorMessage } from '@/features/evaluations/shared/analysis-contract'
import {
  DepartmentFilterDropdown,
  type DepartmentFilterOption,
} from '@/features/evaluations/shared/DepartmentFilterDropdown'
import {
  parseReportCenterPrefill,
  REPORT_CENTER_ENTRY_SEARCH_KEYS,
  type ReportCenterPrefill,
} from '@/features/evaluations/shared/report-center-prefill'
import { facultyDirectoryReportContextQueryOptions } from '@/hooks/useFacultyDirectory'
import {
  useAvailableReportDepartments,
  useAvailableReportSources,
  useAvailableReportSubjects,
  useAvailableReportTimeframes,
  useReportSummaryPreview,
} from '@/hooks/useEvaluationReports'
import { cn } from '@/lib/utils'

type ReportStep = 1 | 2 | 3
type ReportCenterRole = Extract<RoleName, 'university_admin' | 'department_head' | 'faculty'>
type GenerationState = 'review' | 'generating' | 'success' | 'error'

type SegmentedOption<T extends string> = {
  value: T
  label: string
  disabled?: boolean
  disabledReason?: string
}

type ReportCardOption = {
  value: ReportType
  label: string
  description: string
  outputLabel: string
  icon: LucideIcon
}

type SanitizedReportCenterPrefill = {
  reportType: ReportType
  scope: ReportScope
  academicYear: string
  semester: string
  period: string
  evaluationSource: ReportEvaluationSource
  subject: string
  department: string | null
  departmentName: string | null
  facultyName: string | null
  facultyId: string | null
  origin: ReportCenterPrefill['origin']
}

type GeneratedReportResult = {
  blob: Blob
  filename: string
  fileTypeLabel: string
  fileSizeLabel: string
}

type GenerationStage = {
  id: 'fetching' | 'computing' | 'building' | 'finalizing'
  label: string
}

const ALL_SEMESTER_VALUE = 'all-semester'
const ALL_PERIOD_VALUE = 'all-period'
const ALL_SUBJECTS_VALUE = 'all-subjects'

const REPORT_TYPE_OPTIONS: ReportCardOption[] = [
  {
    value: 'summary',
    label: 'Summary Report',
    description:
      'A detailed PDF summary of evaluation results using the established analytics output.',
    outputLabel: 'PDF',
    icon: FileText,
  },
  {
    value: 'data_export',
    label: 'Data Export',
    description:
      'An Excel export with raw evaluation rows, computed summaries, and chart-ready analysis data.',
    outputLabel: 'XLSX',
    icon: FileSpreadsheet,
  },
]

const SOURCE_LABELS: Record<ReportEvaluationSource, string> = {
  combined: 'Combined',
  students: 'Students',
  department_head: 'Dept. Head',
}

const GENERATION_STAGES: GenerationStage[] = [
  { id: 'fetching', label: 'Fetching evaluation data…' },
  { id: 'computing', label: 'Computing summaries…' },
  { id: 'building', label: 'Building report…' },
  { id: 'finalizing', label: 'Finalizing file…' },
]

function hasSelectOptionValue(options: SelectFieldOption[], value: string): boolean {
  return options.some((option) => option.value === value)
}

function hasSegmentedOptionValue<T extends string>(
  options: Array<SegmentedOption<T>>,
  value: string,
): value is T {
  return options.some((option) => option.value === value)
}

function getAllowedScopesForRole(role: ReportCenterRole): ReportScope[] {
  if (role === 'faculty') {
    return ['self']
  }
  if (role === 'department_head') {
    return ['department', 'self']
  }
  return ['university', 'department']
}

function getDefaultScopeForRole(role: ReportCenterRole): ReportScope | null {
  if (role === 'faculty') {
    return 'self'
  }
  return null
}

function getScopeLabel(scope: ReportScope): string {
  if (scope === 'university') return 'University'
  if (scope === 'department') return 'Department'
  return 'Self'
}

function shouldShowSubjectField({
  scope,
  evaluationSource,
}: {
  scope: ReportScope | null
  evaluationSource: ReportEvaluationSource | null
}): boolean {
  return scope === 'self' && evaluationSource !== null && evaluationSource !== 'department_head'
}

function sanitizeReportCenterPrefill(
  prefill: ReportCenterPrefill | null,
  role: ReportCenterRole,
): SanitizedReportCenterPrefill | null {
  if (!prefill) {
    return null
  }

  const allowsFacultyDirectorySelfScope =
    role === 'university_admin' &&
    prefill.origin === 'faculty_directory' &&
    prefill.scope === 'self'
  const allowedScopes = getAllowedScopesForRole(role)
  if (!allowedScopes.includes(prefill.scope) && !allowsFacultyDirectorySelfScope) {
    return null
  }

  if (!hasSegmentedOptionValue(REPORT_TYPE_OPTIONS, prefill.reportType)) {
    return null
  }
  if (
    prefill.evaluationSource !== 'combined' &&
    prefill.evaluationSource !== 'students' &&
    prefill.evaluationSource !== 'department_head'
  ) {
    return null
  }

  const semester = prefill.semester === ALL_SEMESTER_VALUE ? '' : (prefill.semester ?? '').trim()
  const period = prefill.period === ALL_PERIOD_VALUE ? '' : (prefill.period ?? '').trim()

  return {
    reportType: prefill.reportType,
    scope: prefill.scope,
    academicYear: prefill.academicYear.trim(),
    semester,
    period,
    evaluationSource: prefill.evaluationSource,
    subject: prefill.subject?.trim() ?? '',
    department: prefill.departmentId?.trim() ?? null,
    departmentName: prefill.departmentName?.trim() ?? null,
    facultyName: prefill.facultyName?.trim() ?? null,
    facultyId: prefill.facultyId?.trim() ?? null,
    origin: prefill.origin,
  }
}

function getInitialReportCenterPrefill(
  role: ReportCenterRole,
  search = typeof window === 'undefined' ? '' : window.location.search,
): SanitizedReportCenterPrefill | null {
  return sanitizeReportCenterPrefill(parseReportCenterPrefill(search), role)
}

function getReportContextToken(
  search = typeof window === 'undefined' ? '' : window.location.search,
): string | null {
  const params = new URLSearchParams(search)
  const token = params.get('report_context_token')
  return token && token.trim().length > 0 ? token.trim() : null
}

function stripReportCenterEntrySearch(
  search = typeof window === 'undefined' ? '' : window.location.search,
): string {
  const params = new URLSearchParams(search)
  let changed = false

  REPORT_CENTER_ENTRY_SEARCH_KEYS.forEach((key) => {
    if (params.has(key)) {
      params.delete(key)
      changed = true
    }
  })

  if (!changed) {
    return search
  }

  const nextQuery = params.toString()
  return nextQuery.length > 0 ? `?${nextQuery}` : ''
}

function facultyDirectoryContextToPrefill(
  context: FacultyDirectoryResolvedReportContext,
): ReportCenterPrefill {
  return {
    reportType: context.report_type,
    scope: context.scope,
    academicYear: context.academic_year,
    semester: context.semester,
    period: context.period,
    evaluationSource: context.evaluation_source,
    subject: context.subject ?? undefined,
    departmentName: context.department_name ?? undefined,
    facultyId: String(context.faculty_user_id),
    facultyName: context.faculty_name,
    origin: context.origin,
  }
}

function buildPrefillStateKey(prefill: SanitizedReportCenterPrefill): string {
  return JSON.stringify(prefill)
}

function normalizeOptionalSemester(value: string): ReportSemester | undefined {
  if (value === 'first-semester' || value === 'second-semester' || value === 'summer') {
    return value
  }
  return undefined
}

function normalizeOptionalPeriod(value: string): ReportAssessmentPeriod | undefined {
  if (value === 'midterm' || value === 'final') {
    return value
  }
  return undefined
}

function getAcademicYearLabel(value: string): string {
  if (!value.trim()) {
    return value
  }
  return value.includes(' - ') ? value : value.replace('-', ' - ')
}

function getSemesterLabel(value: string | null): string {
  if (value === 'first-semester') return '1st Semester'
  if (value === 'second-semester') return '2nd Semester'
  if (value === 'summer') return 'Summer'
  return 'All Semester'
}

function getPeriodLabel(value: string | null): string {
  if (value === 'midterm') return 'Midterm'
  if (value === 'final') return 'Final'
  return 'All Period'
}

function getSubjectDisplayLabel(subject: string | null): string | null {
  if (!subject) {
    return null
  }
  const trimmed = subject.trim()
  return trimmed.length > 0 ? trimmed : null
}

function getOutputFormatLabel(reportType: ReportType | null): string {
  if (reportType === 'summary') {
    return 'PDF'
  }
  if (reportType === 'data_export') {
    return 'XLSX'
  }
  return 'Output'
}

function formatBytes(size: number): string {
  if (size < 1024) {
    return `${size} B`
  }
  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`
  }
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function buildAcademicYearOptions(timeframes: ReportTimeframeMap | undefined): SelectFieldOption[] {
  return (timeframes?.academic_years ?? []).map((option) => ({
    value: option.value,
    label: option.label,
    disabled: !option.available,
    disabledReason: option.disabled_reason ?? undefined,
  }))
}

function buildSemesterOptions(
  timeframes: ReportTimeframeMap | undefined,
  academicYear: string,
): SelectFieldOption[] {
  if (!academicYear) {
    return []
  }
  return [
    { value: ALL_SEMESTER_VALUE, label: 'All Semester' },
    ...(timeframes?.semesters[academicYear] ?? []).map((option) => ({
      value: option.value,
      label: option.label,
      disabled: !option.available,
      disabledReason: option.disabled_reason ?? undefined,
    })),
  ]
}

function buildPeriodOptions(
  timeframes: ReportTimeframeMap | undefined,
  academicYear: string,
  semester: string,
): SelectFieldOption[] {
  if (!academicYear) {
    return []
  }

  const optionMap = new Map<string, ReportOption>()
  if (semester) {
    for (const option of timeframes?.periods[academicYear]?.[semester] ?? []) {
      optionMap.set(option.value, option)
    }
  } else {
    for (const semesterOptions of Object.values(timeframes?.periods[academicYear] ?? {})) {
      for (const option of semesterOptions) {
        const existing = optionMap.get(option.value)
        if (!existing || (!existing.available && option.available)) {
          optionMap.set(option.value, option)
        }
      }
    }
  }

  const periodOptions = ['midterm', 'final']
    .map((value) => optionMap.get(value))
    .filter((option): option is ReportOption => option !== undefined)
    .map((option) => ({
      value: option.value,
      label: option.label,
      disabled: !option.available,
      disabledReason: option.disabled_reason ?? undefined,
    }))

  return [{ value: ALL_PERIOD_VALUE, label: 'All Period' }, ...periodOptions]
}

function scopeHasAvailableTimeframe(
  timeframes: ReportTimeframeMap | undefined,
  academicYear: string,
  semester: string,
  period: string,
): boolean {
  if (!timeframes) {
    return false
  }
  if (!academicYear) {
    return timeframes.academic_years.some((option) => option.available)
  }

  const yearOption = timeframes.academic_years.find((option) => option.value === academicYear)
  if (!yearOption?.available) {
    return false
  }
  if (!semester) {
    if (!period) {
      return true
    }
    return Object.values(timeframes.periods[academicYear] ?? {}).some((options) =>
      options.some((option) => option.value === period && option.available),
    )
  }

  const semesterOption = (timeframes.semesters[academicYear] ?? []).find(
    (option) => option.value === semester,
  )
  if (!semesterOption?.available) {
    return false
  }
  if (!period) {
    return true
  }

  return Boolean(
    (timeframes.periods[academicYear]?.[semester] ?? []).find(
      (option) => option.value === period && option.available,
    ),
  )
}

function buildSourceOptions(
  availability: ReportAvailableSourcesResponse | undefined,
): Array<SegmentedOption<ReportEvaluationSource>> {
  if (!availability) {
    return []
  }
  return (Object.keys(SOURCE_LABELS) as ReportEvaluationSource[])
    .filter((value) => availability[value])
    .map((value) => ({
      value,
      label: SOURCE_LABELS[value],
      disabled: false,
      disabledReason: undefined,
    }))
}

function getAutoSelectableSource(
  availability: ReportAvailableSourcesResponse | undefined,
): ReportEvaluationSource | null {
  if (!availability) {
    return null
  }
  const availableSources = (Object.keys(SOURCE_LABELS) as ReportEvaluationSource[]).filter(
    (value) => availability[value],
  )
  return availableSources.length === 1 ? availableSources[0] : null
}

function buildDepartmentOptions(
  response: ReportAvailableDepartmentsResponse | undefined,
): DepartmentFilterOption[] {
  return (response?.departments ?? []).map((department) => ({
    value: department.value,
    label: department.label,
    departmentHead: '',
    disabled: false,
    disabledReason: undefined,
  }))
}

function buildSubjectOptions(
  response: ReportAvailableSubjectsResponse | undefined,
): SelectFieldOption[] {
  return [
    { value: ALL_SUBJECTS_VALUE, label: 'All Subjects' },
    ...(response?.subjects ?? []).map((subject) => ({
      value: subject.value,
      label: subject.label,
    })),
  ]
}

function isCanceledError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return true
  }
  return isAxiosError(error) && error.code === 'ERR_CANCELED'
}

function buildReviewRows({
  reportType,
  scope,
  includeScope,
  academicYear,
  semester,
  period,
  evaluationSource,
  departmentLabel,
  facultyName,
  subject,
}: {
  reportType: ReportType
  scope: ReportScope
  includeScope: boolean
  academicYear: string
  semester: string
  period: string
  evaluationSource: ReportEvaluationSource
  departmentLabel: string | null
  facultyName: string | null
  subject: string
}): Array<{ label: string; value: string }> {
  const rows: Array<{ label: string; value: string }> = [
    {
      label: 'Report Type',
      value: reportType === 'summary' ? 'Summary Report' : 'Data Export',
    },
    {
      label: 'Output Format',
      value: getOutputFormatLabel(reportType),
    },
  ]

  if (includeScope) {
    rows.push({ label: 'Scope', value: getScopeLabel(scope) })
  }
  if (facultyName) {
    rows.push({ label: 'Faculty Name', value: facultyName })
  }
  if (departmentLabel) {
    rows.push({ label: 'Department', value: departmentLabel })
  }

  const subjectLabel = getSubjectDisplayLabel(subject)
  if (subjectLabel) {
    rows.push({ label: 'Subject', value: subjectLabel })
  }

  rows.push({
    label: 'Academic Year',
    value: getAcademicYearLabel(academicYear),
  })
  rows.push({
    label: 'Semester',
    value: getSemesterLabel(semester || null),
  })
  rows.push({
    label: 'Period',
    value: getPeriodLabel(period || null),
  })
  rows.push({
    label: 'Evaluation Source',
    value: SOURCE_LABELS[evaluationSource],
  })
  return rows
}

function SectionHeading({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon
  title: string
  description?: string
}): JSX.Element {
  return (
    <div className="flex items-center gap-3">
      <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/8 text-foreground">
        <Icon className="size-6" />
      </span>
      <div className="space-y-0">
        <h3 className="text-[1.7rem] leading-none font-semibold tracking-tight text-foreground">
          {title}
        </h3>
        {description ? (
          <p className="text-sm leading-5 text-muted-foreground">{description}</p>
        ) : null}
      </div>
    </div>
  )
}

function StepCard({
  step,
  title,
  description,
  meta,
  children,
  footer,
  className,
}: {
  step: ReportStep
  title: string
  description: string
  meta?: JSX.Element | null
  children: JSX.Element
  footer: JSX.Element
  className?: string
}): JSX.Element {
  return (
    <section
      className={cn(
        'w-full overflow-hidden rounded-2xl border border-primary/25 bg-background shadow-sm',
        className,
      )}
    >
      <header className="border-b border-primary/20 bg-primary/[0.07] px-5 py-5 sm:px-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-center gap-4">
            <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary text-lg font-semibold text-primary-foreground">
              {step}
            </span>
            <div className="space-y-0">
              <h2 className="text-[2rem] leading-none font-semibold tracking-tight text-primary sm:text-[2.2rem]">
                {title}
              </h2>
              <p className="max-w-3xl text-sm leading-5 text-muted-foreground/95">{description}</p>
            </div>
          </div>
          {meta}
        </div>
      </header>

      <div className="px-5 py-6 sm:px-6 sm:py-7">{children}</div>

      <footer className="border-t border-primary/20 bg-muted/15 px-5 py-4 sm:px-6">{footer}</footer>
    </section>
  )
}

function StepMetaBadge({
  children,
  tone = 'default',
}: {
  children: string
  tone?: 'default' | 'primary'
}): JSX.Element {
  return (
    <span
      className={cn(
        'rounded-full border px-3 py-1 text-xs font-semibold tracking-[0.12em] uppercase',
        tone === 'primary'
          ? 'border-primary/25 bg-primary/10 text-primary'
          : 'border-border bg-background text-foreground',
      )}
    >
      {children}
    </span>
  )
}

function StepMeta({
  reportLabel,
  outputLabel,
}: {
  reportLabel: string
  outputLabel: string
}): JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <StepMetaBadge>{reportLabel}</StepMetaBadge>
      <StepMetaBadge tone="primary">{outputLabel}</StepMetaBadge>
    </div>
  )
}

function ReportCenterFrame({ children }: { children: ReactNode }): JSX.Element {
  return <section className="w-full space-y-6">{children}</section>
}

function WizardBody({ children }: { children: ReactNode }): JSX.Element {
  return <div className="space-y-6 pb-8">{children}</div>
}

function WizardStepSurface({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}): JSX.Element {
  return <div className={cn('w-full', className)}>{children}</div>
}

function WizardPageIntro(): JSX.Element {
  return (
    <PageSectionIntro
      eyebrow="Evaluation Analytics"
      title="Report Center"
      description="Generate and export academic performance reports."
      titleClassName="text-3xl font-semibold tracking-tight sm:text-4xl"
      descriptionClassName="max-w-3xl text-base text-muted-foreground sm:text-lg"
      className="space-y-4"
    />
  )
}

function WizardStepCard(props: {
  step: ReportStep
  title: string
  description: string
  meta?: JSX.Element | null
  children: JSX.Element
  footer: JSX.Element
  className?: string
}): JSX.Element {
  return (
    <WizardStepSurface className={props.className}>
      <StepCard {...props} />
    </WizardStepSurface>
  )
}

function ReportTypeCard({
  option,
  selected,
  onSelect,
}: {
  option: ReportCardOption
  selected: boolean
  onSelect: () => void
}): JSX.Element {
  const Icon = option.icon

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'flex h-full flex-col rounded-xl border p-5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        selected
          ? 'border-primary bg-primary/[0.06]'
          : 'border-primary/25 bg-card hover:border-primary/40 hover:bg-primary/[0.03]',
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <span
          className={cn(
            'inline-flex size-14 items-center justify-center rounded-xl',
            selected ? 'bg-primary/12 text-primary' : 'bg-muted text-primary',
          )}
        >
          <Icon className="size-6" />
        </span>
        <span
          className={cn(
            'rounded-md border px-2.5 py-1 text-xs font-medium',
            selected
              ? 'border-primary/20 bg-primary/8 text-primary'
              : 'border-border bg-muted/40 text-muted-foreground',
          )}
        >
          {option.outputLabel}
        </span>
      </div>

      <div className="mt-5 space-y-2.5">
        <h3 className="text-[2.15rem] font-semibold tracking-tight text-foreground">
          {option.label}
        </h3>
        <p className="text-sm leading-7 text-muted-foreground">{option.description}</p>
      </div>

      <div className="mt-auto flex items-center justify-between border-t border-border pt-4">
        <span className="text-sm font-medium text-primary">
          {selected ? 'Selected' : 'Choose report type'}
        </span>
        <ChevronRight className="size-5 text-primary" />
      </div>
    </button>
  )
}

function SegmentedChoiceGroup<T extends string>({
  label,
  helperText,
  value,
  options,
  onChange,
  required = false,
  className,
}: {
  label: string
  helperText?: string
  value: T | null
  options: Array<SegmentedOption<T>>
  onChange: (value: T) => void
  required?: boolean
  className?: string
}): JSX.Element {
  return (
    <div className={cn('space-y-2.5', className)}>
      <p className="text-sm font-semibold text-foreground">
        {label}
        {required ? (
          <span aria-hidden="true" className="ml-1 text-destructive">
            *
          </span>
        ) : null}
      </p>

      {helperText ? <p className="text-sm leading-6 text-muted-foreground">{helperText}</p> : null}

      <div
        role="radiogroup"
        aria-label={label}
        className="inline-flex min-h-11 w-fit max-w-full flex-wrap items-center gap-1 rounded-xl border border-primary/25 bg-primary/[0.04] p-1"
      >
        {options.map((option) => {
          const isActive = value === option.value
          const button = (
            <span key={option.value}>
              <Button
                type="button"
                role="radio"
                aria-checked={isActive}
                variant="ghost"
                onClick={() => onChange(option.value)}
                disabled={option.disabled}
                className={cn(
                  'h-9 flex-none rounded-md px-5 text-sm font-medium whitespace-nowrap shadow-none',
                  isActive
                    ? 'bg-primary text-primary-foreground hover:bg-primary/95'
                    : 'text-primary hover:bg-primary/10 hover:text-primary',
                  option.disabled && 'cursor-not-allowed opacity-45',
                )}
              >
                {option.label}
              </Button>
            </span>
          )

          if (option.disabled && option.disabledReason) {
            return (
              <Tooltip key={option.value}>
                <TooltipTrigger asChild>{button}</TooltipTrigger>
                <TooltipContent side="top" sideOffset={6}>
                  {option.disabledReason}
                </TooltipContent>
              </Tooltip>
            )
          }

          return button
        })}
      </div>
    </div>
  )
}

function RevealBlock({ children }: { children: JSX.Element }): JSX.Element {
  return (
    <div className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-2 motion-safe:duration-200 motion-reduce:animate-none">
      {children}
    </div>
  )
}

function ReviewRow({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="flex flex-col gap-1 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="max-w-xl text-base font-semibold leading-7 text-foreground sm:text-right">
        {value}
      </p>
    </div>
  )
}

function PreviewFilterField({
  label,
  value,
  className,
}: {
  label: string
  value: string
  className?: string
}): JSX.Element {
  return (
    <div className={cn('w-full min-w-0 space-y-2', className)}>
      <p className="text-sm font-semibold text-foreground">{label}</p>
      <div className="flex h-11 items-center rounded-lg border border-border bg-background px-4 text-sm text-foreground shadow-none">
        <span className="truncate">{value}</span>
      </div>
    </div>
  )
}

function GenerationProgress({ currentStageIndex }: { currentStageIndex: number }): JSX.Element {
  const progressValue = ((currentStageIndex + 1) / GENERATION_STAGES.length) * 100

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="flex items-center justify-between text-sm font-medium text-foreground">
          <span>{GENERATION_STAGES[currentStageIndex]?.label ?? GENERATION_STAGES[0].label}</span>
          <span>{Math.round(progressValue)}%</span>
        </div>
        <Progress value={progressValue} className="h-2.5 bg-primary/10" />
      </div>

      <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
        {GENERATION_STAGES.map((stage, index) => {
          const isComplete = index < currentStageIndex
          const isCurrent = index === currentStageIndex
          return (
            <div key={stage.id} className="flex items-center gap-3">
              <span
                className={cn(
                  'inline-flex size-7 items-center justify-center rounded-full border',
                  isComplete
                    ? 'border-primary/20 bg-primary/10 text-primary'
                    : isCurrent
                      ? 'border-primary/20 bg-background text-primary'
                      : 'border-border bg-background text-muted-foreground',
                )}
              >
                {isComplete ? (
                  <CheckCircle2 className="size-4" />
                ) : isCurrent ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : (
                  <span className="text-xs font-semibold">{index + 1}</span>
                )}
              </span>
              <span
                className={cn(
                  'text-sm',
                  isCurrent ? 'font-semibold text-foreground' : 'text-muted-foreground',
                )}
              >
                {stage.label}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ReportFileCard({
  result,
  onDownload,
}: {
  result: GeneratedReportResult
  onDownload: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onDownload}
      className="flex w-full items-center justify-between gap-4 rounded-xl border border-primary/20 bg-primary/[0.04] p-5 text-left transition-colors hover:bg-primary/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <div className="flex min-w-0 items-center gap-4">
        <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          {result.fileTypeLabel === 'PDF' ? (
            <FileText className="size-6" />
          ) : (
            <FileSpreadsheet className="size-6" />
          )}
        </span>
        <div className="min-w-0 space-y-1">
          <p className="truncate text-base font-semibold text-foreground">{result.filename}</p>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>{result.fileTypeLabel}</span>
            <span>•</span>
            <span>{result.fileSizeLabel}</span>
          </div>
        </div>
      </div>
      <Download className="size-5 shrink-0 text-primary" />
    </button>
  )
}

export default function UniversityAdminReportCenterPage({
  role = 'university_admin',
}: {
  role?: ReportCenterRole
}): JSX.Element {
  const defaultScope = getDefaultScopeForRole(role)
  const [locationSearch, setLocationSearch] = useState(() =>
    typeof window === 'undefined' ? '' : window.location.search,
  )
  const reportContextToken = getReportContextToken(locationSearch)
  const staticPrefilledState = getInitialReportCenterPrefill(role, locationSearch)
  const reportContextQuery = useQuery({
    ...facultyDirectoryReportContextQueryOptions(reportContextToken ?? ''),
    enabled: reportContextToken !== null,
  })
  const tokenPrefilledState = reportContextQuery.data
    ? sanitizeReportCenterPrefill(facultyDirectoryContextToPrefill(reportContextQuery.data), role)
    : null
  const incomingPrefilledState =
    tokenPrefilledState ?? (reportContextToken === null ? staticPrefilledState : null)
  const [prefilledState, setPrefilledState] = useState<SanitizedReportCenterPrefill | null>(
    incomingPrefilledState,
  )
  const lockedFacultyUserId =
    prefilledState?.origin === 'faculty_directory' && prefilledState.facultyId
      ? Number(prefilledState.facultyId)
      : null

  const [currentStep, setCurrentStep] = useState<ReportStep>(prefilledState ? 3 : 1)
  const [reportType, setReportType] = useState<ReportType | null>(
    prefilledState?.reportType ?? null,
  )
  const [scope, setScope] = useState<ReportScope | null>(
    lockedFacultyUserId ? 'self' : (prefilledState?.scope ?? defaultScope),
  )
  const [department, setDepartment] = useState<string | null>(prefilledState?.department ?? null)
  const [academicYear, setAcademicYear] = useState(prefilledState?.academicYear ?? '')
  const [semester, setSemester] = useState(prefilledState?.semester ?? '')
  const [period, setPeriod] = useState(prefilledState?.period ?? '')
  const [evaluationSource, setEvaluationSource] = useState<ReportEvaluationSource | null>(
    prefilledState?.evaluationSource ?? null,
  )
  const [subject, setSubject] = useState(prefilledState?.subject ?? '')
  const [appliedPrefillKey, setAppliedPrefillKey] = useState<string | null>(
    incomingPrefilledState ? buildPrefillStateKey(incomingPrefilledState) : null,
  )
  const [generationState, setGenerationState] = useState<GenerationState>('review')
  const [generatedReport, setGeneratedReport] = useState<GeneratedReportResult | null>(null)
  const [generationError, setGenerationError] = useState<string | null>(null)
  const [generationStageIndex, setGenerationStageIndex] = useState(0)
  const [previewPeriodIndex, setPreviewPeriodIndex] = useState(0)
  const generationAbortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    const syncLocationSearch = (): void => {
      setLocationSearch(window.location.search)
    }

    window.addEventListener('popstate', syncLocationSearch)
    return () => {
      window.removeEventListener('popstate', syncLocationSearch)
    }
  }, [])

  useEffect(() => {
    if (!incomingPrefilledState) {
      return
    }

    const nextKey = buildPrefillStateKey(incomingPrefilledState)
    if (appliedPrefillKey === nextKey) {
      return
    }

    setPrefilledState(incomingPrefilledState)
    setCurrentStep(3)
    setReportType(incomingPrefilledState.reportType)
    setScope(
      incomingPrefilledState.origin === 'faculty_directory' && incomingPrefilledState.facultyId
        ? 'self'
        : incomingPrefilledState.scope,
    )
    setDepartment(incomingPrefilledState.department)
    setAcademicYear(incomingPrefilledState.academicYear)
    setSemester(incomingPrefilledState.semester)
    setPeriod(incomingPrefilledState.period)
    setEvaluationSource(incomingPrefilledState.evaluationSource)
    setSubject(incomingPrefilledState.subject)
    setGenerationState('review')
    setGeneratedReport(null)
    setGenerationError(null)
    setAppliedPrefillKey(nextKey)
  }, [appliedPrefillKey, incomingPrefilledState])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    const shouldClearReportEntrySearch =
      staticPrefilledState !== null ||
      (reportContextToken !== null && reportContextQuery.isSuccess) ||
      (reportContextToken !== null && reportContextQuery.isError)

    if (!shouldClearReportEntrySearch) {
      return
    }

    const nextSearch = stripReportCenterEntrySearch(locationSearch)
    if (nextSearch === locationSearch) {
      return
    }

    const currentUrl = new URL(window.location.href)
    window.history.replaceState(
      window.history.state,
      '',
      `${currentUrl.pathname}${nextSearch}${currentUrl.hash}`,
    )
    setLocationSearch(window.location.search)
  }, [
    locationSearch,
    reportContextQuery.isError,
    reportContextQuery.isSuccess,
    reportContextToken,
    staticPrefilledState,
  ])

  useEffect(() => {
    if (generationState !== 'generating') {
      return
    }

    setGenerationStageIndex(0)
    const timers = [
      window.setTimeout(() => setGenerationStageIndex(1), 350),
      window.setTimeout(() => setGenerationStageIndex(2), 900),
      window.setTimeout(() => setGenerationStageIndex(3), 1500),
    ]
    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId))
    }
  }, [generationState])

  const showScopeSection =
    role !== 'faculty' && !(prefilledState?.origin === 'faculty_directory' && lockedFacultyUserId)
  const effectiveScope = showScopeSection ? scope : 'self'
  const selectedFacultyUserId =
    prefilledState?.facultyId && Number.isFinite(Number(prefilledState.facultyId))
      ? Number(prefilledState.facultyId)
      : null

  const landingSelfTimeframesQuery = useAvailableReportTimeframes(
    {
      scope: 'self',
      faculty_user_id: lockedFacultyUserId ?? selectedFacultyUserId ?? undefined,
    },
    role === 'faculty' || role === 'department_head' || lockedFacultyUserId != null,
  )
  const landingDepartmentTimeframesQuery = useAvailableReportTimeframes(
    { scope: 'department' },
    role === 'department_head' && lockedFacultyUserId == null,
  )
  const landingUniversityTimeframesQuery = useAvailableReportTimeframes(
    { scope: 'university' },
    role === 'university_admin' && lockedFacultyUserId == null,
  )
  const departmentOptionsQuery = useAvailableReportDepartments(
    {
      academic_year: academicYear || undefined,
      semester: normalizeOptionalSemester(semester),
      period: normalizeOptionalPeriod(period),
    },
    role === 'university_admin' && lockedFacultyUserId == null,
  )

  const selectedDepartmentId =
    department && Number.isFinite(Number(department)) ? Number(department) : null
  const canQueryScopeTimeframes =
    reportType !== null &&
    effectiveScope !== null &&
    (effectiveScope !== 'department' ||
      role !== 'university_admin' ||
      selectedDepartmentId !== null)

  const currentScopeTimeframesQuery = useAvailableReportTimeframes(
    {
      scope: effectiveScope ?? 'self',
      faculty_user_id:
        effectiveScope === 'self'
          ? (lockedFacultyUserId ?? selectedFacultyUserId ?? undefined)
          : undefined,
      department_id:
        effectiveScope === 'department' && role === 'university_admin'
          ? (selectedDepartmentId ?? undefined)
          : undefined,
    },
    canQueryScopeTimeframes,
  )

  const currentTimeframes = currentScopeTimeframesQuery.data
  const academicYearOptions = useMemo(
    () => buildAcademicYearOptions(currentTimeframes),
    [currentTimeframes],
  )
  const semesterOptions = useMemo(
    () => buildSemesterOptions(currentTimeframes, academicYear),
    [academicYear, currentTimeframes],
  )
  const periodOptions = useMemo(
    () => buildPeriodOptions(currentTimeframes, academicYear, semester),
    [academicYear, currentTimeframes, semester],
  )

  const sourcesQuery = useAvailableReportSources(
    {
      scope: effectiveScope ?? 'self',
      academic_year: academicYear,
      semester: normalizeOptionalSemester(semester),
      period: normalizeOptionalPeriod(period),
      faculty_user_id:
        effectiveScope === 'self'
          ? (lockedFacultyUserId ?? selectedFacultyUserId ?? undefined)
          : undefined,
      department_id:
        effectiveScope === 'department' && role === 'university_admin'
          ? (selectedDepartmentId ?? undefined)
          : undefined,
    },
    Boolean(canQueryScopeTimeframes && academicYear),
  )
  const sourceOptions = useMemo(() => buildSourceOptions(sourcesQuery.data), [sourcesQuery.data])

  const subjectsQuery = useAvailableReportSubjects(
    {
      academic_year: academicYear,
      semester: normalizeOptionalSemester(semester),
      period: normalizeOptionalPeriod(period),
      source: evaluationSource ?? 'combined',
      faculty_user_id: lockedFacultyUserId ?? selectedFacultyUserId ?? undefined,
    },
    Boolean(
      academicYear &&
        effectiveScope === 'self' &&
        evaluationSource &&
        evaluationSource !== 'department_head',
    ),
  )
  const subjectOptions = useMemo(
    () => buildSubjectOptions(subjectsQuery.data),
    [subjectsQuery.data],
  )
  const summaryPreviewPayload = useMemo<ReportSummaryPreviewRequest | null>(() => {
    if (reportType !== 'summary' || !effectiveScope || !evaluationSource || !academicYear) {
      return null
    }
    if (
      effectiveScope === 'department' &&
      role === 'university_admin' &&
      selectedDepartmentId === null
    ) {
      return null
    }

    return {
      scope: effectiveScope,
      academic_year: academicYear,
      semester: normalizeOptionalSemester(semester),
      period: normalizeOptionalPeriod(period),
      source: evaluationSource,
      department_id: selectedDepartmentId ?? undefined,
      faculty_user_id: lockedFacultyUserId ?? selectedFacultyUserId ?? undefined,
      subjects: subject ? [subject] : [],
    }
  }, [
    academicYear,
    effectiveScope,
    evaluationSource,
    lockedFacultyUserId,
    period,
    reportType,
    role,
    selectedDepartmentId,
    selectedFacultyUserId,
    semester,
    subject,
  ])
  const summaryPreviewEnabled =
    currentStep === 3 &&
    generationState === 'review' &&
    reportType === 'summary' &&
    summaryPreviewPayload !== null
  const summaryPreviewQuery = useReportSummaryPreview(
    summaryPreviewPayload ?? {
      scope: 'self',
      academic_year: '__disabled__',
      source: 'combined',
      subjects: [],
    },
    summaryPreviewEnabled,
  )

  const selectedReportType = reportType
    ? (REPORT_TYPE_OPTIONS.find((option) => option.value === reportType) ?? null)
    : null

  const scopeAvailability = useMemo(() => {
    if (role === 'faculty') {
      return []
    }

    if (role === 'department_head') {
      return [
        {
          value: 'department' as const,
          label: 'Department',
          disabled: !scopeHasAvailableTimeframe(
            landingDepartmentTimeframesQuery.data,
            academicYear,
            semester,
            period,
          ),
          disabledReason: 'No data is available for your department in the selected timeframe.',
        },
        {
          value: 'self' as const,
          label: 'Self',
          disabled: !scopeHasAvailableTimeframe(
            landingSelfTimeframesQuery.data,
            academicYear,
            semester,
            period,
          ),
          disabledReason: 'No personal evaluation data is available in the selected timeframe.',
        },
      ]
    }

    const hasDepartmentData =
      (departmentOptionsQuery.data?.departments ?? []).some((item) => item.available) ||
      academicYear.length === 0
    return [
      {
        value: 'university' as const,
        label: 'University',
        disabled: !scopeHasAvailableTimeframe(
          landingUniversityTimeframesQuery.data,
          academicYear,
          semester,
          period,
        ),
        disabledReason: 'No university-wide data is available in the selected timeframe.',
      },
      {
        value: 'department' as const,
        label: 'Department',
        disabled: !hasDepartmentData,
        disabledReason: 'No department data is available in the selected timeframe.',
      },
    ]
  }, [
    academicYear,
    departmentOptionsQuery.data,
    landingDepartmentTimeframesQuery.data,
    landingSelfTimeframesQuery.data,
    landingUniversityTimeframesQuery.data,
    period,
    role,
    semester,
  ])

  useEffect(() => {
    if (!showScopeSection || scope !== null) {
      return
    }
    const available = scopeAvailability.filter((option) => !option.disabled)
    if (available.length === 1) {
      setScope(available[0].value)
    }
  }, [scope, scopeAvailability, showScopeSection])

  useEffect(() => {
    if (!currentTimeframes) {
      return
    }
    if (!academicYear) {
      return
    }
    if (!hasSelectOptionValue(academicYearOptions, academicYear)) {
      setAcademicYear('')
      setSemester('')
      setPeriod('')
      setEvaluationSource(null)
      setSubject('')
    }
  }, [academicYear, academicYearOptions, currentTimeframes])

  useEffect(() => {
    if (!currentTimeframes) {
      return
    }
    if (!semester) {
      return
    }
    const selectedSemester = semesterOptions.find((option) => option.value === semester)
    if (!selectedSemester || selectedSemester.disabled) {
      setSemester('')
      setPeriod('')
    }
  }, [currentTimeframes, semester, semesterOptions])

  useEffect(() => {
    if (!currentTimeframes) {
      return
    }
    if (!period) {
      return
    }
    const selectedPeriod = periodOptions.find((option) => option.value === period)
    if (!selectedPeriod || selectedPeriod.disabled) {
      setPeriod('')
    }
  }, [currentTimeframes, period, periodOptions])

  useEffect(() => {
    if (!sourcesQuery.data) {
      return
    }
    const selectedOption = sourceOptions.find((option) => option.value === evaluationSource)
    if (selectedOption && !selectedOption.disabled) {
      return
    }
    const autoSelectable = getAutoSelectableSource(sourcesQuery.data)
    if (autoSelectable) {
      setEvaluationSource(autoSelectable)
      return
    }
    setEvaluationSource(null)
  }, [evaluationSource, sourceOptions, sourcesQuery.data])

  useEffect(() => {
    if (!shouldShowSubjectField({ scope: effectiveScope, evaluationSource })) {
      setSubject('')
    }
  }, [effectiveScope, evaluationSource])

  useEffect(() => {
    setPreviewPeriodIndex(0)
  }, [summaryPreviewPayload])

  useEffect(() => {
    const totalPeriods = summaryPreviewQuery.data?.periods.length ?? 0
    if (totalPeriods === 0) {
      return
    }
    if (previewPeriodIndex >= totalPeriods) {
      setPreviewPeriodIndex(0)
    }
  }, [previewPeriodIndex, summaryPreviewQuery.data?.periods.length])

  const isScopeComplete =
    effectiveScope !== null &&
    (effectiveScope !== 'department' ||
      role !== 'university_admin' ||
      selectedDepartmentId !== null)
  const showTimeframeSection = isScopeComplete
  const isTimeframeConfigured = showTimeframeSection && academicYear.length > 0
  const showDataSourceSection = isTimeframeConfigured
  const showSubjectSection = shouldShowSubjectField({
    scope: effectiveScope,
    evaluationSource,
  })
  const isConfigurationComplete =
    reportType !== null &&
    effectiveScope !== null &&
    academicYear.length > 0 &&
    evaluationSource !== null &&
    (effectiveScope !== 'department' ||
      role !== 'university_admin' ||
      selectedDepartmentId !== null)

  const isDirectContextEntry =
    prefilledState !== null &&
    (prefilledState.origin === 'evaluation_result' || prefilledState.origin === 'faculty_directory')
  const includeScopeInReview = showScopeSection && prefilledState?.origin !== 'faculty_directory'

  const departmentOptions = useMemo(
    () => buildDepartmentOptions(departmentOptionsQuery.data),
    [departmentOptionsQuery.data],
  )
  useEffect(() => {
    if (role !== 'university_admin' || lockedFacultyUserId != null || department == null) {
      return
    }
    if (departmentOptionsQuery.isFetching && !departmentOptionsQuery.data) {
      return
    }
    if (departmentOptions.some((option) => option.value === department)) {
      return
    }
    setDepartment(null)
    setEvaluationSource(null)
    setSubject('')
  }, [
    department,
    departmentOptions,
    departmentOptionsQuery.data,
    departmentOptionsQuery.isFetching,
    lockedFacultyUserId,
    role,
  ])
  const selectedDepartmentOption =
    departmentOptions.find((option) => option.value === department) ?? null
  const reviewDepartmentLabel =
    prefilledState?.departmentName ??
    selectedDepartmentOption?.label ??
    (role === 'department_head' && effectiveScope === 'department' ? 'My Department' : null)
  const reviewFacultyName = prefilledState?.facultyName ?? null
  const reviewRows =
    reportType && effectiveScope && evaluationSource
      ? buildReviewRows({
          reportType,
          scope: effectiveScope,
          includeScope: includeScopeInReview,
          academicYear,
          semester,
          period,
          evaluationSource,
          departmentLabel: reviewDepartmentLabel,
          facultyName: reviewFacultyName,
          subject,
        })
      : []
  const summaryPreviewData = summaryPreviewQuery.data
  const summaryPreviewPeriods = summaryPreviewData?.periods ?? []
  const summaryPreviewReady = summaryPreviewPeriods.length > 0
  const isSummaryPreviewLoading =
    summaryPreviewEnabled &&
    (summaryPreviewQuery.isPending || summaryPreviewQuery.isFetching) &&
    !summaryPreviewData
  const isSummaryGenerateDisabled =
    !summaryPreviewEnabled ||
    isSummaryPreviewLoading ||
    summaryPreviewQuery.isFetching ||
    summaryPreviewQuery.isError ||
    !summaryPreviewReady
  const summaryPreviewSourceLabel = evaluationSource ? SOURCE_LABELS[evaluationSource] : 'Combined'
  const summaryPreviewSubjectLabel = getSubjectDisplayLabel(subject) ?? 'Overall'
  const summaryPreviewControls = (
    <div
      className={cn('grid w-full gap-4', showSubjectSection ? 'sm:grid-cols-2' : 'sm:grid-cols-1')}
    >
      <PreviewFilterField label="Evaluation Source" value={summaryPreviewSourceLabel} />

      {showSubjectSection ? (
        <PreviewFilterField label="Subject" value={summaryPreviewSubjectLabel} />
      ) : null}
    </div>
  )

  const landingQueries = [
    role === 'faculty' || role === 'department_head' || lockedFacultyUserId != null
      ? landingSelfTimeframesQuery
      : null,
    role === 'department_head' ? landingDepartmentTimeframesQuery : null,
    role === 'university_admin' && lockedFacultyUserId == null
      ? landingUniversityTimeframesQuery
      : null,
    role === 'university_admin' && lockedFacultyUserId == null ? departmentOptionsQuery : null,
  ].filter(Boolean)
  const landingIsLoading = landingQueries.some((query) => query?.isPending)
  const landingError = landingQueries.find((query) => query?.isError)?.error
  const hasAnyReportData = (() => {
    if (lockedFacultyUserId != null) {
      return (landingSelfTimeframesQuery.data?.academic_years ?? []).length > 0
    }
    if (role === 'faculty') {
      return (landingSelfTimeframesQuery.data?.academic_years ?? []).length > 0
    }
    if (role === 'department_head') {
      return (
        (landingSelfTimeframesQuery.data?.academic_years ?? []).length > 0 ||
        (landingDepartmentTimeframesQuery.data?.academic_years ?? []).length > 0
      )
    }
    return (
      (landingUniversityTimeframesQuery.data?.academic_years ?? []).length > 0 ||
      (departmentOptionsQuery.data?.departments ?? []).some(
        (departmentOption) => departmentOption.available,
      )
    )
  })()

  function resetWizard(): void {
    setPrefilledState(null)
    setAppliedPrefillKey(null)
    setCurrentStep(1)
    setReportType(null)
    setScope(lockedFacultyUserId ? 'self' : defaultScope)
    setDepartment(null)
    setAcademicYear('')
    setSemester('')
    setPeriod('')
    setEvaluationSource(null)
    setSubject('')
    setGenerationState('review')
    setGeneratedReport(null)
    setGenerationError(null)
    setPreviewPeriodIndex(0)
  }

  function handleReportTypeSelect(nextReportType: ReportType): void {
    setReportType(nextReportType)
    setScope(lockedFacultyUserId ? 'self' : defaultScope)
    setDepartment(null)
    setAcademicYear('')
    setSemester('')
    setPeriod('')
    setEvaluationSource(null)
    setSubject('')
    setGenerationState('review')
    setGeneratedReport(null)
    setGenerationError(null)
    setPreviewPeriodIndex(0)
    setCurrentStep(2)
  }

  function handleScopeChange(nextScope: ReportScope): void {
    setScope(nextScope)
    if (role === 'university_admin' && nextScope !== 'department') {
      setDepartment(null)
    }
    setAcademicYear('')
    setSemester('')
    setPeriod('')
    setEvaluationSource(null)
    setSubject('')
  }

  function handleAcademicYearChange(value: string): void {
    setAcademicYear(value)
    setSemester('')
    setPeriod('')
    setEvaluationSource(null)
    setSubject('')
  }

  function handleSemesterChange(value: string): void {
    setSemester(value === ALL_SEMESTER_VALUE ? '' : value)
    setPeriod('')
  }

  function handlePeriodChange(value: string): void {
    setPeriod(value === ALL_PERIOD_VALUE ? '' : value)
  }

  function handleEvaluationSourceChange(value: ReportEvaluationSource): void {
    setEvaluationSource(value)
    if (value === 'department_head') {
      setSubject('')
    }
  }

  function handleSubjectChange(value: string): void {
    setSubject(value === ALL_SUBJECTS_VALUE ? '' : value)
  }

  function handleReview(): void {
    if (!isConfigurationComplete) {
      return
    }
    setGenerationState('review')
    setGeneratedReport(null)
    setGenerationError(null)
    setPreviewPeriodIndex(0)
    setCurrentStep(3)
  }

  function handleBackFromReview(): void {
    if (isDirectContextEntry && typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back()
      return
    }
    setCurrentStep(2)
    setGenerationState('review')
  }

  async function handleGenerate(): Promise<void> {
    if (!reportType || !effectiveScope || !evaluationSource || !academicYear) {
      return
    }
    if (reportType === 'summary' && isSummaryGenerateDisabled) {
      return
    }

    const payload: GenerateReportPayload = {
      report_type: reportType,
      scope: effectiveScope,
      academic_year: academicYear,
      semester: normalizeOptionalSemester(semester),
      period: normalizeOptionalPeriod(period),
      source: evaluationSource,
      department_id: selectedDepartmentId ?? undefined,
      faculty_user_id: lockedFacultyUserId ?? selectedFacultyUserId ?? undefined,
      subjects: subject ? [subject] : [],
      include_open_ended: false,
    }

    generationAbortRef.current?.abort()
    const abortController = new AbortController()
    generationAbortRef.current = abortController
    setGenerationState('generating')
    setGenerationError(null)
    setGeneratedReport(null)
    setGenerationStageIndex(0)

    try {
      const result = await generateEvaluationReport(payload, {
        signal: abortController.signal,
      })
      const nextResult = {
        blob: result.blob,
        filename: result.filename,
        fileTypeLabel: getOutputFormatLabel(reportType),
        fileSizeLabel: formatBytes(result.blob.size),
      }
      setGenerationStageIndex(GENERATION_STAGES.length - 1)
      setGeneratedReport(nextResult)
      setGenerationState('success')
      triggerBlobDownload(nextResult.blob, nextResult.filename)
    } catch (error) {
      if (isCanceledError(error)) {
        setGenerationState('review')
        return
      }
      setGenerationError(
        resolveAnalysisErrorMessage(
          error,
          'Unable to generate the selected report. Please check the selected filters and try again.',
        ),
      )
      setGenerationState('error')
    } finally {
      if (generationAbortRef.current === abortController) {
        generationAbortRef.current = null
      }
    }
  }

  function handleCancelGeneration(): void {
    generationAbortRef.current?.abort()
    generationAbortRef.current = null
    setGenerationState('review')
  }

  function handleDownloadGeneratedReport(): void {
    if (!generatedReport) {
      return
    }
    triggerBlobDownload(generatedReport.blob, generatedReport.filename)
  }

  function handleGoBack(): void {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back()
      return
    }
    resetWizard()
  }

  if (reportContextToken !== null && reportContextQuery.isPending) {
    return (
      <WizardBody>
        <ReportCenterFrame>
          <WizardPageIntro />
          <AnalysisLoadingState label="Loading report context." />
        </ReportCenterFrame>
      </WizardBody>
    )
  }

  if (landingIsLoading && !prefilledState) {
    return (
      <WizardBody>
        <ReportCenterFrame>
          <WizardPageIntro />
          <AnalysisLoadingState label="Loading available reports." />
        </ReportCenterFrame>
      </WizardBody>
    )
  }

  if (landingError && !prefilledState) {
    return (
      <WizardBody>
        <ReportCenterFrame>
          <WizardPageIntro />
          <AnalysisSurfaceState
            title="We couldn’t load Reports Center"
            description={resolveAnalysisErrorMessage(
              landingError,
              'Try again after confirming the reports endpoints are reachable.',
            )}
            tone="error"
          />
        </ReportCenterFrame>
      </WizardBody>
    )
  }

  if (!hasAnyReportData && !prefilledState) {
    return (
      <WizardBody>
        <ReportCenterFrame>
          <WizardPageIntro />
          <AnalysisSurfaceState
            title="No reports available yet"
            description="There are no completed evaluations in your current scope. Reports will be available once evaluation cycles have been completed."
          />
        </ReportCenterFrame>
      </WizardBody>
    )
  }

  return (
    <WizardBody>
      <ReportCenterFrame>
        <WizardPageIntro />

        {currentStep === 1 ? (
          <WizardStepCard
            step={1}
            title="Choose Report Type"
            description="Choose report format to unlock configuration."
            children={
              <div className="grid gap-5 lg:grid-cols-2">
                {REPORT_TYPE_OPTIONS.map((option) => (
                  <ReportTypeCard
                    key={option.value}
                    option={option}
                    selected={reportType === option.value}
                    onSelect={() => handleReportTypeSelect(option.value)}
                  />
                ))}
              </div>
            }
            footer={
              <p className="text-sm leading-6 text-muted-foreground">
                Select one report type to continue.
              </p>
            }
          />
        ) : null}

        {currentStep === 2 && selectedReportType ? (
          <WizardStepCard
            step={2}
            title="Report Configuration"
            description="Complete required fields to reveal the next section."
            meta={
              <StepMeta
                reportLabel={selectedReportType.label}
                outputLabel={selectedReportType.outputLabel}
              />
            }
            children={
              <div className="space-y-6">
                {showScopeSection ? (
                  <section className="space-y-5">
                    <SectionHeading
                      icon={Building2}
                      title="Scope Selection"
                      description="Select reporting scope."
                    />
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
                      <SegmentedChoiceGroup
                        label="Scope Selection"
                        value={scope}
                        options={scopeAvailability}
                        onChange={handleScopeChange}
                        required
                        className="w-full lg:w-auto lg:max-w-[26rem]"
                      />

                      {role === 'university_admin' && effectiveScope === 'department' ? (
                        <RevealBlock>
                          <div className="w-full space-y-2 lg:w-[23rem] xl:w-[26rem]">
                            <DepartmentFilterDropdown
                              id="report-center-department"
                              label="Department"
                              value={department}
                              options={departmentOptions}
                              onValueChange={setDepartment}
                              placeholder="Select Department"
                              searchPlaceholder="Search department..."
                              allowClear
                              showDepartmentHead={false}
                              labelClassName="text-sm font-semibold text-foreground"
                              triggerClassName="h-11 rounded-lg border-border bg-background px-4 shadow-none"
                            />
                          </div>
                        </RevealBlock>
                      ) : null}
                    </div>
                  </section>
                ) : null}

                {showTimeframeSection ? (
                  <RevealBlock>
                    <div className="space-y-6">
                      {showScopeSection ? <Separator /> : null}
                      <section className="space-y-5">
                        <SectionHeading
                          icon={CalendarRange}
                          title="Timeframe Configuration"
                          description="Academic Year is required."
                        />

                        {currentScopeTimeframesQuery.isPending &&
                        !currentScopeTimeframesQuery.data ? (
                          <AnalysisLoadingState label="Loading available report timeframes." />
                        ) : currentScopeTimeframesQuery.isError ? (
                          <AnalysisSurfaceState
                            title="We couldn’t load timeframe options"
                            description={resolveAnalysisErrorMessage(
                              currentScopeTimeframesQuery.error,
                              'Try again after confirming the report availability endpoints are reachable.',
                            )}
                            tone="error"
                          />
                        ) : (
                          <div className="grid gap-4 lg:grid-cols-3">
                            <SelectField
                              id="report-center-academic-year"
                              label="Academic Year"
                              value={academicYear}
                              options={academicYearOptions}
                              onValueChange={handleAcademicYearChange}
                              placeholder="Select Academic Year"
                              containerClassName="space-y-2"
                              labelClassName="text-sm font-semibold text-foreground after:ml-1 after:text-destructive after:content-['*']"
                              triggerClassName="h-11 rounded-lg border-border bg-background px-4 shadow-none"
                            />

                            <SelectField
                              id="report-center-semester"
                              label="Semester"
                              value={semester || ALL_SEMESTER_VALUE}
                              options={semesterOptions}
                              onValueChange={handleSemesterChange}
                              placeholder="All or Select Semester"
                              disabled={academicYear.length === 0}
                              containerClassName="space-y-2"
                              labelClassName="text-sm font-semibold text-foreground"
                              triggerClassName="h-11 rounded-lg border-border bg-background px-4 shadow-none"
                            />

                            <SelectField
                              id="report-center-period"
                              label="Period"
                              value={period || ALL_PERIOD_VALUE}
                              options={periodOptions}
                              onValueChange={handlePeriodChange}
                              placeholder="All or Select Period"
                              disabled={academicYear.length === 0}
                              containerClassName="space-y-2"
                              labelClassName="text-sm font-semibold text-foreground"
                              triggerClassName="h-11 rounded-lg border-border bg-background px-4 shadow-none"
                            />
                          </div>
                        )}
                      </section>
                    </div>
                  </RevealBlock>
                ) : null}

                {showDataSourceSection ? (
                  <RevealBlock>
                    <div className="space-y-6">
                      <Separator />
                      <section className="space-y-5">
                        <SectionHeading
                          icon={Database}
                          title="Data Source"
                          description="Select evaluation source."
                        />
                        {sourcesQuery.isPending && !sourcesQuery.data ? (
                          <AnalysisLoadingState label="Loading available evaluation sources." />
                        ) : sourcesQuery.isError ? (
                          <AnalysisSurfaceState
                            title="We couldn’t load evaluation sources"
                            description={resolveAnalysisErrorMessage(
                              sourcesQuery.error,
                              'Try again after confirming the report availability endpoints are reachable.',
                            )}
                            tone="error"
                          />
                        ) : (
                          <SegmentedChoiceGroup
                            label="Evaluation Source Selection"
                            value={evaluationSource}
                            options={sourceOptions}
                            onChange={handleEvaluationSourceChange}
                            required
                            className="w-full lg:max-w-[50rem]"
                          />
                        )}
                      </section>
                    </div>
                  </RevealBlock>
                ) : null}

                {showSubjectSection ? (
                  <RevealBlock>
                    <div className="space-y-6">
                      <Separator />
                      <section className="space-y-5">
                        <SectionHeading
                          icon={BookOpen}
                          title="Subject"
                          description="Optional filter."
                        />
                        {subjectsQuery.isPending && !subjectsQuery.data ? (
                          <AnalysisLoadingState label="Loading available subjects." />
                        ) : subjectsQuery.isError ? (
                          <AnalysisSurfaceState
                            title="We couldn’t load subjects"
                            description={resolveAnalysisErrorMessage(
                              subjectsQuery.error,
                              'Try again after confirming the report availability endpoints are reachable.',
                            )}
                            tone="error"
                          />
                        ) : (
                          <div className="w-full lg:max-w-[24rem]">
                            <SelectField
                              id="report-center-subject"
                              label="Subject"
                              value={subject || ALL_SUBJECTS_VALUE}
                              options={subjectOptions}
                              onValueChange={handleSubjectChange}
                              placeholder="All or Select Subject"
                              containerClassName="space-y-2"
                              labelClassName="text-sm font-semibold text-foreground"
                              triggerClassName="h-11 rounded-lg border-border bg-background px-4 shadow-none"
                            />
                          </div>
                        )}
                      </section>
                    </div>
                  </RevealBlock>
                ) : null}
              </div>
            }
            footer={
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={resetWizard}
                  className="justify-start rounded-lg px-2 text-base text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </Button>

                <Button
                  type="button"
                  onClick={handleReview}
                  disabled={!isConfigurationComplete}
                  className="h-11 rounded-lg px-6 text-base font-semibold sm:min-w-40"
                >
                  Review
                </Button>
              </div>
            }
          />
        ) : null}

        {currentStep === 3 && selectedReportType && reportType && effectiveScope ? (
          <WizardStepCard
            step={3}
            title={
              generationState === 'generating'
                ? 'Generating Report'
                : generationState === 'success'
                  ? 'Report Ready'
                  : generationState === 'error'
                    ? 'Generation Failed'
                    : reportType === 'summary'
                      ? 'Summary Report Preview'
                      : 'Review Report Output'
            }
            description={
              generationState === 'generating'
                ? 'Please wait while the report is being prepared.'
                : generationState === 'success'
                  ? 'The report file has been generated and downloaded.'
                  : generationState === 'error'
                    ? 'Review the error message and try again.'
                    : reportType === 'summary'
                      ? 'Review the live report preview before generating the PDF.'
                      : 'Confirm the selected configuration before generating the report.'
            }
            meta={
              <StepMeta
                reportLabel={selectedReportType.label}
                outputLabel={getOutputFormatLabel(reportType)}
              />
            }
            children={
              generationState === 'review' ? (
                reportType === 'summary' ? (
                  <div className="space-y-6">
                    {isSummaryPreviewLoading ? (
                      <AnalysisLoadingState label="Loading summary report preview." />
                    ) : summaryPreviewQuery.isError ? (
                      <AnalysisSurfaceState
                        title="We couldn’t load the summary report preview"
                        description={resolveAnalysisErrorMessage(
                          summaryPreviewQuery.error,
                          'Try again after confirming the summary-preview endpoint is reachable.',
                        )}
                        tone="error"
                      />
                    ) : summaryPreviewReady && summaryPreviewData ? (
                      <ReportCenterSummaryPreview
                        universityName={summaryPreviewData.university_name}
                        identity={summaryPreviewData.identity}
                        periods={summaryPreviewPeriods}
                        activePeriodIndex={previewPeriodIndex}
                        onActivePeriodChange={setPreviewPeriodIndex}
                        controls={summaryPreviewControls}
                      />
                    ) : (
                      <AnalysisSurfaceState
                        title="No summary preview available"
                        description="No summary report periods matched the selected configuration."
                      />
                    )}
                  </div>
                ) : (
                  <div className="space-y-6">
                    <div className="rounded-xl border border-border bg-muted/25 px-5 py-2">
                      {reviewRows.map((row, index) => (
                        <div key={`${row.label}-${index}`}>
                          <ReviewRow label={row.label} value={row.value} />
                          {index < reviewRows.length - 1 ? <Separator /> : null}
                        </div>
                      ))}
                    </div>
                  </div>
                )
              ) : generationState === 'generating' ? (
                <GenerationProgress currentStageIndex={generationStageIndex} />
              ) : generationState === 'success' && generatedReport ? (
                <div className="space-y-5">
                  <div className="flex items-center gap-3 rounded-xl border border-primary/20 bg-primary/[0.04] px-4 py-4 text-sm leading-6 text-foreground">
                    <CheckCircle2 className="size-5 shrink-0 text-primary" />
                    <p>The file download has started. Use the card below to download it again.</p>
                  </div>
                  <ReportFileCard
                    result={generatedReport}
                    onDownload={handleDownloadGeneratedReport}
                  />
                </div>
              ) : (
                <AnalysisSurfaceState
                  title="We couldn’t generate the selected report"
                  description={
                    generationError ?? 'Try again with the same configuration or start over.'
                  }
                  tone="error"
                />
              )
            }
            footer={
              generationState === 'review' ? (
                reportType === 'summary' ? (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={handleBackFromReview}
                      className="justify-start rounded-lg px-2 text-base text-muted-foreground hover:text-foreground"
                    >
                      Back
                    </Button>

                    <Button
                      type="button"
                      onClick={() => void handleGenerate()}
                      disabled={isSummaryGenerateDisabled}
                      className="h-11 rounded-lg px-6 text-base font-semibold sm:min-w-52"
                    >
                      Generate Report
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={handleBackFromReview}
                      className="justify-start rounded-lg px-2 text-base text-muted-foreground hover:text-foreground"
                    >
                      Back
                    </Button>

                    <Button
                      type="button"
                      onClick={() => void handleGenerate()}
                      className="h-11 rounded-lg px-6 text-base font-semibold sm:min-w-52"
                    >
                      Generate Export
                    </Button>
                  </div>
                )
              ) : generationState === 'generating' ? (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={handleCancelGeneration}
                    className="justify-start rounded-lg px-2 text-base text-muted-foreground hover:text-foreground"
                  >
                    Cancel
                  </Button>
                </div>
              ) : generationState === 'success' ? (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={handleGoBack}
                    className="justify-start rounded-lg px-2 text-base text-muted-foreground hover:text-foreground"
                  >
                    Go Back
                  </Button>

                  <Button
                    type="button"
                    onClick={resetWizard}
                    className="h-11 rounded-lg px-6 text-base font-semibold sm:min-w-52"
                  >
                    Generate Another Report
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={resetWizard}
                    className="justify-start rounded-lg px-2 text-base text-muted-foreground hover:text-foreground"
                  >
                    Start Over
                  </Button>

                  <Button
                    type="button"
                    onClick={() => void handleGenerate()}
                    className="h-11 rounded-lg px-6 text-base font-semibold sm:min-w-40"
                  >
                    Try Again
                  </Button>
                </div>
              )
            }
          />
        ) : null}
      </ReportCenterFrame>
    </WizardBody>
  )
}
