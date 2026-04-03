import type { JSX } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'

import {
  Check,
  ChevronRight,
  CircleAlert,
  Download,
  FileSpreadsheet,
  Loader2,
  Pencil,
  Plus,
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

type UiState = 'loaded' | 'loading' | 'error'

type SubjectRow = {
  id: string
  courseCode: string
  descriptiveTitle: string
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
}

type ImportPreviewRow = {
  index: number
  courseCode: string
  descriptiveTitle: string
  isValid: boolean
  errorReason?: string
}

const BASE_SUBJECTS: SubjectRow[] = [
  {
    id: 'SUBJ-001',
    courseCode: 'ENGL 100',
    descriptiveTitle: 'Communication Arts',
  },
  {
    id: 'SUBJ-002',
    courseCode: 'ST 101',
    descriptiveTitle: 'Living in the IT Era',
  },
  {
    id: 'SUBJ-003',
    courseCode: 'MATH 100',
    descriptiveTitle: 'College Mathematics',
  },
  {
    id: 'SUBJ-004',
    courseCode: 'PSYCH 101',
    descriptiveTitle: 'Understanding the Self',
  },
  {
    id: 'SUBJ-005',
    courseCode: 'CC-COMPROG11',
    descriptiveTitle: 'Computer Programming 1',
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
    isValid: true,
  },
  {
    index: 2,
    courseCode: 'ST 101',
    descriptiveTitle: 'Living in the IT Era',
    isValid: true,
  },
  {
    index: 3,
    courseCode: '545',
    descriptiveTitle: 'College Mathematics',
    isValid: false,
    errorReason: 'Invalid format',
  },
  {
    index: 4,
    courseCode: 'PSYCH 101',
    descriptiveTitle: 'Understanding the Self',
    isValid: true,
  },
  {
    index: 5,
    courseCode: 'CC-COMPROG11',
    descriptiveTitle: 'Computer Programming 1',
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
  }
}

export default function SubjectsPage(): JSX.Element {
  const timeoutIdsRef = useRef<number[]>([])
  const [uiState] = useState<UiState>('loaded')

  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const debouncedSearch = useDebouncedValue(search, 250)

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

  const registerTimeout = (callback: () => void, delayMs: number): number => {
    const timeoutId = window.setTimeout(() => {
      timeoutIdsRef.current = timeoutIdsRef.current.filter((id) => id !== timeoutId)
      callback()
    }, delayMs)

    timeoutIdsRef.current.push(timeoutId)
    return timeoutId
  }

  useEffect(() => {
    return () => {
      timeoutIdsRef.current.forEach((timeoutId) => window.clearTimeout(timeoutId))
      timeoutIdsRef.current = []
    }
  }, [])

  const filtered = useMemo(() => {
    const query = debouncedSearch.trim().toLowerCase()
    return MOCK_SUBJECTS.filter((row) => {
      if (!query) return true
      return (
        row.courseCode.toLowerCase().includes(query) ||
        row.descriptiveTitle.toLowerCase().includes(query)
      )
    })
  }, [debouncedSearch])

  const totalResults = filtered.length
  const totalPages = Math.max(1, Math.ceil(totalResults / pageSize))
  const safePage = Math.min(page, totalPages)

  const pageItems = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, pageSize, safePage])

  const pageItemIds = useMemo(() => pageItems.map((row) => row.id), [pageItems])
  const bulkSelection = usePageBulkSelection(pageItemIds, { disabled: uiState !== 'loaded' })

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
    registerTimeout(() => {
      setImportValidation({ status: 'validating', progress: 100 })
      registerTimeout(() => {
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
    registerTimeout(() => {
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
    if (subjectForm.courseCode.trim() && duplicateCourseCode)
      errors.courseCode = 'This course code already exists.'
    return errors
  }, [duplicateCourseCode, subjectForm.courseCode, subjectForm.descriptiveTitle])

  const canSubmit = Object.keys(requiredErrors).length === 0 && !savePending

  return (
    <section aria-label="University setup subjects management" className="space-y-6">
      <PageSectionIntro
        eyebrow="University Setup"
        title="Subjects"
        description="Maintain the subject catalog that feeds offerings, setup imports, and later evaluation assignment records."
        actions={
          <>
            <Button variant="outline" onClick={openImportSubjects}>
              <Upload className="mr-2 size-4" />
              Import subject
            </Button>
            <Button onClick={openAddSubject}>
              <Plus className="mr-2 size-4" />
              Add subject
            </Button>
          </>
        }
      />

      <FiltersToolbar
        search={
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                resetToFirstPage()
              }}
              placeholder="Search by course code or title"
              aria-label="Search subjects"
              className="pl-9"
            />
          </div>
        }
        filters={null}
      />

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">
                <Checkbox
                  ref={bulkSelection.selectAllRef}
                  aria-label="Select all"
                  checked={bulkSelection.allSelectedOnPage}
                  disabled={bulkSelection.headerDisabled}
                  onChange={(e) => {
                    bulkSelection.toggleAllOnPage(e.currentTarget.checked)
                  }}
                />
              </TableHead>
              <TableHead>Course Code</TableHead>
              <TableHead>Descriptive Title</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {uiState === 'loading' ? (
              <TableRow>
                <TableCell colSpan={4} className="p-6 text-center text-sm text-muted-foreground">
                  Loading subjects...
                </TableCell>
              </TableRow>
            ) : uiState === 'error' ? (
              <TableRow>
                <TableCell colSpan={4} className="p-6 text-center text-sm text-destructive">
                  Unable to load subjects.
                </TableCell>
              </TableRow>
            ) : pageItems.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="p-6 text-center text-sm text-muted-foreground">
                  No matching subjects found.
                </TableCell>
              </TableRow>
            ) : (
              pageItems.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <Checkbox
                      aria-label={`Select subject ${row.courseCode}`}
                      checked={bulkSelection.selectedIds.has(row.id)}
                      onChange={(e) => {
                        bulkSelection.toggleOne(row.id, e.currentTarget.checked)
                      }}
                    />
                  </TableCell>
                  <TableCell className="font-medium text-foreground">{row.courseCode}</TableCell>
                  <TableCell className="text-muted-foreground">{row.descriptiveTitle}</TableCell>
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

        <div className="border-t border-border px-4 py-3">
          <TablePagination
            pagination={{
              page: safePage,
              pageSize,
              totalItems: totalResults,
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

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
            <DialogTitle>Delete subject?</DialogTitle>
            <DialogDescription>
              This is a soft delete. You can restore this subject later from archived records.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
            <p className="font-medium text-foreground">{deleteTarget?.courseCode}</p>
            <p className="text-muted-foreground">{deleteTarget?.descriptiveTitle}</p>
          </div>

          <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4">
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
          <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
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
          </div>

          <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4 sm:justify-between">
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
                registerTimeout(() => {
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
        <DialogContent
          className={
            importStep === 'complete'
              ? 'sm:max-w-md'
              : importStep === 'review'
                ? 'max-h-[calc(100vh-2rem)] max-w-[calc(100vw-2rem)] overflow-hidden sm:max-w-5xl lg:max-w-[70rem] grid-rows-[auto_minmax(0,1fr)_auto]'
                : 'sm:max-w-3xl'
          }
        >
          {importStep === 'upload' || importStep === 'ready' ? (
            <>
              <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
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
                        'course_code,descriptive_title\n',
                        'text/csv;charset=utf-8',
                      )
                    }
                  >
                    Download Template
                    <Download className="ml-2 size-4" />
                  </Button>
                </div>
              </div>

              <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4 sm:justify-between">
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
              <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
                <DialogTitle>Import Subject</DialogTitle>
                <DialogDescription>
                  Review and validate your data before importing.
                </DialogDescription>
              </DialogHeader>

              <div
                data-testid="subjects-import-review-body"
                className="min-h-0 space-y-4 overflow-y-auto pr-2"
              >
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
                    <Table className="min-w-[44rem]">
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

                    <div className="border-t border-border bg-background px-4 py-3">
                      <TablePagination
                        pagination={{
                          page: 1,
                          pageSize: Math.max(IMPORT_PREVIEW_ROWS.length, 1),
                          totalItems: IMPORT_PREVIEW_ROWS.length,
                          totalPages: IMPORT_PREVIEW_ROWS.length > 0 ? 1 : 0,
                        }}
                        onPageChange={() => {}}
                        onPageSizeChange={() => {}}
                        pageSizeOptions={[Math.max(IMPORT_PREVIEW_ROWS.length, 1)]}
                        showFirstLastButtons={false}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="-mx-6 -mb-6 flex flex-col gap-3 border-t px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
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
              <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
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

              <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4">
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
