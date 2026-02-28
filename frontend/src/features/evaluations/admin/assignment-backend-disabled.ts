import { useCallback, useMemo, useSyncExternalStore } from 'react'

export const ASSIGNMENT_BACKEND_DISABLED_MESSAGE =
  'Evaluation Assignment backend logic is disabled while the module is being rebuilt. This page currently runs in frontend preview mode.'

export type EvaluatorRole = 'student' | 'department_head'
export type PeriodState = 'scheduled' | 'active' | 'ended' | 'archived'
export type AssignmentState = 'scheduled' | 'active' | 'released'
export type AssessmentPeriod = 'midterm' | 'final' | 'summer'

export type PeriodTemplateAssignment = {
  role: EvaluatorRole
  template_id: number | null
  template_name?: string | null
  intended_evaluator?: EvaluatorRole | 'shared' | null
  state: AssignmentState
  warnings?: string[]
}

export type PeriodSummarySnapshot = {
  term_label: string
  modality_label: string
  assessment_period: AssessmentPeriod
  start_at: string
  end_at: string
  assignments: PeriodTemplateAssignment[]
}

export type PeriodSummary = {
  id: number
  term_id: number
  term_label: string
  modality_id: number
  modality_label: string
  assessment_period: AssessmentPeriod
  state: PeriodState
  start_at: string
  end_at: string
  template_assignments: PeriodTemplateAssignment[]
  summary_snapshot?: PeriodSummarySnapshot | null
}

export type TemplateAssignmentInput = {
  role: EvaluatorRole
  template_id: number
  force_mismatch?: boolean
  template_name?: string
  intended_evaluator?: EvaluatorRole | 'shared' | null
}

export type PeriodRead = PeriodSummary & {
  evaluator_counts?: {
    students: number
    department_heads: number
  } | null
  usage_metrics?: {
    pending_tasks: number
    submitted: number
  } | null
}

export type TemplateUsage = {
  template_id: number
  active_count: number
  scheduled_count: number
  periods: Array<{
    period_id: number
    term_label: string
    modality_label: string
    modality_id: number
    assessment_period: AssessmentPeriod
    state: PeriodState
    evaluator_role: EvaluatorRole
    start_at: string
    end_at: string
  }>
}

type PeriodListResponse = {
  data: PeriodSummary[]
  pagination: {
    page: number
    page_size: number
    total_items: number
    total_pages: number
  }
}

type PeriodWindowMeta = {
  min_window_days: number
  max_window_days: number
  max_start_lead_days: number
}

type QueryLike<T> = {
  data: T
  isLoading: boolean
  isError: boolean
  isFetching: boolean
  refetch: () => Promise<void>
}

type StoreSnapshot = {
  periods: PeriodRead[]
  nextId: number
  savingCount: number
  cancellingCount: number
}

type CreatePeriodPayload = {
  term_id: number
  term_label?: string
  modality_id: number
  modality_label?: string
  assessment_period: AssessmentPeriod
  start_at: string
  end_at: string
  template_assignments: TemplateAssignmentInput[]
}

type UpdatePeriodPayload = Partial<{
  start_at: string
  end_at: string
  assessment_period: AssessmentPeriod
  template_assignments: TemplateAssignmentInput[]
}>

const PERIOD_META: PeriodWindowMeta = {
  min_window_days: 3,
  max_window_days: 45,
  max_start_lead_days: 365,
}

const DAY_MS = 24 * 60 * 60 * 1000

function shiftNow(days: number, hour = 8): string {
  const date = new Date(Date.now() + days * DAY_MS)
  date.setUTCHours(hour, 0, 0, 0)
  return date.toISOString()
}

function derivePeriodState(startAt: string, endAt: string): PeriodState {
  const startMs = Date.parse(startAt)
  const endMs = Date.parse(endAt)
  const now = Date.now()
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return 'scheduled'
  }
  if (endMs <= now) {
    return 'ended'
  }
  if (startMs <= now) {
    return 'active'
  }
  return 'scheduled'
}

function toAssignmentState(periodState: PeriodState): AssignmentState {
  if (periodState === 'active') return 'active'
  if (periodState === 'scheduled') return 'scheduled'
  return 'released'
}

function roleLabel(role: EvaluatorRole): string {
  return role === 'student' ? 'Student' : 'Department Head'
}

