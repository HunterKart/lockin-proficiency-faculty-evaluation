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
import { TooltipProvider } from '@/components/ui/tooltip'
import { Checkbox } from '@/components/ui/checkbox'
import DHViewEvaluationModal from './DHViewEvaluationModal'
import type { DH_Teacher } from './TeacherDetailsModal'

type DHEvaluationHistoryItem = DH_Teacher & {
  academic_year: string
  semester: string
  term: string
  course_code?: string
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
      edp_code: '44760',
      course_code: 'IT-CPSTONE40',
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
      edp_code: '44744',
      course_code: 'IT-FREE EL 4',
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
      edp_code: '44736',
      course_code: 'IT-ELECT3',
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
      edp_code: '44752',
      course_code: 'LIT 11',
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
      const query = searchQuery.toLowerCase()
      const matchSearch =
        item.faculty_name.toLowerCase().includes(query) ||
        item.edp_code?.toLowerCase().includes(query)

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

  return (
    <div className="space-y-6">
      {/* Header Section */}
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">
            Faculty Evaluation History
          </h2>
          <p className="text-[14.5px] text-muted-foreground mt-1">
            View your past faculty evaluation submissions.
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="relative grow max-w-full sm:max-w-[480px]">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search teacher, EDP Code, or Course Code..."
            className="h-10 w-full border-muted bg-background pl-9"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <Select
            value={yearFilter}
            onValueChange={(val) => setYearFilter(val as AcademicYearFilter)}
          >
            <SelectTrigger className="h-10 w-auto min-w-[160px] bg-background">
              <SelectValue placeholder="Academic Year" />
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
            <SelectTrigger className="h-10 w-auto min-w-[140px] bg-background">
              <SelectValue placeholder="All Semesters" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All Semesters</SelectItem>
              <SelectItem value="1st Semester">1st Semester</SelectItem>
              <SelectItem value="2nd Semester">2nd Semester</SelectItem>
            </SelectContent>
          </Select>
          <Select value={termFilter} onValueChange={(val) => setTermFilter(val as TermFilter)}>
            <SelectTrigger className="h-10 w-auto min-w-[120px] bg-background">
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
          <div className="rounded-md border">
            <div className="overflow-x-auto">
              <Table className="min-w-[900px]">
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
                    <TableHead className="font-semibold text-primary">FACULTY MEMBER</TableHead>
                    <TableHead className="font-semibold text-primary">ACADEMIC YEAR</TableHead>
                    <TableHead className="font-semibold text-primary">SEMESTER</TableHead>
                    <TableHead className="font-semibold text-primary">TERM</TableHead>
                    <TableHead className="font-semibold text-primary">DATE SUBMITTED</TableHead>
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
                      <TableCell className="font-semibold text-foreground">
                        {item.faculty_name}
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
                      <TableCell className="text-muted-foreground">{item.date_submitted}</TableCell>
                      <TableCell className="text-center">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-foreground"
                          onClick={() => setViewingEvaluation(item)}
                        >
                          <Eye className="h-5 w-5" />
                          <span className="sr-only">View Submission</span>
                        </Button>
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
            <div className="flex items-center justify-between border-t px-2 py-4">
              <div className="text-sm text-muted-foreground">
                Showing <span className="font-medium">1</span> to{' '}
                <span className="font-medium">{filteredEvaluations.length}</span> of{' '}
                <span className="font-medium">{evaluations.length}</span> results
              </div>
              <div className="flex items-center gap-1">
                <Button variant="outline" size="icon" className="h-8 w-8 hidden sm:flex" disabled>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button variant="default" size="sm" className="h-8 w-8 p-0">
                  1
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
          </div>
        </TooltipProvider>
      </div>

      <DHViewEvaluationModal
        isOpen={!!viewingEvaluation}
        onClose={() => setViewingEvaluation(null)}
        facultyName={viewingEvaluation?.faculty_name}
        edpCode={viewingEvaluation?.edp_code}
        department={viewingEvaluation?.department}
        submittedDate={viewingEvaluation?.date_submitted}
      />
    </div>
  )
}
