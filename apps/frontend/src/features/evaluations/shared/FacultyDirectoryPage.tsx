import { useDeferredValue, useEffect, useMemo, useState, type JSX } from 'react'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { ChevronRight, Search } from 'lucide-react'

import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { TablePagination, type TablePaginationState } from '@/components/common/TablePagination'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SelectField, type SelectFieldOption } from '@/components/ui/select-field'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { DepartmentFilterDropdown } from '@/features/evaluations/shared/DepartmentFilterDropdown'
import {
  dashboardAcademicYearFilterContainerClassName,
  dashboardControlBarContainerClassName,
  dashboardControlBarContentClassName,
  dashboardControlBarRightGroupClassName,
  dashboardEnabledTriggerClassName,
  dashboardSemesterFilterContainerClassName,
} from '@/features/evaluations/shared/dashboard-control-bar'
import {
  UNIVERSITY_DEPARTMENT_DEFINITIONS,
  type EvaluationDepartmentDefinition,
} from '@/features/evaluations/shared/department-directory'
import { cn } from '@/lib/utils'

type FacultyDirectoryRole = 'department_head' | 'university_admin'

type FacultyDirectoryPageProps = {
  role: FacultyDirectoryRole
}

type FacultyDirectoryRecord = {
  id: string
  facultyName: string
  department: EvaluationDepartmentDefinition['value']
  academicYear: string
  semester: string
  latestRating: number
}

const ASSIGNED_DEPARTMENT: EvaluationDepartmentDefinition['value'] = 'CCS'

const ACADEMIC_YEAR_OPTIONS: SelectFieldOption[] = [
  { value: 'all', label: 'All Academic Years' },
  { value: '2025 - 2026', label: '2025 - 2026' },
  { value: '2024 - 2025', label: '2024 - 2025' },
  { value: '2023 - 2024', label: '2023 - 2024' },
]

const SEMESTER_OPTIONS: SelectFieldOption[] = [
  { value: 'all', label: 'All Semesters' },
  { value: '2nd Semester', label: '2nd Semester' },
  { value: '1st Semester', label: '1st Semester' },
  { value: 'Summer', label: 'Summer' },
]

const FACULTY_DIRECTORY_RECORDS: FacultyDirectoryRecord[] = [
  {
    id: 'prof-maria-sevilla',
    facultyName: 'Prof. Maria Sevilla',
    department: 'CBA',
    academicYear: '2025 - 2026',
    semester: '2nd Semester',
    latestRating: 4.68,
  },
  {
    id: 'dr-adrian-cortes',
    facultyName: 'Dr. Adrian Cortes',
    department: 'CCS',
    academicYear: '2025 - 2026',
    semester: '2nd Semester',
    latestRating: 4.82,
  },
  {
    id: 'prof-bianca-velasco',
    facultyName: 'Prof. Bianca Velasco',
    department: 'CCS',
    academicYear: '2024 - 2025',
    semester: '2nd Semester',
    latestRating: 4.74,
  },
  {
    id: 'dr-marco-villanueva',
    facultyName: 'Dr. Marco Villanueva',
    department: 'CCS',
    academicYear: '2023 - 2024',
    semester: '1st Semester',
    latestRating: 4.63,
  },
  {
    id: 'prof-leo-abellar',
    facultyName: 'Prof. Leo Abellar',
    department: 'CCJ',
    academicYear: '2025 - 2026',
    semester: '1st Semester',
    latestRating: 4.44,
  },
  {
    id: 'prof-vanessa-lim',
    facultyName: 'Prof. Vanessa Lim',
    department: 'CCA',
    academicYear: '2024 - 2025',
    semester: '1st Semester',
    latestRating: 4.51,
  },
  {
    id: 'dr-teresa-alforque',
    facultyName: 'Dr. Teresa Alforque',
    department: 'NURSING',
    academicYear: '2025 - 2026',
    semester: '2nd Semester',
    latestRating: 4.79,
  },
  {
    id: 'prof-ruth-lariosa',
    facultyName: 'Prof. Ruth Lariosa',
    department: 'CTE',
    academicYear: '2024 - 2025',
    semester: '2nd Semester',
    latestRating: 4.61,
  },
  {
    id: 'dr-elisa-montemayor',
    facultyName: 'Dr. Elisa Montemayor',
    department: 'CTH',
    academicYear: '2023 - 2024',
    semester: 'Summer',
    latestRating: 4.39,
  },
  {
    id: 'engr-paolo-sarmiento',
    facultyName: 'Engr. Paolo Sarmiento',
    department: 'ENG',
    academicYear: '2025 - 2026',
    semester: '2nd Semester',
    latestRating: 4.71,
  },
  {
    id: 'engr-denise-yap',
    facultyName: 'Engr. Denise Yap',
    department: 'ENG',
    academicYear: '2024 - 2025',
    semester: '1st Semester',
    latestRating: 4.57,
  },
  {
    id: 'mr-noel-acosta',
    facultyName: 'Mr. Noel Acosta',
    department: 'JHS',
    academicYear: '2025 - 2026',
    semester: '1st Semester',
    latestRating: 4.36,
  },
  {
    id: 'capt-julius-darunday',
    facultyName: 'Capt. Julius Darunday',
    department: 'MARITIME',
    academicYear: '2024 - 2025',
    semester: '2nd Semester',
    latestRating: 4.49,
  },
  {
    id: 'ms-patricia-gonzales',
    facultyName: 'Ms. Patricia Gonzales',
    department: 'SHS',
    academicYear: '2023 - 2024',
    semester: '1st Semester',
    latestRating: 4.28,
  },
].sort((left, right) => left.facultyName.localeCompare(right.facultyName))

