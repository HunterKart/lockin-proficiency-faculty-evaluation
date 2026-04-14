import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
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
import { PageTableFillerRows, PageTableMessageRow } from '@/components/common/page-table'
import { TablePagination, type TablePaginationState } from '@/components/common/TablePagination'
import { shouldRenderTablePagination } from '@/components/common/table-pagination'
import { EvaluationUnsavedChangesDialog } from '@/features/evaluations/components/EvaluationUnsavedChangesDialog'
import { clearDraftShadow } from '@/features/evaluations/components/draft-shadow'
import {
  EvaluationAction,
  EvaluationPageHeader,
  EvaluationStatusPill,
} from '@/features/evaluations/components/evaluation-list-shared'
import {
  EvaluatorActiveWindowBanner,
  EvaluatorQueueEmptyState,
} from '@/features/evaluations/components/evaluation-window-state'
import { formatEvaluationExecutionError } from '@/features/evaluations/components/execution-error'
import { useNavigationGuard } from '@/hooks/use-navigation-guard'
import {
  useEvaluationExecutionMutations,
  useEvaluationHistoryList,
  useEvaluationOverview,
  useEvaluationPendingDetail,
  useEvaluationPendingList,
} from '@/hooks/useEvaluationExecution'

import DepartmentHeadEvaluateFacultyForm from './DepartmentHeadEvaluateFacultyForm'
import DHViewEvaluationModal from './DHViewEvaluationModal'
import TeacherDetailsModal, { type DepartmentHeadTeacherPreview } from './TeacherDetailsModal'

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
  const overviewQuery = useEvaluationOverview({ role: 'department_head' })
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
      return (
        item.facultyName.toLowerCase().includes(normalizedQuery) ||
        (item.department ?? '').toLowerCase().includes(normalizedQuery) ||
        (item.edpCode ?? '').toLowerCase().includes(normalizedQuery)
      )
    })
  }, [pendingRows, searchQuery])

  const totalPages =
    filteredEvaluations.length > 0 ? Math.ceil(filteredEvaluations.length / pageSize) : 0

  useEffect(() => {
    setPage(1)
  }, [pageSize, searchQuery])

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

  const overview = overviewQuery.data
  const activePeriods = overview?.active_periods ?? []
  const hasActivePeriods = activePeriods.length > 0
  const queueMode = !overview
    ? 'queue'
    : hasActivePeriods
      ? pendingRows.length > 0
        ? 'queue'
        : 'active-no-tasks'
      : overview.recently_ended_period
        ? 'recently-ended'
        : 'no-active'
  const queueSubtitle =
    queueMode === 'active-no-tasks'
      ? 'You have already finished all teacher evaluations assigned to you for this period.'
      : queueMode === 'recently-ended'
        ? 'The last faculty evaluation period has ended. Submitted forms are now being processed.'
        : queueMode === 'no-active'
          ? 'There are no faculty evaluations for you right now. Please check again later and watch your school email for updates.'
          : 'Review and submit faculty evaluations before the deadline.'
  const showProgress = queueMode === 'queue' || queueMode === 'active-no-tasks'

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
            return executionMutations.submitEvaluation({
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
        subtitle={queueSubtitle}
        completedCount={completedCount}
        totalRequired={totalRequired}
        showProgress={showProgress}
      />

      {activePeriods.length > 0 ? (
        <EvaluatorActiveWindowBanner
          role="department_head"
          activePeriods={activePeriods}
          storageKey="department-head-queue"
        />
      ) : null}

      {queueMode === 'queue' ? (
        <div className="space-y-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              Department Faculty Queue
            </h2>
            <p className="text-sm leading-6 text-muted-foreground">
              Open a teacher record to start the department-head evaluation workflow.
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
            filters={null}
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
                    <PageTableMessageRow
                      colSpan={5}
                      pageSize={pageSize}
                      className="text-center text-muted-foreground"
                    >
                      No faculty records matched the current queue search.
                    </PageTableMessageRow>
                  ) : (
                    PageTableFillerRows({
                      colSpan: 5,
                      rowCount: paginatedEvaluations.length,
                      pageSize,
                    })
                  )}
                </TableBody>
              </Table>
              {shouldRenderTablePagination(pagination) ? (
                <div className="border-t border-border px-4 py-3">
                  <TablePagination
                    pagination={pagination}
                    onPageChange={setPage}
                    onPageSizeChange={setPageSize}
                  />
                </div>
              ) : null}
            </div>
          </TooltipProvider>
        </div>
      ) : overview ? (
        <EvaluatorQueueEmptyState
          role="department_head"
          mode={queueMode}
          recentlyEndedPeriod={overview.recently_ended_period}
          upcomingPeriods={overview.upcoming_periods}
        />
      ) : null}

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
