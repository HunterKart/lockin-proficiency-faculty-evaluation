import type { JSX } from 'react'
import { useCallback, useMemo, useState } from 'react'

import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Search,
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

import { usePageBulkSelection } from '@/hooks/use-page-bulk-selection'

type ProgramRow = {
  id: string
  name: string
  code: string
  linked?: boolean
}

type DepartmentRow = {
  id: string
  name: string
  code: string
  head: string
  linked?: boolean
  programs: ProgramRow[]
}

type DepartmentModalMode = 'add' | 'edit'

type DepartmentFormState = {
  name: string
  code: string
  head: string
  programs: ProgramRow[]
}

type DeleteTarget =
  | { kind: 'department'; departmentId: string }
  | { kind: 'program'; departmentId: string; programId: string }
  | { kind: 'draft_program'; programId: string }

const DEPARTMENT_HEAD_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Select a Faculty Head' },
  { value: 'Dr. Janette Tanquis', label: 'Dr. Janette Tanquis' },
  { value: 'Engr. Roland B. Fernandez', label: 'Engr. Roland B. Fernandez' },
  { value: 'Ms. Elna Ballista Sabornido', label: 'Ms. Elna Ballista Sabornido' },
  { value: 'Dr. Danielita Patindol', label: 'Dr. Danielita Patindol' },
  { value: 'Dr. Carmen P. Villarante', label: 'Dr. Carmen P. Villarante' },
]

const BASE_DEPARTMENTS: DepartmentRow[] = [
  {
    id: 'dept-ccs',
    name: 'College of Computer Science',
    code: 'CCS',
    head: 'Dr. Janette Tanquis',
    programs: [
      { id: 'prog-bsit', name: 'BS Information Technology', code: 'BSIT' },
      { id: 'prog-bscs', name: 'BS in Computer Science', code: 'BSCS' },
    ],
  },
  {
    id: 'dept-coe',
    name: 'College of Engineering',
    code: 'COE',
    head: 'Engr. Roland B. Fernandez',
    programs: [],
  },
  {
    id: 'dept-cte',
    name: 'College of Teacher Education',
    code: 'CTE',
    head: 'Ms. Elna Ballista Sabornido',
    programs: [],
  },
  {
    id: 'dept-shs',
    name: 'Senior High School Department',
    code: 'SHS',
    head: 'Dr. Danielita Patindol',
    linked: true,
    programs: [],
  },
  {
    id: 'dept-be',
    name: 'College of Nursing',
    code: 'BE',
    head: 'Dr. Carmen P. Villarante',
    programs: [],
  },
]

