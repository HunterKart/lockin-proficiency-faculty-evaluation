import type { JSX } from 'react'
import { useMemo, useState } from 'react'

import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Download,
  FileSpreadsheet,
  Loader2,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { usePageBulkSelection } from '@/hooks/use-page-bulk-selection'

type UiState = 'loaded' | 'loading' | 'error'

type DepartmentCode = 'CCS' | 'CBA' | 'CHTM' | 'SHS'

type SubjectRow = {
  id: string
  courseCode: string
  descriptiveTitle: string
  departmentCode: DepartmentCode
}

type SubjectModalMode = 'add' | 'edit'

type ImportStep = 'upload' | 'ready' | 'review' | 'complete'

type ImportValidationState =
  | { status: 'idle' }
  | { status: 'validating'; progress: number }
  | {
      status: 'validated'
      totalRows: number
      invalidRows: number
    }
  | { status: 'upload_error'; message: string }

type SubjectFormState = {
  courseCode: string
  descriptiveTitle: string
  departmentCode: DepartmentCode | ''
}

type ImportPreviewRow = {
  index: number
  courseCode: string
  descriptiveTitle: string
  departmentCode: string
  isValid: boolean
  errorReason?: string
}

const DEPARTMENT_FILTERS: Array<{ value: DepartmentCode | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'CCS', label: 'CCS' },
  { value: 'CBA', label: 'CBA' },
  { value: 'CHTM', label: 'CHTM' },
  { value: 'SHS', label: 'SHS' },
]

const DEPARTMENT_OPTIONS: Array<{ value: DepartmentCode | ''; label: string }> = [
  { value: '', label: 'Select department' },
  { value: 'CCS', label: 'College of Computer Science' },
  { value: 'CBA', label: 'College of Business Administration' },
  { value: 'CHTM', label: 'College of Hospitality and Tourism Management' },
  { value: 'SHS', label: 'Senior High School' },
]

const BASE_SUBJECTS: SubjectRow[] = [
  {
    id: 'SUBJ-001',
    courseCode: 'ENGL 100',
    descriptiveTitle: 'Communication Arts',
    departmentCode: 'CCS',
  },
  {
    id: 'SUBJ-002',
    courseCode: 'ST 101',
    descriptiveTitle: 'Living in the IT Era',
    departmentCode: 'CCS',
  },
  {
    id: 'SUBJ-003',
    courseCode: 'MATH 100',
    descriptiveTitle: 'College Mathematics',
    departmentCode: 'CCS',
  },
  {
    id: 'SUBJ-004',
    courseCode: 'PSYCH 101',
    descriptiveTitle: 'Understanding the Self',
    departmentCode: 'CCS',
  },
  {
    id: 'SUBJ-005',
    courseCode: 'CC-COMPROG11',
    descriptiveTitle: 'Computer Programming 1',
    departmentCode: 'CCS',
  },
]

const MOCK_SUBJECTS: SubjectRow[] = Array.from({ length: 24 }, (_, index) => {
  const base = BASE_SUBJECTS[index % BASE_SUBJECTS.length]
  if (index < BASE_SUBJECTS.length) return base
  return {
    ...base,
    id: `${base.id}-${String(index + 1).padStart(2, '0')}`,
    courseCode: `${base.courseCode}${index % 2 === 0 ? '' : ''}`,
  }
})

const IMPORT_PREVIEW_ROWS: ImportPreviewRow[] = [
  {
    index: 1,
    courseCode: 'ENGL 100',
    descriptiveTitle: 'Communication Arts',
    departmentCode: 'CCS',
    isValid: true,
  },
  {
    index: 2,
    courseCode: 'ST 101',
    descriptiveTitle: 'Living in the IT Era',
    departmentCode: 'CCS',
    isValid: true,
  },
  {
    index: 3,
    courseCode: '545',
    descriptiveTitle: 'College Mathematics',
    departmentCode: 'CCS',
    isValid: false,
    errorReason: 'Invalid format',
  },
  {
    index: 4,
    courseCode: 'PSYCH 101',
    descriptiveTitle: 'Understanding the Self',
    departmentCode: 'CCS',
    isValid: true,
  },
  {
    index: 5,
    courseCode: 'CC-COMPROG11',
    descriptiveTitle: 'Computer Programming 1',
    departmentCode: 'CCS',
    isValid: true,
  },
]

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const val = bytes / 1024 ** idx
  return `${val.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`
}

