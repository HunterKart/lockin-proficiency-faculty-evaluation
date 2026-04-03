import type { ChangeEvent, DragEvent, JSX, KeyboardEvent } from 'react'
import { useMemo, useState } from 'react'

import { useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Archive,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Download,
  FileSpreadsheet,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'

import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { TablePagination } from '@/components/common/TablePagination'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { SelectField as SharedSelectField } from '@/components/ui/select-field'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { usePageBulkSelection } from '@/hooks/use-page-bulk-selection'
import { cn } from '@/lib/utils'

type UiState = 'loaded' | 'loading'

type EnrollmentBatchRow = {
  id: string
  academicYear: string
  semester: string
  uploadedAt: string
  fileName: string
  fileSizeBytes: number
  rowsDetected: number
  archived?: boolean
}

type ImportStep = 'select' | 'upload' | 'analyze'

type ImportAnalyzeState = 'success' | 'warning' | 'error'

type ImportAnalysis = {
  state: ImportAnalyzeState
  rowsDetected: number
  validRows: number
  warningCount: number
  errorCount: number
  message: string
  details: string[]
}

const BASE_BATCHES: EnrollmentBatchRow[] = [
  {
    id: 'enroll-001',
    academicYear: '2025-2026',
    semester: '1st Semester',
    uploadedAt: 'Aug 12, 2025',
    fileName: 'enrollments_sy_2025_term1.xlsx',
    fileSizeBytes: 2_620_412,
    rowsDetected: 1248,
  },
  {
    id: 'enroll-002',
    academicYear: '2025-2026',
    semester: 'Summer',
    uploadedAt: 'Jun 03, 2025',
    fileName: 'enrollments_sy_2025_summer.csv',
    fileSizeBytes: 842_118,
    rowsDetected: 384,
  },
  {
    id: 'enroll-003',
    academicYear: '2024-2025',
    semester: '2nd Semester',
    uploadedAt: 'Jan 09, 2025',
    fileName: 'enrollments_sy_2024_term2.xlsx',
    fileSizeBytes: 2_108_552,
    rowsDetected: 1116,
  },
  {
    id: 'enroll-004',
    academicYear: '2024-2025',
    semester: '1st Semester',
    uploadedAt: 'Aug 08, 2024',
    fileName: 'enrollments_sy_2024_term1.xlsx',
    fileSizeBytes: 1_993_212,
    rowsDetected: 1054,
  },
  {
    id: 'enroll-005',
    academicYear: '2023-2024',
    semester: '2nd Semester',
    uploadedAt: 'Jan 11, 2024',
    fileName: 'enrollments_sy_2023_term2.csv',
    fileSizeBytes: 1_504_428,
    rowsDetected: 904,
  },
]

const SEMESTER_OPTIONS = [
  { value: '1st Semester', label: '1st Semester' },
  { value: '2nd Semester', label: '2nd Semester' },
  { value: 'Summer', label: 'Summer' },
]

const IMPORT_ACADEMIC_YEAR_OPTIONS = [
  { value: '2026-2027', label: '2026-2027' },
  { value: '2025-2026', label: '2025-2026' },
  { value: '2024-2025', label: '2024-2025' },
  { value: '2023-2024', label: '2023-2024' },
]

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / 1024 ** idx
  return `${value.toFixed(idx === 0 ? 0 : value >= 10 ? 1 : 2)} ${units[idx]}`
}

function formatUploadDate(date: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date)
}

function isAllowedImportFile(file: File): boolean {
  const lower = file.name.toLowerCase()
  return lower.endsWith('.csv') || lower.endsWith('.xlsx')
}