function newId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`
}

function isBlank(value: string): boolean {
  return value.trim().length === 0
}

function rowIdForDepartment(deptId: string): string {
  return `d:${deptId}`
}

function rowIdForProgram(programId: string): string {
  return `p:${programId}`
}

function SelectField(props: {
  id: string
  value: string
  onChange: (next: string) => void
  options: Array<{ value: string; label: string }>
  disabled?: boolean
}): JSX.Element {
  const { id, value, onChange, options, disabled } = props
  return (
    <div className="relative">
      <select
        id={id}
        value={value}
        disabled={disabled}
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

export default function DepartmentsProgramsPage(): JSX.Element {
  const [search, setSearch] = useState('')
  const [departments, setDepartments] = useState<DepartmentRow[]>(() => BASE_DEPARTMENTS)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [currentPage, setCurrentPage] = useState(1)
  const pageSize = 5

  const [deptModalOpen, setDeptModalOpen] = useState(false)
  const [deptModalMode, setDeptModalMode] = useState<DepartmentModalMode>('add')
  const [editingDepartmentId, setEditingDepartmentId] = useState<string | null>(null)
  const [deptForm, setDeptForm] = useState<DepartmentFormState>({ name: '', code: '', head: '', programs: [] })
  const [showValidation, setShowValidation] = useState(false)

  const [programsOpen, setProgramsOpen] = useState(false)
  const [programDraft, setProgramDraft] = useState({ name: '', code: '' })
  const [programErrors, setProgramErrors] = useState<{ name?: string; code?: string }>({})
  const [editingProgramId, setEditingProgramId] = useState<string | null>(null)

  const modalProgramIds = useMemo(() => deptForm.programs.map((p) => p.id), [deptForm.programs])
  const modalProgramSelection = usePageBulkSelection(modalProgramIds)

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null)

  const query = search.trim().toLowerCase()

  const filteredDepartments = useMemo(() => {
    if (!query) return departments
    return departments.filter((d) => {
      if (d.name.toLowerCase().includes(query)) return true
      if (d.code.toLowerCase().includes(query)) return true
      return d.programs.some((p) => p.name.toLowerCase().includes(query) || p.code.toLowerCase().includes(query))
    })
  }, [departments, query])

  const totalPages = Math.max(1, Math.ceil(filteredDepartments.length / pageSize))
  const safePage = Math.min(Math.max(1, currentPage), totalPages)

  const pagedDepartments = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filteredDepartments.slice(start, start + pageSize)
  }, [filteredDepartments, pageSize, safePage])

  const effectiveExpanded = useMemo(() => {
    const next = new Set(expanded)
    if (!query) return next
    for (const d of pagedDepartments) {
      const matchesProgram = d.programs.some((p) => p.name.toLowerCase().includes(query) || p.code.toLowerCase().includes(query))
      if (matchesProgram) next.add(d.id)
    }
    return next
  }, [expanded, pagedDepartments, query])

  const pageRowIds = useMemo(() => {
    const ids: string[] = []
    for (const d of pagedDepartments) {
      ids.push(rowIdForDepartment(d.id))
      if (effectiveExpanded.has(d.id)) {
        for (const p of d.programs) ids.push(rowIdForProgram(p.id))
      }
    }
    return ids
  }, [effectiveExpanded, pagedDepartments])

  const bulkSelection = usePageBulkSelection(pageRowIds)

  const toggleExpand = useCallback((deptId: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(deptId)) next.delete(deptId)
      else next.add(deptId)
      return next
    })
  }, [])

  const openAddDepartment = () => {
    setDeptModalMode('add')
    setEditingDepartmentId(null)
    setDeptForm({ name: '', code: '', head: '', programs: [] })
    setShowValidation(false)
    setProgramsOpen(false)
    setProgramDraft({ name: '', code: '' })
    setEditingProgramId(null)
    setProgramErrors({})
    modalProgramSelection.setSelectedIds(new Set())
    setDeptModalOpen(true)
  }

  const openEditDepartment = (dept: DepartmentRow) => {
    setDeptModalMode('edit')
    setEditingDepartmentId(dept.id)
    setDeptForm({
      name: dept.name,
      code: dept.code,
      head: dept.head,
      programs: dept.programs.map((p) => ({ ...p })),
    })
    setShowValidation(false)
    setProgramsOpen(dept.programs.length > 0)
    setProgramDraft({ name: '', code: '' })
    setEditingProgramId(null)
    setProgramErrors({})
    modalProgramSelection.setSelectedIds(new Set())
    setDeptModalOpen(true)
  }

  const validateDepartmentForm = useCallback((): { name?: string; code?: string } => {
    const errors: { name?: string; code?: string } = {}
    if (isBlank(deptForm.name)) errors.name = 'Department name is required.'
    if (isBlank(deptForm.code)) errors.code = 'Department code is required.'
    const normalizedCode = deptForm.code.trim().toUpperCase()
    const duplicate = departments.some((d) => d.code.toUpperCase() === normalizedCode && d.id !== editingDepartmentId)
    if (!errors.code && normalizedCode && duplicate) errors.code = 'Department code must be unique.'
    return errors
  }, [departments, deptForm.code, deptForm.name, editingDepartmentId])

  const validateProgramDraft = useCallback((): { name?: string; code?: string } => {
    const errors: { name?: string; code?: string } = {}
    if (isBlank(programDraft.name)) errors.name = 'Program name is required.'
    if (isBlank(programDraft.code)) errors.code = 'Program code is required.'
    const normalizedCode = programDraft.code.trim().toUpperCase()
    const duplicate = deptForm.programs.some((p) => p.code.toUpperCase() === normalizedCode && p.id !== editingProgramId)
    if (!errors.code && normalizedCode && duplicate) errors.code = 'Program code must be unique.'
    return errors
  }, [deptForm.programs, editingProgramId, programDraft.code, programDraft.name])

  const clearProgramDraft = () => {
    setEditingProgramId(null)
    setProgramDraft({ name: '', code: '' })
    setProgramErrors({})
  }

  const startEditProgram = (p: ProgramRow) => {
    setProgramsOpen(true)
    setEditingProgramId(p.id)
    setProgramDraft({ name: p.name, code: p.code })
    setProgramErrors({})
  }

  const saveProgramDraft = () => {
    const errors = validateProgramDraft()
    setProgramErrors(errors)
    if (Object.keys(errors).length > 0) return

    const nextName = programDraft.name.trim()
    const nextCode = programDraft.code.trim().toUpperCase()

    setDeptForm((prev) => {
      if (editingProgramId) {
        return {
          ...prev,
          programs: prev.programs.map((p) => (p.id === editingProgramId ? { ...p, name: nextName, code: nextCode } : p)),
        }
      }
      return {
        ...prev,
        programs: [...prev.programs, { id: newId('prog'), name: nextName, code: nextCode }],
      }
    })
    clearProgramDraft()
  }

  const requestDeleteDepartment = (dept: DepartmentRow) => {
    setDeleteTarget({ kind: 'department', departmentId: dept.id })
    setDeleteOpen(true)
  }

  const requestDeleteProgram = (deptId: string, programId: string) => {
    setDeleteTarget({ kind: 'program', departmentId: deptId, programId })
    setDeleteOpen(true)
  }

  const requestDeleteDraftProgram = (programId: string) => {
    setDeleteTarget({ kind: 'draft_program', programId })
    setDeleteOpen(true)
  }

  const deleteInfo = (() => {
    if (!deleteTarget) return null

    if (deleteTarget.kind === 'draft_program') {
      const prog = deptForm.programs.find((p) => p.id === deleteTarget.programId)
      if (!prog) return null
      return {
        title: 'Delete program?',
        name: prog.name,
        description: 'This will remove the program from the department draft. This action cannot be undone.',
        cannotDelete: false,
        onConfirm: () => {
          setDeptForm((prev) => ({ ...prev, programs: prev.programs.filter((p) => p.id !== prog.id) }))
          modalProgramSelection.setSelectedIds((prev) => {
            const next = new Set(prev)
            next.delete(prog.id)
            return next
          })
          if (editingProgramId === prog.id) clearProgramDraft()
          setDeleteOpen(false)
          setDeleteTarget(null)
        },
      }
    }

    const dept = departments.find((d) => d.id === deleteTarget.departmentId)
    if (!dept) return null

    if (deleteTarget.kind === 'department') {
      const cannotDelete = !!dept.linked || dept.programs.some((p) => p.linked)
      return {
        title: 'Delete department?',
        name: dept.name,
        description: cannotDelete
          ? 'This department is linked to existing data and cannot be deleted.'
          : 'This will remove the department and its programs. This action cannot be undone.',
        cannotDelete,
        onConfirm: () => {
          setDepartments((prev) => prev.filter((d) => d.id !== dept.id))
          setDeleteOpen(false)
          setDeleteTarget(null)
        },
      }
    }

    const prog = dept.programs.find((p) => p.id === deleteTarget.programId)
    if (!prog) return null
    const cannotDelete = !!dept.linked || !!prog.linked
    return {
      title: 'Delete program?',
      name: prog.name,
      description: cannotDelete
        ? 'This program is linked to existing data and cannot be deleted.'
        : 'This will remove the program from the department. This action cannot be undone.',
      cannotDelete,
      onConfirm: () => {
        setDepartments((prev) =>
          prev.map((d) => (d.id === dept.id ? { ...d, programs: d.programs.filter((p) => p.id !== prog.id) } : d)),
        )
        setDeleteOpen(false)
        setDeleteTarget(null)
      },
    }
  })()

  const submitDepartment = () => {
    setShowValidation(true)
    const errors = validateDepartmentForm()
    if (Object.keys(errors).length > 0) return

    const nextName = deptForm.name.trim()
    const nextCode = deptForm.code.trim().toUpperCase()
    const nextPrograms = deptForm.programs.map((p) => ({ ...p, name: p.name.trim(), code: p.code.trim().toUpperCase() }))

    setDepartments((prev) => {
      if (deptModalMode === 'edit' && editingDepartmentId) {
        return prev.map((d) =>
          d.id === editingDepartmentId
            ? { ...d, name: nextName, code: nextCode, head: deptForm.head, programs: nextPrograms }
            : d,
        )
      }
      return [{ id: newId('dept'), name: nextName, code: nextCode, head: deptForm.head, programs: nextPrograms }, ...prev]
    })
    setDeptModalOpen(false)
  }

  const deptErrors = validateDepartmentForm()
  const canSubmit = Object.keys(deptErrors).length === 0

  const pageStart = filteredDepartments.length === 0 ? 0 : (safePage - 1) * pageSize + 1
  const pageEnd = Math.min(filteredDepartments.length, (safePage - 1) * pageSize + pageSize)

  const pageButtons = useMemo(() => {
    const max = 5
    if (totalPages <= max) return Array.from({ length: totalPages }, (_, i) => i + 1)
    const around = [1, safePage - 1, safePage, safePage + 1, totalPages].filter((p) => p >= 1 && p <= totalPages)
    return Array.from(new Set(around)).sort((a, b) => a - b)
  }, [safePage, totalPages])

  return (
    <section aria-label="University setup departments and programs" className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground">UNIVERSITY SET UP</p>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">Departments &amp; Programs</h2>
          <p className="text-sm text-muted-foreground">
            Manage academic hierarchy, departments, and associated programs.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled>
            <Upload className="mr-2 size-4" />
            Import
          </Button>
          <Button size="sm" onClick={openAddDepartment}>
            <Plus className="mr-2 size-4" />
            Add Department
          </Button>
        </div>
      </header>

      <div className="rounded-xl border border-border bg-background p-4">
        <div className="flex items-center gap-3">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setCurrentPage(1)
              }}
              placeholder="Search by department or program..."
              aria-label="Search by department or program"
              className="pl-9"
            />
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <input
                  ref={bulkSelection.selectAllRef}
                  type="checkbox"
                  aria-label="Select all"
                  className="h-4 w-4 rounded border-border bg-background"
                  checked={bulkSelection.allSelectedOnPage}
                  disabled={bulkSelection.headerDisabled}
                  onChange={(e) => bulkSelection.toggleAllOnPage(e.currentTarget.checked)}
                />
              </TableHead>
              <TableHead className="text-xs font-semibold text-primary">NAME</TableHead>
              <TableHead className="w-32 text-xs font-semibold text-primary">CODE</TableHead>
              <TableHead className="text-xs font-semibold text-primary">DEPARTMENT HEAD</TableHead>
              <TableHead className="w-28 text-right text-xs font-semibold text-primary">ACTION</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pagedDepartments.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="p-8 text-center text-sm text-muted-foreground">
                  No matching departments found.
                </TableCell>
              </TableRow>
            ) : (
              pagedDepartments.flatMap((dept) => {
                const deptRow: JSX.Element = (
                  <TableRow key={dept.id} className="bg-muted/10">
                    <TableCell>
                      <input
                        type="checkbox"
                        aria-label={`Select department ${dept.name}`}
                        className="h-4 w-4 rounded border-border bg-background"
                        checked={bulkSelection.selectedIds.has(rowIdForDepartment(dept.id))}
                        onChange={(e) => bulkSelection.toggleOne(rowIdForDepartment(dept.id), e.currentTarget.checked)}
                      />
                    </TableCell>
                    <TableCell className="font-medium text-foreground">
                      <div className="inline-flex items-center gap-2">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          aria-label={effectiveExpanded.has(dept.id) ? 'Collapse department' : 'Expand department'}
                          onClick={() => toggleExpand(dept.id)}
                        >
                          <ChevronRight
                            className={
                              effectiveExpanded.has(dept.id)
                                ? 'size-4 rotate-90 transition-transform duration-200'
                                : 'size-4 transition-transform duration-200'
                            }
                          />
                        </Button>
                        <span>{dept.name}</span>
                        <span className="inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                          DEPT
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="font-medium text-foreground">{dept.code}</TableCell>
                    <TableCell className="text-muted-foreground">{dept.head || '—'}</TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8"
                          aria-label="Edit department"
                          onClick={() => openEditDepartment(dept)}
                        >
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-destructive"
                          aria-label="Delete department"
                          onClick={() => requestDeleteDepartment(dept)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                )

                if (!effectiveExpanded.has(dept.id) || dept.programs.length === 0) return [deptRow]

                const programRows = dept.programs.map((prog) => (
                  <TableRow key={prog.id}>
                    <TableCell>
                      <input
                        type="checkbox"
                        aria-label={`Select program ${prog.name}`}
                        className="h-4 w-4 rounded border-border bg-background"
                        checked={bulkSelection.selectedIds.has(rowIdForProgram(prog.id))}
                        onChange={(e) => bulkSelection.toggleOne(rowIdForProgram(prog.id), e.currentTarget.checked)}
                      />
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      <div className="flex items-center gap-2 pl-9">
                        <span className="text-foreground">{prog.name}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{prog.code}</TableCell>
                    <TableCell className="text-muted-foreground">—</TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8"
                          aria-label="Edit program"
                          onClick={() => {
                            openEditDepartment(dept)
                            window.setTimeout(() => startEditProgram(prog), 0)
                          }}
                        >
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-destructive"
                          aria-label="Delete program"
                          onClick={() => requestDeleteProgram(dept.id, prog.id)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))

                return [deptRow, ...programRows]
              })
            )}
          </TableBody>
        </Table>

        <div className="flex items-center justify-between border-t border-border px-4 py-3">
          <p className="text-xs text-muted-foreground">
            {filteredDepartments.length === 0
              ? 'Showing 0 results'
              : `Showing ${pageStart} to ${pageEnd} of ${filteredDepartments.length} results`}
          </p>
          <div className="flex items-center gap-1">
            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8"
              disabled={safePage <= 1}
              aria-label="Previous"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="size-4" />
            </Button>

            {pageButtons.map((p) => (
              <Button
                key={p}
                size="icon"
                variant={p === safePage ? 'default' : 'outline'}
                className="h-8 w-8"
                aria-label={`Page ${p}`}
                onClick={() => setCurrentPage(p)}
              >
                {p}
              </Button>
            ))}

            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8"
              disabled={safePage >= totalPages}
              aria-label="Next"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      </div>

      <Dialog
        open={deptModalOpen}
        onOpenChange={(next) => {
          setDeptModalOpen(next)
          if (!next) {
            setShowValidation(false)
            setProgramsOpen(false)
            clearProgramDraft()
            modalProgramSelection.setSelectedIds(new Set())
          }
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{deptModalMode === 'edit' ? 'Edit Department & Program' : 'Add Department & Program'}</DialogTitle>
            <DialogDescription>
              Provide the details to {deptModalMode === 'edit' ? 'update' : 'create'} an academic department.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="departmentName">
                  Department Name <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="departmentName"
                  value={deptForm.name}
                  onChange={(e) => setDeptForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g., College of Computer Science"
                />
                <div className="min-h-4">
                  {showValidation && deptErrors.name && <p className="text-xs text-destructive">{deptErrors.name}</p>}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="departmentCode">
                  Department Code <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="departmentCode"
                  value={deptForm.code}
                  onChange={(e) => setDeptForm((p) => ({ ...p, code: e.target.value }))}
                  placeholder="e.g., CCS"
                />
                <div className="min-h-4">
                  {showValidation && deptErrors.code && <p className="text-xs text-destructive">{deptErrors.code}</p>}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="departmentHead">Head of Department</Label>
              <SelectField
                id="departmentHead"
                value={deptForm.head}
                onChange={(next) => setDeptForm((p) => ({ ...p, head: next }))}
                options={DEPARTMENT_HEAD_OPTIONS}
              />
            </div>

            <button
              type="button"
              className="w-full border-t border-border pt-3 text-center text-sm font-semibold text-primary"
              onClick={() => setProgramsOpen((v) => !v)}
            >
              <span className="inline-flex items-center justify-center gap-2">
                Add Programs(Optional)
                <ChevronDown
                  className={
                    programsOpen ? 'size-4 rotate-180 transition-transform duration-200' : 'size-4 transition-transform duration-200'
                  }
                />
              </span>
            </button>

            {programsOpen && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_220px_auto] sm:items-end">
                  <div className="space-y-2">
                    <Label htmlFor="programName">Programs</Label>
                    <Input
                      id="programName"
                      value={programDraft.name}
                      onChange={(e) => setProgramDraft((p) => ({ ...p, name: e.target.value }))}
                      placeholder="Program Name"
                    />
                    <div className="min-h-4">
                      {programErrors.name && <p className="text-xs text-destructive">{programErrors.name}</p>}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="programCode">Code</Label>
                    <Input
                      id="programCode"
                      value={programDraft.code}
                      onChange={(e) => setProgramDraft((p) => ({ ...p, code: e.target.value }))}
                      placeholder="e.g., BSCS"
                    />
                    <div className="min-h-4">
                      {programErrors.code && <p className="text-xs text-destructive">{programErrors.code}</p>}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="h-5" aria-hidden />
                    <div className="flex items-center gap-2">
                      <Button type="button" size="sm" className="h-11" onClick={saveProgramDraft}>
                        {editingProgramId ? 'Update' : 'Add'}
                      </Button>
                      {editingProgramId && (
                        <Button type="button" size="sm" variant="ghost" className="h-11" onClick={clearProgramDraft}>
                          Cancel
                        </Button>
                      )}
                    </div>
                    <div className="min-h-4" aria-hidden />
                  </div>
                </div>

                <div className="overflow-hidden rounded-xl border border-border bg-muted/10">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-10">
                          <input
                            ref={modalProgramSelection.selectAllRef}
                            type="checkbox"
                            aria-label="Select all programs"
                            className="h-4 w-4 rounded border-border bg-background"
                            checked={modalProgramSelection.allSelectedOnPage}
                            disabled={modalProgramSelection.headerDisabled}
                            onChange={(e) => modalProgramSelection.toggleAllOnPage(e.currentTarget.checked)}
                          />
                        </TableHead>
                        <TableHead className="text-xs font-semibold text-primary">Program Name</TableHead>
                        <TableHead className="text-xs font-semibold text-primary">Program Code</TableHead>
                        <TableHead className="text-right text-xs font-semibold text-primary">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {deptForm.programs.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={4} className="p-4 text-center text-sm text-muted-foreground">
                            No programs added.
                          </TableCell>
                        </TableRow>
                      ) : (
                        deptForm.programs.map((p) => (
                          <TableRow key={p.id}>
                            <TableCell>
                              <input
                                type="checkbox"
                                aria-label={`Select program ${p.name}`}
                                className="h-4 w-4 rounded border-border bg-background"
                                checked={modalProgramSelection.selectedIds.has(p.id)}
                                onChange={(e) => modalProgramSelection.toggleOne(p.id, e.currentTarget.checked)}
                              />
                            </TableCell>
                            <TableCell className="text-sm text-foreground">{p.name}</TableCell>
                            <TableCell className="text-sm text-muted-foreground">{p.code}</TableCell>
                            <TableCell className="text-right">
                              <div className="inline-flex items-center gap-1">
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-8 w-8"
                                  aria-label="Edit program"
                                  onClick={() => startEditProgram(p)}
                                >
                                  <Pencil className="size-4" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-8 w-8 text-destructive"
                                  aria-label="Delete program"
                                  onClick={() => requestDeleteDraftProgram(p.id)}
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
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeptModalOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={submitDepartment} disabled={!canSubmit}>
              {deptModalMode === 'edit' ? 'Save Changes' : 'Add Department'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteOpen}
        onOpenChange={(next) => {
          setDeleteOpen(next)
          if (!next) setDeleteTarget(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{deleteInfo?.title ?? 'Delete?'}</DialogTitle>
            <DialogDescription>{deleteInfo?.description ?? ''}</DialogDescription>
          </DialogHeader>
          <div className="rounded-xl border border-border bg-muted/10 p-4 text-sm">
            <p className="font-medium text-foreground">{deleteInfo?.name ?? '—'}</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteInfo?.cannotDelete ?? true}
              onClick={() => deleteInfo?.onConfirm()}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
