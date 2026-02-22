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
  MoreHorizontal,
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
import EvaluateFacultyForm from './EvaluateFacultyForm'
import ViewEvaluationModal from './ViewEvaluationModal'

const MOCK_DATA = {
  student: {
    first_name: 'Judy Lou',
    semester: '1st Semester',
    academic_year: '2025-2026',
  },
  evaluation_period: {
    semester: '1st Semester',
    academic_year: '2023-2024',
    start_date: 'September 1, 2026',
    end_date: 'October 30, 2026',
    is_active: true,
  },
  student_progress: {
    total_required: 5,
    completed_count: 3,
    progress_percentage: 60,
  },
  evaluation_list: [
    {
      id: 1,
      edp_code: '44760',
      course_code: 'IT-CPSTONE40',
      faculty_name: 'Dr. Alexander Y. Bucol',
      faculty_avatar: '',
      status: 'Pending',
    },
    {
      id: 2,
      edp_code: '44744',
      course_code: 'IT-FREE EL 4',
      faculty_name: 'Ms. Analou S. Cag-Ong',
      faculty_avatar: '',
      status: 'Pending',
    },
    {
      id: 3,
      edp_code: '44736',
      course_code: 'IT-ELECT3',
      faculty_name: 'Ms. Jeseica C. Reyes',
      faculty_avatar: '',
      status: 'Completed',
    },
    {
      id: 4,
      edp_code: '44752',
      course_code: 'LIT 11',
      faculty_name: 'Ms. Virginia Verdun',
      faculty_avatar: '',
      status: 'Completed',
    },
  ],
}

type StatusFilter = 'All' | 'Pending' | 'Completed'