function buildInitialPeriods(): PeriodRead[] {
  const scheduledState = derivePeriodState(shiftNow(10), shiftNow(25))
  const activeState = derivePeriodState(shiftNow(-3), shiftNow(11))
  const endedState = derivePeriodState(shiftNow(-45), shiftNow(-25))

  return sortPeriods([
    {
      id: 1001,
      term_id: 4,
      term_label: 'AY 2025 - 2026 · 1st Semester',
      modality_id: 2,
      modality_label: 'Face-to-Face',
      assessment_period: 'midterm',
      state: scheduledState,
      start_at: shiftNow(10),
      end_at: shiftNow(25),
      template_assignments: [
        {
          role: 'student',
          template_id: 1,
          template_name: 'Student Faculty Evaluation',
          intended_evaluator: 'student',
          state: toAssignmentState(scheduledState),
        },
        {
          role: 'department_head',
          template_id: 2,
          template_name: 'Department Head Evaluation',
          intended_evaluator: 'department_head',
          state: toAssignmentState(scheduledState),
        },
      ],
    },
    {
      id: 1002,
      term_id: 4,
      term_label: 'AY 2025 - 2026 · 1st Semester',
      modality_id: 1,
      modality_label: 'Online',
      assessment_period: 'final',
      state: activeState,
      start_at: shiftNow(-3),
      end_at: shiftNow(11),
      template_assignments: [
        {
          role: 'student',
          template_id: 1,
          template_name: 'Student Faculty Evaluation',
          intended_evaluator: 'student',
          state: toAssignmentState(activeState),
        },
      ],
    },
    {
      id: 1003,
      term_id: 2,
      term_label: 'AY 2024 - 2025 · 2nd Semester',
      modality_id: 3,
      modality_label: 'Hybrid',
      assessment_period: 'final',
      state: endedState,
      start_at: shiftNow(-45),
      end_at: shiftNow(-25),
      template_assignments: [
        {
          role: 'department_head',
          template_id: 2,
          template_name: 'Department Head Evaluation',
          intended_evaluator: 'department_head',
          state: toAssignmentState(endedState),
        },
      ],
    },
  ])
}

const listeners = new Set<() => void>()
let snapshot: StoreSnapshot = {
  periods: buildInitialPeriods(),
  nextId: 1004,
  savingCount: 0,
  cancellingCount: 0,
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): StoreSnapshot {
  return snapshot
}

function setSnapshot(next: StoreSnapshot): void {
  snapshot = next
  listeners.forEach((listener) => listener())
}

function updateSnapshot(updater: (current: StoreSnapshot) => StoreSnapshot): void {
  setSnapshot(updater(snapshot))
}

function setSaving(delta: 1 | -1): void {
  updateSnapshot((current) => ({
    ...current,
    savingCount: Math.max(0, current.savingCount + delta),
  }))
}

function setCancelling(delta: 1 | -1): void {
  updateSnapshot((current) => ({
    ...current,
    cancellingCount: Math.max(0, current.cancellingCount + delta),
  }))
}

function sortPeriods(periods: PeriodRead[]): PeriodRead[] {
  return [...periods].sort((left, right) => {
    const leftMs = Date.parse(left.start_at)
    const rightMs = Date.parse(right.start_at)
    if (Number.isNaN(leftMs) && Number.isNaN(rightMs)) return right.id - left.id
    if (Number.isNaN(leftMs)) return 1
    if (Number.isNaN(rightMs)) return -1
    return rightMs - leftMs
  })
}

function toNumber(value: unknown): number | null {
  const parsed =
    typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN
  if (Number.isNaN(parsed)) return null
  return parsed
}

function toAssessmentPeriod(value: unknown): AssessmentPeriod {
  if (value === 'midterm' || value === 'final' || value === 'summer') {
    return value
  }
  return 'midterm'
}

function toIsoDateTime(value: unknown, fallbackIso: string): string {
  if (typeof value !== 'string') return fallbackIso
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return fallbackIso
  return date.toISOString()
}

function toEvaluatorRole(value: unknown): EvaluatorRole | null {
  return value === 'student' || value === 'department_head' ? value : null
}

function toIntendedEvaluator(
  value: unknown,
): PeriodTemplateAssignment['intended_evaluator'] | undefined {
  if (value === null) return null
  if (value === 'student' || value === 'department_head' || value === 'shared') {
    return value
  }
  return undefined
}

function normalizeTemplateAssignments(
  value: unknown,
  fallbackState: AssignmentState,
): PeriodTemplateAssignment[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value
    .map((entry): PeriodTemplateAssignment | null => {
      const record = entry as Record<string, unknown>
      const role = toEvaluatorRole(record?.role)
      const templateId = toNumber(record?.template_id)
      if (!role || templateId == null) return null
      return {
        role,
        template_id: templateId,
        template_name:
          typeof record.template_name === 'string'
            ? record.template_name
            : `${roleLabel(role)} Template #${templateId}`,
        intended_evaluator: toIntendedEvaluator(record.intended_evaluator),
        state: fallbackState,
        warnings:
          record.force_mismatch === true
            ? ['Intended evaluator differs from selected role.']
            : undefined,
      }
    })
    .filter((assignment): assignment is PeriodTemplateAssignment => assignment !== null)
}

