import { useState, useMemo } from 'react'
import { Search, Eye, ChevronLeft, ChevronRight, MoreHorizontal } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { TooltipProvider, Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { Checkbox } from '@/components/ui/checkbox'
import DHViewEvaluationModal from './DHViewEvaluationModal'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import type { DH_Teacher } from './TeacherDetailsModal'

type DHEvaluationHistoryItem = DH_Teacher & {
  academic_year: string
  semester: string
  term: string
  date_submitted: string
}

const MOCK_DATA = {
  evaluations: [
    {
      id: 1,
      academic_year: '2025-2026',
      semester: '1st Semester',
      term: 'Midterm',
      faculty_name: 'Dr. Alexander Y. Bucol',
      date_submitted: 'Jan 10, 2026',
      faculty_avatar: '',
      status: 'Completed',
      department: 'College of Computer Studies',
    },
    {
      id: 2,
      academic_year: '2024-2025',
      semester: '2nd Semester',
      term: 'Final',
      faculty_name: 'Ms. Analou S. Cag-Ong',
      date_submitted: 'Feb 1, 2026',
      faculty_avatar: '',
      status: 'Completed',
      department: 'College of Computer Studies',
    },
    {
      id: 3,
      academic_year: '2025-2026',
      semester: '2nd Semester',
      term: 'Midterm',
      faculty_name: 'Ms. Jeseica C. Reyes',
      date_submitted: 'Mar 4, 2026',
      faculty_avatar: '',
      status: 'Completed',
      department: 'College of Computer Studies',
    },
    {
      id: 4,
      academic_year: '2020-2021',
      semester: '1st Semester',
      term: 'Final',
      faculty_name: 'Ms. Virginia Verdun',
      date_submitted: 'Apr 30, 2026',
      faculty_avatar: '',
      status: 'Completed',
      department: 'College of Computer Studies',
    },
  ] as DHEvaluationHistoryItem[],
}

type AcademicYearFilter = 'All' | '2025-2026' | '2024-2025' | '2020-2021'
type SemesterFilter = 'All' | '1st Semester' | '2nd Semester'
type TermFilter = 'All' | 'Midterm' | 'Final'

export default function EvaluationHistory() {
  const [searchQuery, setSearchQuery] = useState('')
  const [yearFilter, setYearFilter] = useState<AcademicYearFilter>('All')
  const [semesterFilter, setSemesterFilter] = useState<SemesterFilter>('All')
  const [termFilter, setTermFilter] = useState<TermFilter>('All')
  const [selectedIds, setSelectedIds] = useState<number[]>([])

  const evaluations = MOCK_DATA.evaluations
  const [viewingEvaluation, setViewingEvaluation] = useState<DHEvaluationHistoryItem | null>(null)

  const filteredEvaluations = useMemo(() => {
    return evaluations.filter((item) => {
      const matchSearch = item.faculty_name.toLowerCase().includes(searchQuery.toLowerCase())

      const matchYear = yearFilter === 'All' || item.academic_year === yearFilter
      const matchSemester = semesterFilter === 'All' || item.semester === semesterFilter
      const matchTerm = termFilter === 'All' || item.term === termFilter

      return matchSearch && matchYear && matchSemester && matchTerm
    })
  }, [searchQuery, yearFilter, semesterFilter, termFilter, evaluations])

  const handleSelectAll = (checked: boolean | 'indeterminate') => {
    if (checked === true) {
      setSelectedIds(filteredEvaluations.map((i) => i.id))
    } else {
      setSelectedIds([])
    }
  }

  const handleSelectRow = (checked: boolean | 'indeterminate', id: number) => {
    if (checked === true) {
      setSelectedIds((prev) => [...prev, id])
    } else {
      setSelectedIds((prev) => prev.filter((selectedId) => selectedId !== id))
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

  return (
    <div className="space-y-6">
      {/* Header Section */}
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">
            EVALUATE FACULTY
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">
            Faculty Evaluation History
          </h2>
          <p className="text-[14.5px] text-muted-foreground mt-1">
            View your past faculty evaluation submissions.
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-4 rounded-lg border p-2 bg-background/40 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-[480px]">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search teacher's name..."
            className="pl-9 bg-background h-10 w-full"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <Select
            value={yearFilter}
            onValueChange={(val) => setYearFilter(val as AcademicYearFilter)}
          >
            <SelectTrigger className="h-10 w-auto min-w-[140px] bg-background border-border transition-colors outline-none focus:ring-1">
              <SelectValue placeholder="All Years" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All Years</SelectItem>
              <SelectItem value="2025-2026">2025-2026</SelectItem>
              <SelectItem value="2024-2025">2024-2025</SelectItem>
              <SelectItem value="2020-2021">2020-2021</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={semesterFilter}
            onValueChange={(val) => setSemesterFilter(val as SemesterFilter)}
          >
            <SelectTrigger className="h-10 w-auto min-w-[140px] bg-background border-border transition-colors outline-none focus:ring-1">
              <SelectValue placeholder="All Semesters" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All Semesters</SelectItem>
              <SelectItem value="1st Semester">1st Semester</SelectItem>
              <SelectItem value="2nd Semester">2nd Semester</SelectItem>
            </SelectContent>
          </Select>
          <Select value={termFilter} onValueChange={(val) => setTermFilter(val as TermFilter)}>
            <SelectTrigger className="h-10 w-auto min-w-[120px] bg-background border-border transition-colors outline-none focus:ring-1">
              <SelectValue placeholder="All Terms" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All Terms</SelectItem>
              <SelectItem value="Midterm">Midterm</SelectItem>
              <SelectItem value="Final">Final</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="w-full">
        <TooltipProvider>
          <div className="rounded-md border shadow-sm bg-background">
            <div className="overflow-x-auto">
              <Table className="min-w-[1050px]">
                <TableHeader>
                  <TableRow className="bg-muted/30 hover:bg-muted/30">
                    <TableHead className="w-[48px] text-center px-0">
                      <Checkbox
                        checked={isAllSelected}
                        ref={(input) => {
                          if (input) input.indeterminate = isSomeSelected
                        }}
                        onChange={(e) => handleSelectAll(e.target.checked)}
                        aria-label="Select all"
                        className="ml-4"
                      />
                    </TableHead>
                    <TableHead className="font-bold text-primary tracking-wide text-[13px] w-[30%]">
                      FACULTY MEMBER
                    </TableHead>
                    <TableHead className="font-bold text-primary tracking-wide text-[13px] w-[15%]">
                      ACADEMIC YEAR
                    </TableHead>
                    <TableHead className="font-bold text-primary tracking-wide text-[13px] w-[15%]">
                      SEMESTER
                    </TableHead>
                    <TableHead className="font-bold text-primary tracking-wide text-[13px] w-[15%]">
                      TERM
                    </TableHead>
                    <TableHead className="font-bold text-primary tracking-wide text-[13px] w-[15%]">
                      DATE SUBMITTED
                    </TableHead>
                    <TableHead className="text-center font-bold text-primary tracking-wide text-[13px] w-[10%]">
                      ACTION
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredEvaluations.map((item) => (
                    <TableRow
                      key={item.id}
                      className="cursor-pointer hover:bg-muted/50 transition-colors"
                      onClick={() => setViewingEvaluation(item)}
                    >
                      <TableCell className="text-center px-0" onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          checked={selectedIds.includes(item.id)}
                          onChange={(e) => handleSelectRow(e.target.checked, item.id)}
                          aria-label={`Select row ${item.id}`}
                          className="ml-4"
                        />
                      </TableCell>
                      <TableCell className="font-semibold text-foreground py-4">
                        <div className="flex items-center gap-3">
                          <Avatar className="h-8 w-8 rounded-full border border-border/50">
                            <AvatarImage src={item.faculty_avatar} />
                            <AvatarFallback className="text-[11px] bg-muted text-muted-foreground font-medium">
                              {getInitials(item.faculty_name)}
                            </AvatarFallback>
                          </Avatar>
                          {item.faculty_name}
                        </div>
                      </TableCell>
                      <TableCell className="font-medium text-muted-foreground">
                        {item.academic_year}
                      </TableCell>
                      <TableCell className="font-medium text-muted-foreground">
                        {item.semester}
                      </TableCell>
                      <TableCell className="font-medium text-muted-foreground">
                        {item.term}
                      </TableCell>
                      <TableCell className="font-medium text-foreground">
                        {item.date_submitted}
                      </TableCell>
                      <TableCell className="text-center py-4" onClick={(e) => e.stopPropagation()}>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-muted/80 rounded-full"
                              onClick={() => setViewingEvaluation(item)}
                            >
                              <Eye className="h-4 w-4" />
                              <span className="sr-only">View Submission</span>
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>
                            <p>View Submission</p>
                          </TooltipContent>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  ))}
                  {filteredEvaluations.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                        No past evaluation submissions found.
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
                <span className="font-medium text-foreground">{evaluations.length}</span> results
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
                <Button variant="outline" size="sm" className="h-8 w-8 p-0 text-muted-foreground">
                  3
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8 hidden sm:flex pointer-events-none text-muted-foreground"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8 hidden sm:flex text-muted-foreground"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        </TooltipProvider>
      </div>

      <DHViewEvaluationModal
        isOpen={!!viewingEvaluation}
        onClose={() => setViewingEvaluation(null)}
        facultyName={viewingEvaluation?.faculty_name}
        department={viewingEvaluation?.department}
      />
    </div>
  )
}
