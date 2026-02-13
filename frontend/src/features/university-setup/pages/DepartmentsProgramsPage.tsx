import type { JSX } from 'react'
import { useCallback, useMemo, useState } from 'react'

import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Loader2,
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
import { Progress } from '@/components/ui/progress'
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

type ImportKind = 'departments' | 'programs' | 'combined'

type ImportStep = 'select' | 'upload' | 'review' | 'complete'

type ImportValidationState =
  | { status: 'idle' }
  | { status: 'upload_error'; message: string }
  | { status: 'validating'; progress: number }
  | {
      status: 'validated'
      progress: 100
      totalRows: number
      validRows: number
      invalidRows: number
    }

type ImportPreviewRow = {
  index: number
  isValid: boolean
  error?: string
  departmentName?: string
  departmentCode?: string
  departmentHead?: string
  programName?: string
  programCode?: string
  targetDepartment?: string
}

type DepartmentFormState = {
  name: string
  code: string
  head: string
  programs: ProgramRow[]
}

type DeleteTarget =
  | { kind: 'department'; departmentId: string }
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

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / Math.pow(1024, idx)
  return `${value.toFixed(value >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`
}

function isAllowedImportFile(file: File): boolean {
  const allowed = ['.csv', '.xls', '.xlsx']
  const name = file.name.toLowerCase()
  const okExt = allowed.some((ext) => name.endsWith(ext))
  const maxBytes = 10 * 1024 * 1024
  return okExt && file.size <= maxBytes
}

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 500)
}

const IMPORT_KIND_OPTIONS: Array<{
  kind: ImportKind
  title: string
  description: string
}> = [
  {
    kind: 'departments',
    title: 'Departments Only',
    description: 'Perfect for setting up high-level academic units without adding programs yet.',
  },
  {
    kind: 'programs',
    title: 'Programs Only',
    description:
      'Use this to add specific degree programs to your existing departments already in the system.',
  },
  {
    kind: 'combined',
    title: 'Departments & Programs',
    description: 'Bulk import your complete academic hierarchy in a single process.',
  },
]

const IMPORT_TEMPLATES: Record<ImportKind, { filename: string; headers: string }> = {
  departments: {
    filename: 'departments_template.csv',
    headers: 'department_name,department_code,department_head\n',
  },
  programs: {
    filename: 'programs_template.csv',
    headers: 'program_name,program_code,target_department\n',
  },
  combined: {
    filename: 'department_programs_template.csv',
    headers: 'department_name,department_code,program_name,program_code,department_head\n',
  },
}

const IMPORT_PREVIEW_ROWS: Record<ImportKind, ImportPreviewRow[]> = {
  departments: [
    {
      index: 1,
      isValid: true,
      departmentName: 'College of Computer Studies',
      departmentCode: 'CCS',
      departmentHead: 'Dr. Janette Tanquis',
    },
    {
      index: 2,
      isValid: true,
      departmentName: 'College of Engineering',
      departmentCode: 'COE',
      departmentHead: 'Engr. Roland B. Fernandez',
    },
    {
      index: 3,
      isValid: false,
      departmentName: 'College of Engineering',
      departmentCode: 'COE',
      departmentHead: 'Engr. Roland B. Fernandez',
      error: 'Department code already exists.',
    },
    {
      index: 4,
      isValid: true,
      departmentName: 'College of Nursing',
      departmentCode: 'CON',
      departmentHead: 'Dr. Carmen P. Villarante',
    },
    {
      index: 5,
      isValid: true,
      departmentName: 'College of Arts and Sciences',
      departmentCode: 'CAS',
      departmentHead: '',
    },
  ],
  programs: [
    {
      index: 1,
      isValid: true,
      programName: 'BS in Computer Science',
      programCode: 'BSCS',
      targetDepartment: 'College of Computer Studies',
    },
    {
      index: 2,
      isValid: false,
      programName: 'BS in Civil Engineering',
      programCode: 'BSCE',
      targetDepartment: 'Engineering Dept.',
      error: 'Target department not found.',
    },
    {
      index: 3,
      isValid: true,
      programName: 'BS in Information Technology',
      programCode: 'BSIT',
      targetDepartment: 'College of Computer Studies',
    },
    {
      index: 4,
      isValid: true,
      programName: 'Bachelor of Elementary Education',
      programCode: 'BEED',
      targetDepartment: 'College of Teacher Education',
    },
    {
      index: 5,
      isValid: true,
      programName: 'BS in Nursing',
      programCode: 'BSN',
      targetDepartment: 'College of Nursing',
    },
  ],
  combined: [
    {
      index: 1,
      isValid: true,
      departmentName: 'College of Computer Studies',
      departmentCode: 'CCS',
      programName: 'BSIT',
      programCode: 'BSIT',
      departmentHead: 'Dr. Janette Tanquis',
    },
    {
      index: 2,
      isValid: true,
      departmentName: 'Senior High School Department',
      departmentCode: 'SHS',
      programName: 'ABM',
      programCode: 'ABM',
      departmentHead: 'Dr. Danielita Patindol',
    },
    {
      index: 3,
      isValid: false,
      departmentName: 'College of Teacher Education',
      departmentCode: 'CTE',
      programName: 'BEED',
      programCode: 'BEED',
      departmentHead: 'Ms. Elna Ballista Sabornido',
      error: 'Duplicate program code detected.',
    },
    {
      index: 4,
      isValid: true,
      departmentName: 'College of Nursing',
      departmentCode: 'CON',
      programName: 'BSN',
      programCode: 'BSN',
      departmentHead: 'Dr. Carmen P. Villarante',
    },
    {
      index: 5,
      isValid: true,
      departmentName: 'College of Engineering',
      departmentCode: 'COE',
      programName: 'BSCHE',
      programCode: 'BSCHE',
      departmentHead: 'Engr. Roland B. Fernandez',
    },
  ],
}

