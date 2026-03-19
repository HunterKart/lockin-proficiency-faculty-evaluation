import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, FileText, Lock } from 'lucide-react'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Progress } from '@/components/ui/progress'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  ActiveEvaluationPeriodBanner,
  EvaluationAction,
  EvaluationPageHeader,
  EvaluationResultsFooter,
  EvaluationStatusPill,
  EvaluationToolbar,
} from '@/features/evaluations/components/evaluation-list-shared'
import type {
  EvaluationStatusFilter,
  EvaluationViewType,
} from '@/features/evaluations/components/evaluation-list-shared'
import { EvaluationUnsavedChangesDialog } from '@/features/evaluations/components/EvaluationUnsavedChangesDialog'
import { useNavigationGuard } from '@/hooks/use-navigation-guard'

import DepartmentHeadEvaluateFacultyForm from './DepartmentHeadEvaluateFacultyForm'
import DHViewEvaluationModal from './DHViewEvaluationModal'
import TeacherDetailsModal from './TeacherDetailsModal'
import type { DH_Teacher } from './TeacherDetailsModal'

type DepartmentHeadEvaluation = DH_Teacher & {
  edp_code: string
  status: 'Pending' | 'Completed'
}

const MOCK_DATA = {
  evaluation_period: {
    semester: '1st Semester',
    academic_year: '2025-2026',
    start_date: 'September 1, 2026',
    end_date: 'October 30, 2026',
    is_active: true,
  },
  evaluation_list: [
    {
      id: 1,
      edp_code: 'UCLM-DEP-001A',
      faculty_name: 'Dr. Alexander Y. Bucol',
      faculty_avatar: '',
      status: 'Pending',
      department: 'College of Computer Studies',
      email: 'alex.bucol@uclm.edu.ph',
      employment_type: 'Full-time Professor',
    },
    {
      id: 2,
      edp_code: 'UCLM-DEP-001B',
      faculty_name: 'Ms. Analou S. Cag-Ong',
      faculty_avatar: '',
      status: 'Pending',
      department: 'College of Computer Studies',
      email: 'analou.cagong@uclm.edu.ph',
      employment_type: 'Part-time Instructor',
    },
    {
      id: 3,
      edp_code: 'UCLM-DEP-001C',
      faculty_name: 'Ms. Jeseica C. Reyes',
      faculty_avatar: '',
      status: 'Completed',
      department: 'College of Computer Studies',
      email: 'jeseica.reyes@uclm.edu.ph',
      employment_type: 'Full-time Instructor',
    },
    {
      id: 4,
      edp_code: 'UCLM-DEP-001D',
      faculty_name: 'Ms. Virginia Verdun',
      faculty_avatar: '',
      status: 'Completed',
      department: 'College of Computer Studies',
      email: 'virginia.verdun@uclm.edu.ph',
      employment_type: 'Associate Professor',
    },
  ] as DepartmentHeadEvaluation[],
}

