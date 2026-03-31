import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Lock, Search, Users } from 'lucide-react'
import { toast } from 'sonner'

import type { EvaluationPendingListItem } from '@/api/evaluations/execution'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { TooltipProvider } from '@/components/ui/tooltip'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { StatusFilterDropdown } from '@/components/common/StatusFilterDropdown'
import { TablePagination, type TablePaginationState } from '@/components/common/TablePagination'
import { EvaluationUnsavedChangesDialog } from '@/features/evaluations/components/EvaluationUnsavedChangesDialog'
import { clearDraftShadow } from '@/features/evaluations/components/draft-shadow'
import {
  ActiveEvaluationPeriodBanner,
  EvaluationAction,
  EvaluationPageHeader,
  EvaluationStatusPill,
  type EvaluationStatusFilter,
} from '@/features/evaluations/components/evaluation-list-shared'
import { formatEvaluationExecutionError } from '@/features/evaluations/components/execution-error'
import { useNavigationGuard } from '@/hooks/use-navigation-guard'
import {
  useEvaluationExecutionMutations,
  useEvaluationHistoryList,
  useEvaluationPendingDetail,
  useEvaluationPendingList,
} from '@/hooks/useEvaluationExecution'

import DepartmentHeadEvaluateFacultyForm from './DepartmentHeadEvaluateFacultyForm'
import DHViewEvaluationModal from './DHViewEvaluationModal'
import TeacherDetailsModal, { type DepartmentHeadTeacherPreview } from './TeacherDetailsModal'

const STATUS_OPTIONS = [
  { value: 'All', label: 'All statuses' },
  { value: 'Pending', label: 'Pending' },
] as const

type DepartmentHeadRow = DepartmentHeadTeacherPreview & {
  key: string
  evaluationId?: number
  facultyAvatar: string
}

function getInitials(name: string): string {
  const parts = name
    .replace(/Dr\.\s*|Prof\.\s*|Mr\.\s*|Ms\.\s*/g, '')
    .trim()
    .split(/\s+/)
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
  }
  if (parts.length === 1 && parts[0]) {
    return parts[0][0].toUpperCase()
  }
  return 'D'
}

function formatShortDate(value?: string | null): string {
  if (!value) {
    return 'N/A'
  }
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) {
    return 'N/A'
  }
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  }).format(parsed)
}

function pendingRowFromItem(item: EvaluationPendingListItem): DepartmentHeadRow {
  return {
    key: `pending-${item.evaluation_id}`,
    evaluationId: item.evaluation_id,
    facultyName: item.faculty.display_name,
    edpCode: item.subject_offering?.edp_code ?? undefined,
    facultyAvatar: '',
    status: 'Pending',
    department: item.faculty.department_name ?? undefined,
    email: undefined,
    employmentType: undefined,
  }
}