function normalizeCreatePayload(payload: unknown): CreatePeriodPayload {
  const record = (payload ?? {}) as Record<string, unknown>
  const startAt = toIsoDateTime(record.start_at, new Date().toISOString())
  const endAt = toIsoDateTime(record.end_at, new Date(Date.now() + 14 * DAY_MS).toISOString())
  const templateAssignments = normalizeTemplateAssignments(
    record.template_assignments,
    toAssignmentState(derivePeriodState(startAt, endAt)),
  )

  if (templateAssignments.length === 0) {
    throw new Error('At least one template assignment is required.')
  }

  return {
    term_id: toNumber(record.term_id) ?? 0,
    term_label: typeof record.term_label === 'string' ? record.term_label : undefined,
    modality_id: toNumber(record.modality_id) ?? 0,
    modality_label: typeof record.modality_label === 'string' ? record.modality_label : undefined,
    assessment_period: toAssessmentPeriod(record.assessment_period),
    start_at: startAt,
    end_at: endAt,
    template_assignments: templateAssignments.map((assignment) => ({
      role: assignment.role,
      template_id: assignment.template_id ?? 0,
      template_name: assignment.template_name ?? undefined,
      intended_evaluator: assignment.intended_evaluator,
      force_mismatch: Boolean(assignment.warnings?.length),
    })),
  }
}

function normalizeUpdatePayload(payload: unknown): UpdatePeriodPayload {
  const record = (payload ?? {}) as Record<string, unknown>
  const normalized: UpdatePeriodPayload = {}

  if ('start_at' in record) {
    normalized.start_at = toIsoDateTime(record.start_at, new Date().toISOString())
  }
  if ('end_at' in record) {
    normalized.end_at = toIsoDateTime(record.end_at, new Date().toISOString())
  }
  if ('assessment_period' in record) {
    normalized.assessment_period = toAssessmentPeriod(record.assessment_period)
  }
  if ('template_assignments' in record) {
    normalized.template_assignments = normalizeTemplateAssignments(
      record.template_assignments,
      'scheduled',
    ).map((assignment) => ({
      role: assignment.role,
      template_id: assignment.template_id ?? 0,
      template_name: assignment.template_name ?? undefined,
      intended_evaluator: assignment.intended_evaluator,
      force_mismatch: Boolean(assignment.warnings?.length),
    }))
  }

  return normalized
}

function buildSummarySnapshot(period: PeriodRead): PeriodSummarySnapshot {
  return {
    term_label: period.term_label,
    modality_label: period.modality_label,
    assessment_period: period.assessment_period,
    start_at: period.start_at,
    end_at: period.end_at,
    assignments: period.template_assignments,
  }
}

function useStaticQuery<T>(value: T): QueryLike<T> {
  const refetch = useCallback(async () => undefined, [])
  return useMemo(
    () => ({
      data: value,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch,
    }),
    [refetch, value],
  )
}