function isBlank(value: string): boolean {
  return value.trim().length === 0
}

function rowIdForDepartment(deptId: string): string {
  return `d:${deptId}`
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

  const [importOpen, setImportOpen] = useState(false)
  const [importStep, setImportStep] = useState<ImportStep>('select')
  const [importKind, setImportKind] = useState<ImportKind | null>(null)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importDragging, setImportDragging] = useState(false)
  const [importPending, setImportPending] = useState(false)
  const [importValidation, setImportValidation] = useState<ImportValidationState>({
    status: 'idle',
  })

  const [deptModalOpen, setDeptModalOpen] = useState(false)
  const [deptModalMode, setDeptModalMode] = useState<DepartmentModalMode>('add')
  const [editingDepartmentId, setEditingDepartmentId] = useState<string | null>(null)
  const [deptForm, setDeptForm] = useState<DepartmentFormState>({
    name: '',
    code: '',
    head: '',
    programs: [],
  })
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
      return d.programs.some(
        (p) => p.name.toLowerCase().includes(query) || p.code.toLowerCase().includes(query),
      )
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
      const matchesProgram = d.programs.some(
        (p) => p.name.toLowerCase().includes(query) || p.code.toLowerCase().includes(query),
      )
      if (matchesProgram) next.add(d.id)
    }
    return next
  }, [expanded, pagedDepartments, query])

  const pageRowIds = useMemo(() => {
    return pagedDepartments.map((d) => rowIdForDepartment(d.id))
  }, [pagedDepartments])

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
    const duplicate = departments.some(
      (d) => d.code.toUpperCase() === normalizedCode && d.id !== editingDepartmentId,
    )
    if (!errors.code && normalizedCode && duplicate) errors.code = 'Department code must be unique.'
    return errors
  }, [departments, deptForm.code, deptForm.name, editingDepartmentId])

  const validateProgramDraft = useCallback((): { name?: string; code?: string } => {
    const errors: { name?: string; code?: string } = {}
    if (isBlank(programDraft.name)) errors.name = 'Program name is required.'
    if (isBlank(programDraft.code)) errors.code = 'Program code is required.'
    const normalizedCode = programDraft.code.trim().toUpperCase()
    const duplicate = deptForm.programs.some(
      (p) => p.code.toUpperCase() === normalizedCode && p.id !== editingProgramId,
    )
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
          programs: prev.programs.map((p) =>
            p.id === editingProgramId ? { ...p, name: nextName, code: nextCode } : p,
          ),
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

  const requestDeleteDraftProgram = (programId: string) => {
    setDeleteTarget({ kind: 'draft_program', programId })
    setDeleteOpen(true)
  }

  const resetImportState = () => {
    setImportStep('select')
    setImportKind(null)
    setImportFile(null)
    setImportDragging(false)
    setImportPending(false)
    setImportValidation({ status: 'idle' })
  }

  const openImportFlow = () => {
    resetImportState()
    setImportOpen(true)
  }

  const clearImportFile = () => {
    setImportFile(null)
    setImportValidation({ status: 'idle' })
  }

  const selectImportFile = (file: File) => {
    if (!isAllowedImportFile(file)) {
      setImportFile(null)
      setImportValidation({
        status: 'upload_error',
        message: 'Invalid file. Please upload a CSV, XLS, or XLSX file (Max. 10MB).',
      })
      return
    }
    setImportFile(file)
    setImportValidation({ status: 'idle' })
  }

  const startValidation = () => {
    if (!importFile || !importKind) return
    setImportPending(true)
    setImportStep('review')
    setImportValidation({ status: 'validating', progress: 35 })
    window.setTimeout(() => {
      const rows = IMPORT_PREVIEW_ROWS[importKind]
      const validRows = rows.filter((r) => r.isValid).length
      const invalidRows = rows.length - validRows
      setImportValidation({
        status: 'validated',
        progress: 100,
        totalRows: rows.length,
        validRows,
        invalidRows,
      })
      setImportPending(false)
    }, 650)
  }

  const finishImport = () => {
    setImportStep('complete')
  }

  const importTitle = useMemo(() => {
    if (importKind === 'departments') return 'Import Departments'
    if (importKind === 'programs') return 'Import Programs'
    if (importKind === 'combined') return 'Import Departments & Programs'
    return 'Import'
  }, [importKind])

  const deleteInfo = (() => {
    if (!deleteTarget) return null

    if (deleteTarget.kind === 'draft_program') {
      const prog = deptForm.programs.find((p) => p.id === deleteTarget.programId)
      if (!prog) return null
      return {
        title: 'Delete program?',
        name: prog.name,
        description:
          'This will remove the program from the department draft. This action cannot be undone.',
        cannotDelete: false,
        onConfirm: () => {
          setDeptForm((prev) => ({
            ...prev,
            programs: prev.programs.filter((p) => p.id !== prog.id),
          }))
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

    return null
  })()

  const submitDepartment = () => {
    setShowValidation(true)
    const errors = validateDepartmentForm()
    if (Object.keys(errors).length > 0) return

    const nextName = deptForm.name.trim()
    const nextCode = deptForm.code.trim().toUpperCase()
    const nextPrograms = deptForm.programs.map((p) => ({
      ...p,
      name: p.name.trim(),
      code: p.code.trim().toUpperCase(),
    }))

    setDepartments((prev) => {
      if (deptModalMode === 'edit' && editingDepartmentId) {
        return prev.map((d) =>
          d.id === editingDepartmentId
            ? { ...d, name: nextName, code: nextCode, head: deptForm.head, programs: nextPrograms }
            : d,
        )
      }
      return [
        {
          id: newId('dept'),
          name: nextName,
          code: nextCode,
          head: deptForm.head,
          programs: nextPrograms,
        },
        ...prev,
      ]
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
    const around = [1, safePage - 1, safePage, safePage + 1, totalPages].filter(
      (p) => p >= 1 && p <= totalPages,
    )
    return Array.from(new Set(around)).sort((a, b) => a - b)
  }, [safePage, totalPages])

  return (
    <section aria-label="University setup departments and programs" className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground">
            UNIVERSITY SET UP
          </p>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            Departments &amp; Programs
          </h2>
          <p className="text-sm text-muted-foreground">
            Manage academic hierarchy, departments, and associated programs.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={openImportFlow}>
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
              <TableHead className="w-28 text-right text-xs font-semibold text-primary">
                ACTION
              </TableHead>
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
                  <TableRow
                    key={dept.id}
                    className="cursor-pointer bg-muted/10"
                    tabIndex={0}
                    onClick={() => toggleExpand(dept.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        toggleExpand(dept.id)
                      }
                    }}
                  >
                    <TableCell>
                      <input
                        type="checkbox"
                        aria-label={`Select department ${dept.name}`}
                        className="h-4 w-4 rounded border-border bg-background"
                        checked={bulkSelection.selectedIds.has(rowIdForDepartment(dept.id))}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          bulkSelection.toggleOne(
                            rowIdForDepartment(dept.id),
                            e.currentTarget.checked,
                          )
                        }
                      />
                    </TableCell>
                    <TableCell className="font-medium text-foreground">
                      <div className="inline-flex items-center gap-2">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          aria-label={
                            effectiveExpanded.has(dept.id)
                              ? 'Collapse department'
                              : 'Expand department'
                          }
                          onClick={(e) => {
                            e.stopPropagation()
                            toggleExpand(dept.id)
                          }}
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
                          onClick={(e) => {
                            e.stopPropagation()
                            openEditDepartment(dept)
                          }}
                        >
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-destructive"
                          aria-label="Delete department"
                          onClick={(e) => {
                            e.stopPropagation()
                            requestDeleteDepartment(dept)
                          }}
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
                      <div className="h-4 w-4" aria-hidden />
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      <div className="flex items-center gap-2 pl-9">
                        <span className="text-foreground">{prog.name}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{prog.code}</TableCell>
                    <TableCell className="text-muted-foreground">—</TableCell>
                    <TableCell className="text-right">
                      <div className="h-8" aria-hidden />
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
            <DialogTitle>
              {deptModalMode === 'edit' ? 'Edit Department & Program' : 'Add Department & Program'}
            </DialogTitle>
            <DialogDescription>
              Provide the details to {deptModalMode === 'edit' ? 'update' : 'create'} an academic
              department.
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
                  {showValidation && deptErrors.name && (
                    <p className="text-xs text-destructive">{deptErrors.name}</p>
                  )}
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
                  {showValidation && deptErrors.code && (
                    <p className="text-xs text-destructive">{deptErrors.code}</p>
                  )}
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
                    programsOpen
                      ? 'size-4 rotate-180 transition-transform duration-200'
                      : 'size-4 transition-transform duration-200'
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
                      {programErrors.name && (
                        <p className="text-xs text-destructive">{programErrors.name}</p>
                      )}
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
                      {programErrors.code && (
                        <p className="text-xs text-destructive">{programErrors.code}</p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="h-5" aria-hidden />
                    <div className="flex items-center gap-2">
                      <Button type="button" size="sm" className="h-11" onClick={saveProgramDraft}>
                        {editingProgramId ? 'Update' : 'Add'}
                      </Button>
                      {editingProgramId && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-11"
                          onClick={clearProgramDraft}
                        >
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
                            onChange={(e) =>
                              modalProgramSelection.toggleAllOnPage(e.currentTarget.checked)
                            }
                          />
                        </TableHead>
                        <TableHead className="text-xs font-semibold text-primary">
                          Program Name
                        </TableHead>
                        <TableHead className="text-xs font-semibold text-primary">
                          Program Code
                        </TableHead>
                        <TableHead className="text-right text-xs font-semibold text-primary">
                          Action
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {deptForm.programs.length === 0 ? (
                        <TableRow>
                          <TableCell
                            colSpan={4}
                            className="p-4 text-center text-sm text-muted-foreground"
                          >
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
                                onChange={(e) =>
                                  modalProgramSelection.toggleOne(p.id, e.currentTarget.checked)
                                }
                              />
                            </TableCell>
                            <TableCell className="text-sm text-foreground">{p.name}</TableCell>
                            <TableCell className="text-sm text-muted-foreground">
                              {p.code}
                            </TableCell>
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

      <Dialog
        open={importOpen}
        onOpenChange={(next) => {
          if (!next) resetImportState()
          setImportOpen(next)
        }}
      >
        <DialogContent
          className={
            importStep === 'complete'
              ? 'sm:max-w-md'
              : importStep === 'select'
                ? 'sm:max-w-lg'
                : 'sm:max-w-3xl'
          }
        >
          {importStep === 'select' ? (
            <>
              <DialogHeader>
                <DialogTitle>What would you like to import?</DialogTitle>
                <DialogDescription>Choose the type of academic data to onboard.</DialogDescription>
              </DialogHeader>

              <div className="space-y-3">
                {IMPORT_KIND_OPTIONS.map((opt) => {
                  const selected = importKind === opt.kind
                  return (
                    <button
                      key={opt.kind}
                      type="button"
                      onClick={() => setImportKind(opt.kind)}
                      className={
                        selected
                          ? 'flex w-full items-start justify-between gap-4 rounded-xl border border-primary bg-primary/5 p-4 text-left transition'
                          : 'flex w-full items-start justify-between gap-4 rounded-xl border border-border bg-background p-4 text-left transition hover:bg-muted/10'
                      }
                    >
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-foreground">{opt.title}</p>
                        <p className="text-xs text-muted-foreground">{opt.description}</p>
                      </div>
                      <div
                        className={
                          selected
                            ? 'grid size-7 place-items-center rounded-full bg-primary text-primary-foreground'
                            : 'grid size-7 place-items-center rounded-full border border-border text-muted-foreground'
                        }
                        aria-hidden
                      >
                        {selected && <Check className="size-4" />}
                      </div>
                    </button>
                  )
                })}
              </div>

              <DialogFooter className="sm:justify-between">
                <Button variant="outline" onClick={() => setImportOpen(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={() => {
                    if (!importKind) return
                    setImportStep('upload')
                  }}
                  disabled={!importKind}
                >
                  Next
                  <ChevronRight className="ml-2 size-4" />
                </Button>
              </DialogFooter>
            </>
          ) : importStep === 'upload' ? (
            <>
              <DialogHeader>
                <DialogTitle>{importTitle}</DialogTitle>
                <DialogDescription>
                  Upload your CSV or XLSX file to import academic data.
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
                        'import-dept-prog-file',
                      ) as HTMLInputElement | null
                      input?.click()
                    }}
                    onClick={() => {
                      const input = document.getElementById(
                        'import-dept-prog-file',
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
                  id="import-dept-prog-file"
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
                    disabled={!importKind}
                    onClick={() => {
                      if (!importKind) return
                      const tpl = IMPORT_TEMPLATES[importKind]
                      downloadTextFile(tpl.filename, tpl.headers, 'text/csv;charset=utf-8')
                    }}
                  >
                    Download Template
                    <Download className="ml-2 size-4" />
                  </Button>
                </div>
              </div>

              <DialogFooter className="sm:justify-between">
                <Button
                  variant="outline"
                  onClick={() => {
                    setImportStep('select')
                    setImportFile(null)
                    setImportValidation({ status: 'idle' })
                  }}
                >
                  Cancel
                </Button>
                <Button
                  onClick={startValidation}
                  disabled={
                    !importFile ||
                    !importKind ||
                    importValidation.status === 'upload_error' ||
                    importPending
                  }
                >
                  {importPending && <Loader2 className="mr-2 size-4 animate-spin" />}
                  Upload & Preview
                  <ChevronRight className="ml-2 size-4" />
                </Button>
              </DialogFooter>
            </>
          ) : importStep === 'review' ? (
            <>
              <DialogHeader>
                <DialogTitle>{importTitle}</DialogTitle>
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

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold text-foreground">Data Preview (Rows 1–5)</p>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <span className="size-2 rounded-full bg-muted" /> Valid
                      </span>
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <span className="size-2 rounded-full bg-destructive" /> Invalid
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
                          {importKind === 'departments' && (
                            <>
                              <TableHead className="text-xs font-semibold text-primary">
                                DEPARTMENT NAME
                              </TableHead>
                              <TableHead className="text-xs font-semibold text-primary">
                                DEPARTMENT CODE
                              </TableHead>
                              <TableHead className="text-xs font-semibold text-primary">
                                DEPARTMENT HEAD
                              </TableHead>
                            </>
                          )}
                          {importKind === 'programs' && (
                            <>
                              <TableHead className="text-xs font-semibold text-primary">
                                PROGRAM NAME
                              </TableHead>
                              <TableHead className="text-xs font-semibold text-primary">
                                PROGRAM CODE
                              </TableHead>
                              <TableHead className="text-xs font-semibold text-primary">
                                TARGET DEPARTMENT
                              </TableHead>
                            </>
                          )}
                          {importKind === 'combined' && (
                            <>
                              <TableHead className="text-xs font-semibold text-primary">
                                DEPARTMENT NAME
                              </TableHead>
                              <TableHead className="text-xs font-semibold text-primary">
                                DEPARTMENT CODE
                              </TableHead>
                              <TableHead className="text-xs font-semibold text-primary">
                                PROGRAM NAME
                              </TableHead>
                              <TableHead className="text-xs font-semibold text-primary">
                                PROGRAM CODE
                              </TableHead>
                              <TableHead className="text-xs font-semibold text-primary">
                                DEPARTMENT HEAD
                              </TableHead>
                            </>
                          )}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(importKind ? IMPORT_PREVIEW_ROWS[importKind] : []).map((r) => (
                          <TableRow key={r.index} className={r.isValid ? '' : 'bg-destructive/5'}>
                            <TableCell className="text-xs text-muted-foreground">
                              {r.index}
                            </TableCell>
                            {importKind === 'departments' && (
                              <>
                                <TableCell
                                  className={
                                    r.isValid
                                      ? 'font-medium text-foreground'
                                      : 'font-medium text-destructive'
                                  }
                                >
                                  {r.departmentName}
                                  {!r.isValid && r.error && (
                                    <p className="mt-1 text-xs text-destructive">{r.error}</p>
                                  )}
                                </TableCell>
                                <TableCell className="text-sm text-muted-foreground">
                                  {r.departmentCode}
                                </TableCell>
                                <TableCell className="text-sm text-muted-foreground">
                                  {r.departmentHead || '—'}
                                </TableCell>
                              </>
                            )}
                            {importKind === 'programs' && (
                              <>
                                <TableCell
                                  className={
                                    r.isValid
                                      ? 'font-medium text-foreground'
                                      : 'font-medium text-destructive'
                                  }
                                >
                                  {r.programName}
                                  {!r.isValid && r.error && (
                                    <p className="mt-1 text-xs text-destructive">{r.error}</p>
                                  )}
                                </TableCell>
                                <TableCell className="text-sm text-muted-foreground">
                                  {r.programCode}
                                </TableCell>
                                <TableCell className="text-sm text-muted-foreground">
                                  {r.targetDepartment}
                                </TableCell>
                              </>
                            )}
                            {importKind === 'combined' && (
                              <>
                                <TableCell
                                  className={
                                    r.isValid
                                      ? 'font-medium text-foreground'
                                      : 'font-medium text-destructive'
                                  }
                                >
                                  {r.departmentName}
                                  {!r.isValid && r.error && (
                                    <p className="mt-1 text-xs text-destructive">{r.error}</p>
                                  )}
                                </TableCell>
                                <TableCell className="text-sm text-muted-foreground">
                                  {r.departmentCode}
                                </TableCell>
                                <TableCell className="text-sm text-muted-foreground">
                                  {r.programName}
                                </TableCell>
                                <TableCell className="text-sm text-muted-foreground">
                                  {r.programCode}
                                </TableCell>
                                <TableCell className="text-sm text-muted-foreground">
                                  {r.departmentHead || '—'}
                                </TableCell>
                              </>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              </div>

              <DialogFooter className="sm:justify-between">
                <Button
                  variant="outline"
                  onClick={() => {
                    setImportStep('upload')
                    setImportValidation({ status: 'idle' })
                    setImportPending(false)
                  }}
                >
                  Back
                </Button>
                <Button
                  onClick={finishImport}
                  disabled={
                    importValidation.status !== 'validated' ||
                    (importValidation.status === 'validated' && importValidation.validRows === 0)
                  }
                >
                  {importKind === 'departments'
                    ? 'Import Departments'
                    : importKind === 'programs'
                      ? 'Import Programs'
                      : 'Import Departments'}
                </Button>
              </DialogFooter>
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
                      ? `${importValidation.validRows} ${
                          importKind === 'programs'
                            ? `program${importValidation.validRows === 1 ? '' : 's'}`
                            : importKind === 'combined'
                              ? 'records'
                              : `department${importValidation.validRows === 1 ? '' : 's'}`
                        } successfully imported.`
                      : 'Import completed successfully.'}
                  </p>
                </div>

                {importValidation.status === 'validated' && importValidation.invalidRows > 0 && (
                  <div className="rounded-xl border border-orange-500/30 bg-orange-500/10 p-4 text-center">
                    <p className="text-sm font-semibold text-orange-700 dark:text-orange-300">
                      {importValidation.invalidRows} invalid row
                      {importValidation.invalidRows === 1 ? '' : 's'} were skipped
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
                          importKind === 'programs'
                            ? 'import_programs_error_report.csv'
                            : importKind === 'combined'
                              ? 'import_departments_programs_error_report.csv'
                              : 'import_departments_error_report.csv',
                          'row,error\n3,Invalid row\n',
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
                <Button className="w-full" onClick={() => setImportOpen(false)}>
                  {importKind === 'programs' ? 'Go to Program List' : 'Go to Department List'}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}
