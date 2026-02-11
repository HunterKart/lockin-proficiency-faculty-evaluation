import type { JSX } from 'react'
import { useMemo, useState } from 'react'

import { ChevronDown, ChevronLeft, ChevronRight, Loader2, Pencil, Plus, Search, SlidersHorizontal, Trash2, Upload } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

type UiState = 'loaded' | 'loading' | 'error'

type DepartmentCode = 'CCS' | 'CBA' | 'CHTM' | 'SHS'

type SubjectRow = {
  id: string
  courseCode: string
  descriptiveTitle: string
  departmentCode: DepartmentCode
}

type SubjectModalMode = 'add' | 'edit'

type SubjectFormState = {
  courseCode: string
  descriptiveTitle: string
  departmentCode: DepartmentCode | ''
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
  { id: 'SUBJ-001', courseCode: 'ENGL 100', descriptiveTitle: 'Communication Arts', departmentCode: 'CCS' },
  { id: 'SUBJ-002', courseCode: 'ST 101', descriptiveTitle: 'Living in the IT Era', departmentCode: 'CCS' },
  { id: 'SUBJ-003', courseCode: 'MATH 100', descriptiveTitle: 'College Mathematics', departmentCode: 'CCS' },
  { id: 'SUBJ-004', courseCode: 'PSYCH 101', descriptiveTitle: 'Understanding the Self', departmentCode: 'CCS' },
  { id: 'SUBJ-005', courseCode: 'CC-COMPROG11', descriptiveTitle: 'Computer Programming 1', departmentCode: 'CCS' },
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

  const rangeLabel = useMemo(() => {
    if (totalResults === 0) return 'Showing 0 results'
    const from = (safePage - 1) * pageSize + 1
    const to = Math.min(safePage * pageSize, totalResults)
    return `Showing ${from} to ${to} of ${totalResults} results`
  }, [safePage, totalResults])

  const resetToFirstPage = () => setPage(1)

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
    if (!subjectForm.descriptiveTitle.trim()) errors.descriptiveTitle = 'Descriptive title is required.'
    if (!subjectForm.departmentCode) errors.departmentCode = 'Department is required.'
    if (subjectForm.courseCode.trim() && duplicateCourseCode) errors.courseCode = 'This course code already exists.'
    return errors
  }, [duplicateCourseCode, subjectForm.courseCode, subjectForm.departmentCode, subjectForm.descriptiveTitle])

  const canSubmit = Object.keys(requiredErrors).length === 0 && !savePending

  return (
    <section aria-label="University setup subjects management" className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground">UNIVERSITY SET UP</p>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">Subject Management</h2>
          <p className="text-sm text-muted-foreground">
            Review and organize the official subject prospectus for the current academic year.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => undefined}>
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
            <Button size="icon" variant="outline" className="h-9 w-9" aria-label="More filters" onClick={() => undefined}>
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
                <input type="checkbox" className="size-4 rounded border-border align-middle" aria-label="Select all subjects" />
              </TableHead>
              <TableHead className="text-xs font-semibold text-primary">COURSE CODE</TableHead>
              <TableHead className="text-xs font-semibold text-primary">DESCRIPTIVE TITLE</TableHead>
              <TableHead className="text-xs font-semibold text-primary">DEPARTMENT</TableHead>
              <TableHead className="text-right text-xs font-semibold text-primary">ACTION</TableHead>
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
                    <input type="checkbox" className="size-4 rounded border-border align-middle" aria-label={`Select subject ${row.courseCode}`} />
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

            {[1, 2, 3].filter((p) => p <= totalPages).map((p) => (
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
            <DialogDescription>This is a soft delete. You can restore this subject later from archived records.</DialogDescription>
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
            <DialogTitle>{subjectModalMode === 'edit' ? 'Edit Subject' : 'Add New Subject'}</DialogTitle>
            <DialogDescription>Enter the details for the subject prospectus entry.</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="courseCode">
                Course Code <span className="text-destructive">*</span>
              </Label>
              <Input
                id="courseCode"
                value={subjectForm.courseCode}
                onChange={(e) => setSubjectForm((prev) => ({ ...prev, courseCode: e.target.value }))}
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
                onChange={(e) => setSubjectForm((prev) => ({ ...prev, descriptiveTitle: e.target.value }))}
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
                onChange={(next) => setSubjectForm((prev) => ({ ...prev, departmentCode: next as DepartmentCode | '' }))}
                options={DEPARTMENT_OPTIONS}
              />
              {showValidation && requiredErrors.departmentCode && (
                <p className="text-xs text-destructive">{requiredErrors.departmentCode}</p>
              )}
            </div>
          </div>

          <DialogFooter className="sm:justify-between">
            <Button variant="ghost" onClick={() => setSubjectModalOpen(false)} disabled={savePending}>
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
    </section>
  )
}