export default function DepartmentHeadDashboard() {
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<EvaluationStatusFilter>('All')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const [selectedTeacherForDetails, setSelectedTeacherForDetails] =
    useState<DepartmentHeadRow | null>(null)
  const [evaluatingTeacherId, setEvaluatingTeacherId] = useState<number | null>(null)
  const [viewingEvaluation, setViewingEvaluation] = useState<DepartmentHeadRow | null>(null)
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false)
  const [hasStartedEvaluationInputs, setHasStartedEvaluationInputs] = useState(false)
  const pendingLeaveActionRef = useRef<(() => void) | null>(null)
  const shouldWarnBeforeLeaving = evaluatingTeacherId != null && hasStartedEvaluationInputs
  const evaluationNavigationGuard = useNavigationGuard({
    isDirty: shouldWarnBeforeLeaving,
  })

  const pendingQuery = useEvaluationPendingList({
    role: 'department_head',
    page: 1,
    page_size: 100,
  })
  const historyQuery = useEvaluationHistoryList({
    role: 'department_head',
    page: 1,
    page_size: 100,
  })
  const selectedDetailQuery = useEvaluationPendingDetail(evaluatingTeacherId)
  const executionMutations = useEvaluationExecutionMutations()

  const pendingRows = useMemo(
    () => pendingQuery.data?.items.map(pendingRowFromItem) ?? [],
    [pendingQuery.data?.items],
  )
  const completedCount = historyQuery.data?.items.length ?? 0
  const totalRequired = pendingRows.length + completedCount

  const filteredEvaluations = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase()

    return pendingRows.filter((item) => {
      const matchesSearch =
        item.facultyName.toLowerCase().includes(normalizedQuery) ||
        (item.department ?? '').toLowerCase().includes(normalizedQuery) ||
        (item.edpCode ?? '').toLowerCase().includes(normalizedQuery)
      const matchesStatus = statusFilter === 'All' || item.status === statusFilter
      return matchesSearch && matchesStatus
    })
  }, [pendingRows, searchQuery, statusFilter])

  const totalPages =
    filteredEvaluations.length > 0 ? Math.ceil(filteredEvaluations.length / pageSize) : 0

  useEffect(() => {
    setPage(1)
  }, [pageSize, searchQuery, statusFilter])

  useEffect(() => {
    const maxPage = Math.max(totalPages, 1)
    if (page > maxPage) {
      setPage(maxPage)
    }
  }, [page, totalPages])

  const paginatedEvaluations = useMemo(() => {
    const startIndex = (Math.max(page, 1) - 1) * pageSize
    return filteredEvaluations.slice(startIndex, startIndex + pageSize)
  }, [filteredEvaluations, page, pageSize])

  const pagination: TablePaginationState = {
    page,
    pageSize,
    totalItems: filteredEvaluations.length,
    totalPages,
  }

  const activePeriod = pendingQuery.data?.items[0] ?? historyQuery.data?.items[0]

  const handleStayOnEvaluation = useCallback(() => {
    pendingLeaveActionRef.current = null
    if (evaluationNavigationGuard.isBlocked) {
      evaluationNavigationGuard.reset?.()
    }
    setShowUnsavedDialog(false)
  }, [evaluationNavigationGuard])

  const handleLeaveEvaluation = useCallback(async () => {
    const pendingLeaveAction = pendingLeaveActionRef.current
    pendingLeaveActionRef.current = null

    if (evaluatingTeacherId != null && hasStartedEvaluationInputs) {
      try {
        await executionMutations.discardDraft({ evaluationId: evaluatingTeacherId })
        clearDraftShadow('department_head', evaluatingTeacherId)
        setHasStartedEvaluationInputs(false)
      } catch (error) {
        pendingLeaveActionRef.current = pendingLeaveAction
        toast.error(
          formatEvaluationExecutionError(error, 'Unable to discard this draft right now.'),
        )
        return
      }
    }

    if (evaluationNavigationGuard.isBlocked) {
      evaluationNavigationGuard.proceed?.()
      setShowUnsavedDialog(false)
      return
    }

    setShowUnsavedDialog(false)
    pendingLeaveAction?.()
  }, [
    evaluatingTeacherId,
    evaluationNavigationGuard,
    executionMutations,
    hasStartedEvaluationInputs,
  ])

  const handleUnsavedDialogOpenChange = useCallback(
    (open: boolean) => {
      if (open) {
        setShowUnsavedDialog(true)
        return
      }
      handleStayOnEvaluation()
    },
    [handleStayOnEvaluation],
  )

  const requestLeaveEvaluation = useCallback(
    (leaveAction: () => void) => {
      if (!shouldWarnBeforeLeaving) {
        leaveAction()
        return
      }

      pendingLeaveActionRef.current = leaveAction
      setShowUnsavedDialog(true)
    },
    [shouldWarnBeforeLeaving],
  )

  useEffect(() => {
    if (evaluationNavigationGuard.isBlocked) {
      setShowUnsavedDialog(true)
    }
  }, [evaluationNavigationGuard.isBlocked])

  useEffect(() => {
    if (!evaluatingTeacherId) {
      setHasStartedEvaluationInputs(false)
      setShowUnsavedDialog(false)
      pendingLeaveActionRef.current = null
    }
  }, [evaluatingTeacherId])

  const handlePendingChangesChange = useCallback((hasPendingChanges: boolean) => {
    if (hasPendingChanges) {
      setHasStartedEvaluationInputs(true)
    }
  }, [])

  if (evaluatingTeacherId) {
    if (selectedDetailQuery.isLoading) {
      return (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => requestLeaveEvaluation(() => setEvaluatingTeacherId(null))}
            className="text-sm font-medium text-primary"
          >
            Back
          </button>
          <div className="rounded-xl border border-border bg-background p-6 text-sm text-muted-foreground shadow-sm">
            Loading evaluation form…
          </div>
        </div>
      )
    }

    if (selectedDetailQuery.isError || !selectedDetailQuery.data) {
      return (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => requestLeaveEvaluation(() => setEvaluatingTeacherId(null))}
            className="text-sm font-medium text-primary"
          >
            Back
          </button>
          <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-6 text-sm text-destructive shadow-sm">
            Unable to load this evaluation right now.
          </div>
        </div>
      )
    }

    return (
      <>
        <DepartmentHeadEvaluateFacultyForm
          detail={selectedDetailQuery.data}
          onBack={() => requestLeaveEvaluation(() => setEvaluatingTeacherId(null))}
          onSubmitSuccess={() => {
            setHasStartedEvaluationInputs(false)
            setEvaluatingTeacherId(null)
          }}
          onSaveDraft={(payload) =>
            executionMutations.saveDraft({
              evaluationId: evaluatingTeacherId,
              payload,
            })
          }
          onSubmitEvaluation={async (payload) => {
            await executionMutations.submitEvaluation({
              evaluationId: evaluatingTeacherId,
              payload,
            })
          }}
          onPendingChangesChange={handlePendingChangesChange}
        />
        <EvaluationUnsavedChangesDialog
          open={showUnsavedDialog || evaluationNavigationGuard.isBlocked}
          onOpenChange={handleUnsavedDialogOpenChange}
          onStay={handleStayOnEvaluation}
          onLeave={handleLeaveEvaluation}
          isLeaving={executionMutations.isDiscardingDraft}
        />
      </>
    )
  }

  return (
    <div className="space-y-6">
      <EvaluationPageHeader
        title="Evaluation Faculty"
        subtitle="Review and complete department-level faculty evaluations for the active term."
        completedCount={completedCount}
        totalRequired={totalRequired}
      />

      <ActiveEvaluationPeriodBanner
        semester={activePeriod?.period.semester ?? 'Current semester'}
        academicYear={activePeriod?.period.school_year_label ?? 'Current academic year'}
        endDate={formatShortDate(activePeriod?.period.end_at)}
        scope="Use this queue to track which faculty members in your department still require evaluation."
        detailsContent={
          <div className="space-y-5 py-2">
            <div className="rounded-lg border border-sky-200/70 bg-sky-50/70 p-4 text-sm leading-6 text-sky-950 dark:border-sky-900/40 dark:bg-sky-900/20 dark:text-sky-100">
              <p className="font-medium">Evaluation window</p>
              <p>
                {formatShortDate(activePeriod?.period.start_at)} to{' '}
                {formatShortDate(activePeriod?.period.end_at)}
              </p>
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex items-start gap-3 rounded-md border p-3">
                <Users className="mt-0.5 h-4 w-4 text-primary" />
                <div>
                  <p className="font-medium">Faculty oversight is department-scoped</p>
                  <p className="text-muted-foreground">
                    Only teachers assigned to your department appear in this queue.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-md border p-3">
                <Lock className="mt-0.5 h-4 w-4 text-emerald-600" />
                <div>
                  <p className="font-medium">Submitted evaluations remain read-only</p>
                  <p className="text-muted-foreground">
                    Review completed submissions from the history view when you need an audit trail.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-md border p-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 text-amber-600" />
                <div>
                  <p className="font-medium">Confirm teacher details before proceeding</p>
                  <p className="text-muted-foreground">
                    The evaluation cannot be edited after final submission.
                  </p>
                </div>
              </div>
            </div>
          </div>
        }
      />

      <div className="space-y-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">
            Department Faculty Queue
          </h2>
          <p className="text-sm leading-6 text-muted-foreground">
            Open a teacher record to start or review the department-head evaluation workflow.
          </p>
        </div>

        <FiltersToolbar
          search={
            <div className="relative w-full">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search teacher, department, or faculty ID"
                className="h-11 bg-background pl-10"
                aria-label="Search faculty queue"
              />
            </div>
          }
          filtersClassName="justify-start lg:justify-end"
          filters={
            <div className="w-full sm:w-[220px]">
              <StatusFilterDropdown
                value={statusFilter}
                options={STATUS_OPTIONS.map((option) => ({ ...option }))}
                allValue="All"
                onValueChange={(value) => setStatusFilter(value)}
                triggerPlaceholder="Filter by status"
                triggerClassName="h-11 w-full rounded-lg bg-background px-3.5"
                matchTriggerWidth
              />
            </div>
          }
        />

        <TooltipProvider>
          <div className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/20 hover:bg-muted/20">
                  <TableHead>Faculty Member</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>Faculty ID / EDP</TableHead>
                  <TableHead className="w-[160px]">Status</TableHead>
                  <TableHead className="w-[120px] text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginatedEvaluations.map((item) => (
                  <TableRow key={item.key}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Avatar className="h-9 w-9 border border-border/60">
                          <AvatarImage src={item.facultyAvatar} />
                          <AvatarFallback className="bg-muted text-xs font-medium text-muted-foreground">
                            {getInitials(item.facultyName)}
                          </AvatarFallback>
                        </Avatar>
                        <span className="font-medium text-foreground">{item.facultyName}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {item.department ?? 'Not provided'}
                    </TableCell>
                    <TableCell className="font-medium text-muted-foreground">
                      {item.edpCode ?? 'Not provided'}
                    </TableCell>
                    <TableCell>
                      <EvaluationStatusPill status={item.status} />
                    </TableCell>
                    <TableCell className="text-right">
                      <EvaluationAction
                        status={item.status}
                        canEvaluate={true}
                        onEvaluate={() => setSelectedTeacherForDetails(item)}
                        onView={() => setViewingEvaluation(item)}
                      />
                    </TableCell>
                  </TableRow>
                ))}

                {paginatedEvaluations.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="h-28 text-center text-muted-foreground">
                      No faculty records matched the current queue filters.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
            <div className="border-t border-border px-4 py-3">
              <TablePagination
                pagination={pagination}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            </div>
          </div>
        </TooltipProvider>
      </div>

      <TeacherDetailsModal
        isOpen={Boolean(selectedTeacherForDetails)}
        onClose={() => setSelectedTeacherForDetails(null)}
        teacher={selectedTeacherForDetails}
        onProceed={() => {
          if (selectedTeacherForDetails?.evaluationId != null) {
            setEvaluatingTeacherId(selectedTeacherForDetails.evaluationId)
            setSelectedTeacherForDetails(null)
          }
        }}
      />

      <DHViewEvaluationModal
        isOpen={Boolean(viewingEvaluation)}
        onClose={() => setViewingEvaluation(null)}
        facultyName={viewingEvaluation?.facultyName}
        edpCode={viewingEvaluation?.edpCode}
        department={viewingEvaluation?.department}
      />
    </div>
  )
}
