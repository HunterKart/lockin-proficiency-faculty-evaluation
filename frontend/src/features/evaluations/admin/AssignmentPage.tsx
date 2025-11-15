import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import type {
  EvaluatorRole,
  PeriodSummary,
  PeriodTemplateAssignment,
  TemplateAssignmentInput,
  TemplateUsage,
} from '@/api/evaluations/assignments'
import type { TemplateSummary } from '@/api/evaluations/templates'
import { Button } from '@/components/ui/button'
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
import { useEvaluationAssignments, useTemplateUsage } from '@/hooks/useEvaluationAssignments'
import { useEvaluationTemplates } from '@/hooks/useEvaluationTemplates'
import { cn } from '@/lib/utils'

const ASSESSMENT_PERIOD_OPTIONS = [
  { value: 'prelim', label: 'Prelim' },
  { value: 'midterm', label: 'Midterm' },
  { value: 'final', label: 'Final' },
  { value: 'custom', label: 'Custom' },
] as const

type AssessmentOption = (typeof ASSESSMENT_PERIOD_OPTIONS)[number]['value']

type AssignmentFormState = {
  termId: string
  assessmentPeriod: AssessmentOption
  startAt: string
  endAt: string
  studentTemplateId: string
  departmentTemplateId: string
}

const INITIAL_FORM_STATE: AssignmentFormState = {
  termId: '',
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

export default function AssignmentPage() {
  const [formState, setFormState] = useState(INITIAL_FORM_STATE)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [summarySnapshot, setSummarySnapshot] = useState<PeriodTemplateAssignment[]>([])
  const [summaryWindow, setSummaryWindow] = useState<{
    termLabel: string
    startAt: string
    endAt: string
    assessment: string
  } | null>(null)
  const [pendingMismatches, setPendingMismatches] = useState<EvaluatorRole[] | null>(null)
  const [forcedMismatchRoles, setForcedMismatchRoles] = useState<Set<EvaluatorRole>>(new Set())
  const [allowCrossRoleTemplates, setAllowCrossRoleTemplates] = useState(false)
  const [usageTemplateId, setUsageTemplateId] = useState<number | null>(null)

  const { periodsQuery, createPeriod, cancelPeriod, isSaving, isCancelling } =
    useEvaluationAssignments({
      state: 'all',
    })
  const { templatesQuery } = useEvaluationTemplates({ status: 'active' })
  const activeTemplates = useMemo(() => {
    const list = templatesQuery.data?.data ?? []
    return list.filter((template) => template.status === 'active')
  }, [templatesQuery.data])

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
    setFormState((prev) => ({
      ...prev,
      [field]: value,
    }))
  }

  function resetForm() {
    setFormState(INITIAL_FORM_STATE)
    setAllowCrossRoleTemplates(false)
    setForcedMismatchRoles(new Set())
    setUsageTemplateId(null)
  }

  function validateForm(): string | null {
    if (!formState.termId.trim()) return 'Please enter a school term identifier.'
    if (!formState.startAt || !formState.endAt)
      return 'Please select both start and end date-times.'
    const start = new Date(formState.startAt).getTime()
    const end = new Date(formState.endAt).getTime()
    if (Number.isNaN(start) || Number.isNaN(end)) {
      return 'Invalid date values. Please re-enter.'
    }
    if (end <= start) {
      return 'End date must be later than the start date.'
    }
    if (assignments.length === 0) {
      return 'Select at least one template for the evaluation period.'
    }
    return null
  }

  function buildSnapshot(assignmentsForSummary: typeof assignments) {
    const termLabel = `Term ${formState.termId}`
    setSummarySnapshot(
      assignmentsForSummary.map((assignment) => ({
        role: assignment.role,
        template_id: assignment.templateId,
        template_name: assignment.template?.name ?? 'Unknown template',
        intended_evaluator: assignment.template?.intended_evaluator ?? null,
        state: 'scheduled',
        warnings:
          assignment.template && assignment.template.intended_evaluator !== assignment.role
            ? ['Intended evaluator differs from selected role.']
            : [],
      })),
    )
    setSummaryWindow({
      termLabel,
      assessment: formState.assessmentPeriod,
      startAt: formState.startAt,
      endAt: formState.endAt,
    })
    setSummaryOpen(true)
  }

  function handleReviewAssignment() {
    const validationMessage = validateForm()
    if (validationMessage) {
      toast.error(validationMessage)
      return
    }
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
      assessment_period: formState.assessmentPeriod,
      start_at: new Date(formState.startAt).toISOString(),
      end_at: new Date(formState.endAt).toISOString(),
      template_assignments: payloadTemplates,
      allow_cross_role_templates: allowCrossRoleTemplates,
    }
    try {
      await createPeriod(payload)
      toast.success('Evaluation period scheduled successfully.')
      setSummaryOpen(false)
      resetForm()
    } catch (error) {
      toast.error('Unable to create the evaluation period. Please try again.')
      console.error(error)
    }
  }

  async function handleCancelPeriod(period: PeriodSummary) {
    try {
      await cancelPeriod(period.id)
      toast.success('Period cancelled.')
    } catch (error) {
      toast.error('Unable to cancel the period. Please try again.')
      console.error(error)
    }
  }

  return (
    <div className="space-y-8">
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-4 rounded-xl border border-border bg-card p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm uppercase tracking-wide text-muted-foreground">
                Evaluation periods
              </p>
              <h2 className="text-xl font-semibold text-foreground">Scheduled & active windows</h2>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={periodsQuery.refetch}
              disabled={periodsQuery.isFetching}
            >
              {periodsQuery.isFetching ? 'Refreshing…' : 'Refresh'}
            </Button>
          </div>
          <AssignmentTable
            periods={periodsQuery.data?.data ?? []}
            isLoading={periodsQuery.isLoading}
            onCancel={(period) => handleCancelPeriod(period)}
            isCancelling={isCancelling}
          />
        </div>
        <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
          <div className="mb-4">
            <p className="text-sm uppercase tracking-wide text-muted-foreground">New assignment</p>
            <h3 className="text-lg font-semibold text-foreground">
              Configure a new evaluation window
            </h3>
          </div>
          <div className="space-y-4">
            <div>
              <Label htmlFor="term-id">School term ID</Label>
              <Input
                id="term-id"
                value={formState.termId}
                onChange={(event) => updateForm('termId', event.target.value)}
                placeholder="2025"
                className="mt-2"
              />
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
                  onChange={(event) => updateForm('endAt', event.target.value)}
                />
              </div>
            </div>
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
            <Button
              className="w-full"
              onClick={handleReviewAssignment}
              disabled={isSaving || (templatesQuery.isLoading && !templatesQuery.data)}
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
        onOpenChange={(open) => setSummaryOpen(open)}
        onConfirm={handleConfirmAssignment}
        isSubmitting={isSaving}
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
    </div>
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
    return <p className="text-sm text-muted-foreground">Loading periods…</p>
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
                <div className="text-xs text-muted-foreground capitalize">
                  {period.assessment_period}
                </div>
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
  onOpenChange,
  onConfirm,
  isSubmitting,
}: {
  open: boolean
  assignments: PeriodTemplateAssignment[]
  window: { termLabel: string; assessment: string; startAt: string; endAt: string } | null
  onOpenChange: (open: boolean) => void
  onConfirm: () => Promise<void>
  isSubmitting: boolean
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Confirm evaluation period</DialogTitle>
          <DialogDescription>Review the configuration before saving.</DialogDescription>
        </DialogHeader>
        {window ? (
          <div className="space-y-4 text-sm">
            <div className="rounded-lg border border-border p-3">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">Window</div>
              <div className="font-medium text-foreground">{window.termLabel}</div>
              <div className="text-muted-foreground capitalize">{window.assessment}</div>
              <div className="mt-2 text-muted-foreground">
                Start: {formatDate(window.startAt)}
                <br />
                End: {formatDate(window.endAt)}
              </div>
            </div>
            <div className="space-y-3">
              {assignments.map((assignment) => (
                <div
                  key={`${assignment.role}-${assignment.template_id}`}
                  className="rounded-lg border border-border p-3"
                >
                  <div className="text-xs uppercase tracking-wide text-muted-foreground">
                    {ROLE_LABELS[assignment.role]}
                  </div>
                  <div className="font-semibold">{assignment.template_name}</div>
                  {assignment.warnings && assignment.warnings.length > 0 ? (
                    <div className="text-xs text-amber-600">{assignment.warnings[0]}</div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Generating summary…</p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={onConfirm} disabled={isSubmitting}>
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
