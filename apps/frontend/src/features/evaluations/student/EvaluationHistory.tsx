import { useEffect, useMemo, useState } from 'react'
import { Eye, Search } from 'lucide-react'

import type { EvaluationHistoryListItem } from '@/api/evaluations/execution'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { PageTableFillerRows, PageTableMessageRow } from '@/components/common/page-table'
import { TablePagination, type TablePaginationState } from '@/components/common/TablePagination'
import { shouldRenderTablePagination } from '@/components/common/table-pagination'
import { useEvaluationHistoryList } from '@/hooks/useEvaluationExecution'

import ViewEvaluationModal from './ViewEvaluationModal'

const ALL_FILTER = 'All'

type StudentHistoryRow = {
  submissionId: number
  facultyName: string
  edpCode: string
  courseCode: string
  academicYear: string
  semester: string
  term: 'Midterm' | 'Final'
  submittedDate: string
}

function formatAssessmentPeriod(
  value: EvaluationHistoryListItem['period']['assessment_period'],
): 'Midterm' | 'Final' {
  return value === 'midterm' ? 'Midterm' : 'Final'
}

function formatShortDate(value: string): string {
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

function rowFromItem(item: EvaluationHistoryListItem): StudentHistoryRow {
  return {
    submissionId: item.submission_id,
    facultyName: item.faculty.display_name,
    edpCode: item.subject_offering?.edp_code ?? 'Not assigned',
    courseCode: item.subject?.subject_name_abbreviated ?? 'Unknown course',
    academicYear: item.period.school_year_label ?? 'Unknown year',
    semester: item.period.semester,
    term: formatAssessmentPeriod(item.period.assessment_period),
    submittedDate: formatShortDate(item.submitted_at),
  }
}

export default function EvaluationHistory() {
  const [searchQuery, setSearchQuery] = useState('')
  const [yearFilter, setYearFilter] = useState(ALL_FILTER)
  const [semesterFilter, setSemesterFilter] = useState(ALL_FILTER)
  const [termFilter, setTermFilter] = useState(ALL_FILTER)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const [viewingEvaluation, setViewingEvaluation] = useState<StudentHistoryRow | null>(null)

  const historyQuery = useEvaluationHistoryList({ role: 'student', page: 1, page_size: 100 })
  const historyRows = useMemo(
    () => historyQuery.data?.items.map(rowFromItem) ?? [],
    [historyQuery.data?.items],
  )

  const yearOptions = useMemo(
    () => [ALL_FILTER, ...new Set(historyRows.map((item) => item.academicYear))],
    [historyRows],
  )
  const semesterOptions = useMemo(
    () => [ALL_FILTER, ...new Set(historyRows.map((item) => item.semester))],
    [historyRows],
  )
  const termOptions = useMemo(
    () => [ALL_FILTER, ...new Set(historyRows.map((item) => item.term))],
    [historyRows],
  )

  const filteredEvaluations = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()

    return historyRows.filter((item) => {
      const matchesSearch =
        item.facultyName.toLowerCase().includes(query) ||
        item.edpCode.toLowerCase().includes(query) ||
        item.courseCode.toLowerCase().includes(query)
      const matchesYear = yearFilter === ALL_FILTER || item.academicYear === yearFilter
      const matchesSemester = semesterFilter === ALL_FILTER || item.semester === semesterFilter
      const matchesTerm = termFilter === ALL_FILTER || item.term === termFilter

      return matchesSearch && matchesYear && matchesSemester && matchesTerm
    })
  }, [historyRows, searchQuery, yearFilter, semesterFilter, termFilter])

  const totalPages =
    filteredEvaluations.length > 0 ? Math.ceil(filteredEvaluations.length / pageSize) : 0

  useEffect(() => {
    setPage(1)
  }, [pageSize, searchQuery, semesterFilter, termFilter, yearFilter])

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

  return (
    <div className="space-y-6">
      <PageSectionIntro
        title="Evaluation History"
        description="Review your submitted faculty evaluations by term, teacher, or class assignment."
      />

      <div className="space-y-4">
        <FiltersToolbar
          search={
            <div className="relative w-full">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search teacher, EDP code, or course code"
                className="h-11 bg-background pl-10"
                aria-label="Search evaluation history"
              />
            </div>
          }
          filtersClassName="justify-start lg:justify-end"
          filters={
            <div className="flex w-full flex-col gap-2 md:flex-row md:justify-end">
              <Select value={yearFilter} onValueChange={setYearFilter}>
                <SelectTrigger className="h-11 min-w-[160px] bg-background">
                  <SelectValue placeholder="Academic year" />
                </SelectTrigger>
                <SelectContent>
                  {yearOptions.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option === ALL_FILTER ? 'All years' : option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={semesterFilter} onValueChange={setSemesterFilter}>
                <SelectTrigger className="h-11 min-w-[160px] bg-background">
                  <SelectValue placeholder="Semester" />
                </SelectTrigger>
                <SelectContent>
                  {semesterOptions.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option === ALL_FILTER ? 'All semesters' : option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={termFilter} onValueChange={setTermFilter}>
                <SelectTrigger className="h-11 min-w-[140px] bg-background">
                  <SelectValue placeholder="Term" />
                </SelectTrigger>
                <SelectContent>
                  {termOptions.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option === ALL_FILTER ? 'All terms' : option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          }
        />

        <div className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/20 hover:bg-muted/20">
                <TableHead>EDP Code</TableHead>
                <TableHead>Course Code</TableHead>
                <TableHead>Faculty Member</TableHead>
                <TableHead>Academic Year</TableHead>
                <TableHead>Semester</TableHead>
                <TableHead>Term</TableHead>
                <TableHead>Date Submitted</TableHead>
                <TableHead className="w-[96px] text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedEvaluations.map((item) => (
                <TableRow key={item.submissionId}>
                  <TableCell className="font-medium text-muted-foreground">
                    {item.edpCode}
                  </TableCell>
                  <TableCell className="font-semibold text-foreground">{item.courseCode}</TableCell>
                  <TableCell className="font-medium text-foreground">{item.facultyName}</TableCell>
                  <TableCell className="text-muted-foreground">{item.academicYear}</TableCell>
                  <TableCell className="text-muted-foreground">{item.semester}</TableCell>
                  <TableCell className="text-muted-foreground">{item.term}</TableCell>
                  <TableCell className="text-muted-foreground">{item.submittedDate}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      onClick={() => setViewingEvaluation(item)}
                      aria-label="View evaluation"
                    >
                      <Eye className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}

              {paginatedEvaluations.length === 0 ? (
                <PageTableMessageRow
                  colSpan={8}
                  pageSize={pageSize}
                  className="text-center text-muted-foreground"
                >
                  No past evaluation submissions matched the current filters.
                </PageTableMessageRow>
              ) : (
                PageTableFillerRows({
                  colSpan: 8,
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
      </div>

      <ViewEvaluationModal
        isOpen={Boolean(viewingEvaluation)}
        onClose={() => setViewingEvaluation(null)}
        submissionId={viewingEvaluation?.submissionId}
        facultyName={viewingEvaluation?.facultyName}
        edpCode={viewingEvaluation?.edpCode}
        courseCode={viewingEvaluation?.courseCode}
        submittedDate={viewingEvaluation?.submittedDate}
      />
    </div>
  )
}
