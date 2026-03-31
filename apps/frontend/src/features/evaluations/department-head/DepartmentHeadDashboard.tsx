import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Lock, Search, Users } from 'lucide-react'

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
import {
  ActiveEvaluationPeriodBanner,
  EvaluationAction,
  EvaluationPageHeader,
  EvaluationStatusPill,
  type EvaluationStatusFilter,
} from '@/features/evaluations/components/evaluation-list-shared'
import { useNavigationGuard } from '@/hooks/use-navigation-guard'

import {
  DEPARTMENT_HEAD_EVALUATIONS,
  DEPARTMENT_HEAD_EVALUATION_PERIOD,
  type DepartmentHeadTeacher,
} from './data'
import DepartmentHeadEvaluateFacultyForm from './DepartmentHeadEvaluateFacultyForm'
import DHViewEvaluationModal from './DHViewEvaluationModal'
import TeacherDetailsModal from './TeacherDetailsModal'

const STATUS_OPTIONS = [
  { value: 'All', label: 'All statuses' },
  { value: 'Pending', label: 'Pending' },
  { value: 'Completed', label: 'Completed' },
] as const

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

export default function DepartmentHeadDashboard() {
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<EvaluationStatusFilter>('All')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const [selectedTeacherForDetails, setSelectedTeacherForDetails] =
    useState<DepartmentHeadTeacher | null>(null)
  const [evaluatingTeacher, setEvaluatingTeacher] = useState<DepartmentHeadTeacher | null>(null)
  const [viewingEvaluation, setViewingEvaluation] = useState<DepartmentHeadTeacher | null>(null)
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false)
  const [hasStartedEvaluationInputs, setHasStartedEvaluationInputs] = useState(false)
  const pendingLeaveActionRef = useRef<(() => void) | null>(null)
  const shouldWarnBeforeLeaving = Boolean(evaluatingTeacher) && hasStartedEvaluationInputs
  const evaluationNavigationGuard = useNavigationGuard({
    isDirty: shouldWarnBeforeLeaving,
  })

  const totalRequired = DEPARTMENT_HEAD_EVALUATIONS.length
  const completedCount = DEPARTMENT_HEAD_EVALUATIONS.filter(
    (item) => item.status === 'Completed',
  ).length

  const filteredEvaluations = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase()

    return DEPARTMENT_HEAD_EVALUATIONS.filter((item) => {
      const matchesSearch =
        item.facultyName.toLowerCase().includes(normalizedQuery) ||
        item.department.toLowerCase().includes(normalizedQuery) ||
        item.edpCode.toLowerCase().includes(normalizedQuery)
      const matchesStatus = statusFilter === 'All' || item.status === statusFilter
      return matchesSearch && matchesStatus
    })
  }, [searchQuery, statusFilter])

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

  const handleStayOnEvaluation = useCallback(() => {
    pendingLeaveActionRef.current = null
    if (evaluationNavigationGuard.isBlocked) {
      evaluationNavigationGuard.reset?.()
    }
    setShowUnsavedDialog(false)
  }, [evaluationNavigationGuard])

  const handleLeaveEvaluation = useCallback(() => {
    const pendingLeaveAction = pendingLeaveActionRef.current
    pendingLeaveActionRef.current = null

    if (evaluationNavigationGuard.isBlocked) {
      evaluationNavigationGuard.proceed?.()
      setShowUnsavedDialog(false)
      return
    }

    setShowUnsavedDialog(false)
    pendingLeaveAction?.()
  }, [evaluationNavigationGuard])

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
    if (!evaluatingTeacher) {
      setHasStartedEvaluationInputs(false)
      setShowUnsavedDialog(false)
      pendingLeaveActionRef.current = null
    }
  }, [evaluatingTeacher])

  const handlePendingChangesChange = useCallback((hasPendingChanges: boolean) => {
    if (hasPendingChanges) {
      setHasStartedEvaluationInputs(true)
    }
  }, [])

  if (evaluatingTeacher) {
    return (
      <>
        <DepartmentHeadEvaluateFacultyForm
          facultyName={evaluatingTeacher.facultyName}
          edpCode={evaluatingTeacher.edpCode}
          department={evaluatingTeacher.department}
          onBack={() => requestLeaveEvaluation(() => setEvaluatingTeacher(null))}
          onSubmit={() => {
            setHasStartedEvaluationInputs(false)
            setEvaluatingTeacher(null)
          }}
          onPendingChangesChange={handlePendingChangesChange}
        />
        <EvaluationUnsavedChangesDialog
          open={showUnsavedDialog || evaluationNavigationGuard.isBlocked}
          onOpenChange={handleUnsavedDialogOpenChange}
          onStay={handleStayOnEvaluation}
          onLeave={handleLeaveEvaluation}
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
        semester={DEPARTMENT_HEAD_EVALUATION_PERIOD.semester}
        academicYear={DEPARTMENT_HEAD_EVALUATION_PERIOD.academicYear}
        endDate={DEPARTMENT_HEAD_EVALUATION_PERIOD.endDate}
        scope="Use this queue to track which faculty members in your department still require evaluation."
        detailsContent={
          <div className="space-y-5 py-2">
            <div className="rounded-lg border border-sky-200/70 bg-sky-50/70 p-4 text-sm leading-6 text-sky-950 dark:border-sky-900/40 dark:bg-sky-900/20 dark:text-sky-100">
              <p className="font-medium">Evaluation window</p>
              <p>
                {DEPARTMENT_HEAD_EVALUATION_PERIOD.startDate} to{' '}
                {DEPARTMENT_HEAD_EVALUATION_PERIOD.endDate}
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
                  <TableRow key={item.id}>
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
                    <TableCell className="text-muted-foreground">{item.department}</TableCell>
                    <TableCell className="font-medium text-muted-foreground">
                      {item.edpCode}
                    </TableCell>
                    <TableCell>
                      <EvaluationStatusPill status={item.status} />
                    </TableCell>
                    <TableCell className="text-right">
                      <EvaluationAction
                        status={item.status}
                        canEvaluate={DEPARTMENT_HEAD_EVALUATION_PERIOD.isActive}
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
          if (selectedTeacherForDetails) {
            setEvaluatingTeacher(selectedTeacherForDetails)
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
