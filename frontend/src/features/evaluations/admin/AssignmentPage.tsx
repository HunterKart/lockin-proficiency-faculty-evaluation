import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { toast } from 'sonner'

import type {
  EvaluatorRole,
  PeriodSummary,
  PeriodTemplateAssignment,
  TemplateAssignmentInput,
  TemplateUsage,
} from '@/api/evaluations/assignments'
import type { TemplateSummary } from '@/api/evaluations/templates'
import type { SchoolYearRecord } from '@/api/academic'
import { TablePagination } from '@/components/common/TablePagination'
import { Button } from '@/components/ui/button'
import { UnsavedChangesDialog } from '@/components/common/UnsavedChangesDialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  useAcademicModalities,
  useAcademicTerms,
  useCreateSchoolYear,
  useActivateSchoolYear,
  useRetireSchoolYear,
  useSchoolYears,
} from '@/hooks/useAcademicReferences'
import { useEvaluationAssignments, useTemplateUsage } from '@/hooks/useEvaluationAssignments'
import { useEvaluationTemplates } from '@/hooks/useEvaluationTemplates'
import { useDelayedFlag } from '@/hooks/use-delayed-flag'
import { useNavigationGuard } from '@/hooks/use-navigation-guard'
import { cn } from '@/lib/utils'
import { logger } from '@/lib/logger'

const ASSESSMENT_PERIOD_OPTIONS = [
  { value: 'midterm', label: 'Midterms' },
  { value: 'final', label: 'Finals' },
] as const

const MS_IN_DAY = 24 * 60 * 60 * 1000
const PST_OFFSET_HOURS = 8
const SUMMARY_CONFIRM_PHRASE = 'SCHEDULE'
const PERIOD_PAGE_SIZE_OPTIONS = [10, 20, 50, 100]
const SCHOOL_YEAR_PAGE_SIZE_OPTIONS = [5, 10, 25, 50, 100]

type AssessmentOption = (typeof ASSESSMENT_PERIOD_OPTIONS)[number]['value']
const ASSESSMENT_LABELS: Record<AssessmentOption, string> = ASSESSMENT_PERIOD_OPTIONS.reduce(
  (acc, option) => ({ ...acc, [option.value]: option.label }),
  {} as Record<AssessmentOption, string>,
)

type AssignmentFormState = {
  schoolYearId: string
  termId: string
  modalityId: string
  assessmentPeriod: AssessmentOption
  startAt: string
  endAt: string
  studentTemplateId: string
  departmentTemplateId: string
}

const INITIAL_FORM_STATE: AssignmentFormState = {
  schoolYearId: '',
  termId: '',
  modalityId: '',
  assessmentPeriod: 'midterm',
  startAt: '',
  endAt: '',
  studentTemplateId: '',
  departmentTemplateId: '',
}

const ROLE_LABELS: Record<EvaluatorRole, string> = {
  student: 'Student evaluators',
  department_head: 'Department Head evaluators',
}

function formatLocalDateTimeForInput(date: Date) {
  const pad = (value: number) => value.toString().padStart(2, '0')
  const year = date.getFullYear()
  const month = pad(date.getMonth() + 1)
  const day = pad(date.getDate())
  const hours = pad(date.getHours())
  const minutes = pad(date.getMinutes())
  return `${year}-${month}-${day}T${hours}:${minutes}`
}

