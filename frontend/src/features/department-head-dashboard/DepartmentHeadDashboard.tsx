import { useState } from 'react'
import {
  CalendarDays,
  Search,
  LayoutGrid,
  List,
  Eye,
  Lock,
  FileText,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'

import { Card, CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogClose,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Checkbox } from '@/components/ui/checkbox'
import DepartmentHeadEvaluateFacultyForm from './DepartmentHeadEvaluateFacultyForm'
import DHViewEvaluationModal from './DHViewEvaluationModal'
import TeacherDetailsModal from './TeacherDetailsModal'
import type { DH_Teacher } from './TeacherDetailsModal'

const MOCK_DATA = {
  department_head: {
    first_name: 'Carmen',
    semester: '1st Semester',
    academic_year: '2023-2024',
    department: 'College of Computer Studies',
  },
  evaluation_period: {
    semester: '1st Semester',
    academic_year: '2023-2024',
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
  ] as DH_Teacher[],
}

type StatusFilter = 'All' | 'Pending' | 'Completed'

export default function DepartmentHeadDashboard() {
  const [viewType, setViewType] = useState<'table' | 'card'>('table')
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All')
  const [selectedIds, setSelectedIds] = useState<number[]>([])

  const { evaluation_period, evaluation_list } = MOCK_DATA
  const [selectedTeacherForDetails, setSelectedTeacherForDetails] = useState<DH_Teacher | null>(
    null,
  )
  const [evaluatingTeacher, setEvaluatingTeacher] = useState<DH_Teacher | null>(null)
  const [viewingEvaluation, setViewingEvaluation] = useState<DH_Teacher | null>(null)

  const totalRequired = evaluation_list.length
  const completedCount = evaluation_list.filter((item) => item.status === 'Completed').length
  const progressPercentage = Math.round((completedCount / totalRequired) * 100) || 0

  const filteredEvaluations = evaluation_list.filter((item) => {
    const matchesSearch = item.faculty_name.toLowerCase().includes(searchQuery.toLowerCase())
    const matchesStatus = statusFilter === 'All' || item.status === statusFilter
    return matchesSearch && matchesStatus
  })

  const pendingEvaluations = filteredEvaluations.filter((e) => e.status === 'Pending')
  const completedEvaluations = filteredEvaluations.filter((e) => e.status === 'Completed')

  // Checkbox logic
  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(filteredEvaluations.map((item) => item.id))
    } else {
      setSelectedIds([])
    }
  }

  const handleSelectRow = (checked: boolean, id: number) => {
    if (checked) {
      setSelectedIds((prev) => [...prev, id])
    } else {
      setSelectedIds((prev) => prev.filter((item) => item !== id))
    }
  }

  const isAllSelected =
    filteredEvaluations.length > 0 && selectedIds.length === filteredEvaluations.length
  const isSomeSelected = selectedIds.length > 0 && selectedIds.length < filteredEvaluations.length

  const getInitials = (name: string) => {
    const parts = name.replace(/Dr\.\s*|Prof\.\s*|Mr\.\s*|Ms\.\s*/g, '').split(' ')
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
    if (parts.length === 1) return parts[0][0].toUpperCase()
    return 'D'
  }

  if (evaluatingTeacher) {
    return (
      <DepartmentHeadEvaluateFacultyForm
        facultyName={evaluatingTeacher.faculty_name}
        edpCode={evaluatingTeacher.edp_code}
        department={evaluatingTeacher.department}
        onBack={() => setEvaluatingTeacher(null)}
        onSubmit={() => setEvaluatingTeacher(null)}
      />
    )
  }

  return (
    <div className="space-y-6">
      {/* 1. Header Section */}
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">
            EVALUATE FACULTY
          </div>
          <h2 className="text-3xl font-bold tracking-tight">Faculty Evaluation</h2>
          <p className="mt-1 text-muted-foreground">
            Evaluate faculty members assigned to your department for the current term.
          </p>
        </div>

        {/* Progress Card thinner padding/height */}
        <div className="w-full shrink-0 md:w-64 rounded-xl border border-border bg-background shadow-sm px-4 py-2.5">
          <div className="mb-2 flex items-center justify-between text-[12px] font-semibold uppercase tracking-wider">
            <span className="text-muted-foreground">Evaluations Completed</span>
            <span className="text-[13px] font-bold text-primary">
              {completedCount}/{totalRequired}
            </span>
          </div>
          <Progress value={progressPercentage} className="h-2 bg-muted mb-0.5" />
        </div>
      </div>

      {/* 2. Active Evaluation Period Banner with DH note */}
      <Card className="border-blue-200/60 bg-blue-50/50 py-0 shadow-none dark:border-blue-900/40 dark:bg-blue-900/20">
        <CardContent className="flex flex-col items-start gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-600 dark:bg-blue-900 dark:text-blue-300">
              <CalendarDays className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-semibold text-blue-950 dark:text-blue-100 text-[15px]">
                Active Evaluation Period
              </h3>
              <p className="text-[13px] text-blue-800/80 dark:text-blue-300">
                Faculty evaluation for {evaluation_period.semester}{' '}
                {evaluation_period.academic_year} is now open. All evaluations must be submitted by{' '}
                {evaluation_period.end_date}. Only faculty under your department are shown here.
              </p>
            </div>
          </div>

          <Dialog>
            <DialogTrigger asChild>
              <Button
                variant="outline"
                className="shrink-0 bg-white dark:bg-transparent font-medium shadow-sm"
              >
                View Details
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[425px]">
              <DialogHeader>
                <DialogTitle>Evaluation Period Information</DialogTitle>
              </DialogHeader>
              <div className="py-4 space-y-6">
                <div className="rounded-lg bg-blue-50 p-4 dark:bg-blue-900/20">
                  <div className="flex items-center gap-3">
                    <div className="rounded-full bg-blue-100 p-2 text-blue-600 dark:bg-blue-900 dark:text-blue-300">
                      <CalendarDays className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                        Evaluation Period
                      </p>
                      <p className="font-medium text-blue-950 dark:text-blue-100">
                        September 1 - October 30, 2026
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                    <span>Your Progress</span>
                    <span className="text-primary normal-case">
                      {completedCount} of {totalRequired} Completed
                    </span>
                  </div>
                  <Progress value={progressPercentage} className="h-2.5" />
                </div>

                <div className="space-y-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Department Head Guidelines
                  </h4>
                  <div className="space-y-2 text-sm">
                    <div className="flex items-start gap-3 rounded-md border p-3">
                      <Lock className="mt-0.5 h-4 w-4 text-green-600" />
                      <div>
                        <p className="font-medium">Confidentiality Assured</p>
                        <p className="text-muted-foreground">
                          Your specific feedback is anonymized before being shared with faculty.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-start gap-3 rounded-md border p-3">
                      <FileText className="mt-0.5 h-4 w-4 text-primary" />
                      <div>
                        <p className="font-medium">Constructive Feedback</p>
                        <p className="text-muted-foreground">
                          Evaluate based on overall professional performance and departmental goals.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-start gap-3 rounded-md border p-3 border-orange-200 bg-orange-50/50">
                      <AlertTriangle className="mt-0.5 h-4 w-4 text-orange-500" />
                      <div>
                        <p className="font-medium text-orange-800">Department Scope</p>
                        <p className="text-orange-700/80">
                          Teachers listed are those tagged under your department as their
                          parent/core department.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button">Close</Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </CardContent>
      </Card>

      {/* 3. My Evaluations Section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xl font-bold tracking-tight">My Evaluations</h3>
          <div className="flex items-center gap-1 rounded-md border bg-muted/40 p-1">
            <Button
              variant={viewType === 'table' ? 'secondary' : 'ghost'}
              size="icon"
              className="h-8 w-8"
              onClick={() => setViewType('table')}
              title="Table View"
            >
              <List className="h-4 w-4" />
            </Button>
            <Button
              variant={viewType === 'card' ? 'secondary' : 'ghost'}
              size="icon"
              className="h-8 w-8"
              onClick={() => setViewType('card')}
              title="Card View"
            >
              <LayoutGrid className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Controls Row - outlined box for filter */}
        <div className="flex flex-col gap-4 rounded-lg border p-2 bg-background/40 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-[400px]">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Search by teacher name..."
              className="pl-9 bg-background h-10 w-full"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className="w-[180px] shrink-0">
            <Select
              value={statusFilter}
              onValueChange={(val) => setStatusFilter(val as StatusFilter)}
            >
              <SelectTrigger className="h-10 bg-background border-border transition-colors outline-none focus:ring-1">
                <SelectValue placeholder="Filter by Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All">Filter by Status: All</SelectItem>
                <SelectItem value="Pending">Pending</SelectItem>
                <SelectItem value="Completed">Completed</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* 4. DEFAULT VIEW: TABLE VERSION (DH COMPACT) */}
        {viewType === 'table' && (
          <TooltipProvider>
            <div className="rounded-md border shadow-sm bg-background">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/30 hover:bg-muted/30">
                    <TableHead className="w-[48px] text-center px-0">
                      <Checkbox
                        checked={isAllSelected}
                        ref={(input) => {
                          if (input) input.indeterminate = isSomeSelected
                        }}
                        onChange={(e) => handleSelectAll(e.target.checked as boolean)}
                        aria-label="Select all"
                        className="ml-4"
                      />
                    </TableHead>
                    <TableHead className="font-bold text-primary tracking-wide text-[13px]">
                      FACULTY MEMBER
                    </TableHead>
                    <TableHead className="font-bold text-primary text-center tracking-wide text-[13px] w-[180px]">
                      STATUS
                    </TableHead>
                    <TableHead className="text-center font-bold text-primary tracking-wide text-[13px] w-[110px]">
                      ACTION
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredEvaluations.map((item) => (
                    <TableRow
                      key={item.id}
                      className="cursor-pointer hover:bg-muted/50 transition-colors"
                      onClick={() => setSelectedTeacherForDetails(item)}
                    >
                      <TableCell className="text-center px-0" onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          checked={selectedIds.includes(item.id)}
                          onChange={(e) => handleSelectRow(e.target.checked as boolean, item.id)}
                          aria-label={`Select row ${item.id}`}
                          className="ml-4"
                        />
                      </TableCell>
                      <TableCell className="font-semibold text-foreground py-4">
                        <div className="flex items-center gap-3">
                          <Avatar className="h-8 w-8 rounded-full border border-border/50">
                            <AvatarImage src={item.faculty_avatar} />
                            <AvatarFallback className="text-xs bg-muted text-muted-foreground font-medium">
                              {getInitials(item.faculty_name)}
                            </AvatarFallback>
                          </Avatar>
                          {item.faculty_name}
                        </div>
                      </TableCell>
                      <TableCell className="text-center py-4">
                        {item.status === 'Pending' ? (
                          <Badge
                            variant="outline"
                            className="border-orange-200 bg-orange-50 text-orange-600 dark:border-orange-900/50 dark:bg-orange-900/20 rounded-md gap-1 font-normal w-[100px] justify-center text-xs"
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-orange-500 shrink-0" />
                            Pending
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="border-green-200 bg-green-50 text-green-600 dark:border-green-900/50 dark:bg-green-900/20 rounded-md gap-1 font-normal w-[100px] justify-center text-xs"
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-green-500 shrink-0" />
                            Completed
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-center py-4" onClick={(e) => e.stopPropagation()}>
                        {item.status === 'Pending' ? (
                          evaluation_period.is_active ? (
                            <Button
                              size="sm"
                              onClick={() => setSelectedTeacherForDetails(item)}
                              className="w-[84px] font-medium h-8 text-[13px]"
                            >
                              Evaluate
                            </Button>
                          ) : (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span>
                                  <Button size="sm" disabled className="w-[84px] h-8">
                                    Evaluate
                                  </Button>
                                </span>
                              </TooltipTrigger>
                              <TooltipContent>
                                <p>Evaluation period is closed.</p>
                              </TooltipContent>
                            </Tooltip>
                          )
                        ) : (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-muted/80 rounded-full"
                                onClick={() => setViewingEvaluation(item)}
                              >
                                <Eye className="h-4 w-4" />
                                <span className="sr-only">View</span>
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              <p>View</p>
                            </TooltipContent>
                          </Tooltip>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {filteredEvaluations.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4} className="h-24 text-center text-muted-foreground">
                        No faculty members found matching your search criteria.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>

            {/* Pagination */}
            <div className="flex items-center justify-between border-t border-border/50 px-2 py-4">
              <div className="text-sm text-muted-foreground">
                Showing <span className="font-medium text-foreground">1</span> to{' '}
                <span className="font-medium text-foreground">{filteredEvaluations.length}</span> of{' '}
                <span className="font-medium text-foreground">{evaluation_list.length}</span>{' '}
                results
              </div>
              <div className="flex items-center gap-1">
                <Button variant="outline" size="icon" className="h-8 w-8 hidden sm:flex" disabled>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="default"
                  size="sm"
                  className="h-8 w-8 p-0 bg-primary text-primary-foreground"
                >
                  1
                </Button>
                <Button variant="outline" size="sm" className="h-8 w-8 p-0 text-muted-foreground">
                  2
                </Button>
                <Button variant="outline" size="icon" className="h-8 w-8 hidden sm:flex">
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </TooltipProvider>
        )}

        {/* 5. OPTIONAL VIEW: CARD VERSION (DH PARITY) */}
        {viewType === 'card' && (
          <TooltipProvider>
            <div className="space-y-8">
              {(statusFilter === 'All' || statusFilter === 'Pending') &&
                pendingEvaluations.length > 0 && (
                  <div className="space-y-3">
                    <h4 className="text-[17px] font-semibold tracking-tight text-foreground">
                      Pending Evaluations
                    </h4>
                    <div className="grid gap-4 grid-cols-1">
                      {pendingEvaluations.map((item) => (
                        <Card
                          key={item.id}
                          className="overflow-hidden py-0 border-border/60 hover:border-border transition-colors cursor-pointer group shadow-sm bg-background"
                          onClick={() => setSelectedTeacherForDetails(item)}
                        >
                          <div className="flex h-full">
                            <div className="w-2 bg-orange-400 shrink-0" />
                            <div className="flex flex-1 items-center justify-between p-4 pl-3">
                              <div className="flex items-center gap-4">
                                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-orange-100 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400">
                                  <Avatar className="h-12 w-12 border border-border/50">
                                    <AvatarImage src={item.faculty_avatar} />
                                    <AvatarFallback className="bg-orange-50 text-orange-700 font-bold text-lg dark:bg-orange-950/30">
                                      {getInitials(item.faculty_name)}
                                    </AvatarFallback>
                                  </Avatar>
                                </div>
                                <div>
                                  <p className="font-bold text-[15px] leading-tight text-foreground group-hover:text-primary transition-colors">
                                    {item.faculty_name}
                                  </p>
                                  <p className="text-[13px] text-muted-foreground mt-0.5">
                                    {item.department}
                                  </p>
                                </div>
                              </div>
                              <div className="flex flex-col items-end gap-3 sm:flex-row sm:items-center pr-2">
                                <Badge
                                  variant="outline"
                                  className="border-orange-200 bg-orange-50 text-orange-600 rounded-md gap-1 font-normal dark:border-orange-900/50 dark:bg-orange-900/20 w-fit"
                                >
                                  <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
                                  Pending
                                </Badge>
                                <Button
                                  size="sm"
                                  className="font-medium h-8 w-full sm:w-auto"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setSelectedTeacherForDetails(item)
                                  }}
                                >
                                  Evaluate
                                </Button>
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
                    <div className="grid gap-4 grid-cols-1">
                      {completedEvaluations.map((item) => (
                        <Card
                          key={item.id}
                          className="overflow-hidden py-0 border-border/60 shadow-sm bg-background"
                        >
                          <div className="flex h-full">
                            <div className="w-2 bg-green-500 shrink-0" />
                            <div className="flex flex-1 items-center justify-between p-4 pl-3">
                              <div className="flex items-center gap-4">
                                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-400">
                                  <Avatar className="h-12 w-12 border border-border/50 opacity-90">
                                    <AvatarImage src={item.faculty_avatar} />
                                    <AvatarFallback className="bg-green-50 text-green-700 font-bold text-lg dark:bg-green-950/30">
                                      {getInitials(item.faculty_name)}
                                    </AvatarFallback>
                                  </Avatar>
                                </div>
                                <div className="opacity-90">
                                  <p className="font-bold text-[15px] leading-tight text-foreground">
                                    {item.faculty_name}
                                  </p>
                                  <p className="text-[13px] text-muted-foreground mt-0.5">
                                    {item.department}
                                  </p>
                                </div>
                              </div>
                              <div className="flex flex-col items-end gap-3 sm:flex-row sm:items-center pr-2">
                                <Badge
                                  variant="outline"
                                  className="border-green-200 bg-green-50 text-green-600 rounded-md gap-1 font-normal dark:border-green-900/50 dark:bg-green-900/20 w-fit"
                                >
                                  <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
                                  Completed
                                </Badge>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  className="h-8 flex items-center gap-1.5 text-[13px] font-medium w-full sm:w-auto"
                                  onClick={() => setViewingEvaluation(item)}
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  <span>View</span>
                                </Button>
                              </div>
                            </div>
                          </div>
                        </Card>
                      ))}
                    </div>
                  </div>
                )}

              {filteredEvaluations.length === 0 && (
                <div className="flex h-32 items-center justify-center rounded-md border border-dashed text-[14px]">
                  <p className="text-muted-foreground">
                    No faculty members found matching your search criteria.
                  </p>
                </div>
              )}
            </div>
          </TooltipProvider>
        )}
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