function searchToObject(search: unknown): Record<string, unknown> {
  if (!search) return {}
  if (typeof search === 'string') {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
    return Object.fromEntries(params.entries())
  }
  if (search instanceof URLSearchParams) {
    return Object.fromEntries(search.entries())
  }
  return search as Record<string, unknown>
}

function formatScore(score: number): string {
  return score.toFixed(2)
}

function getResultsRange(pagination: TablePaginationState): { start: number; end: number } {
  if (pagination.totalItems === 0) {
    return { start: 0, end: 0 }
  }

  const start = (pagination.page - 1) * pagination.pageSize + 1
  const end = Math.min(start + pagination.pageSize - 1, pagination.totalItems)

  return { start, end }
}

function getDepartmentByValue(
  value: EvaluationDepartmentDefinition['value'],
): EvaluationDepartmentDefinition {
  return (
    UNIVERSITY_DEPARTMENT_DEFINITIONS.find((department) => department.value === value) ??
    UNIVERSITY_DEPARTMENT_DEFINITIONS[0]
  )
}

export default function FacultyDirectoryPage({ role }: FacultyDirectoryPageProps): JSX.Element {
  const navigate = useNavigate()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const locationSearch = useRouterState({ select: (state) => state.location.search })
  const currentSearch = useMemo(() => searchToObject(locationSearch), [locationSearch])
  const [searchInput, setSearchInput] = useState('')
  const [departmentFilter, setDepartmentFilter] = useState<string | null>(null)
  const [academicYearFilter, setAcademicYearFilter] = useState('all')
  const [semesterFilter, setSemesterFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const deferredSearch = useDeferredValue(searchInput.trim().toLowerCase())

  const assignedDepartment = useMemo(
    () => getDepartmentByValue(ASSIGNED_DEPARTMENT),
    [],
  )

  const directoryRecords = useMemo(() => {
    if (role === 'department_head') {
      return FACULTY_DIRECTORY_RECORDS.filter((record) => record.department === ASSIGNED_DEPARTMENT)
    }
    return FACULTY_DIRECTORY_RECORDS
  }, [role])

  const filteredRecords = useMemo(() => {
    return directoryRecords.filter((record) => {
      const matchesSearch =
        deferredSearch.length === 0 || record.facultyName.toLowerCase().includes(deferredSearch)
      const matchesDepartment =
        role !== 'university_admin' ||
        departmentFilter === null ||
        record.department === departmentFilter
      const matchesAcademicYear =
        academicYearFilter === 'all' || record.academicYear === academicYearFilter
      const matchesSemester = semesterFilter === 'all' || record.semester === semesterFilter

      return matchesSearch && matchesDepartment && matchesAcademicYear && matchesSemester
    })
  }, [
    academicYearFilter,
    deferredSearch,
    departmentFilter,
    directoryRecords,
    role,
    semesterFilter,
  ])

  useEffect(() => {
    setPage(1)
  }, [academicYearFilter, deferredSearch, departmentFilter, semesterFilter])

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const paginatedRecords = filteredRecords.slice((safePage - 1) * pageSize, safePage * pageSize)
  const pagination: TablePaginationState = {
    page: safePage,
    pageSize,
    totalItems: filteredRecords.length,
    totalPages,
  }
  const { start, end } = getResultsRange(pagination)

  function handlePageSizeChange(nextPageSize: number): void {
    setPageSize(nextPageSize)
    setPage(1)
  }

  function handleViewEvaluationResults(record: FacultyDirectoryRecord): void {
    navigate({
      to: pathname,
      search: {
        ...currentSearch,
        view: 'evaluation_insights',
        facultyId: record.id,
        facultyName: record.facultyName,
      },
    } as { to: string; search: Record<string, unknown> })
  }

  const description =
    role === 'university_admin'
      ? 'Locate a faculty member across departments and open their evaluation results.'
      : `Locate faculty within ${assignedDepartment.label} and open their evaluation results.`

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 pb-8">
      <PageSectionIntro
        title="Faculty Directory"
        description={description}
        titleClassName="text-4xl font-semibold tracking-tight sm:text-[2.8rem]"
        descriptionClassName="max-w-4xl text-base text-muted-foreground sm:text-lg"
        className="space-y-2"
      />

      <section className={cn(dashboardControlBarContainerClassName, 'rounded-[1.5rem] px-4 py-4 sm:px-5')}>
        <div className={dashboardControlBarContentClassName}>
          <div className="w-full min-[1280px]:max-w-[24rem]">
            <label htmlFor={`${role}-faculty-directory-search`} className="sr-only">
              Search faculty name
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id={`${role}-faculty-directory-search`}
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search faculty name"
                className="rounded-xl pl-11"
              />
            </div>
          </div>

          <div className={cn(dashboardControlBarRightGroupClassName, 'items-end')}>
            {role === 'university_admin' ? (
              <DepartmentFilterDropdown
                id="faculty-directory-department"
                label="Department"
                value={departmentFilter}
                options={UNIVERSITY_DEPARTMENT_DEFINITIONS.map((department) => ({
                  value: department.value,
                  label: department.label,
                  departmentHead: department.departmentHead,
                  code: department.code,
                }))}
                onValueChange={setDepartmentFilter}
                placeholder="Select Department"
                containerClassName="w-full min-[1280px]:w-[18rem] min-[1280px]:space-y-0"
                labelClassName="sr-only"
                triggerClassName={cn(dashboardEnabledTriggerClassName, 'rounded-xl')}
              />
            ) : null}
            <SelectField
              id={`${role}-faculty-directory-academic-year`}
              label="Academic Year"
              value={academicYearFilter}
              onValueChange={setAcademicYearFilter}
              options={ACADEMIC_YEAR_OPTIONS}
              placeholder="Academic Year"
              containerClassName={dashboardAcademicYearFilterContainerClassName}
              labelClassName="sr-only"
              triggerClassName={cn(dashboardEnabledTriggerClassName, 'rounded-xl')}
            />
            <SelectField
              id={`${role}-faculty-directory-semester`}
              label="Semester"
              value={semesterFilter}
              onValueChange={setSemesterFilter}
              options={SEMESTER_OPTIONS}
              placeholder="Semester"
              containerClassName={dashboardSemesterFilterContainerClassName}
              labelClassName="sr-only"
              triggerClassName={cn(dashboardEnabledTriggerClassName, 'rounded-xl')}
            />
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-[1.5rem] border border-border bg-card shadow-sm">
        <div className="overflow-x-auto">
          <Table className="min-w-[900px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="px-5 py-4 text-primary">Faculty Name</TableHead>
                <TableHead className="px-5 py-4 text-primary">Department</TableHead>
                <TableHead className="px-5 py-4 text-primary">Latest Rating</TableHead>
                <TableHead className="px-5 py-4 text-right text-primary">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedRecords.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={4} className="px-5 py-12 text-center text-sm text-muted-foreground">
                    No faculty records matched the selected filters.
                  </TableCell>
                </TableRow>
              ) : (
                paginatedRecords.map((record) => {
                  const department = getDepartmentByValue(record.department)

                  return (
                    <TableRow key={record.id} className="hover:bg-background/70">
                      <TableCell className="px-5 py-4 font-medium text-foreground">
                        {record.facultyName}
                      </TableCell>
                      <TableCell className="px-5 py-4">{department.label}</TableCell>
                      <TableCell className="px-5 py-4 text-lg font-semibold text-foreground">
                        {formatScore(record.latestRating)}
                      </TableCell>
                      <TableCell className="px-5 py-4 text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="md"
                          onClick={() => handleViewEvaluationResults(record)}
                          aria-label={`View evaluation results for ${record.facultyName}`}
                          className="rounded-full border-primary/15 px-4 text-primary hover:bg-primary/5"
                        >
                          View Evaluation Results
                          <ChevronRight className="ml-1 size-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>

        <div className="border-t border-border px-5 py-4">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <p className="text-sm text-muted-foreground">
              Showing <span className="font-semibold text-foreground">{start}</span> to{' '}
              <span className="font-semibold text-foreground">{end}</span> of{' '}
              <span className="font-semibold text-foreground">{filteredRecords.length}</span>{' '}
              results
            </p>
            <TablePagination
              pagination={pagination}
              onPageChange={setPage}
              onPageSizeChange={handlePageSizeChange}
              disabled={filteredRecords.length === 0}
              isUpdating={searchInput.trim().toLowerCase() !== deferredSearch}
              updatingLabel="Refreshing results"
              className="xl:ml-auto"
            />
          </div>
        </div>
      </section>
    </div>
  )
}