export default function StudentDashboard() {
  const [viewType, setViewType] = useState<'table' | 'card'>('table')
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All')
  const [selectedIds, setSelectedIds] = useState<number[]>([])

  const { student, evaluation_period, evaluation_list } = MOCK_DATA
  const [selectedEvaluation, setSelectedEvaluation] = useState<(typeof evaluation_list)[0] | null>(
    null,
  )
  const [viewingEvaluation, setViewingEvaluation] = useState<(typeof evaluation_list)[0] | null>(
    null,
  )

  const totalRequired = evaluation_list.length
  const completedCount = evaluation_list.filter((item) => item.status === 'Completed').length
  const progressPercentage = Math.round((completedCount / totalRequired) * 100) || 0

  const filteredEvaluations = evaluation_list.filter((item) => {
    const matchesSearch =
      item.faculty_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.course_code.toLowerCase().includes(searchQuery.toLowerCase())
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

  // Helper to get initials for avatar fallback
  const getInitials = (name: string) => {
    const parts = name.replace(/Dr\.\s*|Prof\.\s*|Mr\.\s*|Ms\.\s*/g, '').split(' ')
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
    if (parts.length === 1) return parts[0][0].toUpperCase()
    return 'F'
  }

  if (selectedEvaluation) {
    return (
      <EvaluateFacultyForm
        facultyName={selectedEvaluation.faculty_name}
        edpCode={selectedEvaluation.edp_code}
        courseCode={selectedEvaluation.course_code}
        onBack={() => setSelectedEvaluation(null)}
        onSubmit={() => setSelectedEvaluation(null)}
      />
    )
  }

  return (
    <div className="space-y-6">
      {/* 1. Header Section */}
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">
            Welcome back, {student.first_name} !
          </h2>
          <p className="mt-1 text-muted-foreground">
            Here is your evaluation progress for {student.semester} {student.academic_year}.
          </p>
        </div>

        {/* Progress Card thinner padding/height */}
        <div className="w-full shrink-0 md:w-64 rounded-xl border border-border bg-background shadow-sm px-4 py-2.5 md:mt-1 mt-0">
          <div className="mb-2 flex items-center justify-between text-[12px] font-semibold uppercase tracking-wider">
            <span className="text-muted-foreground">Evaluations Completed</span>
            <span className="text-[13px] font-bold text-primary">
              {completedCount}/{totalRequired}
            </span>
          </div>
          <Progress value={progressPercentage} className="h-2 bg-muted mb-0.5" />
        </div>
      </div>

      {/* 2. Active Evaluation Period Card */}
      <Card className="border-blue-200/60 bg-blue-50/50 py-0 shadow-none dark:border-blue-900/30 dark:bg-blue-900/10">
        <CardContent className="flex flex-col items-start gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-600 dark:bg-blue-900 dark:text-blue-300">
              <CalendarDays className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-semibold text-blue-950 dark:text-blue-100">
                Active Evaluation Period
              </h3>
              <p className="text-sm text-blue-700 dark:text-blue-300">
                Faculty evaluation for {evaluation_period.semester}{' '}
                {evaluation_period.academic_year} is now open. All evaluations must be submitted by{' '}
                {evaluation_period.end_date}.
              </p>
            </div>
          </div>

          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline" className="shrink-0 bg-white dark:bg-transparent">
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
                  <p className="text-sm text-muted-foreground">
                    You have completed{' '}
                    <span className="font-medium text-foreground">{progressPercentage}%</span> of
                    your required faculty evaluations. Please complete the remaining{' '}
                    {totalRequired - completedCount} evaluations before the deadline.
                  </p>
                </div>

                <div className="space-y-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Student Guidelines
                  </h4>
                  <div className="space-y-2 text-sm">
                    <div className="flex items-start gap-3 rounded-md border p-3">
                      <Lock className="mt-0.5 h-4 w-4 text-green-600" />
                      <div>
                        <p className="font-medium">Anonymity Guaranteed</p>
                        <p className="text-muted-foreground">
                          Your identity will not be shared with faculty members at any point.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-start gap-3 rounded-md border p-3">
                      <FileText className="mt-0.5 h-4 w-4 text-primary" />
                      <div>
                        <p className="font-medium">Be Objective</p>
                        <p className="text-muted-foreground">
                          Please evaluate based on your honest experience and observation.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-start gap-3 rounded-md border p-3">
                      <AlertTriangle className="mt-0.5 h-4 w-4 text-orange-500" />
                      <div>
                        <p className="font-medium">Final Submission</p>
                        <p className="text-muted-foreground">
                          Evaluations cannot be edited or retracted once they are submitted.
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

        <div className="flex flex-col gap-4 rounded-lg border bg-muted/30 p-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-[400px]">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Search by name or code"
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
              <SelectTrigger className="h-10 bg-transparent hover:bg-muted/50 transition-colors">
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

        {/* 4. DEFAULT VIEW: TABLE VERSION (PRIMARY LAYOUT) */}
        {viewType === 'table' && (
          <TooltipProvider>
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    <TableHead className="w-[40px] text-center">
                      <Checkbox
                        checked={isAllSelected}
                        ref={(input) => {
                          if (input) input.indeterminate = isSomeSelected
                        }}
                        onChange={(e) => handleSelectAll(e.target.checked)}
                        aria-label="Select all"
                      />
                    </TableHead>
                    <TableHead className="font-semibold text-primary">EDP CODE</TableHead>
                    <TableHead className="font-semibold text-primary">COURSE CODE</TableHead>
                    <TableHead className="font-semibold text-primary">FACULTY MEMBER</TableHead>
                    <TableHead className="font-semibold text-primary text-center">STATUS</TableHead>
                    <TableHead className="text-center font-semibold text-primary w-[120px]">
                      ACTION
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredEvaluations.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="text-center">
                        <Checkbox
                          checked={selectedIds.includes(item.id)}
                          onChange={(e) => handleSelectRow(e.target.checked, item.id)}
                          aria-label={`Select row ${item.id}`}
                        />
                      </TableCell>
                      <TableCell className="font-medium text-muted-foreground">
                        {item.edp_code}
                      </TableCell>
                      <TableCell className="font-bold">{item.course_code}</TableCell>
                      <TableCell>{item.faculty_name}</TableCell>
                      <TableCell className="text-center">
                        {item.status === 'Pending' ? (
                          <Badge
                            variant="outline"
                            className="border-orange-200 bg-orange-50 text-orange-600 dark:border-orange-900/50 dark:bg-orange-900/20 rounded-md gap-1 font-normal"
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
                            Pending
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="border-green-200 bg-green-50 text-green-600 dark:border-green-900/50 dark:bg-green-900/20 rounded-md gap-1 font-normal"
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
                            Completed
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-center">
                        {item.status === 'Pending' ? (
                          evaluation_period.is_active ? (
                            <Button size="sm" onClick={() => setSelectedEvaluation(item)}>
                              Evaluate
                            </Button>
                          ) : (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span>
                                  <Button size="sm" disabled>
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
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-foreground"
                            onClick={() => setViewingEvaluation(item)}
                          >
                            <Eye className="h-5 w-5" />
                            <span className="sr-only">View Submission</span>
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {filteredEvaluations.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                        No evaluations found matching the search criteria.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>

            {/* Pagination */}
            <div className="flex items-center justify-between border-t px-2 py-4">
              <div className="text-sm text-muted-foreground">
                Showing <span className="font-medium">1</span> to{' '}
                <span className="font-medium">{filteredEvaluations.length}</span> of{' '}
                <span className="font-medium">24</span> results
              </div>
              <div className="flex items-center gap-1">
                <Button variant="outline" size="icon" className="h-8 w-8 hidden sm:flex" disabled>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button variant="default" size="sm" className="h-8 w-8 p-0">
                  1
                </Button>
                <Button variant="outline" size="sm" className="h-8 w-8 p-0">
                  2
                </Button>
                <Button variant="outline" size="sm" className="h-8 w-8 p-0">
                  3
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8 hidden sm:flex pointer-events-none"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="icon" className="h-8 w-8 hidden sm:flex">
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </TooltipProvider>
        )}

        {/* 5. OPTIONAL VIEW: CARD VERSION */}
        {viewType === 'card' && (
          <TooltipProvider>
            <div className="space-y-8">
              {/* Pending Evaluations */}
              {(statusFilter === 'All' || statusFilter === 'Pending') &&
                pendingEvaluations.length > 0 && (
                  <div className="space-y-3">
                    <h4 className="text-lg font-semibold">Pending Evaluations</h4>
                    <div className="grid gap-4 grid-cols-1">
                      {pendingEvaluations.map((item) => (
                        <Card key={item.id} className="overflow-hidden py-0">
                          <div className="flex h-full">
                            {/* Vertical Orange Indicator */}
                            <div className="w-2 bg-orange-400 shrink-0" />
                            <div className="flex flex-1 items-center justify-between p-4 pl-3">
                              <div className="flex items-center gap-4">
                                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-orange-100 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400">
                                  <Avatar className="h-12 w-12">
                                    <AvatarImage src={item.faculty_avatar} />
                                    <AvatarFallback className="bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300 font-bold text-lg">
                                      {getInitials(item.faculty_name)}
                                    </AvatarFallback>
                                  </Avatar>
                                </div>
                                <div>
                                  <p className="text-sm font-semibold text-orange-600 dark:text-orange-400">
                                    {item.edp_code}
                                  </p>
                                  <p className="font-bold text-lg leading-tight">
                                    {item.course_code}
                                  </p>
                                  <p className="text-sm text-muted-foreground">
                                    {item.faculty_name}
                                  </p>
                                </div>
                              </div>
                              <div className="flex flex-col items-end gap-3 sm:flex-row sm:items-center pr-2">
                                <Badge
                                  variant="outline"
                                  className="border-orange-200 bg-orange-50 text-orange-600 dark:border-orange-900/50 dark:bg-orange-900/20 rounded-md gap-1 font-normal w-fit"
                                >
                                  <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
                                  Pending
                                </Badge>
                                {evaluation_period.is_active ? (
                                  <Button
                                    size="sm"
                                    className="w-full sm:w-auto"
                                    onClick={() => setSelectedEvaluation(item)}
                                  >
                                    Evaluate
                                  </Button>
                                ) : (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <span>
                                        <Button size="sm" disabled className="w-full sm:w-auto">
                                          Evaluate
                                        </Button>
                                      </span>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                      <p>Evaluation period is closed.</p>
                                    </TooltipContent>
                                  </Tooltip>
                                )}
                              </div>
                            </div>
                          </div>
                        </Card>
                      ))}
                    </div>
                  </div>
                )}

              {/* Completed Evaluations */}
              {(statusFilter === 'All' || statusFilter === 'Completed') &&
                completedEvaluations.length > 0 && (
                  <div className="space-y-3">
                    <h4 className="text-lg font-semibold">Completed Evaluations</h4>
                    <div className="grid gap-4 grid-cols-1">
                      {completedEvaluations.map((item) => (
                        <Card key={item.id} className="overflow-hidden py-0">
                          <div className="flex h-full">
                            {/* Vertical Green Indicator */}
                            <div className="w-2 bg-green-500 shrink-0" />
                            <div className="flex flex-1 items-center justify-between p-4 pl-3">
                              <div className="flex items-center gap-4">
                                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-400">
                                  <Avatar className="h-12 w-12 border-2 border-green-200 dark:border-green-800">
                                    <AvatarImage src={item.faculty_avatar} />
                                    <AvatarFallback className="bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300 font-bold text-lg">
                                      {getInitials(item.faculty_name)}
                                    </AvatarFallback>
                                  </Avatar>
                                </div>
                                <div>
                                  <p className="text-sm font-semibold text-green-600 dark:text-green-400">
                                    {item.edp_code}
                                  </p>
                                  <p className="font-bold text-lg leading-tight">
                                    {item.course_code}
                                  </p>
                                  <p className="text-sm text-muted-foreground">
                                    {item.faculty_name}
                                  </p>
                                </div>
                              </div>
                              <div className="flex flex-col items-end gap-3 sm:flex-row sm:items-center pr-2">
                                <Badge
                                  variant="outline"
                                  className="border-green-200 bg-green-50 text-green-600 dark:border-green-900/50 dark:bg-green-900/20 rounded-md gap-1 font-normal w-fit"
                                >
                                  <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
                                  Completed
                                </Badge>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-9 w-9 text-muted-foreground hover:text-foreground rounded-full bg-muted/50 hover:bg-muted"
                                  onClick={() => setViewingEvaluation(item)}
                                >
                                  <Eye className="h-5 w-5" />
                                  <span className="sr-only">View Submission</span>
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
                <div className="flex h-32 items-center justify-center rounded-md border border-dashed">
                  <p className="text-muted-foreground">
                    No evaluations found matching the search criteria.
                  </p>
                </div>
              )}
            </div>
          </TooltipProvider>
        )}
      </div>

      {/* View Evaluation Details Modal */}
      <ViewEvaluationModal
        isOpen={!!viewingEvaluation}
        onClose={() => setViewingEvaluation(null)}
        facultyName={viewingEvaluation?.faculty_name}
        edpCode={viewingEvaluation?.edp_code}
        courseCode={viewingEvaluation?.course_code}
      />
    </div>
  )
}