function downloadTextFile(filename: string, contents: string, type = 'text/plain;charset=utf-8') {
  const blob = new Blob([contents], { type })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

function buildDownloadPayload(row: EnrollmentBatchRow): string {
  return [
    'academic_year,semester,date_uploaded,file_name,rows_detected',
    `${row.academicYear},${row.semester},${row.uploadedAt},${row.fileName},${row.rowsDetected}`,
  ].join('\n')
}

function buildAnalysis(file: File | null): ImportAnalysis | null {
  if (!file) return null

  const lower = file.name.toLowerCase()

  if (lower.includes('error')) {
    return {
      state: 'error',
      rowsDetected: 418,
      validRows: 0,
      warningCount: 0,
      errorCount: 18,
      message: 'File could not be imported due to validation errors.',
      details: [
        'Required headers are missing from the uploaded file.',
        'Some student identifiers do not match the expected template.',
        'Subject code columns could not be mapped to the import format.',
      ],
    }
  }

  if (lower.includes('warn')) {
    return {
      state: 'warning',
      rowsDetected: 612,
      validRows: 594,
      warningCount: 8,
      errorCount: 0,
      message: 'Some rows have issues and require review based on system policy.',
      details: [
        'Eight rows contain duplicate student-subject pairs and will be skipped.',
        'One section code is blank and will be imported without section context.',
      ],
    }
  }

  return {
    state: 'success',
    rowsDetected: 812,
    validRows: 812,
    warningCount: 0,
    errorCount: 0,
    message: 'Enrollment file is ready to import.',
    details: [
      'Required file structure was validated.',
      'Academic year and semester metadata align with the uploaded dataset.',
      'Student-to-subject enrollment rows are ready for import.',
    ],
  }
}

function stepLabel(step: ImportStep): string {
  if (step === 'select') return 'Fill Up'
  if (step === 'upload') return 'Upload File'
  return 'Analyze File'
}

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

function StepIndicator({ currentStep }: { currentStep: ImportStep }): JSX.Element {
  const steps: ImportStep[] = ['select', 'upload', 'analyze']
  const currentIndex = steps.indexOf(currentStep)

  return (
    <ol className="grid gap-2 border-b border-border px-6 py-4 sm:grid-cols-3">
      {steps.map((step, index) => {
        const isCurrent = step === currentStep
        const isComplete = index < currentIndex
        return (
          <li
            key={step}
            className={cn(
              'flex items-center gap-3 rounded-lg border px-3 py-3 text-sm',
              isCurrent
                ? 'border-primary/40 bg-primary/5 text-foreground'
                : isComplete
                  ? 'border-border bg-muted/20 text-foreground'
                  : 'border-border/80 bg-background text-muted-foreground',
            )}
          >
            <span
              className={cn(
                'flex size-7 shrink-0 items-center justify-center rounded-md border text-xs font-semibold',
                isCurrent
                  ? 'border-primary/40 bg-primary text-primary-foreground'
                  : isComplete
                    ? 'border-border bg-background'
                    : 'border-border bg-muted/30',
              )}
            >
              {isComplete ? <Check className="size-4" /> : index + 1}
            </span>
            <span className="font-medium">{stepLabel(step)}</span>
          </li>
        )
      })}
    </ol>
  )
}

function SelectField(props: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  options: Array<{ value: string; label: string }>
  placeholder: string
  ariaInvalid?: boolean
  containerClassName?: string
}) {
  const { id, label, value, onChange, options, placeholder, ariaInvalid, containerClassName } =
    props

  return (
    <SharedSelectField
      id={id}
      label={label}
      value={value}
      onValueChange={onChange}
      options={options}
      placeholder={placeholder}
      ariaInvalid={ariaInvalid}
      containerClassName={containerClassName}
      triggerClassName="h-11 px-4"
    />
  )
}

function SkeletonRows({ count }: { count: number }): JSX.Element {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <TableRow key={`enrollment-skeleton-${index}`}>
          <TableCell>
            <Skeleton className="h-[18px] w-[18px]" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-28" />
            <Skeleton className="mt-2 h-3 w-24" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-24" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-32" />
            <Skeleton className="mt-2 h-3 w-40" />
          </TableCell>
          <TableCell className="text-right">
            <div className="ml-auto flex w-fit gap-2">
              <Skeleton className="h-8 w-8 rounded-md" />
              <Skeleton className="h-8 w-8 rounded-md" />
            </div>
          </TableCell>
        </TableRow>
      ))}
    </>
  )
}