export function useEvaluationAssignments(params?: {
  state?: PeriodState | 'all'
  page?: number
  pageSize?: number
}) {
  const store = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const page = params?.page ?? 1
  const pageSize = Math.max(1, params?.pageSize ?? 20)
  const state = params?.state ?? 'all'

  const periodsData = useMemo<PeriodListResponse>(() => {
    const filtered =
      state === 'all' ? store.periods : store.periods.filter((period) => period.state === state)
    const totalItems = filtered.length
    const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / pageSize)
    const safePage = totalPages === 0 ? 1 : Math.min(Math.max(1, page), totalPages)
    const startIndex = (safePage - 1) * pageSize
    return {
      data: filtered.slice(startIndex, startIndex + pageSize),
      pagination: {
        page: safePage,
        page_size: pageSize,
        total_items: totalItems,
        total_pages: totalPages,
      },
    }
  }, [page, pageSize, state, store.periods])

  const periodsQuery = useStaticQuery(periodsData)
  const periodMetaQuery = useStaticQuery(PERIOD_META)

  const createPeriod = useCallback(async (payload: unknown): Promise<PeriodRead> => {
    setSaving(1)
    try {
      const normalizedPayload = normalizeCreatePayload(payload)
      let created: PeriodRead | null = null

      updateSnapshot((current) => {
        const stateForPeriod = derivePeriodState(
          normalizedPayload.start_at,
          normalizedPayload.end_at,
        )
        const assignmentState = toAssignmentState(stateForPeriod)
        const nextPeriod: PeriodRead = {
          id: current.nextId,
          term_id: normalizedPayload.term_id,
          term_label: normalizedPayload.term_label ?? `Term ${normalizedPayload.term_id}`,
          modality_id: normalizedPayload.modality_id,
          modality_label:
            normalizedPayload.modality_label ?? `Modality ${normalizedPayload.modality_id}`,
          assessment_period: normalizedPayload.assessment_period,
          state: stateForPeriod,
          start_at: normalizedPayload.start_at,
          end_at: normalizedPayload.end_at,
          template_assignments: normalizedPayload.template_assignments.map((assignment) => ({
            role: assignment.role,
            template_id: assignment.template_id,
            template_name: assignment.template_name ?? `${roleLabel(assignment.role)} Template`,
            intended_evaluator: assignment.intended_evaluator ?? null,
            state: assignmentState,
            warnings: assignment.force_mismatch
              ? ['Intended evaluator differs from selected role.']
              : undefined,
          })),
        }
        nextPeriod.summary_snapshot = buildSummarySnapshot(nextPeriod)
        created = nextPeriod
        return {
          ...current,
          nextId: current.nextId + 1,
          periods: sortPeriods([nextPeriod, ...current.periods]),
        }
      })

      if (!created) {
        throw new Error('Unable to create assignment preview period.')
      }
      return created
    } finally {
      setSaving(-1)
    }
  }, [])

  const updatePeriod = useCallback(
    async (updateParams: { periodId: number; payload: unknown }): Promise<PeriodRead> => {
      setSaving(1)
      try {
        const { periodId, payload } = updateParams
        const normalizedPayload = normalizeUpdatePayload(payload)
        let updated: PeriodRead | null = null

        updateSnapshot((current) => {
          const existing = current.periods.find((period) => period.id === periodId)
          if (!existing) {
            return current
          }

          const startAt = normalizedPayload.start_at ?? existing.start_at
          const endAt = normalizedPayload.end_at ?? existing.end_at
          const stateForPeriod =
            existing.state === 'archived' ? 'archived' : derivePeriodState(startAt, endAt)
          const assignmentState = toAssignmentState(stateForPeriod)

          updated = {
            ...existing,
            start_at: startAt,
            end_at: endAt,
            assessment_period: normalizedPayload.assessment_period ?? existing.assessment_period,
            state: stateForPeriod,
            template_assignments:
              normalizedPayload.template_assignments?.map((assignment) => ({
                role: assignment.role,
                template_id: assignment.template_id,
                template_name: assignment.template_name ?? `${roleLabel(assignment.role)} Template`,
                intended_evaluator: assignment.intended_evaluator ?? null,
                state: assignmentState,
                warnings: assignment.force_mismatch
                  ? ['Intended evaluator differs from selected role.']
                  : undefined,
              })) ?? existing.template_assignments,
          }
          updated.summary_snapshot = buildSummarySnapshot(updated)

          return {
            ...current,
            periods: sortPeriods(
              current.periods.map((period) => (period.id === periodId ? updated! : period)),
            ),
          }
        })

        if (!updated) {
          throw new Error(`Evaluation period ${periodId} not found.`)
        }
        return updated
      } finally {
        setSaving(-1)
      }
    },
    [],
  )

  const cancelPeriod = useCallback(async (periodId: number): Promise<void> => {
    setCancelling(1)
    try {
      let removed = false
      updateSnapshot((current) => {
        const nextPeriods = current.periods.filter((period) => period.id !== periodId)
        if (nextPeriods.length === current.periods.length) {
          return current
        }
        removed = true
        return {
          ...current,
          periods: nextPeriods,
        }
      })
      if (!removed) {
        throw new Error(`Evaluation period ${periodId} not found.`)
      }
    } finally {
      setCancelling(-1)
    }
  }, [])

  return {
    periodsQuery,
    periodMetaQuery,
    createPeriod,
    updatePeriod,
    cancelPeriod,
    isSaving: store.savingCount > 0,
    isCancelling: store.cancellingCount > 0,
  }
}

export function useTemplateUsage(templateId: number | null) {
  const store = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const usage = useMemo<TemplateUsage | undefined>(() => {
    if (templateId == null) {
      return undefined
    }

    const matches = store.periods.flatMap((period) =>
      period.template_assignments
        .filter((assignment) => assignment.template_id === templateId)
        .map((assignment) => ({
          period_id: period.id,
          term_label: period.term_label,
          modality_label: period.modality_label,
          modality_id: period.modality_id,
          assessment_period: period.assessment_period,
          state: period.state,
          evaluator_role: assignment.role,
          start_at: period.start_at,
          end_at: period.end_at,
        })),
    )

    return {
      template_id: templateId,
      active_count: matches.filter((item) => item.state === 'active').length,
      scheduled_count: matches.filter((item) => item.state === 'scheduled').length,
      periods: matches,
    }
  }, [store.periods, templateId])

  return useStaticQuery<TemplateUsage | undefined>(usage)
}