function formatAssessmentLabel(value: string) {
  if (value in ASSESSMENT_LABELS) {
    return ASSESSMENT_LABELS[value as AssessmentOption]
  }
  if (!value) return value
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function parseInputAsPst(dateInput: string): Date | null {
  if (!dateInput) return null
  const [datePart, timePart] = dateInput.split('T')
  if (!datePart || !timePart) return null
  const [year, month, day] = datePart.split('-').map((segment) => Number(segment))
  const [hour, minute] = timePart.split(':').map((segment) => Number(segment))
  if (
    [year, month, day, hour, minute].some((value) => Number.isNaN(value)) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null
  }
  return new Date(Date.UTC(year, month - 1, day, hour - PST_OFFSET_HOURS, minute))
}

export default function AssignmentPage() {
  const [formState, setFormState] = useState(INITIAL_FORM_STATE)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [summarySnapshot, setSummarySnapshot] = useState<PeriodTemplateAssignment[]>([])
  const [summaryWindow, setSummaryWindow] = useState<{
    termLabel: string
    modalityLabel: string
    startAt: string
    endAt: string
    assessment: string
  } | null>(null)
  const [summaryError, setSummaryError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [pendingMismatches, setPendingMismatches] = useState<EvaluatorRole[] | null>(null)
  const [forcedMismatchRoles, setForcedMismatchRoles] = useState<Set<EvaluatorRole>>(new Set())
  const [allowCrossRoleTemplates, setAllowCrossRoleTemplates] = useState(false)
  const [usageTemplateId, setUsageTemplateId] = useState<number | null>(null)
  const [showSchoolYearManager, setShowSchoolYearManager] = useState(false)
  const [periodPage, setPeriodPage] = useState(1)
  const [periodPageSize, setPeriodPageSize] = useState(20)
  const managerSectionRef = useRef<HTMLDivElement | null>(null)
  const managerCTARef = useRef<HTMLDivElement | null>(null)

  const hasUnsavedChanges = useMemo(() => {
    if (allowCrossRoleTemplates || forcedMismatchRoles.size > 0) {
      return true
    }
    return (
      formState.schoolYearId !== INITIAL_FORM_STATE.schoolYearId ||
      formState.termId !== INITIAL_FORM_STATE.termId ||
      formState.modalityId !== INITIAL_FORM_STATE.modalityId ||
      formState.assessmentPeriod !== INITIAL_FORM_STATE.assessmentPeriod ||
      formState.startAt !== INITIAL_FORM_STATE.startAt ||
      formState.endAt !== INITIAL_FORM_STATE.endAt ||
      formState.studentTemplateId !== INITIAL_FORM_STATE.studentTemplateId ||
      formState.departmentTemplateId !== INITIAL_FORM_STATE.departmentTemplateId
    )
  }, [formState, allowCrossRoleTemplates, forcedMismatchRoles])

  const navigationGuard = useNavigationGuard({
    isDirty: hasUnsavedChanges,
    enableBeforeUnload: true,
    enableBlocker: true,
  })

  useEffect(() => {
    if (showSchoolYearManager && managerSectionRef.current) {
      managerSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [showSchoolYearManager])

  const { periodsQuery, periodMetaQuery, createPeriod, cancelPeriod, isSaving, isCancelling } =
    useEvaluationAssignments({
      state: 'all',
      page: periodPage,
      pageSize: periodPageSize,
    })
  const periodsPagination = periodsQuery.data?.pagination
  const periodTotalItems = periodsPagination?.total_items ?? 0
  const periodTotalPages = Math.max(periodsPagination?.total_pages ?? 0, 0)
  const safePeriodPage =
    periodTotalPages > 0 ? Math.min(Math.max(1, periodPage), periodTotalPages) : 1
  const showPeriodsUpdating = useDelayedFlag(
    periodsQuery.isFetching && Boolean(periodsQuery.data),
    250,
  )

  useEffect(() => {
    if (periodPage !== safePeriodPage) {
      setPeriodPage(safePeriodPage)
    }
  }, [periodPage, safePeriodPage])
  const limits = useMemo(() => {
    const meta = periodMetaQuery.data
    return {
      minWindowDays: meta?.min_window_days ?? 3,
      maxWindowDays: meta?.max_window_days ?? 45,
      maxStartLeadDays: meta?.max_start_lead_days ?? 365,
    }
  }, [periodMetaQuery.data])
  const termsQuery = useAcademicTerms()
  const modalitiesQuery = useAcademicModalities()
  const { templatesQuery } = useEvaluationTemplates({ status: 'active' })
  const activeTemplates = useMemo(() => {
    const list = templatesQuery.data?.data ?? []
    return list.filter((template) => template.status === 'active')
  }, [templatesQuery.data])

  const schoolYears = termsQuery.data ?? []
  const selectedYear = schoolYears.find((year) => String(year.id) === formState.schoolYearId)
  const termOptions = selectedYear?.terms ?? []
  const selectedTerm = termOptions.find((term) => String(term.id) === formState.termId)
  const modalities = modalitiesQuery.data ?? []
  const selectedModality = modalities.find(
    (modality) => String(modality.id) === formState.modalityId,
  )
  const resolvedTermLabel =
    selectedYear && selectedTerm
      ? `${selectedYear.label} · ${selectedTerm.label}`
      : formState.termId
        ? `Term ${formState.termId}`
        : 'Unspecified term'
  const resolvedModalityLabel = selectedModality?.label ?? 'Face-to-Face'
  const minStartInputValue = useMemo(() => formatLocalDateTimeForInput(new Date()), [])
  const noAcademicTerms = !termsQuery.isLoading && schoolYears.length === 0
  const modalitiesUnavailable = !modalitiesQuery.isLoading && modalities.length === 0
  const academicCatalogError = termsQuery.isError || modalitiesQuery.isError
  const disableReviewButton =
    isSaving ||
    (templatesQuery.isLoading && !templatesQuery.data) ||
    termsQuery.isLoading ||
    modalitiesQuery.isLoading ||
    academicCatalogError ||
    noAcademicTerms ||
    modalitiesUnavailable

  const handleSummaryOpenChange = (open: boolean) => {
    setSummaryOpen(open)
    if (!open) {
      setSummaryError(null)
    }
  }

  const assignments = useMemo(() => {
    const builder: Array<{
      role: EvaluatorRole
      templateId: string
      template?: TemplateSummary
    }> = [
      { role: 'student', templateId: formState.studentTemplateId },
      { role: 'department_head', templateId: formState.departmentTemplateId },
    ]
    return builder
      .filter((entry) => entry.templateId)
      .map((entry) => {
        const template = activeTemplates.find((item) => item.id === Number(entry.templateId))
        return {
          role: entry.role,
          templateId: Number(entry.templateId),
          template,
        }
      })
  }, [formState.departmentTemplateId, formState.studentTemplateId, activeTemplates])

  const usageQuery = useTemplateUsage(usageTemplateId)

  function updateForm<K extends keyof AssignmentFormState>(
    field: K,
    value: AssignmentFormState[K],
  ) {
    setFormError(null)
    setFormState((prev) => ({
      ...prev,
      ...(field === 'schoolYearId'
        ? { schoolYearId: value as string, termId: '' }
        : { [field]: value }),
    }))
  }

  function resetForm() {
    setFormState(INITIAL_FORM_STATE)
    setAllowCrossRoleTemplates(false)
    setForcedMismatchRoles(new Set())
    setUsageTemplateId(null)
    setFormError(null)
  }

  function validateForm(): string | null {
    if (termsQuery.isLoading || modalitiesQuery.isLoading) {
      return 'Academic references are still loading. Please try again shortly.'
    }
    if (academicCatalogError) {
      return 'Academic references failed to load. Retry before scheduling.'
    }
    if (noAcademicTerms) {
      return 'No academic terms are available. Please contact a system administrator.'
    }
    if (modalitiesUnavailable) {
      return 'No modalities are available. Please contact a system administrator.'
    }
    if (!formState.schoolYearId) {
      return 'Select a school year before scheduling.'
    }
    if (!formState.termId) {
      return 'Select a semester for the evaluation window.'
    }
    if (!formState.modalityId) {
      return 'Select a modality for this evaluation period.'
    }
    if (!formState.startAt || !formState.endAt)
      return 'Please select both start and end date-times.'
    const startDate = parseInputAsPst(formState.startAt)
    const endDate = parseInputAsPst(formState.endAt)
    if (!startDate || !endDate) {
      return 'Invalid date values. Please re-enter.'
    }
    const start = startDate.getTime()
    const end = endDate.getTime()
    if (end <= start) {
      return 'End date must be later than the start date.'
    }
    const nowMs = Date.now()
    if (start <= nowMs) {
      return 'Start date must be in the future.'
    }
    const durationDays = (end - start) / MS_IN_DAY
    if (durationDays < limits.minWindowDays) {
      return `Evaluation windows must run for at least ${limits.minWindowDays} days.`
    }
    if (durationDays > limits.maxWindowDays) {
      return `Evaluation windows cannot exceed ${limits.maxWindowDays} days.`
    }
    const leadDays = (start - nowMs) / MS_IN_DAY
    if (leadDays > limits.maxStartLeadDays) {
      return `Evaluation windows cannot start more than ${limits.maxStartLeadDays} days in advance.`
    }
    if (assignments.length === 0) {
      return 'Select at least one template for the evaluation period.'
    }
    return null
  }

  function buildSnapshot(assignmentsForSummary: typeof assignments) {
    const termLabel = resolvedTermLabel
    const modalityLabel = resolvedModalityLabel
    setSummaryError(null)
    setSummarySnapshot(
      assignmentsForSummary.map((assignment) => ({
        role: assignment.role,
        template_id: assignment.templateId,
        template_name: assignment.template?.name ?? 'Unknown template',
        intended_evaluator:
          assignment.template?.intended_evaluator === 'shared'
            ? null
            : (assignment.template?.intended_evaluator ?? null),
        state: 'scheduled',
        warnings:
          assignment.template && assignment.template.intended_evaluator !== assignment.role
            ? ['Intended evaluator differs from selected role.']
            : [],
      })),
    )
    setSummaryWindow({
      termLabel,
      modalityLabel,
      assessment: formatAssessmentLabel(formState.assessmentPeriod),
      startAt: formState.startAt,
      endAt: formState.endAt,
    })
    setSummaryOpen(true)
  }

  function handleReviewAssignment() {
    const validationMessage = validateForm()
    if (validationMessage) {
      setFormError(validationMessage)
      toast.error(validationMessage)
      return
    }
    setFormError(null)
    const mismatches = assignments
      .filter(
        (assignment) =>
          assignment.template &&
          assignment.template.intended_evaluator !== assignment.role &&
          !forcedMismatchRoles.has(assignment.role),
      )
      .map((assignment) => assignment.role)
    if (mismatches.length > 0) {
      setPendingMismatches(mismatches)
      return
    }
    buildSnapshot(assignments)
  }

  async function handleConfirmAssignment() {
    if (!summaryWindow) return
    const payloadTemplates: TemplateAssignmentInput[] = assignments.map((assignment) => ({
      role: assignment.role,
      template_id: assignment.templateId,
      force_mismatch: forcedMismatchRoles.has(assignment.role),
    }))
    const payload = {
      term_id: Number(formState.termId),
      modality_id: Number(formState.modalityId),
      assessment_period: formState.assessmentPeriod,
      start_at: parseInputAsPst(formState.startAt)?.toISOString() ?? new Date().toISOString(),
      end_at: parseInputAsPst(formState.endAt)?.toISOString() ?? new Date().toISOString(),
      template_assignments: payloadTemplates,
      allow_cross_role_templates: allowCrossRoleTemplates,
    }
    try {
      setSummaryError(null)
      await createPeriod(payload)
      toast.success('Evaluation period scheduled successfully.')
      setSummaryOpen(false)
      setSummaryError(null)
      resetForm()
    } catch (error) {
      const message =
        isAxiosError(error) && error.response?.data?.error?.message
          ? error.response.data.error.message
          : 'Unable to create the evaluation period. Please try again.'
      setSummaryError(message)
      toast.error(message)
      logger.error({
        error,
        context: 'AssignmentPage:createPeriod',
      })
    }
  }

  async function handleCancelPeriod(period: PeriodSummary) {
    try {
      await cancelPeriod(period.id)
      toast.success('Period cancelled.')
    } catch (error) {
      toast.error('Unable to cancel the period. Please try again.')
      logger.error({
        error,
        context: 'AssignmentPage:cancelPeriod',
      })
    }
  }

  return (
    <>
      <div className="space-y-8">
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm uppercase tracking-wide text-muted-foreground">
                  Evaluation periods
                </p>
                <h2 className="text-xl font-semibold text-foreground">
                  Scheduled & active windows
                </h2>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => periodsQuery.refetch()}
                disabled={periodsQuery.isFetching}
              >
                {periodsQuery.isFetching ? 'Refreshing…' : 'Refresh'}
              </Button>
            </div>
            <div className="overflow-hidden rounded-xl border border-border bg-background">
              <div className="p-4">
                <AssignmentTable
                  periods={periodsQuery.data?.data ?? []}
                  isLoading={periodsQuery.isLoading && !periodsQuery.data}
                  onCancel={(period) => handleCancelPeriod(period)}
                  isCancelling={isCancelling}
                />
              </div>
              {periodsPagination ? (
                <div className="border-t border-border px-4 py-3">
                  <TablePagination
                    pagination={{
                      page: safePeriodPage,
                      pageSize: periodsPagination.page_size,
                      totalItems: periodTotalItems,
                      totalPages: periodTotalPages,
                    }}
                    onPageChange={setPeriodPage}
                    onPageSizeChange={(nextPageSize) => {
                      setPeriodPageSize(nextPageSize)
                      setPeriodPage(1)
                    }}
                    pageSizeOptions={PERIOD_PAGE_SIZE_OPTIONS}
                    isUpdating={showPeriodsUpdating}
                  />
                </div>
              ) : null}
            </div>
          </div>
          <div className="rounded-xl border border-border bg-card p-5">
            <div className="mb-4">
              <p className="text-sm uppercase tracking-wide text-muted-foreground">
                New assignment
              </p>
              <h3 className="text-lg font-semibold text-foreground">
                Configure a new evaluation window
              </h3>
            </div>
            <div className="space-y-4">
              <div>
                <Label htmlFor="school-year">School year</Label>
                {termsQuery.isLoading ? (
                  <p className="mt-2 text-sm text-muted-foreground">Loading academic terms…</p>
                ) : termsQuery.isError ? (
                  <div className="mt-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                    Unable to load academic terms.
                    <Button
                      variant="ghost"
                      size="sm"
                      className="ml-1 align-baseline p-0"
                      onClick={() => termsQuery.refetch()}
                    >
                      Retry
                    </Button>
                  </div>
                ) : noAcademicTerms ? (
                  <div className="mt-2 rounded-lg border border-dashed border-muted-foreground/40 p-3 text-sm text-muted-foreground">
                    No academic terms are configured yet. Please contact support or a system admin.
                  </div>
                ) : (
                  <>
                    <select
                      id="school-year"
                      className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      value={formState.schoolYearId}
                      onChange={(event) => updateForm('schoolYearId', event.target.value)}
                    >
                      <option value="">Select a school year</option>
                      {schoolYears.map((year) => (
                        <option key={year.id} value={year.id}>
                          {year.label}
                        </option>
                      ))}
                    </select>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Used for evaluation history and reporting.
                    </p>
                  </>
                )}
              </div>
              <div>
                <Label htmlFor="term-id">Semester</Label>
                <select
                  id="term-id"
                  className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  value={formState.termId}
                  onChange={(event) => updateForm('termId', event.target.value)}
                  disabled={!selectedYear || termOptions.length === 0}
                >
                  <option value="">Select a semester</option>
                  {termOptions.map((term) => (
                    <option key={term.id} value={term.id}>
                      {term.label}
                    </option>
                  ))}
                </select>
                {(!selectedYear || termOptions.length === 0) && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Select an active school year first to unlock semesters.
                  </p>
                )}
              </div>
              <div>
                <Label htmlFor="modality-id">Modality</Label>
                {modalitiesQuery.isLoading ? (
                  <p className="mt-2 text-sm text-muted-foreground">Loading modalities…</p>
                ) : modalitiesQuery.isError ? (
                  <div className="mt-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                    Unable to load modalities.
                    <Button
                      variant="ghost"
                      size="sm"
                      className="ml-1 align-baseline p-0"
                      onClick={() => modalitiesQuery.refetch()}
                    >
                      Retry
                    </Button>
                  </div>
                ) : modalitiesUnavailable ? (
                  <div className="mt-2 rounded-lg border border-dashed border-muted-foreground/40 p-3 text-sm text-muted-foreground">
                    No modalities are configured yet. Please contact support or a system admin.
                  </div>
                ) : (
                  <select
                    id="modality-id"
                    className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    value={formState.modalityId}
                    onChange={(event) => updateForm('modalityId', event.target.value)}
                  >
                    <option value="">Select a modality</option>
                    {modalities.map((modality) => (
                      <option key={modality.id} value={modality.id}>
                        {modality.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div>
                <Label htmlFor="assessment-period">Assessment period</Label>
                <select
                  id="assessment-period"
                  className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  value={formState.assessmentPeriod}
                  onChange={(event) =>
                    updateForm('assessmentPeriod', event.target.value as AssessmentOption)
                  }
                >
                  {ASSESSMENT_PERIOD_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label htmlFor="start-at">Start date</Label>
                  <Input
                    id="start-at"
                    type="datetime-local"
                    className="mt-2"
                    value={formState.startAt}
                    min={minStartInputValue}
                    onChange={(event) => updateForm('startAt', event.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="end-at">End date</Label>
                  <Input
                    id="end-at"
                    type="datetime-local"
                    className="mt-2"
                    value={formState.endAt}
                    min={formState.startAt || minStartInputValue}
                    onChange={(event) => updateForm('endAt', event.target.value)}
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Times are interpreted as Philippine Standard Time (UTC+08:00). Most evaluation
                windows run for 1–4 weeks. Minimum {limits.minWindowDays} days, maximum{' '}
                {limits.maxWindowDays} days, and start dates may be at most{' '}
                {limits.maxStartLeadDays} days in advance.
              </p>
              <TemplateSelector
                label={ROLE_LABELS.student}
                templates={activeTemplates}
                value={formState.studentTemplateId}
                onChange={(value) => {
                  updateForm('studentTemplateId', value)
                  setUsageTemplateId(value ? Number(value) : null)
                }}
                role="student"
              />
              <TemplateSelector
                label={ROLE_LABELS.department_head}
                templates={activeTemplates}
                value={formState.departmentTemplateId}
                onChange={(value) => {
                  updateForm('departmentTemplateId', value)
                  setUsageTemplateId(value ? Number(value) : null)
                }}
                role="department_head"
              />
              <UsageSummary usage={usageQuery.data} isLoading={usageQuery.isLoading} />
              {formError ? (
                <div
                  role="alert"
                  className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
                >
                  {formError}
                </div>
              ) : null}
              <Button
                className="w-full"
                onClick={handleReviewAssignment}
                disabled={disableReviewButton}
              >
                {isSaving ? 'Saving…' : 'Review & schedule'}
              </Button>
            </div>
          </div>
        </div>
        <SummaryDialog
          open={summaryOpen}
          assignments={summarySnapshot}
          window={summaryWindow}
          errorMessage={summaryError}
          onOpenChange={handleSummaryOpenChange}
          onConfirm={handleConfirmAssignment}
          isSubmitting={isSaving}
          confirmationPhrase={SUMMARY_CONFIRM_PHRASE}
        />
        <MismatchDialog
          roles={pendingMismatches}
          onDismiss={() => setPendingMismatches(null)}
          onConfirm={() => {
            if (!pendingMismatches) return
            const updated = new Set(forcedMismatchRoles)
            pendingMismatches.forEach((role) => updated.add(role))
            setForcedMismatchRoles(updated)
            setAllowCrossRoleTemplates(true)
            setPendingMismatches(null)
            buildSnapshot(assignments)
          }}
        />
        <UnsavedChangesDialog
          open={navigationGuard.isBlocked}
          onOpenChange={(open) => {
            if (!open) {
              navigationGuard.reset?.()
            }
          }}
          onContinue={() => navigationGuard.reset?.()}
          onLeave={() => navigationGuard.proceed?.()}
        />
      </div>

      <div
        ref={managerCTARef}
        className="rounded-xl border border-dashed border-border/60 bg-card/40 p-4 text-sm text-muted-foreground sm:flex sm:items-center sm:justify-between"
      >
        <div>
          <p className="font-semibold text-foreground">Need to prep upcoming school years?</p>
          <p className="text-sm text-muted-foreground">
            Maintain tenant-specific academic years and semesters without leaving this page.
          </p>
        </div>
        <Button
          className="mt-3 w-full sm:mt-0 sm:w-auto"
          variant="outline"
          onClick={() => setShowSchoolYearManager(true)}
          disabled={showSchoolYearManager}
        >
          Manage school years
        </Button>
      </div>
      <div ref={managerSectionRef}>
        {showSchoolYearManager ? (
          <SchoolYearManager onClose={() => setShowSchoolYearManager(false)} />
        ) : null}
      </div>
    </>
  )
}

function AssignmentTable({
  periods,
  isLoading,
  onCancel,
  isCancelling,
}: {
  periods: PeriodSummary[]
  isLoading: boolean
  onCancel: (period: PeriodSummary) => void
  isCancelling: boolean
}) {
  if (isLoading) {
    return (
      <div className="space-y-3 rounded-lg border border-dashed border-border bg-muted/20 p-4">
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={`period-skeleton-row-${index}`} className="grid grid-cols-12 gap-3">
            <Skeleton className="col-span-3 h-4" />
            <Skeleton className="col-span-3 h-4" />
            <Skeleton className="col-span-4 h-4" />
            <Skeleton className="col-span-2 h-4" />
          </div>
        ))}
        <span className="sr-only">Loading periods</span>
      </div>
    )
  }
  if (periods.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-muted-foreground/30 p-4 text-sm text-muted-foreground">
        No evaluation periods have been scheduled yet.
      </div>
    )
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
            <th className="py-3 pr-4">Term</th>
            <th className="py-3 pr-4">Window</th>
            <th className="py-3 pr-4">Assignments</th>
            <th className="py-3 pr-4">Actions</th>
          </tr>
        </thead>
        <tbody>
          {periods.map((period) => (
            <tr key={period.id} className="border-b border-border/60">
              <td className="py-3 pr-4 align-top">
                <div className="font-medium text-foreground">{period.term_label}</div>
                <div className="text-xs text-muted-foreground">
                  {formatAssessmentLabel(period.assessment_period)}
                </div>
                <div className="text-xs text-muted-foreground">{period.modality_label}</div>
                <span
                  className={cn(
                    'mt-1 inline-flex items-center rounded-full px-2 py-0.5 text-xs capitalize',
                    badgeClass(period.state),
                  )}
                >
                  {period.state}
                </span>
              </td>
              <td className="py-3 pr-4 align-top text-sm text-muted-foreground">
                <div>Start: {formatDate(period.start_at)}</div>
                <div>End: {formatDate(period.end_at)}</div>
              </td>
              <td className="py-3 pr-4 align-top">
                <div className="space-y-2 text-sm">
                  {period.template_assignments.map((assignment) => (
                    <div
                      key={`${period.id}-${assignment.role}`}
                      className="rounded-lg border border-border/80 p-2"
                    >
                      <div className="text-xs uppercase tracking-wide text-muted-foreground">
                        {ROLE_LABELS[assignment.role]}
                      </div>
                      <div className="font-medium">
                        {assignment.template_name ?? 'Not assigned'}
                      </div>
                      {assignment.warnings && assignment.warnings.length > 0 ? (
                        <div className="text-xs text-amber-600">{assignment.warnings[0]}</div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </td>
              <td className="py-3 pr-4 align-top">
                {period.state === 'scheduled' ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onCancel(period)}
                    disabled={isCancelling}
                  >
                    Cancel
                  </Button>
                ) : (
                  <span className="text-xs text-muted-foreground">Locked</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function TemplateSelector({
  label,
  templates,
  value,
  onChange,
  role,
}: {
  label: string
  templates: TemplateSummary[]
  value: string
  onChange: (value: string) => void
  role: EvaluatorRole
}) {
  const selectId = `${role}-template`
  const selectedTemplate = templates.find((template) => template.id === Number(value))
  const isMismatch =
    selectedTemplate &&
    selectedTemplate.intended_evaluator !== role &&
    selectedTemplate.status === 'active'
  return (
    <div>
      <Label htmlFor={selectId}>{label}</Label>
      <select
        id={selectId}
        className={cn(
          'mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
          isMismatch && 'border-amber-500',
        )}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Select a template</option>
        {templates.map((template) => (
          <option key={template.id} value={template.id}>
            {template.name} ({template.intended_evaluator})
          </option>
        ))}
      </select>
      {isMismatch ? (
        <p className="mt-1 text-xs text-amber-600">
          {ROLE_LABELS[role]} will see a template labeled for {selectedTemplate?.intended_evaluator}
          .
        </p>
      ) : null}
    </div>
  )
}

function UsageSummary({ usage, isLoading }: { usage?: TemplateUsage; isLoading: boolean }) {
  if (isLoading) {
    return (
      <div className="rounded-lg border border-dashed border-muted-foreground/30 p-3 text-xs text-muted-foreground">
        Loading template usage…
      </div>
    )
  }
  if (!usage) {
    return (
      <div className="rounded-lg border border-dashed border-muted-foreground/30 p-3 text-xs text-muted-foreground">
        Select a template to view usage counts.
      </div>
    )
  }
  return (
    <div className="rounded-lg border border-border p-3 text-sm">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">Template usage</div>
      <div className="mt-1 flex items-center gap-3 text-sm">
        <span className="font-semibold text-foreground">{usage.active_count} active</span>
        <span className="text-muted-foreground">/</span>
        <span className="font-semibold text-foreground">{usage.scheduled_count} scheduled</span>
      </div>
    </div>
  )
}

function SummaryDialog({
  open,
  assignments,
  window,
  errorMessage,
  onOpenChange,
  onConfirm,
  isSubmitting,
  confirmationPhrase,
}: {
  open: boolean
  assignments: PeriodTemplateAssignment[]
  window: {
    termLabel: string
    modalityLabel: string
    assessment: string
    startAt: string
    endAt: string
  } | null
  errorMessage: string | null
  onOpenChange: (open: boolean) => void
  onConfirm: () => Promise<void>
  isSubmitting: boolean
  confirmationPhrase: string
}) {
  const [confirmationValue, setConfirmationValue] = useState('')
  const trimmedValue = confirmationValue.trim()
  const canConfirm = Boolean(window) && trimmedValue === confirmationPhrase && !isSubmitting

  useEffect(() => {
    if (!open) {
      setConfirmationValue('')
    }
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Confirm evaluation period</DialogTitle>
          <DialogDescription>
            Review the configuration carefully before locking templates and scheduling.
          </DialogDescription>
        </DialogHeader>
        {window ? (
          <div className="space-y-5 text-sm">
            <div className="rounded-xl border border-border bg-muted/40 p-4">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">
                Academic term
              </div>
              <div className="text-lg font-semibold text-foreground">{window.termLabel}</div>
              <div className="text-sm text-muted-foreground">{window.modalityLabel}</div>
              <div className="text-xs uppercase text-muted-foreground">
                Assessment:{' '}
                <span className="font-medium normal-case text-foreground">{window.assessment}</span>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-border p-4">
                <div className="text-xs uppercase tracking-wide text-muted-foreground">
                  Window (PST)
                </div>
                <dl className="mt-3 space-y-2 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-muted-foreground">Opens</dt>
                    <dd className="text-right font-medium text-foreground">
                      {formatDate(window.startAt)}
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-muted-foreground">Closes</dt>
                    <dd className="text-right font-medium text-foreground">
                      {formatDate(window.endAt)}
                    </dd>
                  </div>
                </dl>
                <p className="mt-3 text-xs text-muted-foreground">
                  All times follow Philippine Standard Time (UTC+08:00).
                </p>
              </div>
              <div className="rounded-xl border border-border p-4">
                <div className="text-xs uppercase tracking-wide text-muted-foreground">
                  Template assignments
                </div>
                <div className="mt-3 space-y-3">
                  {assignments.map((assignment) => (
                    <div
                      key={`${assignment.role}-${assignment.template_id}`}
                      className="rounded-lg border border-dashed border-muted-foreground/40 p-3"
                    >
                      <div className="text-xs uppercase tracking-wide text-muted-foreground">
                        {ROLE_LABELS[assignment.role]}
                      </div>
                      <div className="font-semibold text-foreground">
                        {assignment.template_name}
                      </div>
                      {assignment.warnings && assignment.warnings.length > 0 ? (
                        <div className="mt-1 text-xs font-medium text-amber-600">
                          {assignment.warnings[0]}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-border p-4">
              <Label htmlFor="schedule-confirmation-input" className="text-sm font-semibold">
                Type{' '}
                <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                  {confirmationPhrase}
                </code>{' '}
                to schedule
              </Label>
              <p className="mt-1 text-xs text-muted-foreground">
                This protects against accidental scheduling and locks assigned templates.
              </p>
              <Input
                id="schedule-confirmation-input"
                className="mt-3"
                value={confirmationValue}
                onChange={(event) => setConfirmationValue(event.target.value)}
                placeholder="Enter confirmation phrase"
                autoComplete="off"
                spellCheck={false}
              />
              {errorMessage ? (
                <div
                  role="alert"
                  className="mt-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
                >
                  {errorMessage}
                </div>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Generating summary…</p>
        )}
        <DialogFooter className="flex flex-col gap-2 sm:flex-row">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={onConfirm} disabled={!canConfirm}>
            {isSubmitting ? 'Scheduling…' : 'Confirm & schedule'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function MismatchDialog({
  roles,
  onDismiss,
  onConfirm,
}: {
  roles: EvaluatorRole[] | null
  onDismiss: () => void
  onConfirm: () => void
}) {
  return (
    <Dialog open={Boolean(roles)} onOpenChange={(open) => !open && onDismiss()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Confirm template mismatch</DialogTitle>
          <DialogDescription>
            The selected templates were labeled for a different evaluator group. Confirm below if
            you still want to proceed.
          </DialogDescription>
        </DialogHeader>
        {roles ? (
          <div className="space-y-2 text-sm text-muted-foreground">
            {roles.map((role) => (
              <div key={role}>
                <span className="font-medium text-foreground">{ROLE_LABELS[role]}</span> will use a
                template intended for another role.
              </div>
            ))}
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={onDismiss}>
            Go back
          </Button>
          <Button onClick={onConfirm}>Allow mismatch</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function SchoolYearManager({ onClose }: { onClose: () => void }) {
  const [statusFilter, setStatusFilter] = useState<'active' | 'inactive' | 'all'>('active')
  const [schoolYearPage, setSchoolYearPage] = useState(1)
  const [schoolYearPageSize, setSchoolYearPageSize] = useState(5)
  const [yearStartInput, setYearStartInput] = useState('')
  const [createActive, setCreateActive] = useState(true)
  const [createError, setCreateError] = useState<string | null>(null)
  const schoolYearsQuery = useSchoolYears({
    status: statusFilter,
    page: schoolYearPage,
    pageSize: schoolYearPageSize,
  })
  const createMutation = useCreateSchoolYear()
  const retireMutation = useRetireSchoolYear()
  const activateMutation = useActivateSchoolYear()
  const currentYear = new Date().getFullYear()
  const createFormRef = useRef<HTMLFormElement | null>(null)
  const yearInputRef = useRef<HTMLInputElement | null>(null)
  const isHistoricalYear = (yearStart: number) => yearStart <= currentYear - 2
  const schoolYearRows = schoolYearsQuery.data?.data ?? []
  const schoolYearPagination = schoolYearsQuery.data?.pagination
  const schoolYearTotalItems = schoolYearPagination?.totalItems ?? 0
  const schoolYearTotalPages = Math.max(schoolYearPagination?.totalPages ?? 0, 0)
  const safeSchoolYearPage =
    schoolYearTotalPages > 0 ? Math.min(Math.max(1, schoolYearPage), schoolYearTotalPages) : 1
  const showInitialSchoolYearsLoading = schoolYearsQuery.isLoading && !schoolYearsQuery.data
  const showSchoolYearsUpdating = useDelayedFlag(
    schoolYearsQuery.isFetching && Boolean(schoolYearsQuery.data),
    250,
  )

  useEffect(() => {
    setSchoolYearPage(1)
  }, [statusFilter])

  useEffect(() => {
    if (schoolYearPage !== safeSchoolYearPage) {
      setSchoolYearPage(safeSchoolYearPage)
    }
  }, [schoolYearPage, safeSchoolYearPage])

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setCreateError(null)
    const parsedYear = Number(yearStartInput)
    if (Number.isNaN(parsedYear)) {
      const message = 'Enter a valid numeric year (e.g., 2027).'
      setCreateError(message)
      toast.error(message)
      return
    }
    if (parsedYear < 1990 || parsedYear > currentYear + 5) {
      const message = 'Year start must be between 1990 and five years ahead of the current year.'
      setCreateError(message)
      toast.error(message)
      return
    }
    try {
      const created = await createMutation.mutateAsync({
        year_start: parsedYear,
        is_active: createActive,
      })
      if (created.is_active) {
        toast.success(`School year ${created.label} created.`)
      } else {
        toast.success(`${created.label} created as inactive for historical use.`)
        setStatusFilter('inactive')
      }
      setYearStartInput('')
      setCreateActive(true)
      setCreateError(null)
    } catch (error) {
      const duplicate =
        isAxiosError(error) && error.response?.data?.error?.code === 'SCHOOL_YEAR_DUPLICATE'
      const message = duplicate
        ? 'A school year with that range already exists. Switch filters to locate it or choose a different year.'
        : 'Unable to create the school year.'
      setCreateError(message)
      toast.error(message)
      logger.error({
        error,
        context: 'SchoolYearManager:create',
      })
    }
  }

  async function handleRetire(year: SchoolYearRecord) {
    try {
      await retireMutation.mutateAsync(year.id)
      toast.success(`${year.label} retired.`)
      setStatusFilter('inactive')
    } catch (error) {
      const message =
        isAxiosError(error) && error.response?.data?.error?.message
          ? error.response.data.error.message
          : 'Unable to retire the school year.'
      toast.error(message)
      logger.error({
        error,
        context: 'SchoolYearManager:retire',
      })
    }
  }

  async function handleActivate(year: SchoolYearRecord) {
    try {
      await activateMutation.mutateAsync(year.id)
      toast.success(`${year.label} activated.`)
      setStatusFilter('active')
    } catch (error) {
      const message =
        isAxiosError(error) && error.response?.data?.error?.message
          ? error.response.data.error.message
          : 'Unable to activate the school year.'
      toast.error(message)
      logger.error({
        error,
        context: 'SchoolYearManager:activate',
      })
    }
  }

  return (
    <div className="mt-6 rounded-xl border border-border bg-card p-5 shadow-sm">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm uppercase tracking-wide text-muted-foreground">School years</p>
          <h3 className="text-lg font-semibold text-foreground">
            Manage academic years for this university
          </h3>
          <p className="text-sm text-muted-foreground">
            Tenant-owned years are editable; global/system years remain read-only.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Label htmlFor="school-year-status-filter" className="sr-only">
            Filter school years
          </Label>
          <select
            id="school-year-status-filter"
            className="rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
          >
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="all">All</option>
          </select>
          <Button
            variant="outline"
            size="sm"
            onClick={() => schoolYearsQuery.refetch()}
            disabled={schoolYearsQuery.isFetching}
          >
            {schoolYearsQuery.isFetching ? 'Refreshing…' : 'Refresh'}
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Hide
          </Button>
        </div>
      </div>

      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          {showInitialSchoolYearsLoading ? (
            <div className="space-y-3 rounded-lg border border-dashed border-border bg-muted/20 p-4">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={`school-year-skeleton-row-${index}`} className="grid grid-cols-12 gap-3">
                  <Skeleton className="col-span-4 h-4" />
                  <Skeleton className="col-span-2 h-4" />
                  <Skeleton className="col-span-2 h-4" />
                  <Skeleton className="col-span-4 h-4" />
                </div>
              ))}
              <span className="sr-only">Loading school years</span>
            </div>
          ) : schoolYearsQuery.isError ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              Unable to load school years.
              <Button
                variant="ghost"
                size="sm"
                className="ml-1 align-baseline p-0"
                onClick={() => schoolYearsQuery.refetch()}
              >
                Retry
              </Button>
            </div>
          ) : schoolYearRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No school years match the selected filter.
            </p>
          ) : (
            <div className="overflow-hidden rounded-lg border border-border/70">
              <div className="overflow-x-auto">
                <table className="w-full text-sm" aria-label="School year records">
                  <thead>
                    <tr className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="py-2 pl-3 text-left font-medium">Year</th>
                      <th className="py-2 text-left font-medium">Status</th>
                      <th className="py-2 text-left font-medium">Source</th>
                      <th className="py-2 pr-3 text-left font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schoolYearRows.map((year) => (
                      <tr key={year.id} className="border-t border-border/60">
                        <td className="py-2 pl-3 font-medium text-foreground">{year.label}</td>
                        <td className="py-2 capitalize text-sm">
                          {year.is_active ? (
                            <span className="rounded-full bg-emerald-50/60 px-2 py-0.5 text-xs text-emerald-700">
                              Active
                            </span>
                          ) : (
                            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                              Inactive
                            </span>
                          )}
                        </td>
                        <td className="py-2 text-sm capitalize">{year.source}</td>
                        <td className="py-2 pr-3 text-sm">
                          {year.owned_by_tenant ? (
                            year.is_active ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleRetire(year)}
                                disabled={retireMutation.isPending}
                              >
                                Retire
                              </Button>
                            ) : !isHistoricalYear(year.year_start) ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleActivate(year)}
                                disabled={activateMutation.isPending}
                              >
                                Activate
                              </Button>
                            ) : (
                              <span className="text-xs text-muted-foreground">Historical only</span>
                            )
                          ) : (
                            <span className="text-xs text-muted-foreground">System</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {schoolYearPagination ? (
                <div className="border-t border-border px-3 py-3">
                  <TablePagination
                    pagination={{
                      page: safeSchoolYearPage,
                      pageSize: schoolYearPagination.pageSize,
                      totalItems: schoolYearTotalItems,
                      totalPages: schoolYearTotalPages,
                    }}
                    onPageChange={setSchoolYearPage}
                    onPageSizeChange={(nextPageSize) => {
                      setSchoolYearPageSize(nextPageSize)
                      setSchoolYearPage(1)
                    }}
                    pageSizeOptions={SCHOOL_YEAR_PAGE_SIZE_OPTIONS}
                    isUpdating={showSchoolYearsUpdating}
                  />
                </div>
              ) : null}
            </div>
          )}
        </div>

        <form
          ref={createFormRef}
          className="space-y-3 rounded-xl border border-border/70 p-4"
          onSubmit={handleCreate}
        >
          <h4 className="text-lg font-semibold text-foreground">Add school year</h4>
          <div>
            <Label htmlFor="year-start-input">Year start</Label>
            <Input
              id="year-start-input"
              type="number"
              min="1990"
              max={currentYear + 5}
              value={yearStartInput}
              onChange={(event) => setYearStartInput(event.target.value)}
              ref={yearInputRef}
              className="mt-2"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Automatically creates AY {yearStartInput || 'YYYY'} -{' '}
              {yearStartInput ? Number(yearStartInput) + 1 : 'YYYY + 1'} with standard semesters.
            </p>
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={createActive}
              onChange={(event) => setCreateActive(event.target.checked)}
            />
            Active on creation
          </label>
          <p className="text-xs text-muted-foreground">
            Past school years are created as inactive and cannot be reactivated. Present and future
            years can be toggled as needed.
          </p>
          {createError ? (
            <p className="text-sm text-destructive" role="alert">
              {createError}
            </p>
          ) : null}
          <Button type="submit" className="w-full" disabled={createMutation.isPending}>
            {createMutation.isPending ? 'Creating…' : 'Create school year'}
          </Button>
        </form>
      </div>
    </div>
  )
}

function badgeClass(state: PeriodSummary['state']) {
  switch (state) {
    case 'active':
      return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200'
    case 'scheduled':
      return 'bg-blue-100 text-blue-800 dark:bg-blue-500/10 dark:text-blue-200'
    case 'ended':
      return 'bg-slate-100 text-slate-700 dark:bg-slate-500/10 dark:text-slate-200'
    case 'archived':
      return 'bg-slate-200 text-slate-700 dark:bg-slate-500/30 dark:text-slate-200'
    default:
      return 'bg-muted text-foreground'
  }
}

function formatDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}