export default function EnrollmentsPage(): JSX.Element {
  const navigate = useNavigate()
  const location = useRouterState({ select: (state) => state.location })
  const [uiState] = useState<UiState>('loaded')
  const [batches, setBatches] = useState<EnrollmentBatchRow[]>(() => BASE_BATCHES)
  const [search, setSearch] = useState('')
  const [academicYearFilter, setAcademicYearFilter] = useState('all')
  const [semesterFilter, setSemesterFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)

  const [importOpen, setImportOpen] = useState(false)
  const [importStep, setImportStep] = useState<ImportStep>('select')
  const [selectedAcademicYear, setSelectedAcademicYear] = useState('')
  const [selectedSemester, setSelectedSemester] = useState('')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [showImportValidation, setShowImportValidation] = useState(false)
  const [isDragging, setIsDragging] = useState(false)

  const [archiveOpen, setArchiveOpen] = useState(false)
  const [archiveTarget, setArchiveTarget] = useState<EnrollmentBatchRow | null>(null)

  const debouncedSearch = useDebouncedValue(search, 250)
  const analysis = useMemo(() => buildAnalysis(selectedFile), [selectedFile])

  const activeBatches = useMemo(() => batches.filter((batch) => !batch.archived), [batches])

  const academicYearOptions = useMemo(() => {
    const years = Array.from(new Set(activeBatches.map((batch) => batch.academicYear))).sort(
      (a, b) => b.localeCompare(a),
    )

    return [
      { value: 'all', label: 'All academic years' },
      ...years.map((year) => ({ value: year, label: year })),
    ]
  }, [activeBatches])

  const filteredBatches = useMemo(() => {
    const query = debouncedSearch.trim().toLowerCase()

    return activeBatches.filter((batch) => {
      if (academicYearFilter !== 'all' && batch.academicYear !== academicYearFilter) return false
      if (semesterFilter !== 'all' && batch.semester !== semesterFilter) return false
      if (!query) return true

      return (
        batch.academicYear.toLowerCase().includes(query) ||
        batch.semester.toLowerCase().includes(query)
      )
    })
  }, [academicYearFilter, activeBatches, debouncedSearch, semesterFilter])

  const totalPages = Math.max(1, Math.ceil(filteredBatches.length / pageSize))
  const safePage = Math.min(page, totalPages)

  const pageRows = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filteredBatches.slice(start, start + pageSize)
  }, [filteredBatches, pageSize, safePage])

  const bulkSelection = usePageBulkSelection(
    pageRows.map((batch) => batch.id),
    { disabled: uiState !== 'loaded' },
  )

  const canImport = analysis?.state === 'success' || analysis?.state === 'warning'

  const resetImportFlow = () => {
    setImportStep('select')
    setSelectedAcademicYear('')
    setSelectedSemester('')
    setSelectedFile(null)
    setImportError(null)
    setShowImportValidation(false)
    setIsDragging(false)
  }

  const resetFilters = () => {
    setSearch('')
    setAcademicYearFilter('all')
    setSemesterFilter('all')
    setPage(1)
  }

  const setFile = (file: File | null) => {
    if (!file) return
    if (!isAllowedImportFile(file)) {
      setSelectedFile(null)
      setImportError('Unsupported file type. Upload a CSV or XLSX enrollment file.')
      return
    }

    setSelectedFile(file)
    setImportError(null)
  }

  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null
    if (file) setFile(file)
    event.currentTarget.value = ''
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
    const file = event.dataTransfer.files?.[0] ?? null
    if (file) setFile(file)
  }

  const handleDropzoneKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    ;(document.getElementById('enrollments-import-file') as HTMLInputElement | null)?.click()
  }

  const importEnrollmentBatch = () => {
    if (!selectedFile || !analysis || !canImport) return

    const nextBatch: EnrollmentBatchRow = {
      id: `enroll-${Math.random().toString(36).slice(2, 10)}`,
      academicYear: selectedAcademicYear,
      semester: selectedSemester,
      uploadedAt: formatUploadDate(new Date()),
      fileName: selectedFile.name,
      fileSizeBytes: selectedFile.size,
      rowsDetected: analysis.validRows,
    }

    setBatches((current) => [nextBatch, ...current])
    bulkSelection.setSelectedIds(() => new Set())
    resetFilters()
    setImportOpen(false)
    resetImportFlow()
  }

  const requestArchive = (row: EnrollmentBatchRow) => {
    setArchiveTarget(row)
    setArchiveOpen(true)
  }

  const confirmArchive = () => {
    if (!archiveTarget) return
    setBatches((current) =>
      current.map((batch) =>
        batch.id === archiveTarget.id ? { ...batch, archived: true } : batch,
      ),
    )
    bulkSelection.setSelectedIds((current) => {
      const next = new Set(current)
      next.delete(archiveTarget.id)
      return next
    })
    setArchiveOpen(false)
    setArchiveTarget(null)
  }

  const openSchoolYearManager = () => {
    void navigate({
      to: location.pathname,
      search: {
        ...searchToObject(location.search),
        view: 'evaluation_assignment',
        manageSchoolYears: 'open',
      },
    })
  }

  return (
    <section aria-label="University setup enrollments" className="space-y-6">
      <PageSectionIntro
        eyebrow="UNIVERSITY SETUP"
        title="Enrollments"
        description="Manage imported enrollment datasets used to link students with their enrolled subjects for a given academic term."
        actions={
          <Button
            onClick={() => {
              resetImportFlow()
              setImportOpen(true)
            }}
          >
            <Upload className="mr-2 size-4" />
            Import Enrollments
          </Button>
        }
      />

      <FiltersToolbar
        search={
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(1)
              }}
              placeholder="Search by academic year or semester"
              aria-label="Search by academic year or semester"
              className="h-11 pl-9"
            />
          </div>
        }
        filters={
          <>
            <div className="w-full sm:w-56">
              <SharedSelectField
                id="enrollment-academic-year-filter"
                label="Academic year filter"
                labelClassName="sr-only"
                value={academicYearFilter}
                onValueChange={(value) => {
                  setAcademicYearFilter(value)
                  setPage(1)
                }}
                options={academicYearOptions}
                placeholder="All academic years"
                triggerClassName="h-11 px-4"
              />
            </div>
            <div className="w-full sm:w-48">
              <SharedSelectField
                id="enrollment-semester-filter"
                label="Semester filter"
                labelClassName="sr-only"
                value={semesterFilter}
                onValueChange={(value) => {
                  setSemesterFilter(value)
                  setPage(1)
                }}
                options={[{ value: 'all', label: 'All semesters' }, ...SEMESTER_OPTIONS]}
                placeholder="All semesters"
                triggerClassName="h-11 px-4"
              />
            </div>
          </>
        }
      />

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <Table aria-label="Enrollment import batches">
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  ref={bulkSelection.selectAllRef}
                  checked={bulkSelection.allSelectedOnPage}
                  disabled={bulkSelection.headerDisabled}
                  onChange={(event) => bulkSelection.toggleAllOnPage(event.currentTarget.checked)}
                  aria-label="Select all"
                />
              </TableHead>
              <TableHead>Academic Year</TableHead>
              <TableHead>Semester</TableHead>
              <TableHead>Date Uploaded</TableHead>
              <TableHead className="w-[88px] text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {uiState === 'loading' ? (
              <SkeletonRows count={5} />
            ) : filteredBatches.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="px-6 py-16">
                  {activeBatches.length === 0 ? (
                    <div className="mx-auto flex max-w-md flex-col items-center gap-3 text-center">
                      <div className="grid size-12 place-items-center rounded-lg bg-muted/40 text-muted-foreground">
                        <FileSpreadsheet className="size-5" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-base font-semibold text-foreground">
                          No enrollment data uploaded yet
                        </p>
                        <p className="text-sm leading-6 text-muted-foreground">
                          Import enrollment datasets to manage student-to-subject enrollment records
                          for each academic term.
                        </p>
                      </div>
                      <Button
                        onClick={() => {
                          resetImportFlow()
                          setImportOpen(true)
                        }}
                      >
                        <Upload className="mr-2 size-4" />
                        Import Enrollments
                      </Button>
                    </div>
                  ) : (
                    <div className="text-center text-sm text-muted-foreground">
                      No enrollment batches match the current search or filters.
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ) : (
              pageRows.map((row) => (
                <TableRow
                  key={row.id}
                  data-state={bulkSelection.selectedIds.has(row.id) ? 'selected' : undefined}
                >
                  <TableCell>
                    <Checkbox
                      checked={bulkSelection.selectedIds.has(row.id)}
                      onChange={(event) =>
                        bulkSelection.toggleOne(row.id, event.currentTarget.checked)
                      }
                      aria-label={`Select ${row.academicYear} ${row.semester}`}
                    />
                  </TableCell>
                  <TableCell>
                    <p className="font-semibold text-foreground">{row.academicYear}</p>
                  </TableCell>
                  <TableCell className="text-foreground">{row.semester}</TableCell>
                  <TableCell className="text-muted-foreground">{row.uploadedAt}</TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-1">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            aria-label={`Download file for ${row.academicYear} ${row.semester}`}
                            onClick={() =>
                              downloadTextFile(
                                row.fileName,
                                buildDownloadPayload(row),
                                row.fileName.toLowerCase().endsWith('.csv')
                                  ? 'text/csv;charset=utf-8'
                                  : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                              )
                            }
                          >
                            <Download className="size-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent sideOffset={6}>Download file</TooltipContent>
                      </Tooltip>

                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            aria-label={`Archive record for ${row.academicYear} ${row.semester}`}
                            onClick={() => requestArchive(row)}
                          >
                            <Archive className="size-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent sideOffset={6}>Archive record</TooltipContent>
                      </Tooltip>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>

        <div className="border-t border-border px-4 py-3">
          <TablePagination
            pagination={{
              page: safePage,
              pageSize,
              totalItems: filteredBatches.length,
              totalPages,
            }}
            onPageChange={setPage}
            onPageSizeChange={(nextPageSize) => {
              setPageSize(nextPageSize)
              setPage(1)
            }}
            pageSizeOptions={[5, 10, 25]}
            showFirstLastButtons={false}
          />
        </div>
      </div>

      <Dialog
        open={importOpen}
        onOpenChange={(next) => {
          if (!next) resetImportFlow()
          setImportOpen(next)
        }}
      >
        <DialogContent
          className={cn(
            'max-h-[calc(100vh-2rem)] max-w-[calc(100vw-2rem)] grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-3xl',
          )}
        >
          <DialogHeader className="border-b px-6 py-5">
            <DialogTitle>Import Enrollments</DialogTitle>
            <DialogDescription>
              Upload enrollment data for a specific academic year and semester.
            </DialogDescription>
          </DialogHeader>

          <StepIndicator currentStep={importStep} />

          <input
            id="enrollments-import-file"
            type="file"
            accept=".csv,.xlsx"
            className="hidden"
            onChange={handleFileInput}
          />

          {importStep === 'select' ? (
            <>
              <div data-testid="enrollments-import-modal-body" className="min-h-0 overflow-y-auto">
                <div className="space-y-6 px-6 py-6">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="enrollment-import-academic-year">Academic Year</Label>
                        <Button
                          type="button"
                          variant="ghost"
                          className="h-auto p-0 text-[9px] font-normal leading-none text-blue-600 underline underline-offset-2 hover:bg-transparent hover:text-blue-700"
                          onClick={openSchoolYearManager}
                        >
                          Year Not Found? Click Here
                        </Button>
                      </div>
                      <SharedSelectField
                        id="enrollment-import-academic-year"
                        value={selectedAcademicYear}
                        onValueChange={setSelectedAcademicYear}
                        options={IMPORT_ACADEMIC_YEAR_OPTIONS}
                        placeholder="Select academic year"
                        ariaInvalid={showImportValidation && selectedAcademicYear === ''}
                        triggerClassName="h-11 px-4"
                      />
                    </div>
                    <SelectField
                      id="enrollment-import-semester"
                      label="Semester"
                      value={selectedSemester}
                      onChange={setSelectedSemester}
                      options={SEMESTER_OPTIONS}
                      placeholder="Select semester"
                      ariaInvalid={showImportValidation && selectedSemester === ''}
                    />
                  </div>

                  {showImportValidation &&
                  (selectedAcademicYear === '' || selectedSemester === '') ? (
                    <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                      Academic Year and Semester are required before processing the file.
                    </div>
                  ) : null}
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                <Button variant="outline" onClick={() => setImportOpen(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={() => {
                    setShowImportValidation(true)
                    if (selectedAcademicYear === '' || selectedSemester === '') return
                    setImportStep('upload')
                  }}
                >
                  Continue
                  <ChevronRight className="ml-2 size-4" />
                </Button>
              </DialogFooter>
            </>
          ) : importStep === 'upload' ? (
            <>
              <div data-testid="enrollments-import-modal-body" className="min-h-0 overflow-y-auto">
                <div className="space-y-6 px-6 py-6">
                  <div className="space-y-2">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-foreground">Enrollment File</p>
                      <p className="text-sm text-muted-foreground">
                        Upload a supported enrollment file template.
                      </p>
                    </div>

                    {!selectedFile ? (
                      <div
                        role="button"
                        tabIndex={0}
                        aria-label="Upload enrollment file"
                        onClick={() =>
                          (
                            document.getElementById(
                              'enrollments-import-file',
                            ) as HTMLInputElement | null
                          )?.click()
                        }
                        onKeyDown={handleDropzoneKeyDown}
                        onDragOver={(event) => {
                          event.preventDefault()
                          setIsDragging(true)
                        }}
                        onDragLeave={() => setIsDragging(false)}
                        onDrop={handleDrop}
                        className={cn(
                          'rounded-xl border border-dashed px-6 py-14 text-center transition-colors',
                          isDragging
                            ? 'border-primary bg-primary/5'
                            : 'border-border bg-muted/10 hover:border-muted-foreground/40',
                        )}
                      >
                        <div className="mx-auto flex max-w-sm flex-col items-center gap-3">
                          <div className="grid size-12 place-items-center rounded-xl bg-primary/10 text-primary">
                            <Upload className="size-5" />
                          </div>
                          <div className="space-y-1">
                            <p className="text-sm font-semibold text-foreground">
                              Click to upload or drag and drop
                            </p>
                            <p className="text-sm text-muted-foreground">
                              CSV or XLSX files only (Max. 10MB)
                            </p>
                          </div>
                          <Button type="button" variant="outline">
                            Browse File
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-4 rounded-xl border border-border bg-muted/10 p-5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
                              <FileSpreadsheet className="size-5" />
                            </div>
                            <div>
                              <p className="text-sm font-semibold text-foreground">
                                {selectedFile.name}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {formatBytes(selectedFile.size)} · READY TO UPLOAD
                              </p>
                            </div>
                          </div>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-9 w-9"
                            aria-label="Remove file"
                            onClick={() => {
                              setSelectedFile(null)
                              setImportError(null)
                            }}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">Uploading progress</span>
                            <span className="font-medium text-foreground">100%</span>
                          </div>
                          <Progress value={100} />
                          <p className="text-sm text-muted-foreground">
                            Upload complete. You can replace the file before analysis if needed.
                          </p>
                        </div>
                      </div>
                    )}

                    {importError ? (
                      <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                        {importError}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3">
                      <div className="grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground">
                        <Download className="size-5" />
                      </div>
                      <div>
                        <p className="font-medium text-foreground">Need a template?</p>
                        <p className="text-sm text-muted-foreground">
                          Download the correct file format before importing.
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      className="text-primary"
                      onClick={() =>
                        downloadTextFile(
                          'enrollments_template.csv',
                          'student_id,subject_code,section_code\n2025101,CC-DASTRUC21,A1\n',
                          'text/csv;charset=utf-8',
                        )
                      }
                    >
                      Download Template
                      <Download className="ml-2 size-4" />
                    </Button>
                  </div>
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                <Button variant="outline" onClick={() => setImportOpen(false)}>
                  Cancel
                </Button>
                <div className="flex items-center gap-2">
                  <Button variant="outline" onClick={() => setImportStep('select')}>
                    <ChevronLeft className="mr-2 size-4" />
                    Back
                  </Button>
                  <Button
                    onClick={() => {
                      if (!selectedFile) return
                      setImportStep('analyze')
                    }}
                    disabled={!selectedFile}
                  >
                    Analyze File
                  </Button>
                </div>
              </DialogFooter>
            </>
          ) : (
            <>
              <div data-testid="enrollments-import-modal-body" className="min-h-0 overflow-y-auto">
                <div className="space-y-6 px-6 py-6">
                  <div className="space-y-4">
                    <div className="rounded-xl border border-border bg-muted/10 p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-medium text-foreground">Validation summary</p>
                          <p className="text-sm text-muted-foreground">
                            File structure, enrollment row count, and import-readiness checks.
                          </p>
                        </div>
                        <span
                          className={cn(
                            'inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold',
                            analysis?.state === 'error'
                              ? 'bg-destructive/10 text-destructive'
                              : analysis?.state === 'warning'
                                ? 'bg-orange-500/10 text-orange-700 dark:text-orange-300'
                                : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
                          )}
                        >
                          {analysis?.state === 'error'
                            ? 'Validation errors'
                            : analysis?.state === 'warning'
                              ? 'Warnings detected'
                              : 'Ready to import'}
                        </span>
                      </div>

                      <div className="mt-5 grid gap-3 sm:grid-cols-3">
                        <div className="rounded-lg border border-border bg-background px-4 py-3">
                          <p className="text-xs font-semibold text-muted-foreground">
                            ROWS DETECTED
                          </p>
                          <p className="mt-1 text-lg font-semibold text-foreground">
                            {analysis?.rowsDetected ?? 0}
                          </p>
                        </div>
                        <div className="rounded-lg border border-border bg-background px-4 py-3">
                          <p className="text-xs font-semibold text-muted-foreground">VALID ROWS</p>
                          <p className="mt-1 text-lg font-semibold text-foreground">
                            {analysis?.validRows ?? 0}
                          </p>
                        </div>
                        <div className="rounded-lg border border-border bg-background px-4 py-3">
                          <p className="text-xs font-semibold text-muted-foreground">
                            ISSUES FOUND
                          </p>
                          <p className="mt-1 text-lg font-semibold text-foreground">
                            {(analysis?.warningCount ?? 0) + (analysis?.errorCount ?? 0)}
                          </p>
                        </div>
                      </div>

                      <div
                        className={cn(
                          'mt-5 rounded-lg border px-4 py-4',
                          analysis?.state === 'error'
                            ? 'border-destructive/30 bg-destructive/10'
                            : analysis?.state === 'warning'
                              ? 'border-orange-500/30 bg-orange-500/10'
                              : 'border-emerald-500/30 bg-emerald-500/10',
                        )}
                      >
                        <div className="flex items-start gap-3">
                          <div
                            className={cn(
                              'grid size-9 place-items-center rounded-lg',
                              analysis?.state === 'error'
                                ? 'bg-destructive/10 text-destructive'
                                : analysis?.state === 'warning'
                                  ? 'bg-orange-500/10 text-orange-700 dark:text-orange-300'
                                  : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
                            )}
                          >
                            {analysis?.state === 'error' ? (
                              <CircleAlert className="size-5" />
                            ) : analysis?.state === 'warning' ? (
                              <CircleAlert className="size-5" />
                            ) : (
                              <Check className="size-5" />
                            )}
                          </div>
                          <div className="space-y-1">
                            <p className="font-medium text-foreground">{analysis?.message}</p>
                            <ul className="space-y-1 text-sm text-muted-foreground">
                              {(analysis?.details ?? []).map((detail) => (
                                <li key={detail}>{detail}</li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl border border-border bg-background p-5">
                      <p className="font-medium text-foreground">Import details</p>
                      <div className="mt-4 space-y-4 text-sm">
                        <div className="flex items-start justify-between gap-3">
                          <span className="text-muted-foreground">Academic Year</span>
                          <span className="font-medium text-foreground">
                            {selectedAcademicYear || '-'}
                          </span>
                        </div>
                        <div className="flex items-start justify-between gap-3">
                          <span className="text-muted-foreground">Semester</span>
                          <span className="font-medium text-foreground">
                            {selectedSemester || '-'}
                          </span>
                        </div>
                        <div className="flex items-start justify-between gap-3">
                          <span className="text-muted-foreground">File name</span>
                          <span className="text-right font-medium text-foreground">
                            {selectedFile?.name ?? '-'}
                          </span>
                        </div>
                        <div className="flex items-start justify-between gap-3">
                          <span className="text-muted-foreground">File size</span>
                          <span className="font-medium text-foreground">
                            {selectedFile ? formatBytes(selectedFile.size) : '-'}
                          </span>
                        </div>
                        <div className="flex items-start justify-between gap-3">
                          <span className="text-muted-foreground">Import policy</span>
                          <span className="text-right text-muted-foreground">
                            Import is available only when required validation checks pass.
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                <Button variant="outline" onClick={() => setImportOpen(false)}>
                  Cancel
                </Button>
                <div className="flex items-center gap-2">
                  <Button variant="outline" onClick={() => setImportStep('upload')}>
                    <ChevronLeft className="mr-2 size-4" />
                    Back
                  </Button>
                  <Button onClick={importEnrollmentBatch} disabled={!canImport}>
                    Import Enrollments
                  </Button>
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={archiveOpen}
        onOpenChange={(next) => {
          setArchiveOpen(next)
          if (!next) setArchiveTarget(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
            <DialogTitle>Archive Enrollment Record?</DialogTitle>
            <DialogDescription>
              This enrollment dataset will be archived and removed from the active list. You can
              keep it for historical reference, but it will no longer appear in the default active
              view.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-xl border border-border bg-muted/10 p-4 text-sm">
            <p className="font-medium text-foreground">{archiveTarget?.academicYear ?? '-'}</p>
            <p className="text-muted-foreground">
              {archiveTarget ? `${archiveTarget.semester} · ${archiveTarget.fileName}` : ''}
            </p>
          </div>

          <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4">
            <Button variant="outline" onClick={() => setArchiveOpen(false)}>
              Cancel
            </Button>
            <Button onClick={confirmArchive} disabled={!archiveTarget}>
              Archive
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