export default function DepartmentHeadDashboard() {
  const [viewType, setViewType] = useState<EvaluationViewType>('table')
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<EvaluationStatusFilter>('All')
  const [selectedIds, setSelectedIds] = useState<number[]>([])

  const { evaluation_period, evaluation_list } = MOCK_DATA
  const [selectedTeacherForDetails, setSelectedTeacherForDetails] = useState<DH_Teacher | null>(
    null,
  )
  const [evaluatingTeacher, setEvaluatingTeacher] = useState<DH_Teacher | null>(null)
  const [viewingEvaluation, setViewingEvaluation] = useState<DH_Teacher | null>(null)
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false)
  const [hasStartedEvaluationInputs, setHasStartedEvaluationInputs] = useState(false)
  const pendingLeaveActionRef = useRef<(() => void) | null>(null)
  const shouldWarnBeforeLeaving = Boolean(evaluatingTeacher) && hasStartedEvaluationInputs
  const evaluationNavigationGuard = useNavigationGuard({
    isDirty: shouldWarnBeforeLeaving,
  })

  const totalRequired = evaluation_list.length
  const completedCount = evaluation_list.filter((item) => item.status === 'Completed').length

  const normalizedQuery = searchQuery.trim().toLowerCase()
  const filteredEvaluations = evaluation_list.filter((item) => {
    const matchesSearch =
      item.faculty_name.toLowerCase().includes(normalizedQuery) ||
      item.edp_code.toLowerCase().includes(normalizedQuery)
    const matchesStatus = statusFilter === 'All' || item.status === statusFilter
    return matchesSearch && matchesStatus
  })
  const pendingEvaluations = filteredEvaluations.filter((item) => item.status === 'Pending')
  const completedEvaluations = filteredEvaluations.filter((item) => item.status === 'Completed')

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(filteredEvaluations.map((item) => item.id))
      return
    }
    setSelectedIds([])
  }

  const handleSelectRow = (checked: boolean, id: number) => {
    if (checked) {
      setSelectedIds((prev) => [...prev, id])
      return
    }
    setSelectedIds((prev) => prev.filter((item) => item !== id))
  }

  const isAllSelected =
    filteredEvaluations.length > 0 && selectedIds.length === filteredEvaluations.length
  const isSomeSelected = selectedIds.length > 0 && selectedIds.length < filteredEvaluations.length

  const getInitials = (name: string) => {
    const parts = name.replace(/Dr\.\s*|Prof\.\s*|Mr\.\s*|Ms\.\s*/g, '').split(' ')
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
    }
    if (parts.length === 1) {
      return parts[0][0].toUpperCase()
    }
    return 'D'
  }

  const resultsFrom = filteredEvaluations.length > 0 ? 1 : 0
  const resultsTo = filteredEvaluations.length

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
          facultyName={evaluatingTeacher.faculty_name}
          edpCode={evaluatingTeacher.edp_code}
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
        subtitle="Evaluate faculty members assigned to your department for the current term."
        completedCount={completedCount}
        totalRequired={totalRequired}
      />

      <ActiveEvaluationPeriodBanner
        semester={evaluation_period.semester}
        academicYear={evaluation_period.academic_year}
        endDate={evaluation_period.end_date}
        scope="Only faculty under your department are shown here."
        detailsContent={
          <div className="space-y-6 py-4">
            <div className="rounded-lg bg-blue-50 p-4 dark:bg-blue-900/20">
              <div className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                Evaluation Period
              </div>
              <p className="mt-1 font-medium text-blue-950 dark:text-blue-100">
                {evaluation_period.start_date} - {evaluation_period.end_date}
              </p>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                <span>Your Progress</span>
                <span className="normal-case text-primary">
                  {completedCount} of {totalRequired} Completed
                </span>
              </div>
              <Progress
                value={Math.round((completedCount / Math.max(totalRequired, 1)) * 100)}
                className="h-2.5"
              />
            </div>

            <div className="space-y-2 text-sm">
              <div className="flex items-start gap-3 rounded-md border p-3">
                <Lock className="mt-0.5 h-4 w-4 text-green-600" />
                <div>
                  <p className="font-medium">Confidentiality Assured</p>
                  <p className="text-muted-foreground">
                    Your specific feedback is anonymized before faculty review.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-md border p-3">
                <FileText className="mt-0.5 h-4 w-4 text-primary" />
                <div>
                  <p className="font-medium">Constructive Feedback</p>
                  <p className="text-muted-foreground">
                    Evaluate based on teaching outcomes and professional conduct.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-md border p-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 text-orange-500" />
                <div>
                  <p className="font-medium">Department Scope</p>
                  <p className="text-muted-foreground">
                    This list only contains faculty members under your assigned department.
                  </p>
                </div>
              </div>
            </div>
          </div>
        }
      />

      <div className="space-y-4">
        <EvaluationToolbar
          viewType={viewType}
          searchQuery={searchQuery}
          statusFilter={statusFilter}
          onViewChange={setViewType}
          onSearchChange={setSearchQuery}
          onStatusFilterChange={setStatusFilter}
        />

        <TooltipProvider>
          {viewType === 'table' ? (
            <>
              <div className="rounded-md border bg-background shadow-sm">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/30 hover:bg-muted/30">
                      <TableHead className="w-[48px] px-0">
                        <div className="flex justify-center">
                          <Checkbox
                            checked={isAllSelected}
                            ref={(input) => {
                              if (input) {
                                input.indeterminate = isSomeSelected
                              }
                            }}
                            onChange={(event) => handleSelectAll(event.target.checked)}
                            aria-label="Select all rows"
                          />
                        </div>
                      </TableHead>
                      <TableHead className="text-[13px] font-semibold tracking-wide text-primary">
                        FACULTY MEMBER
                      </TableHead>
                      <TableHead className="w-[180px] text-center text-[13px] font-semibold tracking-wide text-primary">
                        STATUS
                      </TableHead>
                      <TableHead className="w-[120px] text-center text-[13px] font-semibold tracking-wide text-primary">
                        ACTION
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredEvaluations.map((item) => (
                      <TableRow key={item.id} className="h-16">
                        <TableCell className="px-0">
                          <div className="flex justify-center">
                            <Checkbox
                              checked={selectedIds.includes(item.id)}
                              onChange={(event) => handleSelectRow(event.target.checked, item.id)}
                              aria-label="Select row"
                            />
                          </div>
                        </TableCell>
                        <TableCell className="py-4">
                          <div className="flex items-center gap-3">
                            <Avatar className="h-8 w-8 rounded-full border border-border/50">
                              <AvatarImage src={item.faculty_avatar} />
                              <AvatarFallback className="bg-muted text-xs font-medium text-muted-foreground">
                                {getInitials(item.faculty_name)}
                              </AvatarFallback>
                            </Avatar>
                            <span className="font-semibold text-foreground">
                              {item.faculty_name}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="py-4 text-center">
                          <EvaluationStatusPill
                            status={item.status}
                            className="min-w-[104px] justify-center"
                          />
                        </TableCell>
                        <TableCell className="py-4 text-center">
                          <EvaluationAction
                            status={item.status}
                            canEvaluate={evaluation_period.is_active}
                            onEvaluate={() => setSelectedTeacherForDetails(item)}
                            onView={() => setViewingEvaluation(item)}
                          />
                        </TableCell>
                      </TableRow>
                    ))}

                    {filteredEvaluations.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={4} className="h-28 text-center">
                          <p className="text-sm text-muted-foreground">No evaluations found.</p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Try adjusting your search or filters.
                          </p>
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>

              <EvaluationResultsFooter
                from={resultsFrom}
                to={resultsTo}
                total={evaluation_list.length}
              />
            </>
          ) : (
            <div className="space-y-8">
              {(statusFilter === 'All' || statusFilter === 'Pending') &&
                pendingEvaluations.length > 0 && (
                  <div className="space-y-3">
                    <h4 className="text-[17px] font-semibold tracking-tight text-foreground">
                      Pending Evaluations
                    </h4>
                    <div className="grid grid-cols-1 gap-4">
                      {pendingEvaluations.map((item) => (
                        <Card
                          key={item.id}
                          className="group cursor-pointer overflow-hidden border-border/60 bg-background py-0 shadow-sm transition-colors hover:border-border"
                          onClick={() => setSelectedTeacherForDetails(item)}
                        >
                          <div className="flex h-full">
                            <div className="w-2 shrink-0 bg-orange-400" />
                            <div className="flex flex-1 items-center justify-between p-4 pl-3">
                              <div className="flex items-center gap-4">
                                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-orange-100 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400">
                                  <Avatar className="h-12 w-12">
                                    <AvatarImage src={item.faculty_avatar} />
                                    <AvatarFallback className="bg-orange-100 text-lg font-bold text-orange-700 dark:bg-orange-950 dark:text-orange-300">
                                      {getInitials(item.faculty_name)}
                                    </AvatarFallback>
                                  </Avatar>
                                </div>
                                <div>
                                  <p className="text-sm font-semibold text-orange-600 dark:text-orange-400">
                                    {item.edp_code}
                                  </p>
                                  <p className="text-lg font-bold leading-tight text-foreground transition-colors group-hover:text-primary">
                                    {item.faculty_name}
                                  </p>
                                  <p className="mt-0.5 text-sm text-muted-foreground">
                                    {item.department}
                                  </p>
                                </div>
                              </div>
                              <div
                                className="flex flex-col items-end gap-3 pr-2 sm:flex-row sm:items-center"
                                onClick={(event) => event.stopPropagation()}
                              >
                                <EvaluationStatusPill status="Pending" className="w-fit" />
                                <EvaluationAction
                                  status="Pending"
                                  canEvaluate={evaluation_period.is_active}
                                  onEvaluate={() => setSelectedTeacherForDetails(item)}
                                  onView={() => setViewingEvaluation(item)}
                                />
                              </div>
                            </div>
                          </div>
                        </Card>
                      ))}
                    </div>
                  </div>
                )}

              {(statusFilter === 'All' || statusFilter === 'Completed') &&
                completedEvaluations.length > 0 && (
                  <div className="space-y-3">
                    <h4 className="text-[17px] font-semibold tracking-tight text-foreground">
                      Completed Evaluations
                    </h4>
                    <div className="grid grid-cols-1 gap-4">
                      {completedEvaluations.map((item) => (
                        <Card
                          key={item.id}
                          className="overflow-hidden border-border/60 bg-background py-0 shadow-sm"
                        >
                          <div className="flex h-full">
                            <div className="w-2 shrink-0 bg-green-500" />
                            <div className="flex flex-1 items-center justify-between p-4 pl-3">
                              <div className="flex items-center gap-4">
                                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-400">
                                  <Avatar className="h-12 w-12 border-2 border-green-200 dark:border-green-800">
                                    <AvatarImage src={item.faculty_avatar} />
                                    <AvatarFallback className="bg-green-100 text-lg font-bold text-green-700 dark:bg-green-950 dark:text-green-300">
                                      {getInitials(item.faculty_name)}
                                    </AvatarFallback>
                                  </Avatar>
                                </div>
                                <div>
                                  <p className="text-sm font-semibold text-green-600 dark:text-green-400">
                                    {item.edp_code}
                                  </p>
                                  <p className="text-lg font-bold leading-tight text-foreground">
                                    {item.faculty_name}
                                  </p>
                                  <p className="mt-0.5 text-sm text-muted-foreground">
                                    {item.department}
                                  </p>
                                </div>
                              </div>
                              <div className="flex flex-col items-end gap-3 pr-2 sm:flex-row sm:items-center">
                                <EvaluationStatusPill status="Completed" className="w-fit" />
                                <EvaluationAction
                                  status="Completed"
                                  canEvaluate={evaluation_period.is_active}
                                  onEvaluate={() => setSelectedTeacherForDetails(item)}
                                  onView={() => setViewingEvaluation(item)}
                                />
                              </div>
                            </div>
                          </div>
                        </Card>
                      ))}
                    </div>
                  </div>
                )}

              {filteredEvaluations.length === 0 && (
                <div className="flex h-32 flex-col items-center justify-center rounded-md border border-dashed">
                  <p className="text-sm text-muted-foreground">No evaluations found.</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Try adjusting your search or filters.
                  </p>
                </div>
              )}
            </div>
          )}
        </TooltipProvider>
      </div>

      <TeacherDetailsModal
        isOpen={!!selectedTeacherForDetails}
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
        isOpen={!!viewingEvaluation}
        onClose={() => setViewingEvaluation(null)}
        facultyName={viewingEvaluation?.faculty_name}
        edpCode={viewingEvaluation?.edp_code}
        department={viewingEvaluation?.department}
      />
    </div>
  )
}