function isAllowedImportFile(file: File): boolean {
  const name = file.name.toLowerCase()
  return name.endsWith('.csv') || name.endsWith('.xls') || name.endsWith('.xlsx')
}

function downloadTextFile(
  filename: string,
  contents: string,
  type = 'text/plain;charset=utf-8',
): void {
  const blob = new Blob([contents], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function emptySubjectForm(): SubjectFormState {
  return {
    courseCode: '',
    descriptiveTitle: '',
    departmentCode: '',
  }
}

function SelectField(props: {
  id: string
  value: string
  onChange: (next: string) => void
  options: Array<{ value: string; label: string }>
}): JSX.Element {
  const { id, value, onChange, options } = props
  return (
    <div className="relative">
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="flex h-11 w-full appearance-none rounded-md border border-input bg-background px-4 pr-10 text-sm text-foreground shadow-sm transition placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
    </div>
  )
}

function FilterMenu<T extends string>(props: {
  label: string
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (next: T) => void
}): JSX.Element {
  const { label, value, options, onChange } = props
  const selected = options.find((o) => o.value === value)?.label ?? 'All'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" className="h-9 gap-1">
          <span className="text-muted-foreground">{label}:</span>
          <span className="text-foreground">{selected}</span>
          <ChevronDown className="ml-1 size-4 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {options.map((o) => (
          <DropdownMenuItem key={o.value} onSelect={() => onChange(o.value)}>
            {o.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export default function SubjectsPage(): JSX.Element {
  const uiState: UiState = 'loaded'

  const [search, setSearch] = useState('')
  const [departmentFilter, setDepartmentFilter] = useState<DepartmentCode | 'all'>('all')
  const [page, setPage] = useState(1)

  const [subjectModalOpen, setSubjectModalOpen] = useState(false)
  const [subjectModalMode, setSubjectModalMode] = useState<SubjectModalMode>('add')
  const [subjectEditingId, setSubjectEditingId] = useState<string | null>(null)
  const [subjectForm, setSubjectForm] = useState<SubjectFormState>(() => emptySubjectForm())
  const [savePending, setSavePending] = useState(false)
  const [showValidation, setShowValidation] = useState(false)

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<SubjectRow | null>(null)

  const [importOpen, setImportOpen] = useState(false)
  const [importStep, setImportStep] = useState<ImportStep>('upload')
  const [importDragging, setImportDragging] = useState(false)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importValidation, setImportValidation] = useState<ImportValidationState>({
    status: 'idle',
  })
  const [importPending, setImportPending] = useState(false)

  const pageSize = 5

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    return MOCK_SUBJECTS.filter((row) => {
      if (departmentFilter !== 'all' && row.departmentCode !== departmentFilter) return false
      if (!query) return true
      return (
        row.courseCode.toLowerCase().includes(query) ||
        row.descriptiveTitle.toLowerCase().includes(query)
      )
    })
  }, [departmentFilter, search])

  const totalResults = filtered.length
  const totalPages = Math.max(1, Math.ceil(totalResults / pageSize))
  const safePage = Math.min(page, totalPages)

  const pageItems = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, safePage])

  const pageItemIds = useMemo(() => pageItems.map((row) => row.id), [pageItems])
  const bulkSelection = usePageBulkSelection(pageItemIds, { disabled: uiState !== 'loaded' })

  const rangeLabel = useMemo(() => {
    if (totalResults === 0) return 'Showing 0 results'
    const from = (safePage - 1) * pageSize + 1
    const to = Math.min(safePage * pageSize, totalResults)
    return `Showing ${from} to ${to} of ${totalResults} results`
  }, [safePage, totalResults])

  const resetToFirstPage = () => setPage(1)

  const openImportSubjects = () => {
    setImportOpen(true)
    setImportStep('upload')
    setImportFile(null)
    setImportDragging(false)
    setImportPending(false)
    setImportValidation({ status: 'idle' })
  }

  const clearImportFile = () => {
    setImportFile(null)
    setImportStep('upload')
    setImportValidation({ status: 'idle' })
  }

  const selectImportFile = (file: File) => {
    const maxBytes = 10 * 1024 * 1024
    if (!isAllowedImportFile(file)) {
      setImportFile(null)
      setImportStep('upload')
      setImportValidation({
        status: 'upload_error',
        message: 'Unsupported file type. Please upload CSV, XLS, or XLSX.',
      })
      return
    }
    if (file.size > maxBytes) {
      setImportFile(null)
      setImportStep('upload')
      setImportValidation({
        status: 'upload_error',
        message: 'File is too large. Max file size is 10MB.',
      })
      return
    }
    setImportFile(file)
    setImportStep('ready')
    setImportValidation({ status: 'idle' })
  }

  const startValidation = () => {
    if (!importFile) return
    setImportStep('review')
    setImportValidation({ status: 'validating', progress: 40 })
    window.setTimeout(() => {
      setImportValidation({ status: 'validating', progress: 100 })
      window.setTimeout(() => {
        const hasErrors =
          importFile.name.toLowerCase().includes('error') ||
          importFile.name.toLowerCase().includes('template')
        setImportValidation({ status: 'validated', totalRows: 150, invalidRows: hasErrors ? 1 : 0 })
      }, 250)
    }, 650)
  }

  const finishImport = () => {
    if (importPending) return
    setImportPending(true)
    window.setTimeout(() => {
      setImportPending(false)
      setImportStep('complete')
    }, 650)
  }

  const openAddSubject = () => {
    setSubjectModalMode('add')
    setSubjectEditingId(null)
    setSubjectForm(emptySubjectForm())
    setSavePending(false)
    setShowValidation(false)
    setSubjectModalOpen(true)
  }

  const openEditSubject = (row: SubjectRow) => {
    setSubjectModalMode('edit')
    setSubjectEditingId(row.id)
    setSubjectForm({
      courseCode: row.courseCode,
      descriptiveTitle: row.descriptiveTitle,
      departmentCode: row.departmentCode,
    })
    setSavePending(false)
    setShowValidation(false)
    setSubjectModalOpen(true)
  }

  const openDelete = (row: SubjectRow) => {
    setDeleteTarget(row)
    setDeleteOpen(true)
  }

  const confirmDelete = () => {
    setDeleteOpen(false)
    setDeleteTarget(null)
  }

  const duplicateCourseCode = useMemo(() => {
    const normalized = subjectForm.courseCode.trim().toLowerCase()
    if (!normalized) return false
    return MOCK_SUBJECTS.some((s) => {
      if (subjectModalMode === 'edit' && s.id === subjectEditingId) return false
      return s.courseCode.trim().toLowerCase() === normalized
    })
  }, [subjectEditingId, subjectForm.courseCode, subjectModalMode])

  const requiredErrors = useMemo(() => {
    const errors: Partial<Record<keyof SubjectFormState, string>> = {}
    if (!subjectForm.courseCode.trim()) errors.courseCode = 'Course code is required.'
    if (!subjectForm.descriptiveTitle.trim())
      errors.descriptiveTitle = 'Descriptive title is required.'
    if (!subjectForm.departmentCode) errors.departmentCode = 'Department is required.'
    if (subjectForm.courseCode.trim() && duplicateCourseCode)
      errors.courseCode = 'This course code already exists.'
    return errors
  }, [
    duplicateCourseCode,
    subjectForm.courseCode,
    subjectForm.departmentCode,
    subjectForm.descriptiveTitle,
  ])

  const canSubmit = Object.keys(requiredErrors).length === 0 && !savePending

  return (
    <section aria-label="University setup subjects management" className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground">
            UNIVERSITY SET UP
          </p>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            Subject Management
          </h2>
          <p className="text-sm text-muted-foreground">
            Review and organize the official subject prospectus for the current academic year.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={openImportSubjects}>
            <Upload className="mr-2 size-4" />
            Import Subject
          </Button>
          <Button size="sm" onClick={openAddSubject}>
            <Plus className="mr-2 size-4" />
            Add Subject
          </Button>
        </div>
      </header>

      <div className="rounded-xl border border-border bg-background p-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-sm">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                resetToFirstPage()
              }}
              placeholder="Search by course code or title..."
              aria-label="Search subjects"
              className="h-9 pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <FilterMenu
              label="Department"
              value={departmentFilter}
              options={DEPARTMENT_FILTERS}
              onChange={(next) => {
                setDepartmentFilter(next)
                resetToFirstPage()
              }}
            />
            <Button
              size="icon"
              variant="outline"
              className="h-9 w-9"
              aria-label="More filters"
              onClick={() => undefined}
            >
              <SlidersHorizontal className="size-4" />
            </Button>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">
                <input
                  ref={bulkSelection.selectAllRef}
                  type="checkbox"
                  className="size-4 rounded border-border align-middle"
                  aria-label="Select all"
                  checked={bulkSelection.allSelectedOnPage}
                  disabled={bulkSelection.headerDisabled}
                  onChange={(e) => {
                    bulkSelection.toggleAllOnPage(e.currentTarget.checked)
                  }}
                />
              </TableHead>
              <TableHead className="text-xs font-semibold text-primary">COURSE CODE</TableHead>
              <TableHead className="text-xs font-semibold text-primary">
                DESCRIPTIVE TITLE
              </TableHead>
              <TableHead className="text-xs font-semibold text-primary">DEPARTMENT</TableHead>
              <TableHead className="text-right text-xs font-semibold text-primary">
                ACTION
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {uiState === 'loading' ? (
              <TableRow>
                <TableCell colSpan={5} className="p-6 text-center text-sm text-muted-foreground">
                  Loading subjects...
                </TableCell>
              </TableRow>
            ) : uiState === 'error' ? (
              <TableRow>
                <TableCell colSpan={5} className="p-6 text-center text-sm text-destructive">
                  Unable to load subjects.
                </TableCell>
              </TableRow>
            ) : pageItems.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="p-6 text-center text-sm text-muted-foreground">
                  No matching subjects found.
                </TableCell>
              </TableRow>
            ) : (
              pageItems.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <input
                      type="checkbox"
                      className="size-4 rounded border-border align-middle"
                      aria-label={`Select subject ${row.courseCode}`}
                      checked={bulkSelection.selectedIds.has(row.id)}
                      onChange={(e) => {
                        bulkSelection.toggleOne(row.id, e.currentTarget.checked)
                      }}
                    />
                  </TableCell>
                  <TableCell className="font-medium text-foreground">{row.courseCode}</TableCell>
                  <TableCell className="text-muted-foreground">{row.descriptiveTitle}</TableCell>
                  <TableCell className="text-muted-foreground">{row.departmentCode}</TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`Edit subject ${row.courseCode}`}
                        onClick={() => openEditSubject(row)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`Delete subject ${row.courseCode}`}
                        onClick={() => openDelete(row)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>

        <div className="flex flex-col gap-3 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">{rangeLabel}</p>
          <div className="flex items-center justify-end gap-1">
            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
            >
              <ChevronLeft className="size-4" />
            </Button>

            {[1, 2, 3]
              .filter((p) => p <= totalPages)
              .map((p) => (
                <Button
                  key={p}
                  size="icon"
                  variant={p === safePage ? 'default' : 'outline'}
                  className="h-8 w-8"
                  onClick={() => setPage(p)}
                  aria-label={`Page ${p}`}
                >
                  {p}
                </Button>
              ))}

            {totalPages > 3 && <span className="px-1 text-xs text-muted-foreground">…</span>}

            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Next page"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      </div>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete subject?</DialogTitle>
            <DialogDescription>
              This is a soft delete. You can restore this subject later from archived records.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
            <p className="font-medium text-foreground">{deleteTarget?.courseCode}</p>
            <p className="text-muted-foreground">{deleteTarget?.descriptiveTitle}</p>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={confirmDelete}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={subjectModalOpen}
        onOpenChange={(next) => {
          if (!next) {
            setSavePending(false)
            setShowValidation(false)
          }
          setSubjectModalOpen(next)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {subjectModalMode === 'edit' ? 'Edit Subject' : 'Add New Subject'}
            </DialogTitle>
            <DialogDescription>
              Enter the details for the subject prospectus entry.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="courseCode">
                Course Code <span className="text-destructive">*</span>
              </Label>
              <Input
                id="courseCode"
                value={subjectForm.courseCode}
                onChange={(e) =>
                  setSubjectForm((prev) => ({ ...prev, courseCode: e.target.value }))
                }
                placeholder="e.g., ENGL 100"
              />
              {showValidation && requiredErrors.courseCode && (
                <p className="text-xs text-destructive">{requiredErrors.courseCode}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="descriptiveTitle">
                Descriptive Title <span className="text-destructive">*</span>
              </Label>
              <Input
                id="descriptiveTitle"
                value={subjectForm.descriptiveTitle}
                onChange={(e) =>
                  setSubjectForm((prev) => ({ ...prev, descriptiveTitle: e.target.value }))
                }
                placeholder="e.g., Introduction to Programming"
              />
              {showValidation && requiredErrors.descriptiveTitle && (
                <p className="text-xs text-destructive">{requiredErrors.descriptiveTitle}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="departmentCode">
                Department <span className="text-destructive">*</span>
              </Label>
              <SelectField
                id="departmentCode"
                value={subjectForm.departmentCode}
                onChange={(next) =>
                  setSubjectForm((prev) => ({
                    ...prev,
                    departmentCode: next as DepartmentCode | '',
                  }))
                }
                options={DEPARTMENT_OPTIONS}
              />
              {showValidation && requiredErrors.departmentCode && (
                <p className="text-xs text-destructive">{requiredErrors.departmentCode}</p>
              )}
            </div>
          </div>

          <DialogFooter className="sm:justify-between">
            <Button
              variant="ghost"
              onClick={() => setSubjectModalOpen(false)}
              disabled={savePending}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (!canSubmit) {
                  setShowValidation(true)
                  return
                }
                setSavePending(true)
                window.setTimeout(() => {
                  setSavePending(false)
                  setSubjectModalOpen(false)
                }, 650)
              }}
              disabled={!canSubmit}
            >
              {savePending && <Loader2 className="mr-2 size-4 animate-spin" />}
              {subjectModalMode === 'edit' ? 'Save Changes' : 'Add Subject'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={importOpen}
        onOpenChange={(next) => {
          if (!next) {
            setImportStep('upload')
            setImportFile(null)
            setImportDragging(false)
            setImportPending(false)
            setImportValidation({ status: 'idle' })
          }
          setImportOpen(next)
        }}
      >
        <DialogContent className={importStep === 'complete' ? 'sm:max-w-md' : 'sm:max-w-3xl'}>
          {importStep === 'upload' || importStep === 'ready' ? (
            <>
              <DialogHeader>
                <DialogTitle>Import Subjects</DialogTitle>
                <DialogDescription>
                  Upload your CSV or XLSX file to bulk add subjects to the university prospectus.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                {!importFile ? (
                  <div
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter' && e.key !== ' ') return
                      const input = document.getElementById(
                        'import-subjects-file',
                      ) as HTMLInputElement | null
                      input?.click()
                    }}
                    onClick={() => {
                      const input = document.getElementById(
                        'import-subjects-file',
                      ) as HTMLInputElement | null
                      input?.click()
                    }}
                    onDragOver={(e) => {
                      e.preventDefault()
                      setImportDragging(true)
                    }}
                    onDragLeave={() => setImportDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault()
                      setImportDragging(false)
                      const dropped = e.dataTransfer.files?.[0]
                      if (dropped) selectImportFile(dropped)
                    }}
                    className={
                      importDragging
                        ? 'animate-in fade-in-0 slide-in-from-top-1 rounded-xl border border-dashed border-primary bg-primary/5 p-10 text-center transition'
                        : 'animate-in fade-in-0 slide-in-from-top-1 rounded-xl border border-dashed border-border bg-muted/10 p-10 text-center transition'
                    }
                    aria-label="Upload CSV/XLSX"
                  >
                    <div className="mx-auto flex max-w-md flex-col items-center gap-3">
                      <div className="grid size-12 place-items-center rounded-full bg-primary/10 text-primary">
                        <Upload className="size-6" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-foreground">
                          Click to upload or drag and drop
                        </p>
                        <p className="text-xs text-muted-foreground">
                          CSV, XLS, or XLSX files only (Max. 10MB)
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="animate-in fade-in-0 slide-in-from-top-1">
                    <div className="flex items-center justify-between rounded-xl border border-border bg-background p-4">
                      <div className="flex items-center gap-3">
                        <div className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
                          <FileSpreadsheet className="size-5" />
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-foreground">{importFile.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {formatBytes(importFile.size)} · READY TO UPLOAD
                          </p>
                        </div>
                      </div>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-9 w-9"
                        aria-label="Remove file"
                        onClick={clearImportFile}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>
                )}

                <input
                  id="import-subjects-file"
                  type="file"
                  accept=".csv,.xls,.xlsx"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) selectImportFile(f)
                    e.currentTarget.value = ''
                  }}
                />

                {importValidation.status === 'upload_error' && (
                  <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                    {importValidation.message}
                  </div>
                )}

                <div className="flex items-center justify-between rounded-xl border border-border bg-muted/10 p-4">
                  <div className="flex items-center gap-3">
                    <div className="grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground">
                      <Download className="size-5" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-foreground">Need a template?</p>
                      <p className="text-xs text-muted-foreground">
                        Use our pre-formatted file to ensure correct data mapping.
                      </p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-primary"
                    onClick={() =>
                      downloadTextFile(
                        'subject_import_template.csv',
                        'course_code,descriptive_title,department\n',
                        'text/csv;charset=utf-8',
                      )
                    }
                  >
                    Download Template
                    <Download className="ml-2 size-4" />
                  </Button>
                </div>
              </div>

              <DialogFooter className="sm:justify-between">
                <Button variant="outline" onClick={() => setImportOpen(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={startValidation}
                  disabled={!importFile || importValidation.status === 'upload_error'}
                >
                  Upload & Preview
                  <ChevronRight className="ml-2 size-4" />
                </Button>
              </DialogFooter>
            </>
          ) : importStep === 'review' ? (
            <>
              <DialogHeader>
                <DialogTitle>Import Subject</DialogTitle>
                <DialogDescription>
                  Review and validate your data before importing.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted/10 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    <div className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
                      <FileSpreadsheet className="size-5" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-foreground">
                        {importFile?.name ?? '—'}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {importFile ? `${formatBytes(importFile.size)} · ` : ''}
                        {importValidation.status === 'validated'
                          ? `${importValidation.totalRows} rows detected`
                          : 'Analyzing file...'}
                      </p>
                    </div>
                  </div>

                  <div className="w-full max-w-xs space-y-2 sm:text-right">
                    <div className="flex items-center justify-between text-xs text-muted-foreground sm:justify-end sm:gap-2">
                      <span className="hidden sm:inline">Analysis</span>
                      <span className="font-medium text-foreground">
                        {importValidation.status === 'validated' ? 'Complete' : 'In progress'}
                      </span>
                      <span>
                        {importValidation.status === 'validating'
                          ? `${importValidation.progress}%`
                          : importValidation.status === 'validated'
                            ? '100%'
                            : '—'}
                      </span>
                    </div>
                    <Progress
                      value={
                        importValidation.status === 'validating'
                          ? importValidation.progress
                          : importValidation.status === 'validated'
                            ? 100
                            : 0
                      }
                    />
                  </div>
                </div>

                {importValidation.status === 'validated' && importValidation.invalidRows > 0 && (
                  <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4">
                    <div className="flex items-start gap-3">
                      <div className="grid size-9 place-items-center rounded-full bg-destructive/15 text-destructive">
                        <CircleAlert className="size-5" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-destructive">
                          Found {importValidation.invalidRows} error in your file
                        </p>
                        <p className="text-xs text-muted-foreground">
                          These rows will be skipped during import unless fixed. You can edit the
                          CSV and re-upload, or process only valid rows.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold text-foreground">Data Preview (Rows 1–5)</p>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                          Valid
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <span className="inline-flex items-center rounded-full bg-destructive/15 px-2 py-0.5 text-[10px] font-semibold text-destructive">
                          Invalid
                        </span>
                      </span>
                    </div>
                  </div>

                  <div className="overflow-hidden rounded-xl border border-border bg-muted/10">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-10 text-xs font-semibold text-primary">
                            #
                          </TableHead>
                          <TableHead className="text-xs font-semibold text-primary">
                            COURSE CODE
                          </TableHead>
                          <TableHead className="text-xs font-semibold text-primary">
                            DESCRIPTIVE TITLE
                          </TableHead>
                          <TableHead className="text-xs font-semibold text-primary">
                            DEPARTMENT
                          </TableHead>
                          <TableHead className="text-right text-xs font-semibold text-primary">
                            ACTION
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {IMPORT_PREVIEW_ROWS.map((r) => {
                          const rowClasses = r.isValid ? '' : 'bg-destructive/5'
                          return (
                            <TableRow key={r.index} className={rowClasses}>
                              <TableCell className="text-xs text-muted-foreground">
                                {r.index}
                              </TableCell>
                              <TableCell className="font-medium text-foreground">
                                <div className="inline-flex items-center gap-2">
                                  <span className={r.isValid ? '' : 'text-destructive'}>
                                    {r.courseCode}
                                  </span>
                                  {r.isValid ? (
                                    <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                                      Valid
                                    </span>
                                  ) : (
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <span className="inline-flex cursor-help items-center rounded-full bg-destructive/15 px-2 py-0.5 text-[10px] font-semibold text-destructive">
                                          Invalid Format
                                        </span>
                                      </TooltipTrigger>
                                      <TooltipContent sideOffset={6}>
                                        {r.errorReason ?? 'Invalid row'}
                                      </TooltipContent>
                                    </Tooltip>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="text-muted-foreground">
                                {r.descriptiveTitle}
                              </TableCell>
                              <TableCell className="text-muted-foreground">
                                {r.departmentCode}
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="inline-flex items-center gap-1">
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-8 w-8"
                                    aria-label="Edit row"
                                    disabled
                                  >
                                    <Pencil className="size-4" />
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-8 w-8"
                                    aria-label="Remove row"
                                    disabled
                                  >
                                    <Trash2 className="size-4" />
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>

                    <div className="flex items-center justify-between border-t border-border px-4 py-3">
                      <p className="text-xs text-muted-foreground">Showing 1 to 5 of 24 results</p>
                      <div className="flex items-center gap-1">
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-8 w-8"
                          disabled
                          aria-label="Previous"
                        >
                          <ChevronLeft className="size-4" />
                        </Button>
                        <Button size="icon" className="h-8 w-8" disabled aria-label="Page 1">
                          1
                        </Button>
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-8 w-8"
                          disabled
                          aria-label="Page 2"
                        >
                          2
                        </Button>
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-8 w-8"
                          disabled
                          aria-label="Page 3"
                        >
                          3
                        </Button>
                        <span className="px-1 text-xs text-muted-foreground">…</span>
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-8 w-8"
                          disabled
                          aria-label="Next"
                        >
                          <ChevronRight className="size-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
                <Button
                  variant="ghost"
                  className="justify-start px-0 text-destructive hover:bg-transparent hover:text-destructive/90"
                  onClick={clearImportFile}
                >
                  <Trash2 className="mr-2 size-4" />
                  Discard File
                </Button>

                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    variant="outline"
                    onClick={() => setImportOpen(false)}
                    disabled={importPending}
                  >
                    Cancel
                  </Button>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span>
                        <Button
                          onClick={finishImport}
                          disabled={
                            importValidation.status !== 'validated' ||
                            importPending ||
                            importValidation.totalRows - importValidation.invalidRows <= 0
                          }
                        >
                          {importPending && <Loader2 className="mr-2 size-4 animate-spin" />}
                          Process Valid Rows Only
                        </Button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent sideOffset={6}>
                      {importValidation.status === 'validated'
                        ? `${importValidation.invalidRows} row with error will be skipped. ${importValidation.totalRows - importValidation.invalidRows} subjects will be imported.`
                        : 'Waiting for validation to complete.'}
                    </TooltipContent>
                  </Tooltip>
                </div>
              </div>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Import Complete</DialogTitle>
              </DialogHeader>

              <div className="space-y-4 text-center">
                <div className="mx-auto grid size-14 place-items-center rounded-full bg-primary/10 text-primary">
                  <Check className="size-7" />
                </div>

                <div className="space-y-1">
                  <p className="text-lg font-semibold text-foreground">Success!</p>
                  <p className="text-sm text-muted-foreground">
                    {importValidation.status === 'validated'
                      ? `${importValidation.totalRows - importValidation.invalidRows} subjects successfully imported.`
                      : 'Subjects successfully imported.'}
                  </p>
                </div>

                {importValidation.status === 'validated' && importValidation.invalidRows > 0 && (
                  <div className="rounded-xl border border-orange-500/30 bg-orange-500/10 p-4 text-center">
                    <p className="text-sm font-semibold text-orange-700 dark:text-orange-300">
                      {importValidation.invalidRows} invalid row
                      {importValidation.invalidRows === 1 ? '' : 's'} was skipped
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      You can download an error report to review these records and fix any issues
                      for a future import.
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-3"
                      onClick={() =>
                        downloadTextFile(
                          'import_subjects_error_report.csv',
                          'row,course_code,error\n3,545,Invalid format\n',
                          'text/csv;charset=utf-8',
                        )
                      }
                    >
                      Download Error Report (CSV)
                      <Download className="ml-2 size-4" />
                    </Button>
                  </div>
                )}
              </div>

              <DialogFooter>
                <Button
                  className="w-full"
                  onClick={() => {
                    setImportOpen(false)
                    setImportStep('upload')
                    setImportFile(null)
                    setImportValidation({ status: 'idle' })
                  }}
                >
                  Go to Subject List
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}
