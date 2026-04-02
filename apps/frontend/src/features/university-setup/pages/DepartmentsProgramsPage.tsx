import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'

import {
  Check,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Layers3,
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
import { Badge } from '@/components/ui/badge'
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
  SelectField as SharedSelectField,
  type SelectFieldOption,
} from '@/components/ui/select-field'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { usePageBulkSelection } from '@/hooks/use-page-bulk-selection'
import { cn } from '@/lib/utils'

type MajorDepartmentTone = 'college' | 'senior_high_school' | 'basic_education' | 'neutral'

type MajorDepartmentRow = {
  id: string
  name: string
  code: string
  tone: MajorDepartmentTone
}

type ProgramRow = {
  id: string
  name: string
  code: string
  linked?: boolean
}

type DepartmentRow = {
  id: string
  majorDepartmentId: string
  name: string
  code: string
  head: string
  linked?: boolean
  programs: ProgramRow[]
}

type DepartmentModalMode = 'add' | 'edit'
type ImportType = 'departments' | 'programs' | 'departments_and_programs'
type DepartmentSetupType = 'departments' | 'programs' | 'departments_and_programs'
type DepartmentModalStep = 'setup_type' | 'details' | 'programs'
type ImportStep = 'select_type' | 'upload' | 'analyze' | 'complete'
type ImportRowStatus = 'ready' | 'warning' | 'error'

type ImportValidationState =
  | { status: 'idle' }
  | { status: 'upload_error'; message: string }
  | { status: 'validating'; progress: number }
  | {
      status: 'validated'
      progress: 100
      totalRows: number
      importableRows: number
      readyRows: number
      warningRows: number
      errorRows: number
    }

type ImportPreviewRow = {
  index: number
  entityType: 'department' | 'program'
  name: string
  code: string
  targetMajorDepartment: string
  targetDepartment: string
  status: ImportRowStatus
  message?: string
}

type ImportTypeConfig = {
  label: string
  description: string
  uploadDescription: string
  analyzeDescription: string
  templateFilename: string
  templateContent: string
  previewRows: ImportPreviewRow[]
}

type DepartmentFormState = {
  setupType: DepartmentSetupType | null
  majorDepartmentId: string
  targetDepartmentId: string
  departmentName: string
  departmentCode: string
  departmentHead: string
  programs: ProgramRow[]
}

type MajorDepartmentFormState = {
  name: string
  code: string
}

type EditingTarget = { kind: 'department'; departmentId: string } | null

type DeleteTarget =
  | { kind: 'major_department'; majorDepartmentId: string }
  | { kind: 'department'; departmentId: string }
  | { kind: 'program'; departmentId: string; programId: string }
  | { kind: 'draft_program'; programId: string }

const DEPARTMENT_HEAD_OPTIONS: SelectFieldOption[] = [
  { value: 'Dr. Janette Tanquis', label: 'Dr. Janette Tanquis' },
  { value: 'Engr. Roland B. Fernandez', label: 'Engr. Roland B. Fernandez' },
  { value: 'Ms. Elna Ballista Sabornido', label: 'Ms. Elna Ballista Sabornido' },
  { value: 'Dr. Danielita Patindol', label: 'Dr. Danielita Patindol' },
  { value: 'Dr. Lorna Castillo', label: 'Dr. Lorna Castillo' },
  { value: 'Dr. Carmen P. Villarante', label: 'Dr. Carmen P. Villarante' },
]

const BASE_MAJOR_DEPARTMENTS: MajorDepartmentRow[] = [
  {
    id: 'major-college',
    name: 'College',
    code: 'COL',
    tone: 'college',
  },
  {
    id: 'major-senior-high-school',
    name: 'Senior High School',
    code: 'SHS',
    tone: 'senior_high_school',
  },
  {
    id: 'major-basic-education',
    name: 'Basic Education',
    code: 'BAS',
    tone: 'basic_education',
  },
]

const BASE_DEPARTMENTS: DepartmentRow[] = [
  {
    id: 'dept-ccs',
    majorDepartmentId: 'major-college',
    name: 'College of Computer Science',
    code: 'CCS',
    head: 'Dr. Janette Tanquis',
    programs: [
      { id: 'prog-bsit', name: 'BS Information Technology', code: 'BSIT' },
      { id: 'prog-bscs', name: 'BS Computer Science', code: 'BSCS' },
    ],
  },
  {
    id: 'dept-coe',
    majorDepartmentId: 'major-college',
    name: 'College of Engineering',
    code: 'COE',
    head: 'Engr. Roland B. Fernandez',
    programs: [
      { id: 'prog-bsce', name: 'BS Civil Engineering', code: 'BSCE' },
      { id: 'prog-bsee', name: 'BS Electrical Engineering', code: 'BSEE' },
    ],
  },
  {
    id: 'dept-cte',
    majorDepartmentId: 'major-college',
    name: 'College of Teacher Education',
    code: 'CTE',
    head: 'Ms. Elna Ballista Sabornido',
    programs: [
      { id: 'prog-beed', name: 'Bachelor of Elementary Education', code: 'BEED' },
      { id: 'prog-bsed', name: 'Bachelor of Secondary Education', code: 'BSED' },
    ],
  },
  {
    id: 'dept-shs',
    majorDepartmentId: 'major-senior-high-school',
    name: 'Senior High School Department',
    code: 'SHS',
    head: 'Dr. Danielita Patindol',
    linked: true,
    programs: [
      { id: 'prog-stem', name: 'STEM', code: 'STEM' },
      { id: 'prog-abm', name: 'ABM', code: 'ABM' },
    ],
  },
  {
    id: 'dept-bed',
    majorDepartmentId: 'major-basic-education',
    name: 'Basic Education Department',
    code: 'BED',
    head: 'Dr. Lorna Castillo',
    programs: [],
  },
]

const IMPORT_TYPE_OPTIONS: Array<{
  value: ImportType
  icon: 'department' | 'program' | 'combined'
}> = [
  { value: 'departments', icon: 'department' },
  { value: 'programs', icon: 'program' },
  { value: 'departments_and_programs', icon: 'combined' },
]

const DEPARTMENT_SETUP_OPTIONS: Array<{
  value: DepartmentSetupType
  icon: 'department' | 'program' | 'combined'
  label: string
  description: string
}> = [
  {
    value: 'departments',
    icon: 'department',
    label: 'Departments',
    description: 'Add departments under existing major departments.',
  },
  {
    value: 'programs',
    icon: 'program',
    label: 'Programs',
    description: 'Add programs under an existing department.',
  },
  {
    value: 'departments_and_programs',
    icon: 'combined',
    label: 'Departments & Programs',
    description: 'Add a department together with its programs.',
  },
]

const IMPORT_TYPE_CONFIGS: Record<ImportType, ImportTypeConfig> = {
  departments: {
    label: 'Departments',
    description: 'Import departments under existing managed major departments.',
    uploadDescription:
      'Upload a file that maps each department to an existing managed major department before proceeding.',
    analyzeDescription:
      'Review the uploaded department records and validate each major department mapping before import.',
    templateFilename: 'departments_template.csv',
    templateContent: `type,name,code,target_major_department
Department,College of Business Administration,CBA,College
Department,Senior High School Annex,SHA,Senior High School
Department,Graduate School Department,GSD,Graduate School
`,
    previewRows: [
      {
        index: 1,
        entityType: 'department',
        name: 'College of Business Administration',
        code: 'CBA',
        targetMajorDepartment: 'College',
        targetDepartment: '',
        status: 'ready',
      },
      {
        index: 2,
        entityType: 'department',
        name: 'Senior High School Annex',
        code: 'SHA',
        targetMajorDepartment: 'Senior High School',
        targetDepartment: '',
        status: 'ready',
      },
      {
        index: 3,
        entityType: 'department',
        name: 'Graduate School Department',
        code: 'GSD',
        targetMajorDepartment: 'Graduate School',
        targetDepartment: '',
        status: 'error',
        message: 'Major department does not exist. Select an existing managed major department.',
      },
    ],
  },
  programs: {
    label: 'Programs',
    description: 'Import programs under existing departments.',
    uploadDescription:
      'Upload a file that maps every program to an existing managed major department and target department.',
    analyzeDescription:
      'Review the uploaded program rows and validate the hierarchy mapping against existing major departments and departments before import.',
    templateFilename: 'programs_template.csv',
    templateContent: `type,name,code,target_major_department,target_department
Program,BS Chemical Engineering,BSCHE,College,College of Engineering
Program,HUMSS,HUMSS,Senior High School,Senior High School Department
Program,Robotics Track,ROBO,Graduate School,Graduate School Department
`,
    previewRows: [
      {
        index: 1,
        entityType: 'program',
        name: 'BS Chemical Engineering',
        code: 'BSCHE',
        targetMajorDepartment: 'College',
        targetDepartment: 'College of Engineering',
        status: 'ready',
      },
      {
        index: 2,
        entityType: 'program',
        name: 'HUMSS',
        code: 'HUMSS',
        targetMajorDepartment: 'Senior High School',
        targetDepartment: 'Senior High School Department',
        status: 'warning',
        message: 'Matching program code already exists and will be updated.',
      },
      {
        index: 3,
        entityType: 'program',
        name: 'Robotics Track',
        code: 'ROBO',
        targetMajorDepartment: 'Graduate School',
        targetDepartment: 'Graduate School Department',
        status: 'error',
        message: 'Major department does not exist. Select an existing managed major department.',
      },
    ],
  },
  departments_and_programs: {
    label: 'Departments & Programs',
    description: 'Import departments together with their programs.',
    uploadDescription:
      'Upload a combined hierarchy file for departments and programs using existing managed major departments.',
    analyzeDescription:
      'Review the uploaded hierarchy rows, including major department and parent-child mappings, before the final import.',
    templateFilename: 'departments_programs_template.csv',
    templateContent: `type,name,code,target_major_department,target_department
Department,College of Architecture,COA,College,
Program,BS Architecture,BSARCH,College,College of Architecture
Department,College of Engineering,COE,College,
Program,BS Chemical Engineering,BSCHE,College,College of Engineering
`,
    previewRows: [
      {
        index: 1,
        entityType: 'department',
        name: 'College of Architecture',
        code: 'COA',
        targetMajorDepartment: 'College',
        targetDepartment: '',
        status: 'ready',
      },
      {
        index: 2,
        entityType: 'program',
        name: 'BS Architecture',
        code: 'BSARCH',
        targetMajorDepartment: 'College',
        targetDepartment: 'College of Architecture',
        status: 'ready',
      },
      {
        index: 3,
        entityType: 'department',
        name: 'College of Engineering',
        code: 'COE',
        targetMajorDepartment: 'College',
        targetDepartment: '',
        status: 'warning',
        message: 'Existing department will be merged with the imported row.',
      },
      {
        index: 4,
        entityType: 'program',
        name: 'BS Chemical Engineering',
        code: 'BSCHE',
        targetMajorDepartment: 'College',
        targetDepartment: 'College of Engineering',
        status: 'ready',
      },
    ],
  },
}

const INITIAL_DEPARTMENT_FORM: DepartmentFormState = {
  setupType: null,
  majorDepartmentId: '',
  targetDepartmentId: '',
  departmentName: '',
  departmentCode: '',
  departmentHead: '',
  programs: [],
}

const INITIAL_MAJOR_DEPARTMENT_FORM: MajorDepartmentFormState = {
  name: '',
  code: '',
}

function newId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`
}

function isBlank(value: string): boolean {
  return value.trim().length === 0
}

function normalizeCode(value: string): string {
  return value.trim().toUpperCase()
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / Math.pow(1024, idx)
  return `${value.toFixed(value >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`
}

function isAllowedImportFile(file: File): boolean {
  const allowedExtensions = ['.csv', '.xlsx']
  const name = file.name.toLowerCase()
  const maxBytes = 10 * 1024 * 1024
  return allowedExtensions.some((extension) => name.endsWith(extension)) && file.size <= maxBytes
}

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 500)
}

function getMajorDepartmentBadgeClassName(majorDepartment?: MajorDepartmentRow | null): string {
  if (majorDepartment?.tone === 'college') {
    return 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200'
  }

  if (majorDepartment?.tone === 'senior_high_school') {
    return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200'
  }

  if (majorDepartment?.tone === 'basic_education') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200'
  }

  return 'border-border bg-muted/40 text-foreground'
}

function getImportEntityTypeLabel(
  entityType: ImportPreviewRow['entityType'],
): 'Department' | 'Program' {
  return entityType === 'department' ? 'Department' : 'Program'
}

function getImportStatusMeta(status: ImportRowStatus): { label: string; className: string } {
  if (status === 'ready') {
    return {
      label: 'Ready',
      className:
        'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200',
    }
  }

  if (status === 'warning') {
    return {
      label: 'Warning',
      className:
        'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200',
    }
  }

  return {
    label: 'Error',
    className:
      'border-destructive/30 bg-destructive/10 text-destructive dark:border-destructive/40 dark:bg-destructive/15',
  }
}

function getImportTypeIcon(icon: 'major' | 'department' | 'program' | 'combined'): JSX.Element {
  if (icon === 'major') {
    return <Layers3 className="size-5" aria-hidden="true" />
  }

  if (icon === 'department') {
    return <Plus className="size-5" aria-hidden="true" />
  }

  if (icon === 'program') {
    return <FileSpreadsheet className="size-5" aria-hidden="true" />
  }

  return <Upload className="size-5" aria-hidden="true" />
}

function formatCsvCell(value: string): string {
  return `"${value.replaceAll('"', '""')}"`
}

function downloadImportErrorRows(config: ImportTypeConfig): void {
  const errorRows = config.previewRows.filter((row) => row.status === 'error')
  if (errorRows.length === 0) {
    return
  }

  const filename = config.templateFilename.endsWith('_template.csv')
    ? config.templateFilename.replace('_template.csv', '_error_rows.csv')
    : 'import_error_rows.csv'

  const csvContent = [
    'type,name,code,target_major_department,target_department,error',
    ...errorRows.map((row) =>
      [
        formatCsvCell(getImportEntityTypeLabel(row.entityType)),
        formatCsvCell(row.name),
        formatCsvCell(row.code),
        formatCsvCell(row.targetMajorDepartment),
        formatCsvCell(row.targetDepartment),
        formatCsvCell(row.message ?? 'Validation error'),
      ].join(','),
    ),
  ].join('\n')

  downloadTextFile(filename, csvContent, 'text/csv;charset=utf-8')
}

function rowIdForDepartment(departmentId: string): string {
  return `department:${departmentId}`
}

function SelectField(props: {
  id: string
  value: string
  onChange: (value: string) => void
  options: Array<{ value: string; label: string }>
  placeholder?: string
  disabled?: boolean
  ariaInvalid?: boolean
}): JSX.Element {
  const { id, value, onChange, options, placeholder, disabled, ariaInvalid } = props

  return (
    <SharedSelectField
      id={id}
      value={value}
      options={options}
      onValueChange={onChange}
      placeholder={placeholder ?? 'Select an option'}
      disabled={disabled}
      ariaInvalid={ariaInvalid}
    />
  )
}

export default function DepartmentsProgramsPage(): JSX.Element {
  const [majorDepartments, setMajorDepartments] =
    useState<MajorDepartmentRow[]>(BASE_MAJOR_DEPARTMENTS)
  const [departments, setDepartments] = useState<DepartmentRow[]>(BASE_DEPARTMENTS)
  const [search, setSearch] = useState('')
  const [majorDepartmentFilter, setMajorDepartmentFilter] = useState('all')
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const query = useDebouncedValue(search.trim().toLowerCase(), 250)

  const [departmentModalOpen, setDepartmentModalOpen] = useState(false)
  const [departmentModalMode, setDepartmentModalMode] = useState<DepartmentModalMode>('add')
  const [departmentModalStep, setDepartmentModalStep] = useState<DepartmentModalStep>('setup_type')
  const [editingTarget, setEditingTarget] = useState<EditingTarget>(null)
  const [departmentForm, setDepartmentForm] = useState<DepartmentFormState>(INITIAL_DEPARTMENT_FORM)
  const [showValidation, setShowValidation] = useState(false)
  const [programDraft, setProgramDraft] = useState({ name: '', code: '' })
  const [programErrors, setProgramErrors] = useState<{ name?: string; code?: string }>({})
  const [editingProgramId, setEditingProgramId] = useState<string | null>(null)
  const [programTablePage, setProgramTablePage] = useState(1)
  const [programTablePageSize, setProgramTablePageSize] = useState(5)
  const [majorDepartmentModalOpen, setMajorDepartmentModalOpen] = useState(false)
  const [majorDepartmentSearch, setMajorDepartmentSearch] = useState('')
  const [majorDepartmentFormOpen, setMajorDepartmentFormOpen] = useState(false)
  const [majorDepartmentForm, setMajorDepartmentForm] = useState<MajorDepartmentFormState>(
    INITIAL_MAJOR_DEPARTMENT_FORM,
  )
  const [majorDepartmentFormErrors, setMajorDepartmentFormErrors] = useState<{
    name?: string
    code?: string
  }>({})
  const [editingMajorDepartmentId, setEditingMajorDepartmentId] = useState<string | null>(null)
  const [majorDepartmentPage, setMajorDepartmentPage] = useState(1)
  const [majorDepartmentPageSize, setMajorDepartmentPageSize] = useState(5)

  const [importOpen, setImportOpen] = useState(false)
  const [importType, setImportType] = useState<ImportType | null>(null)
  const [importStep, setImportStep] = useState<ImportStep>('select_type')
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importDragging, setImportDragging] = useState(false)
  const [importPending, setImportPending] = useState(false)
  const [importValidation, setImportValidation] = useState<ImportValidationState>({
    status: 'idle',
  })

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null)

  const majorLookup = useMemo(() => {
    return new Map(majorDepartments.map((major) => [major.id, major]))
  }, [majorDepartments])

  const orderedDepartments = useMemo(() => {
    const orderLookup = new Map(majorDepartments.map((major, index) => [major.id, index]))

    return [...departments].sort((left, right) => {
      const leftOrder = orderLookup.get(left.majorDepartmentId) ?? Number.MAX_SAFE_INTEGER
      const rightOrder = orderLookup.get(right.majorDepartmentId) ?? Number.MAX_SAFE_INTEGER

      if (leftOrder !== rightOrder) {
        return leftOrder - rightOrder
      }

      return left.name.localeCompare(right.name)
    })
  }, [departments, majorDepartments])

  const filteredDepartments = useMemo(() => {
    const departmentsInScope =
      majorDepartmentFilter === 'all'
        ? orderedDepartments
        : orderedDepartments.filter(
            (department) => department.majorDepartmentId === majorDepartmentFilter,
          )

    if (!query) {
      return departmentsInScope
    }

    return departmentsInScope.filter((department) => {
      const majorName = majorLookup.get(department.majorDepartmentId)?.name ?? ''
      if (department.name.toLowerCase().includes(query)) return true
      if (department.code.toLowerCase().includes(query)) return true
      if (department.head.toLowerCase().includes(query)) return true
      if (majorName.toLowerCase().includes(query)) return true

      return department.programs.some((program) => {
        return (
          program.name.toLowerCase().includes(query) || program.code.toLowerCase().includes(query)
        )
      })
    })
  }, [majorDepartmentFilter, majorLookup, orderedDepartments, query])

  const totalPages = Math.max(1, Math.ceil(filteredDepartments.length / pageSize))
  const safePage = Math.min(Math.max(currentPage, 1), totalPages)

  useEffect(() => {
    if (safePage !== currentPage) {
      setCurrentPage(safePage)
    }
  }, [currentPage, safePage])

  const pagedDepartments = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filteredDepartments.slice(start, start + pageSize)
  }, [filteredDepartments, pageSize, safePage])

  const effectiveExpanded = useMemo(() => {
    if (!query) {
      return expanded
    }

    const nextExpanded = new Set(expanded)
    for (const department of pagedDepartments) {
      const matchesNestedProgram = department.programs.some((program) => {
        return (
          program.name.toLowerCase().includes(query) || program.code.toLowerCase().includes(query)
        )
      })

      if (matchesNestedProgram) {
        nextExpanded.add(department.id)
      }
    }

    return nextExpanded
  }, [expanded, pagedDepartments, query])

  const pageRowIds = useMemo(() => {
    return pagedDepartments.map((department) => rowIdForDepartment(department.id))
  }, [pagedDepartments])

  const totalProgramPages = Math.max(
    1,
    Math.ceil(departmentForm.programs.length / programTablePageSize),
  )
  const safeProgramPage = Math.min(Math.max(programTablePage, 1), totalProgramPages)

  useEffect(() => {
    if (safeProgramPage !== programTablePage) {
      setProgramTablePage(safeProgramPage)
    }
  }, [programTablePage, safeProgramPage])

  const pagedDraftPrograms = useMemo(() => {
    const start = (safeProgramPage - 1) * programTablePageSize
    return departmentForm.programs.slice(start, start + programTablePageSize)
  }, [departmentForm.programs, programTablePageSize, safeProgramPage])

  const bulkSelection = usePageBulkSelection(pageRowIds)
  const modalProgramSelection = usePageBulkSelection(
    pagedDraftPrograms.map((program) => program.id),
  )

  const majorDepartmentOptions = useMemo(() => {
    return majorDepartments.map((major) => ({ value: major.id, label: major.name }))
  }, [majorDepartments])

  const targetDepartmentOptions = useMemo(() => {
    if (!departmentForm.majorDepartmentId) {
      return []
    }

    return orderedDepartments
      .filter((department) => department.majorDepartmentId === departmentForm.majorDepartmentId)
      .map((department) => ({ value: department.id, label: department.name }))
  }, [departmentForm.majorDepartmentId, orderedDepartments])

  const targetDepartment = useMemo(() => {
    if (!departmentForm.targetDepartmentId) {
      return null
    }

    return (
      departments.find((department) => department.id === departmentForm.targetDepartmentId) ?? null
    )
  }, [departmentForm.targetDepartmentId, departments])

  const selectedImportConfig = useMemo(() => {
    return importType ? IMPORT_TYPE_CONFIGS[importType] : null
  }, [importType])

  const majorDepartmentFilterOptions = useMemo(() => {
    return [
      { value: 'all', label: 'All major departments' },
      ...majorDepartments.map((major) => ({ value: major.id, label: major.name })),
    ]
  }, [majorDepartments])

  const majorDepartmentSearchQuery = majorDepartmentSearch.trim().toLowerCase()
  const filteredMajorDepartments = useMemo(() => {
    if (!majorDepartmentSearchQuery) {
      return majorDepartments
    }

    return majorDepartments.filter((majorDepartment) => {
      return (
        majorDepartment.name.toLowerCase().includes(majorDepartmentSearchQuery) ||
        majorDepartment.code.toLowerCase().includes(majorDepartmentSearchQuery)
      )
    })
  }, [majorDepartmentSearchQuery, majorDepartments])

  const totalMajorDepartmentPages = Math.max(
    1,
    Math.ceil(filteredMajorDepartments.length / majorDepartmentPageSize),
  )
  const safeMajorDepartmentPage = Math.min(
    Math.max(majorDepartmentPage, 1),
    totalMajorDepartmentPages,
  )

  useEffect(() => {
    if (safeMajorDepartmentPage !== majorDepartmentPage) {
      setMajorDepartmentPage(safeMajorDepartmentPage)
    }
  }, [majorDepartmentPage, safeMajorDepartmentPage])

  const pagedMajorDepartments = useMemo(() => {
    const start = (safeMajorDepartmentPage - 1) * majorDepartmentPageSize
    return filteredMajorDepartments.slice(start, start + majorDepartmentPageSize)
  }, [filteredMajorDepartments, majorDepartmentPageSize, safeMajorDepartmentPage])

  useEffect(() => {
    if (majorDepartmentFilter === 'all') {
      return
    }

    const filterStillExists = majorDepartments.some((major) => major.id === majorDepartmentFilter)
    if (!filterStillExists) {
      setMajorDepartmentFilter('all')
    }
  }, [majorDepartmentFilter, majorDepartments])

  useEffect(() => {
    if (!departmentForm.targetDepartmentId) {
      return
    }

    const stillExists = targetDepartmentOptions.some(
      (department) => department.value === departmentForm.targetDepartmentId,
    )

    if (!stillExists) {
      setDepartmentForm((previous) => ({ ...previous, targetDepartmentId: '' }))
    }
  }, [departmentForm.targetDepartmentId, targetDepartmentOptions])

  const linkedDepartmentCounts = useMemo(() => {
    const counts = new Map<string, number>()

    departments.forEach((department) => {
      counts.set(department.majorDepartmentId, (counts.get(department.majorDepartmentId) ?? 0) + 1)
    })

    return counts
  }, [departments])

  const departmentDetailsErrors = useMemo(() => {
    if (
      departmentForm.setupType !== 'departments' &&
      departmentForm.setupType !== 'departments_and_programs'
    ) {
      return {}
    }

    const errors: {
      majorDepartmentId?: string
      departmentName?: string
      departmentCode?: string
    } = {}

    if (!departmentForm.majorDepartmentId) {
      errors.majorDepartmentId = 'Major department is required.'
    }

    if (isBlank(departmentForm.departmentName)) {
      errors.departmentName = 'Department name is required.'
    }

    if (isBlank(departmentForm.departmentCode)) {
      errors.departmentCode = 'Department code is required.'
    }

    const normalizedCode = normalizeCode(departmentForm.departmentCode)
    const editingDepartmentId =
      editingTarget?.kind === 'department' ? editingTarget.departmentId : null
    const duplicateCode = departments.some((department) => {
      return (
        normalizeCode(department.code) === normalizedCode && department.id !== editingDepartmentId
      )
    })

    if (!errors.departmentCode && normalizedCode && duplicateCode) {
      errors.departmentCode = 'Department code must be unique.'
    }

    return errors
  }, [
    departmentForm.departmentCode,
    departmentForm.departmentName,
    departmentForm.majorDepartmentId,
    departmentForm.setupType,
    departments,
    editingTarget,
  ])

  const programDetailsErrors = useMemo(() => {
    if (departmentForm.setupType !== 'programs') {
      return {}
    }

    const errors: {
      majorDepartmentId?: string
      targetDepartmentId?: string
    } = {}

    if (!departmentForm.majorDepartmentId) {
      errors.majorDepartmentId = 'Major department is required.'
    }

    if (!departmentForm.targetDepartmentId) {
      errors.targetDepartmentId = 'Department is required.'
    }

    return errors
  }, [
    departmentForm.majorDepartmentId,
    departmentForm.setupType,
    departmentForm.targetDepartmentId,
  ])

  const majorDepartmentValidationErrors = useMemo(() => {
    const errors: { name?: string; code?: string } = {}

    if (isBlank(majorDepartmentForm.name)) {
      errors.name = 'Major department name is required.'
    }

    if (isBlank(majorDepartmentForm.code)) {
      errors.code = 'Major department code is required.'
    }

    const normalizedName = majorDepartmentForm.name.trim().toLowerCase()
    const normalizedCode = normalizeCode(majorDepartmentForm.code)

    const duplicateName = majorDepartments.some((majorDepartment) => {
      return (
        majorDepartment.name.trim().toLowerCase() === normalizedName &&
        majorDepartment.id !== editingMajorDepartmentId
      )
    })
    const duplicateCode = majorDepartments.some((majorDepartment) => {
      return (
        normalizeCode(majorDepartment.code) === normalizedCode &&
        majorDepartment.id !== editingMajorDepartmentId
      )
    })

    if (!errors.name && normalizedName && duplicateName) {
      errors.name = 'Major department name already exists.'
    }

    if (!errors.code && normalizedCode && duplicateCode) {
      errors.code = 'Major department code must be unique.'
    }

    return errors
  }, [
    editingMajorDepartmentId,
    majorDepartmentForm.code,
    majorDepartmentForm.name,
    majorDepartments,
  ])

  const deleteInfo = (() => {
    if (!deleteTarget) {
      return null
    }

    if (deleteTarget.kind === 'major_department') {
      const majorDepartment = majorDepartments.find(
        (major) => major.id === deleteTarget.majorDepartmentId,
      )

      if (!majorDepartment) {
        return null
      }

      const assignedDepartments = departments.filter(
        (department) => department.majorDepartmentId === majorDepartment.id,
      )
      const cannotDelete = assignedDepartments.length > 0

      return {
        title: 'Delete major department?',
        name: majorDepartment.name,
        description: cannotDelete
          ? 'Reassign linked departments before deleting this major department.'
          : 'This major department is not linked to any department. Delete it?',
        cannotDelete,
        onConfirm: () => {
          setMajorDepartments((previous) =>
            previous.filter((major) => major.id !== majorDepartment.id),
          )
          if (editingMajorDepartmentId === majorDepartment.id) {
            setEditingMajorDepartmentId(null)
            setMajorDepartmentForm(INITIAL_MAJOR_DEPARTMENT_FORM)
            setMajorDepartmentFormErrors({})
            setMajorDepartmentFormOpen(false)
          }
          setDeleteOpen(false)
          setDeleteTarget(null)
        },
      }
    }

    if (deleteTarget.kind === 'department') {
      const department = departments.find((item) => item.id === deleteTarget.departmentId)

      if (!department) {
        return null
      }

      const cannotDelete =
        department.linked || department.programs.some((program) => program.linked)

      return {
        title: 'Delete department?',
        name: department.name,
        description: cannotDelete
          ? 'This department is linked to downstream records and cannot be deleted.'
          : 'This will remove the sub department and its programs. This action cannot be undone.',
        cannotDelete,
        onConfirm: () => {
          setDepartments((previous) => previous.filter((item) => item.id !== department.id))
          setExpanded((previous) => {
            const next = new Set(previous)
            next.delete(department.id)
            return next
          })
          setDeleteOpen(false)
          setDeleteTarget(null)
        },
      }
    }

    if (deleteTarget.kind === 'program') {
      const department = departments.find((item) => item.id === deleteTarget.departmentId)
      const program = department?.programs.find((item) => item.id === deleteTarget.programId)

      if (!department || !program) {
        return null
      }

      return {
        title: 'Delete program?',
        name: program.name,
        description: program.linked
          ? 'This program is linked to downstream records and cannot be deleted.'
          : 'This will remove the program from the academic hierarchy. This action cannot be undone.',
        cannotDelete: !!program.linked,
        onConfirm: () => {
          setDepartments((previous) =>
            previous.map((item) =>
              item.id === department.id
                ? {
                    ...item,
                    programs: item.programs.filter((entry) => entry.id !== program.id),
                  }
                : item,
            ),
          )
          setDeleteOpen(false)
          setDeleteTarget(null)
        },
      }
    }

    const program = departmentForm.programs.find((item) => item.id === deleteTarget.programId)
    if (!program) {
      return null
    }

    return {
      title: 'Delete draft program?',
      name: program.name,
      description:
        'This will remove the program from the draft department before saving. This action cannot be undone.',
      cannotDelete: false,
      onConfirm: () => {
        setDepartmentForm((previous) => ({
          ...previous,
          programs: previous.programs.filter((item) => item.id !== program.id),
        }))
        modalProgramSelection.setSelectedIds((previous) => {
          const next = new Set(previous)
          next.delete(program.id)
          return next
        })
        if (editingProgramId === program.id) {
          setEditingProgramId(null)
          setProgramDraft({ name: '', code: '' })
          setProgramErrors({})
        }
        setDeleteOpen(false)
        setDeleteTarget(null)
      },
    }
  })()

  function resetDepartmentModal() {
    setDepartmentModalMode('add')
    setDepartmentModalStep('setup_type')
    setEditingTarget(null)
    setDepartmentForm(INITIAL_DEPARTMENT_FORM)
    setShowValidation(false)
    setProgramDraft({ name: '', code: '' })
    setProgramErrors({})
    setEditingProgramId(null)
    setProgramTablePage(1)
    setProgramTablePageSize(5)
    modalProgramSelection.setSelectedIds(new Set())
  }

  function resetMajorDepartmentForm() {
    setMajorDepartmentForm(INITIAL_MAJOR_DEPARTMENT_FORM)
    setMajorDepartmentFormErrors({})
    setEditingMajorDepartmentId(null)
    setMajorDepartmentFormOpen(false)
  }

  function resetMajorDepartmentManager() {
    setMajorDepartmentSearch('')
    setMajorDepartmentPage(1)
    setMajorDepartmentPageSize(5)
    resetMajorDepartmentForm()
  }

  function closeMajorDepartmentModal(nextOpen: boolean) {
    setMajorDepartmentModalOpen(nextOpen)
    if (!nextOpen) {
      resetMajorDepartmentManager()
    }
  }

  function openManageMajorDepartments() {
    resetMajorDepartmentManager()
    setMajorDepartmentModalOpen(true)
  }

  function openAddMajorDepartmentForm() {
    setMajorDepartmentForm(INITIAL_MAJOR_DEPARTMENT_FORM)
    setMajorDepartmentFormErrors({})
    setEditingMajorDepartmentId(null)
    setMajorDepartmentFormOpen(true)
  }

  function openEditMajorDepartment(majorDepartment: MajorDepartmentRow) {
    setEditingMajorDepartmentId(majorDepartment.id)
    setMajorDepartmentForm({
      name: majorDepartment.name,
      code: majorDepartment.code,
    })
    setMajorDepartmentFormErrors({})
    setMajorDepartmentFormOpen(true)
  }

  function closeDepartmentModal(nextOpen: boolean) {
    setDepartmentModalOpen(nextOpen)
    if (!nextOpen) {
      resetDepartmentModal()
    }
  }

  function toggleExpand(departmentId: string) {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(departmentId)) {
        next.delete(departmentId)
      } else {
        next.add(departmentId)
      }
      return next
    })
  }

  function openAddDepartment() {
    resetDepartmentModal()
    setDepartmentModalMode('add')
    setDepartmentModalOpen(true)
  }

  function selectDepartmentSetupType(nextType: DepartmentSetupType) {
    setDepartmentForm({
      ...INITIAL_DEPARTMENT_FORM,
      setupType: nextType,
    })
    setShowValidation(false)
    setProgramErrors({})
    clearProgramDraft()
  }

  function openEditDepartment(
    department: DepartmentRow,
    options?: { startAtPrograms?: boolean; editProgramId?: string },
  ) {
    const editProgram = options?.editProgramId
      ? department.programs.find((program) => program.id === options.editProgramId)
      : null

    resetDepartmentModal()
    setDepartmentModalMode('edit')
    setEditingTarget({ kind: 'department', departmentId: department.id })
    setDepartmentModalStep(options?.startAtPrograms ? 'programs' : 'details')
    setDepartmentForm({
      setupType: 'departments_and_programs',
      majorDepartmentId: department.majorDepartmentId,
      targetDepartmentId: '',
      departmentName: department.name,
      departmentCode: department.code,
      departmentHead: department.head,
      programs: department.programs.map((program) => ({ ...program })),
    })

    if (editProgram) {
      setEditingProgramId(editProgram.id)
      setProgramDraft({ name: editProgram.name, code: editProgram.code })
    }

    setDepartmentModalOpen(true)
  }

  function validateProgramDraft() {
    const errors: { name?: string; code?: string } = {}

    if (isBlank(programDraft.name)) {
      errors.name = 'Program name is required.'
    }

    if (isBlank(programDraft.code)) {
      errors.code = 'Program code is required.'
    }

    const normalizedCode = normalizeCode(programDraft.code)
    const duplicateCode = departmentForm.programs.some((program) => {
      return normalizeCode(program.code) === normalizedCode && program.id !== editingProgramId
    })
    const existingDepartmentDuplicate =
      departmentForm.setupType === 'programs' && targetDepartment
        ? targetDepartment.programs.some(
            (program) => normalizeCode(program.code) === normalizedCode,
          )
        : false

    if (!errors.code && normalizedCode && (duplicateCode || existingDepartmentDuplicate)) {
      errors.code = 'Program code must be unique.'
    }

    return errors
  }

  function clearProgramDraft() {
    setEditingProgramId(null)
    setProgramDraft({ name: '', code: '' })
    setProgramErrors({})
  }

  function saveProgramDraft() {
    const errors = validateProgramDraft()
    setProgramErrors(errors)

    if (Object.keys(errors).length > 0) {
      return
    }

    const nextProgram = {
      id: editingProgramId ?? newId('program'),
      name: programDraft.name.trim(),
      code: normalizeCode(programDraft.code),
    }

    setDepartmentForm((previous) => {
      if (editingProgramId) {
        return {
          ...previous,
          programs: previous.programs.map((program) =>
            program.id === editingProgramId ? { ...program, ...nextProgram } : program,
          ),
        }
      }

      return {
        ...previous,
        programs: [...previous.programs, nextProgram],
      }
    })

    clearProgramDraft()
    if (!editingProgramId) {
      setProgramTablePage(Math.ceil((departmentForm.programs.length + 1) / programTablePageSize))
    }
  }

  function saveMajorDepartment() {
    const errors = majorDepartmentValidationErrors
    setMajorDepartmentFormErrors(errors)

    if (Object.keys(errors).length > 0) {
      return
    }

    const nextRecord = {
      id: editingMajorDepartmentId ?? newId('major'),
      name: majorDepartmentForm.name.trim(),
      code: normalizeCode(majorDepartmentForm.code),
      tone:
        majorDepartments.find((majorDepartment) => majorDepartment.id === editingMajorDepartmentId)
          ?.tone ?? 'neutral',
    } satisfies MajorDepartmentRow

    setMajorDepartments((previous) => {
      if (editingMajorDepartmentId) {
        return previous.map((majorDepartment) =>
          majorDepartment.id === editingMajorDepartmentId
            ? { ...majorDepartment, ...nextRecord }
            : majorDepartment,
        )
      }

      return [nextRecord, ...previous]
    })
    setMajorDepartmentPage(1)
    resetMajorDepartmentForm()
  }

  function validateDepartmentDetailsStep(): boolean {
    setShowValidation(true)

    if (departmentForm.setupType === 'programs') {
      return Object.keys(programDetailsErrors).length === 0
    }

    return Object.keys(departmentDetailsErrors).length === 0
  }

  function submitDepartmentModal() {
    setShowValidation(true)

    if (
      (departmentForm.setupType === 'departments' ||
        departmentForm.setupType === 'departments_and_programs') &&
      Object.keys(departmentDetailsErrors).length > 0
    ) {
      setDepartmentModalStep('details')
      return
    }

    if (departmentForm.setupType === 'programs') {
      if (Object.keys(programDetailsErrors).length > 0) {
        setDepartmentModalStep('details')
        return
      }

      if (!targetDepartment || departmentForm.programs.length === 0) {
        setDepartmentModalStep('programs')
        return
      }

      setDepartments((previous) =>
        previous.map((department) =>
          department.id === targetDepartment.id
            ? {
                ...department,
                programs: [
                  ...department.programs,
                  ...departmentForm.programs.map((program) => ({
                    ...program,
                    id: newId('program'),
                    name: program.name.trim(),
                    code: normalizeCode(program.code),
                  })),
                ],
              }
            : department,
        ),
      )
      setExpanded((previous) => {
        const next = new Set(previous)
        next.add(targetDepartment.id)
        return next
      })
      closeDepartmentModal(false)
      return
    }

    const nextDepartment: DepartmentRow = {
      id: editingTarget?.kind === 'department' ? editingTarget.departmentId : newId('department'),
      majorDepartmentId: departmentForm.majorDepartmentId,
      name: departmentForm.departmentName.trim(),
      code: normalizeCode(departmentForm.departmentCode),
      head: departmentForm.departmentHead,
      programs: departmentForm.programs.map((program) => ({
        ...program,
        name: program.name.trim(),
        code: normalizeCode(program.code),
      })),
    }

    setDepartments((previous) => {
      if (editingTarget?.kind === 'department') {
        return previous.map((department) =>
          department.id === editingTarget.departmentId
            ? { ...department, ...nextDepartment }
            : department,
        )
      }

      return [nextDepartment, ...previous]
    })

    setExpanded((previous) => {
      const next = new Set(previous)
      if (nextDepartment.programs.length > 0) {
        next.add(nextDepartment.id)
      }
      return next
    })
    setCurrentPage(1)
    closeDepartmentModal(false)
  }

  function resetImportState() {
    setImportType(null)
    setImportStep('select_type')
    setImportFile(null)
    setImportDragging(false)
    setImportPending(false)
    setImportValidation({ status: 'idle' })
  }

  function openImportFlow() {
    resetImportState()
    setImportOpen(true)
  }

  function closeImportFlow(nextOpen: boolean) {
    if (!nextOpen) {
      resetImportState()
    }
    setImportOpen(nextOpen)
  }

  function selectImportType(nextType: ImportType) {
    setImportType(nextType)
    setImportFile(null)
    setImportDragging(false)
    setImportPending(false)
    setImportValidation({ status: 'idle' })
  }

  function triggerImportFilePicker() {
    const input = document.getElementById(
      'department-program-import-file',
    ) as HTMLInputElement | null
    input?.click()
  }

  function selectImportFile(file: File) {
    if (!selectedImportConfig) {
      return
    }

    if (!isAllowedImportFile(file)) {
      setImportFile(null)
      setImportValidation({
        status: 'upload_error',
        message: 'Invalid file. Please upload a CSV or XLSX file (Max. 10MB).',
      })
      return
    }

    setImportFile(file)
    setImportPending(false)
    setImportValidation({ status: 'idle' })
  }

  function startValidation() {
    if (!importFile || !selectedImportConfig) {
      return
    }

    setImportPending(true)
    setImportStep('analyze')
    setImportValidation({ status: 'validating', progress: 35 })

    window.setTimeout(() => {
      const readyRows = selectedImportConfig.previewRows.filter(
        (row) => row.status === 'ready',
      ).length
      const warningRows = selectedImportConfig.previewRows.filter(
        (row) => row.status === 'warning',
      ).length
      const errorRows = selectedImportConfig.previewRows.filter(
        (row) => row.status === 'error',
      ).length

      setImportValidation({
        status: 'validated',
        progress: 100,
        totalRows: selectedImportConfig.previewRows.length,
        importableRows: readyRows + warningRows,
        readyRows,
        warningRows,
        errorRows,
      })
      setImportPending(false)
    }, 650)
  }

  function finishImport() {
    if (!selectedImportConfig) {
      return
    }

    const importableRows = selectedImportConfig.previewRows.filter((row) => row.status !== 'error')
    const majorDepartmentIdByName = new Map(
      majorDepartments.map((major) => [major.name.trim().toLowerCase(), major.id]),
    )
    const nextDepartments = departments.map((department) => ({
      ...department,
      programs: department.programs.map((program) => ({ ...program })),
    }))
    const departmentsToExpand = new Set<string>()

    for (const row of importableRows.filter((entry) => entry.entityType === 'department')) {
      const majorDepartmentId = majorDepartmentIdByName.get(
        row.targetMajorDepartment.trim().toLowerCase(),
      )
      if (!majorDepartmentId) {
        continue
      }

      const normalizedDepartmentCode = normalizeCode(row.code)
      const normalizedDepartmentName = row.name.trim().toLowerCase()
      const existingDepartment =
        nextDepartments.find(
          (department) => normalizeCode(department.code) === normalizedDepartmentCode,
        ) ??
        nextDepartments.find(
          (department) =>
            department.majorDepartmentId === majorDepartmentId &&
            department.name.trim().toLowerCase() === normalizedDepartmentName,
        )

      if (existingDepartment) {
        existingDepartment.majorDepartmentId = majorDepartmentId
        existingDepartment.name = row.name.trim() || existingDepartment.name
        existingDepartment.code = normalizedDepartmentCode || existingDepartment.code
        continue
      }

      nextDepartments.unshift({
        id: newId('department'),
        majorDepartmentId,
        name: row.name.trim(),
        code: normalizedDepartmentCode,
        head: '',
        programs: [],
      })
    }

    for (const row of importableRows.filter((entry) => entry.entityType === 'program')) {
      const majorDepartmentId = majorDepartmentIdByName.get(
        row.targetMajorDepartment.trim().toLowerCase(),
      )
      const targetDepartmentName = row.targetDepartment.trim().toLowerCase()

      if (!majorDepartmentId || !targetDepartmentName) {
        continue
      }

      const targetDepartment =
        nextDepartments.find(
          (department) =>
            department.majorDepartmentId === majorDepartmentId &&
            department.name.trim().toLowerCase() === targetDepartmentName,
        ) ??
        nextDepartments.find(
          (department) => department.name.trim().toLowerCase() === targetDepartmentName,
        )

      if (!targetDepartment) {
        continue
      }

      const normalizedProgramCode = normalizeCode(row.code)
      const normalizedProgramName = row.name.trim().toLowerCase()
      const existingProgram =
        targetDepartment.programs.find(
          (program) => normalizeCode(program.code) === normalizedProgramCode,
        ) ??
        targetDepartment.programs.find(
          (program) => program.name.trim().toLowerCase() === normalizedProgramName,
        )

      if (existingProgram) {
        existingProgram.name = row.name.trim() || existingProgram.name
        existingProgram.code = normalizedProgramCode || existingProgram.code
      } else {
        targetDepartment.programs.push({
          id: newId('program'),
          name: row.name.trim(),
          code: normalizedProgramCode,
        })
      }

      departmentsToExpand.add(targetDepartment.id)
    }

    setDepartments(nextDepartments)
    setExpanded((previous) => {
      const next = new Set(previous)
      departmentsToExpand.forEach((departmentId) => next.add(departmentId))
      return next
    })
    setCurrentPage(1)
    setImportStep('complete')
  }

  const isDepartmentOnlySetup = departmentForm.setupType === 'departments'
  const isProgramOnlySetup = departmentForm.setupType === 'programs'
  const isDepartmentWithProgramsSetup = departmentForm.setupType === 'departments_and_programs'
  const isDepartmentCreationSetup = isDepartmentOnlySetup || isDepartmentWithProgramsSetup
  const requiresProgramsStep = isProgramOnlySetup || isDepartmentWithProgramsSetup
  const programStepRequirementError =
    showValidation && isProgramOnlySetup && departmentForm.programs.length === 0
      ? 'Add at least one program.'
      : undefined
  const programStepDepartmentName = isProgramOnlySetup
    ? (targetDepartment?.name ?? 'Selected Department')
    : departmentForm.departmentName.trim() || 'Selected Department'
  const programStepDescription =
    departmentModalMode === 'edit'
      ? 'Programs under this department can be added, updated, or removed.'
      : isProgramOnlySetup
        ? 'Programs will be added under this department.'
        : 'Programs can be added under this department now or later.'

  const importActionLabel = selectedImportConfig ? `Import ${selectedImportConfig.label}` : 'Import'
  const importDialogTitle =
    importStep === 'select_type'
      ? 'Select What to Import'
      : importStep === 'upload'
        ? importActionLabel
        : importStep === 'analyze'
          ? 'Analyze File'
          : 'Import Complete'
  const importDialogDescription =
    importStep === 'select_type'
      ? 'Choose what to import.'
      : importStep === 'upload'
        ? (selectedImportConfig?.uploadDescription ?? 'Upload your file.')
        : importStep === 'analyze'
          ? (selectedImportConfig?.analyzeDescription ??
            'Review what will be imported and what will be skipped.')
          : 'The selected records have been applied to the current hierarchy.'
  const validatedImportState = importValidation.status === 'validated' ? importValidation : null
  const importReviewButtonLabel = validatedImportState
    ? `Import Valid Rows (${validatedImportState.importableRows})`
    : 'Import Valid Rows'
  const showTargetMajorDepartmentColumn =
    importType === 'departments' ||
    importType === 'programs' ||
    importType === 'departments_and_programs'
  const showTargetDepartmentColumn =
    importType === 'programs' || importType === 'departments_and_programs'

  return (
    <section
      aria-label="University setup departments and programs"
      className="space-y-6 lg:space-y-7"
    >
      <PageSectionIntro
        eyebrow="University Setup"
        title="Departments & Programs"
        description="Maintain the academic hierarchy that downstream user, subject, and offering records depend on."
        actions={
          <>
            <Button type="button" variant="outline" onClick={openImportFlow}>
              <Upload className="mr-2 size-4" aria-hidden="true" />
              Import
            </Button>
            <Button type="button" variant="outline" onClick={openManageMajorDepartments}>
              <Layers3 className="mr-2 size-4" aria-hidden="true" />
              Manage Major Departments
            </Button>
            <Button type="button" onClick={openAddDepartment}>
              <Plus className="mr-2 size-4" aria-hidden="true" />
              Add Department
            </Button>
          </>
        }
        contentClassName="space-y-2"
      />

      <FiltersToolbar
        search={
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setCurrentPage(1)
              }}
              placeholder="Search by department or program"
              aria-label="Search by department or program"
              className="pl-11"
            />
          </div>
        }
        filters={
          <div className="w-full sm:w-[240px]">
            <Label htmlFor="majorDepartmentFilter" className="sr-only">
              Filter by major department
            </Label>
            <SelectField
              id="majorDepartmentFilter"
              value={majorDepartmentFilter}
              onChange={(next) => {
                setMajorDepartmentFilter(next)
                setCurrentPage(1)
              }}
              options={majorDepartmentFilterOptions}
              placeholder="Filter by major department"
            />
          </div>
        }
      />

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <Table aria-label="Departments and programs" className="min-w-[78rem]">
          <TableHeader className="bg-primary/5">
            <TableRow className="hover:bg-primary/5">
              <TableHead className="w-12 px-5 py-3">
                <Checkbox
                  ref={bulkSelection.selectAllRef}
                  aria-label="Select all departments on this page"
                  checked={bulkSelection.allSelectedOnPage}
                  disabled={bulkSelection.headerDisabled}
                  onChange={(event) => bulkSelection.toggleAllOnPage(event.currentTarget.checked)}
                />
              </TableHead>
              <TableHead className="px-5 py-3">Name</TableHead>
              <TableHead className="px-5 py-3">Major Department</TableHead>
              <TableHead className="w-32 px-5 py-3">Code</TableHead>
              <TableHead className="px-5 py-3">Department Head</TableHead>
              <TableHead className="w-32 px-5 py-3 text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="bg-background">
            {pagedDepartments.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="px-6 py-14 text-center">
                  <h3 className="text-lg font-semibold text-foreground">No departments found</h3>
                  <p className="mt-2 text-sm text-muted-foreground">
                    No departments or programs match your current search.
                  </p>
                </TableCell>
              </TableRow>
            ) : (
              pagedDepartments.flatMap((department) => {
                const majorDepartment = majorLookup.get(department.majorDepartmentId)
                const majorName = majorDepartment?.name ?? '—'
                const isExpanded = effectiveExpanded.has(department.id)

                const rows: JSX.Element[] = [
                  <TableRow
                    key={department.id}
                    className="transition-colors duration-150 hover:bg-muted/30"
                  >
                    <TableCell className="px-5 py-4">
                      <Checkbox
                        aria-label={`Select department ${department.name}`}
                        checked={bulkSelection.selectedIds.has(rowIdForDepartment(department.id))}
                        onChange={(event) =>
                          bulkSelection.toggleOne(
                            rowIdForDepartment(department.id),
                            event.currentTarget.checked,
                          )
                        }
                      />
                    </TableCell>
                    <TableCell className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-8"
                          aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${department.name}`}
                          onClick={() => toggleExpand(department.id)}
                        >
                          <ChevronRight
                            className={cn(
                              'size-4 transition-transform duration-150',
                              isExpanded && 'rotate-90',
                            )}
                            aria-hidden="true"
                          />
                        </Button>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-foreground">{department.name}</span>
                            <Badge
                              variant="outline"
                              className="border-primary/20 bg-primary/10 text-primary"
                            >
                              DEPT
                            </Badge>
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="px-5 py-4">
                      <Badge
                        variant="outline"
                        className={getMajorDepartmentBadgeClassName(majorDepartment)}
                      >
                        {majorName}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-5 py-4 font-medium text-foreground">
                      {department.code}
                    </TableCell>
                    <TableCell className="px-5 py-4 text-muted-foreground">
                      {department.head || '—'}
                    </TableCell>
                    <TableCell className="px-5 py-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-8"
                          aria-label={`Edit department ${department.name}`}
                          onClick={() => openEditDepartment(department)}
                        >
                          <Pencil className="size-4" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                          aria-label={`Delete department ${department.name}`}
                          onClick={() => {
                            setDeleteTarget({
                              kind: 'department',
                              departmentId: department.id,
                            })
                            setDeleteOpen(true)
                          }}
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>,
                ]

                if (!isExpanded) {
                  return rows
                }

                if (department.programs.length === 0) {
                  rows.push(
                    <TableRow
                      key={`${department.id}-programs-empty`}
                      className="bg-muted/5 hover:bg-muted/10"
                    >
                      <TableCell className="px-5 py-3" />
                      <TableCell className="px-5 py-3">
                        <div className="flex items-center gap-3 pl-11 text-sm text-muted-foreground">
                          <span className="h-px w-4 bg-border" aria-hidden="true" />
                          No programs added under this department yet.
                        </div>
                      </TableCell>
                      <TableCell className="px-5 py-3 text-muted-foreground">—</TableCell>
                      <TableCell className="px-5 py-3 text-muted-foreground">—</TableCell>
                      <TableCell className="px-5 py-3 text-muted-foreground">—</TableCell>
                      <TableCell className="px-5 py-3" />
                    </TableRow>,
                  )
                  return rows
                }

                rows.push(
                  ...department.programs.map((program) => (
                    <TableRow
                      key={program.id}
                      className="bg-muted/5 transition-colors duration-150 hover:bg-muted/10"
                    >
                      <TableCell className="px-5 py-3" />
                      <TableCell className="px-5 py-3">
                        <div className="flex items-center gap-3 pl-11">
                          <span className="h-px w-4 bg-border" aria-hidden="true" />
                          <span className="text-sm text-foreground">{program.name}</span>
                        </div>
                      </TableCell>
                      <TableCell className="px-5 py-3 text-muted-foreground">—</TableCell>
                      <TableCell className="px-5 py-3 text-sm text-muted-foreground">
                        {program.code}
                      </TableCell>
                      <TableCell className="px-5 py-3 text-muted-foreground">—</TableCell>
                      <TableCell className="px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-8"
                            aria-label={`Edit program ${program.name}`}
                            onClick={() =>
                              openEditDepartment(department, {
                                startAtPrograms: true,
                                editProgramId: program.id,
                              })
                            }
                          >
                            <Pencil className="size-4" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            aria-label={`Delete program ${program.name}`}
                            onClick={() => {
                              setDeleteTarget({
                                kind: 'program',
                                departmentId: department.id,
                                programId: program.id,
                              })
                              setDeleteOpen(true)
                            }}
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  )),
                )

                return rows
              })
            )}
          </TableBody>
        </Table>

        <div className="border-t border-border bg-background px-4 py-4 sm:px-5">
          <TablePagination
            pagination={{
              page: safePage,
              pageSize,
              totalItems: filteredDepartments.length,
              totalPages,
            }}
            onPageChange={setCurrentPage}
            onPageSizeChange={(nextPageSize) => {
              setPageSize(nextPageSize)
              setCurrentPage(1)
            }}
            pageSizeOptions={[5, 10, 25]}
            showFirstLastButtons={false}
          />
        </div>
      </div>

      <Dialog open={majorDepartmentModalOpen} onOpenChange={closeMajorDepartmentModal}>
        <DialogContent className="flex max-h-[calc(100vh-2rem)] flex-col overflow-hidden p-0 sm:max-w-5xl">
          <DialogHeader className="border-b px-6 py-5">
            <DialogTitle>Manage Major Departments</DialogTitle>
            <DialogDescription>
              Manage top-level academic categories used to group departments.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto px-6 py-5">
            <div className="space-y-5">
              <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted/10 p-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="relative w-full max-w-md">
                  <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={majorDepartmentSearch}
                    onChange={(event) => {
                      setMajorDepartmentSearch(event.target.value)
                      setMajorDepartmentPage(1)
                    }}
                    placeholder="Search major department"
                    aria-label="Search major department"
                    className="pl-11"
                  />
                </div>

                <Button type="button" onClick={openAddMajorDepartmentForm}>
                  <Plus className="mr-2 size-4" aria-hidden="true" />
                  Add Major Department
                </Button>
              </div>

              <div className="overflow-hidden rounded-xl border border-border bg-background">
                <Table aria-label="Major departments">
                  <TableHeader className="bg-primary/5">
                    <TableRow className="hover:bg-primary/5">
                      <TableHead className="px-4 py-3">Name</TableHead>
                      <TableHead className="w-32 px-4 py-3">Code</TableHead>
                      <TableHead className="w-32 px-4 py-3">Linked Departments</TableHead>
                      <TableHead className="w-32 px-4 py-3 text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pagedMajorDepartments.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="px-4 py-14 text-center">
                          <div className="mx-auto max-w-md space-y-2">
                            <h3 className="text-lg font-semibold text-foreground">
                              No major departments found
                            </h3>
                            <p className="text-sm text-muted-foreground">
                              Add a major department to organize departments into top-level academic
                              groups.
                            </p>
                            <Button type="button" onClick={openAddMajorDepartmentForm}>
                              <Plus className="mr-2 size-4" aria-hidden="true" />
                              Add Major Department
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : (
                      pagedMajorDepartments.map((majorDepartment) => {
                        const linkedDepartments =
                          linkedDepartmentCounts.get(majorDepartment.id) ?? 0

                        return (
                          <TableRow key={majorDepartment.id}>
                            <TableCell className="px-4 py-4 font-medium text-foreground">
                              {majorDepartment.name}
                            </TableCell>
                            <TableCell className="px-4 py-4 font-medium text-foreground">
                              {majorDepartment.code}
                            </TableCell>
                            <TableCell className="px-4 py-4 font-medium text-foreground">
                              {linkedDepartments}
                            </TableCell>
                            <TableCell className="px-4 py-4 text-right">
                              <div className="inline-flex items-center gap-1">
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="size-8"
                                  aria-label={`Edit major department ${majorDepartment.name}`}
                                  onClick={() => openEditMajorDepartment(majorDepartment)}
                                >
                                  <Pencil className="size-4" aria-hidden="true" />
                                </Button>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                  aria-label={`Delete major department ${majorDepartment.name}`}
                                  onClick={() => {
                                    setDeleteTarget({
                                      kind: 'major_department',
                                      majorDepartmentId: majorDepartment.id,
                                    })
                                    setDeleteOpen(true)
                                  }}
                                >
                                  <Trash2 className="size-4" aria-hidden="true" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        )
                      })
                    )}
                  </TableBody>
                </Table>

                <div className="border-t border-border bg-background px-4 py-4">
                  <TablePagination
                    pagination={{
                      page: safeMajorDepartmentPage,
                      pageSize: majorDepartmentPageSize,
                      totalItems: filteredMajorDepartments.length,
                      totalPages: totalMajorDepartmentPages,
                    }}
                    onPageChange={setMajorDepartmentPage}
                    onPageSizeChange={(nextPageSize) => {
                      setMajorDepartmentPageSize(nextPageSize)
                      setMajorDepartmentPage(1)
                    }}
                    pageSizeOptions={[5, 10, 25]}
                    showFirstLastButtons={false}
                  />
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="border-t px-6 py-4">
            <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">
                Changes here affect department forms, imports, filters, and tags shown on this page.
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => closeMajorDepartmentModal(false)}
              >
                Close
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={majorDepartmentFormOpen}
        onOpenChange={(next) => !next && resetMajorDepartmentForm()}
      >
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-lg">
          <DialogHeader className="border-b px-6 py-5">
            <DialogTitle>
              {editingMajorDepartmentId ? 'Edit Major Department' : 'Add Major Department'}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-5 px-6 py-5">
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px]">
              <div className="space-y-2">
                <Label htmlFor="managedMajorDepartmentName">
                  Major Department Name <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="managedMajorDepartmentName"
                  value={majorDepartmentForm.name}
                  onChange={(event) =>
                    setMajorDepartmentForm((previous) => ({
                      ...previous,
                      name: event.target.value,
                    }))
                  }
                  placeholder="e.g., Graduate School"
                  aria-invalid={majorDepartmentFormErrors.name ? true : undefined}
                />
                {majorDepartmentFormErrors.name ? (
                  <p className="text-xs text-destructive">{majorDepartmentFormErrors.name}</p>
                ) : null}
              </div>

              <div className="space-y-2">
                <Label htmlFor="managedMajorDepartmentCode">
                  Code <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="managedMajorDepartmentCode"
                  value={majorDepartmentForm.code}
                  onChange={(event) =>
                    setMajorDepartmentForm((previous) => ({
                      ...previous,
                      code: event.target.value,
                    }))
                  }
                  placeholder="e.g., GS"
                  aria-invalid={majorDepartmentFormErrors.code ? true : undefined}
                />
                {majorDepartmentFormErrors.code ? (
                  <p className="text-xs text-destructive">{majorDepartmentFormErrors.code}</p>
                ) : null}
              </div>
            </div>
          </div>

          <DialogFooter className="border-t px-6 py-4">
            <Button type="button" variant="outline" onClick={resetMajorDepartmentForm}>
              Cancel
            </Button>
            <Button type="button" onClick={saveMajorDepartment}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={departmentModalOpen} onOpenChange={closeDepartmentModal}>
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-4xl">
          <DialogHeader className="border-b px-6 py-5">
            <DialogTitle>
              {departmentModalMode === 'edit'
                ? 'Edit Department & Program'
                : 'Add Academic Structure'}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-6 px-6 py-5">
            {departmentModalStep === 'setup_type' ? (
              <div className="grid gap-3 sm:grid-cols-3">
                {DEPARTMENT_SETUP_OPTIONS.map((option) => {
                  const isSelected = departmentForm.setupType === option.value

                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-label={option.label}
                      onClick={() => selectDepartmentSetupType(option.value)}
                      className={cn(
                        'rounded-xl border p-5 text-left transition-colors',
                        isSelected
                          ? 'border-primary/30 bg-primary/5'
                          : 'border-border bg-background hover:bg-muted/20',
                      )}
                    >
                      <div className="flex items-start gap-4">
                        <div className="grid size-11 place-items-center rounded-lg bg-primary/10 text-primary">
                          {getImportTypeIcon(option.icon)}
                        </div>
                        <div className="space-y-1">
                          <p className="text-sm font-semibold text-foreground">{option.label}</p>
                          <p className="text-sm text-muted-foreground">{option.description}</p>
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            ) : null}

            {departmentModalStep === 'details' && isDepartmentCreationSetup ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="majorDepartment">
                    Major Department <span className="text-destructive">*</span>
                  </Label>
                  <SelectField
                    id="majorDepartment"
                    value={departmentForm.majorDepartmentId}
                    onChange={(next) =>
                      setDepartmentForm((previous) => ({
                        ...previous,
                        majorDepartmentId: next,
                      }))
                    }
                    options={majorDepartmentOptions}
                    placeholder="Select a major department"
                    disabled={majorDepartmentOptions.length === 0}
                    ariaInvalid={showValidation && !!departmentDetailsErrors.majorDepartmentId}
                  />
                  {showValidation && departmentDetailsErrors.majorDepartmentId ? (
                    <p className="text-xs text-destructive">
                      {departmentDetailsErrors.majorDepartmentId}
                    </p>
                  ) : majorDepartmentOptions.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No managed major departments are available yet. Use Manage Major Departments
                      first.
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Select an existing major department.
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="departmentHead">Head of Department</Label>
                  <SelectField
                    id="departmentHead"
                    value={departmentForm.departmentHead}
                    onChange={(next) =>
                      setDepartmentForm((previous) => ({
                        ...previous,
                        departmentHead: next,
                      }))
                    }
                    options={DEPARTMENT_HEAD_OPTIONS}
                    placeholder="Select a Faculty Head"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="departmentName">
                    Department Name <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="departmentName"
                    value={departmentForm.departmentName}
                    onChange={(event) =>
                      setDepartmentForm((previous) => ({
                        ...previous,
                        departmentName: event.target.value,
                      }))
                    }
                    placeholder="e.g., College of Computer Science"
                    aria-invalid={showValidation && !!departmentDetailsErrors.departmentName}
                  />
                  {showValidation && departmentDetailsErrors.departmentName ? (
                    <p className="text-xs text-destructive">
                      {departmentDetailsErrors.departmentName}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="departmentCode">
                    Department Code <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="departmentCode"
                    value={departmentForm.departmentCode}
                    onChange={(event) =>
                      setDepartmentForm((previous) => ({
                        ...previous,
                        departmentCode: event.target.value,
                      }))
                    }
                    placeholder="e.g., CCS"
                    aria-invalid={showValidation && !!departmentDetailsErrors.departmentCode}
                  />
                  {showValidation && departmentDetailsErrors.departmentCode ? (
                    <p className="text-xs text-destructive">
                      {departmentDetailsErrors.departmentCode}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}

            {departmentModalStep === 'details' && isProgramOnlySetup ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="programMajorDepartment">
                    Major Department <span className="text-destructive">*</span>
                  </Label>
                  <SelectField
                    id="programMajorDepartment"
                    value={departmentForm.majorDepartmentId}
                    onChange={(next) =>
                      setDepartmentForm((previous) => ({
                        ...previous,
                        majorDepartmentId: next,
                        targetDepartmentId: '',
                      }))
                    }
                    options={majorDepartmentOptions}
                    placeholder="Select a major department"
                    disabled={majorDepartmentOptions.length === 0}
                    ariaInvalid={showValidation && !!programDetailsErrors.majorDepartmentId}
                  />
                  {showValidation && programDetailsErrors.majorDepartmentId ? (
                    <p className="text-xs text-destructive">
                      {programDetailsErrors.majorDepartmentId}
                    </p>
                  ) : majorDepartmentOptions.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No managed major departments are available yet. Use Manage Major Departments
                      first.
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Select an existing managed major department.
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="targetDepartment">
                    Department <span className="text-destructive">*</span>
                  </Label>
                  <SelectField
                    id="targetDepartment"
                    value={departmentForm.targetDepartmentId}
                    onChange={(next) =>
                      setDepartmentForm((previous) => ({
                        ...previous,
                        targetDepartmentId: next,
                      }))
                    }
                    options={targetDepartmentOptions}
                    placeholder="Select a department"
                    disabled={
                      !departmentForm.majorDepartmentId || targetDepartmentOptions.length === 0
                    }
                    ariaInvalid={showValidation && !!programDetailsErrors.targetDepartmentId}
                  />
                  {showValidation && programDetailsErrors.targetDepartmentId ? (
                    <p className="text-xs text-destructive">
                      {programDetailsErrors.targetDepartmentId}
                    </p>
                  ) : null}
                  {departmentForm.majorDepartmentId && targetDepartmentOptions.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No departments exist under the selected major department yet.
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}

            {departmentModalStep === 'programs' && requiresProgramsStep ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-border bg-muted/15 px-4 py-4">
                  <p className="text-sm font-semibold text-foreground">
                    {programStepDepartmentName}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{programStepDescription}</p>
                </div>

                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px_auto] sm:items-start">
                  <div className="space-y-2">
                    <Label htmlFor="programName">Program Name</Label>
                    <Input
                      id="programName"
                      value={programDraft.name}
                      onChange={(event) =>
                        setProgramDraft((previous) => ({
                          ...previous,
                          name: event.target.value,
                        }))
                      }
                      placeholder="e.g., BS Information Technology"
                    />
                    <div className="min-h-5">
                      {programErrors.name ? (
                        <p className="text-xs text-destructive">{programErrors.name}</p>
                      ) : null}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="programCode">Program Code</Label>
                    <Input
                      id="programCode"
                      value={programDraft.code}
                      onChange={(event) =>
                        setProgramDraft((previous) => ({
                          ...previous,
                          code: event.target.value,
                        }))
                      }
                      placeholder="e.g., BSIT"
                    />
                    <div className="min-h-5">
                      {programErrors.code ? (
                        <p className="text-xs text-destructive">{programErrors.code}</p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 sm:items-start sm:pt-7">
                    <Button type="button" size="sm" className="h-11" onClick={saveProgramDraft}>
                      {editingProgramId ? 'Update' : 'Add'}
                    </Button>
                    {editingProgramId ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-11"
                        onClick={clearProgramDraft}
                      >
                        Cancel
                      </Button>
                    ) : null}
                  </div>
                </div>

                <div className="overflow-hidden rounded-xl border border-border bg-background">
                  <Table aria-label="Draft program list">
                    <TableHeader className="bg-primary/5">
                      <TableRow className="hover:bg-primary/5">
                        <TableHead className="w-12 px-4 py-3">
                          <Checkbox
                            ref={modalProgramSelection.selectAllRef}
                            aria-label="Select all draft programs"
                            checked={modalProgramSelection.allSelectedOnPage}
                            disabled={modalProgramSelection.headerDisabled}
                            onChange={(event) =>
                              modalProgramSelection.toggleAllOnPage(event.currentTarget.checked)
                            }
                          />
                        </TableHead>
                        <TableHead className="px-4 py-3">Program Name</TableHead>
                        <TableHead className="px-4 py-3">Program Code</TableHead>
                        <TableHead className="px-4 py-3 text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {departmentForm.programs.length === 0 ? (
                        <TableRow>
                          <TableCell
                            colSpan={4}
                            className="px-4 py-8 text-center text-sm text-muted-foreground"
                          >
                            No programs added yet.
                          </TableCell>
                        </TableRow>
                      ) : (
                        pagedDraftPrograms.map((program) => (
                          <TableRow key={program.id}>
                            <TableCell className="px-4 py-3">
                              <Checkbox
                                aria-label={`Select draft program ${program.name}`}
                                checked={modalProgramSelection.selectedIds.has(program.id)}
                                onChange={(event) =>
                                  modalProgramSelection.toggleOne(
                                    program.id,
                                    event.currentTarget.checked,
                                  )
                                }
                              />
                            </TableCell>
                            <TableCell className="px-4 py-3 text-foreground">
                              {program.name}
                            </TableCell>
                            <TableCell className="px-4 py-3 text-muted-foreground">
                              {program.code}
                            </TableCell>
                            <TableCell className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-1">
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="size-8"
                                  aria-label={`Edit draft program ${program.name}`}
                                  onClick={() => {
                                    setEditingProgramId(program.id)
                                    setProgramDraft({
                                      name: program.name,
                                      code: program.code,
                                    })
                                    setProgramErrors({})
                                  }}
                                >
                                  <Pencil className="size-4" aria-hidden="true" />
                                </Button>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                  aria-label={`Delete draft program ${program.name}`}
                                  onClick={() => {
                                    setDeleteTarget({
                                      kind: 'draft_program',
                                      programId: program.id,
                                    })
                                    setDeleteOpen(true)
                                  }}
                                >
                                  <Trash2 className="size-4" aria-hidden="true" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                  <div className="border-t border-border bg-background px-4 py-4">
                    <TablePagination
                      pagination={{
                        page: safeProgramPage,
                        pageSize: programTablePageSize,
                        totalItems: departmentForm.programs.length,
                        totalPages: totalProgramPages,
                      }}
                      onPageChange={setProgramTablePage}
                      onPageSizeChange={(nextPageSize) => {
                        setProgramTablePageSize(nextPageSize)
                        setProgramTablePage(1)
                      }}
                      pageSizeOptions={[5, 10, 25]}
                      showFirstLastButtons={false}
                    />
                  </div>
                </div>
                {programStepRequirementError ? (
                  <p className="text-xs text-destructive">{programStepRequirementError}</p>
                ) : null}
              </div>
            ) : null}
          </div>

          <DialogFooter className="border-t px-6 py-4 sm:justify-between">
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={() => closeDepartmentModal(false)}>
                Cancel
              </Button>
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              {departmentModalStep !== 'setup_type' ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setShowValidation(false)
                    setDepartmentModalStep(
                      departmentModalStep === 'programs' ? 'details' : 'setup_type',
                    )
                  }}
                >
                  Back
                </Button>
              ) : null}

              {departmentModalStep === 'setup_type' ? (
                <Button
                  type="button"
                  disabled={!departmentForm.setupType}
                  onClick={() => setDepartmentModalStep('details')}
                >
                  Continue
                </Button>
              ) : null}

              {departmentModalStep === 'details' && isDepartmentOnlySetup ? (
                <Button type="button" onClick={submitDepartmentModal}>
                  {departmentModalMode === 'edit' ? 'Save Changes' : 'Add Department'}
                </Button>
              ) : null}

              {departmentModalStep === 'details' &&
              (isProgramOnlySetup || isDepartmentWithProgramsSetup) ? (
                <Button
                  type="button"
                  onClick={() => {
                    if (!validateDepartmentDetailsStep()) {
                      return
                    }
                    setDepartmentModalStep('programs')
                  }}
                >
                  Continue to Programs
                </Button>
              ) : null}

              {departmentModalStep === 'programs' && requiresProgramsStep ? (
                <Button type="button" onClick={submitDepartmentModal}>
                  {departmentModalMode === 'edit'
                    ? 'Save Changes'
                    : isProgramOnlySetup
                      ? 'Add Programs'
                      : 'Add Department'}
                </Button>
              ) : null}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteOpen}
        onOpenChange={(next) => {
          setDeleteOpen(next)
          if (!next) {
            setDeleteTarget(null)
          }
        }}
      >
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md">
          <DialogHeader className="border-b px-6 py-5">
            <DialogTitle>{deleteInfo?.title ?? 'Delete record?'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 px-6 py-5">
            <DialogDescription className="text-sm text-muted-foreground">
              {deleteInfo?.description ?? ''}
            </DialogDescription>
            <div className="rounded-xl border border-border bg-muted/10 p-4 text-sm">
              <p className="font-medium text-foreground">{deleteInfo?.name ?? '—'}</p>
            </div>
          </div>
          <DialogFooter className="border-t px-6 py-4">
            <Button type="button" variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteInfo?.cannotDelete ?? true}
              onClick={() => deleteInfo?.onConfirm()}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={importOpen} onOpenChange={closeImportFlow}>
        <DialogContent
          className={cn(
            'flex max-h-[calc(100vh-2rem)] max-w-[calc(100vw-2rem)] flex-col overflow-hidden p-0',
            importStep === 'complete'
              ? 'sm:max-w-md'
              : importStep === 'analyze'
                ? 'sm:max-w-6xl lg:max-w-[78rem]'
                : 'sm:max-w-4xl',
          )}
        >
          {importStep !== 'complete' ? (
            <>
              <DialogHeader className="border-b px-6 py-5">
                <DialogTitle>{importDialogTitle}</DialogTitle>
                <DialogDescription>{importDialogDescription}</DialogDescription>
              </DialogHeader>

              <div className="flex-1 overflow-y-auto px-6 py-5">
                <div className="space-y-6">
                  {importStep === 'select_type' ? (
                    <div className="grid gap-3 sm:grid-cols-3">
                      {IMPORT_TYPE_OPTIONS.map((option) => {
                        const config = IMPORT_TYPE_CONFIGS[option.value]
                        const isSelected = importType === option.value

                        return (
                          <button
                            key={option.value}
                            type="button"
                            aria-label={config.label}
                            onClick={() => selectImportType(option.value)}
                            className={cn(
                              'rounded-xl border p-5 text-left transition-colors',
                              isSelected
                                ? 'border-primary/30 bg-primary/5'
                                : 'border-border bg-background hover:bg-muted/20',
                            )}
                          >
                            <div className="flex items-start gap-4">
                              <div className="grid size-11 place-items-center rounded-lg bg-primary/10 text-primary">
                                {getImportTypeIcon(option.icon)}
                              </div>
                              <div className="space-y-1">
                                <p className="text-sm font-semibold text-foreground">
                                  {config.label}
                                </p>
                                <p className="text-sm text-muted-foreground">
                                  {config.description}
                                </p>
                              </div>
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  ) : null}

                  {importStep === 'upload' && selectedImportConfig ? (
                    <div className="space-y-4">
                      {!importFile ? (
                        <div
                          role="button"
                          tabIndex={0}
                          aria-label={`Upload ${selectedImportConfig.label} file`}
                          onKeyDown={(event) => {
                            if (event.key !== 'Enter' && event.key !== ' ') {
                              return
                            }
                            triggerImportFilePicker()
                          }}
                          onClick={triggerImportFilePicker}
                          onDragOver={(event) => {
                            event.preventDefault()
                            setImportDragging(true)
                          }}
                          onDragLeave={() => setImportDragging(false)}
                          onDrop={(event) => {
                            event.preventDefault()
                            setImportDragging(false)
                            const droppedFile = event.dataTransfer.files?.[0]
                            if (droppedFile) {
                              selectImportFile(droppedFile)
                            }
                          }}
                          className={cn(
                            'rounded-xl border border-dashed px-8 py-12 text-center transition-colors',
                            importDragging
                              ? 'border-primary bg-primary/5'
                              : 'border-border bg-muted/10',
                          )}
                        >
                          <div className="mx-auto flex max-w-md flex-col items-center gap-4">
                            <div className="grid size-12 place-items-center rounded-full bg-primary/10 text-primary">
                              <Upload className="size-6" aria-hidden="true" />
                            </div>
                            <div className="space-y-1">
                              <p className="text-sm font-semibold text-foreground">
                                Click to upload or drag and drop
                              </p>
                              <p className="text-xs text-muted-foreground">
                                CSV or XLSX files only (Max. 10MB)
                              </p>
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              onClick={(event) => {
                                event.stopPropagation()
                                triggerImportFilePicker()
                              }}
                            >
                              Browse File
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-border bg-background p-4">
                          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex items-center gap-3">
                              <div className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
                                <FileSpreadsheet className="size-5" aria-hidden="true" />
                              </div>
                              <div>
                                <p className="text-sm font-semibold text-foreground">
                                  {importFile.name}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  {formatBytes(importFile.size)} selected for analysis
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-9"
                                aria-label="Remove selected import file"
                                onClick={() => {
                                  setImportFile(null)
                                  setImportValidation({ status: 'idle' })
                                }}
                              >
                                <Trash2 className="size-4" aria-hidden="true" />
                              </Button>
                            </div>
                          </div>
                        </div>
                      )}

                      <input
                        id="department-program-import-file"
                        aria-label={`Upload ${selectedImportConfig.label} file`}
                        type="file"
                        accept=".csv,.xlsx"
                        className="hidden"
                        onChange={(event) => {
                          const nextFile = event.target.files?.[0]
                          if (nextFile) {
                            selectImportFile(nextFile)
                          }
                          event.currentTarget.value = ''
                        }}
                      />

                      {importValidation.status === 'upload_error' ? (
                        <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                          {importValidation.message}
                        </div>
                      ) : null}

                      <div className="flex flex-col gap-4 rounded-xl border border-border bg-muted/10 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-center gap-3">
                          <div className="grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground">
                            <Download className="size-5" aria-hidden="true" />
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-foreground">
                              Need a template?
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Download the correct file format before importing.
                            </p>
                          </div>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="text-primary"
                          onClick={() =>
                            downloadTextFile(
                              selectedImportConfig.templateFilename,
                              selectedImportConfig.templateContent,
                              'text/csv;charset=utf-8',
                            )
                          }
                        >
                          Download Template
                          <Download className="ml-2 size-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  {importStep === 'analyze' && selectedImportConfig ? (
                    <div className="space-y-4">
                      <div className="rounded-xl border border-border bg-muted/10 p-4">
                        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                          <div className="flex items-center gap-3">
                            <div className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
                              <FileSpreadsheet className="size-5" aria-hidden="true" />
                            </div>
                            <div>
                              <p className="text-sm font-semibold text-foreground">
                                {importFile?.name ?? '—'}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {selectedImportConfig.label} import
                              </p>
                            </div>
                          </div>

                          <div className="w-full max-w-sm space-y-2">
                            <div className="flex items-center justify-between text-xs text-muted-foreground">
                              <span>
                                {importValidation.status === 'validated'
                                  ? 'Analysis complete'
                                  : 'Analyzing file'}
                              </span>
                              <span className="font-medium text-foreground">
                                {importValidation.status === 'validated'
                                  ? '100%'
                                  : importValidation.status === 'validating'
                                    ? `${importValidation.progress}%`
                                    : '—'}
                              </span>
                            </div>
                            <Progress
                              value={
                                importValidation.status === 'validated'
                                  ? 100
                                  : importValidation.status === 'validating'
                                    ? importValidation.progress
                                    : 0
                              }
                            />
                          </div>
                        </div>
                      </div>

                      <div className="grid gap-3 lg:grid-cols-3">
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-500/30 dark:bg-emerald-500/10">
                          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-200">
                            Ready to Import
                          </p>
                          <p className="mt-1 text-2xl font-semibold text-emerald-700 dark:text-emerald-200">
                            {importValidation.status === 'validated'
                              ? importValidation.readyRows
                              : '—'}
                          </p>
                          <p className="mt-1 text-xs text-emerald-700/80 dark:text-emerald-200/80">
                            Rows that passed validation
                          </p>
                        </div>
                        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-500/30 dark:bg-amber-500/10">
                          <p className="text-xs font-medium text-amber-700 dark:text-amber-200">
                            Warnings
                          </p>
                          <p className="mt-1 text-2xl font-semibold text-amber-700 dark:text-amber-200">
                            {importValidation.status === 'validated'
                              ? importValidation.warningRows
                              : '—'}
                          </p>
                          <p className="mt-1 text-xs text-amber-700/80 dark:text-amber-200/80">
                            Rows with minor issues but still importable
                          </p>
                        </div>
                        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3">
                          <p className="text-xs font-medium text-destructive">Errors</p>
                          <p className="mt-1 text-2xl font-semibold text-destructive">
                            {importValidation.status === 'validated'
                              ? importValidation.errorRows
                              : '—'}
                          </p>
                          <p className="mt-1 text-xs text-destructive/80">
                            Rows that will be excluded
                          </p>
                        </div>
                      </div>

                      {validatedImportState && validatedImportState.importableRows === 0 ? (
                        <div className="flex flex-col gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <p className="text-sm font-semibold text-destructive">
                              No valid rows available for import.
                            </p>
                            <p className="mt-1 text-xs text-destructive/80">
                              Please fix the errors and re-upload the file.
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            className="border-destructive/30 bg-background text-destructive hover:bg-destructive/5 hover:text-destructive"
                            onClick={() => downloadImportErrorRows(selectedImportConfig)}
                          >
                            Download Error Rows
                          </Button>
                        </div>
                      ) : null}

                      {validatedImportState &&
                      validatedImportState.importableRows > 0 &&
                      validatedImportState.errorRows > 0 ? (
                        <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-500/30 dark:bg-amber-500/10 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <p className="text-sm font-semibold text-amber-700 dark:text-amber-200">
                              Some rows contain errors and will be skipped.
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              You can proceed with importing valid rows only.
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            className="border-amber-200 bg-background text-amber-700 hover:bg-amber-50 hover:text-amber-700 dark:border-amber-500/30 dark:bg-transparent dark:text-amber-200 dark:hover:bg-amber-500/10 dark:hover:text-amber-200"
                            onClick={() => downloadImportErrorRows(selectedImportConfig)}
                          >
                            Download Error Rows
                          </Button>
                        </div>
                      ) : null}

                      <div className="max-h-[360px] overflow-auto rounded-xl border border-border bg-background">
                        <Table aria-label="Import analysis preview" className="min-w-[62rem]">
                          <TableHeader className="bg-primary/5">
                            <TableRow className="hover:bg-primary/5">
                              <TableHead className="sticky top-0 px-4 py-3 bg-primary/5">
                                Type
                              </TableHead>
                              <TableHead className="sticky top-0 px-4 py-3 bg-primary/5">
                                Name
                              </TableHead>
                              <TableHead className="sticky top-0 px-4 py-3 bg-primary/5">
                                Code
                              </TableHead>
                              {showTargetMajorDepartmentColumn ? (
                                <TableHead className="sticky top-0 px-4 py-3 bg-primary/5">
                                  Target Major Department
                                </TableHead>
                              ) : null}
                              {showTargetDepartmentColumn ? (
                                <TableHead className="sticky top-0 px-4 py-3 bg-primary/5">
                                  Target Department
                                </TableHead>
                              ) : null}
                              <TableHead className="sticky top-0 px-4 py-3 bg-primary/5">
                                Validation Status
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {selectedImportConfig.previewRows.map((row) => {
                              const statusMeta = getImportStatusMeta(row.status)
                              const rowClassName =
                                row.status === 'error'
                                  ? 'bg-destructive/5 hover:bg-destructive/10'
                                  : row.status === 'warning'
                                    ? 'bg-amber-50/70 hover:bg-amber-50 dark:bg-amber-500/5 dark:hover:bg-amber-500/10'
                                    : undefined

                              return (
                                <TableRow key={row.index} className={rowClassName}>
                                  <TableCell className="px-4 py-3 text-foreground">
                                    {getImportEntityTypeLabel(row.entityType)}
                                  </TableCell>
                                  <TableCell className="px-4 py-3 text-foreground">
                                    {row.name}
                                  </TableCell>
                                  <TableCell className="px-4 py-3 text-muted-foreground">
                                    {row.code}
                                  </TableCell>
                                  {showTargetMajorDepartmentColumn ? (
                                    <TableCell className="px-4 py-3 text-muted-foreground">
                                      {row.targetMajorDepartment || '—'}
                                    </TableCell>
                                  ) : null}
                                  {showTargetDepartmentColumn ? (
                                    <TableCell className="px-4 py-3 text-muted-foreground">
                                      {row.targetDepartment || '—'}
                                    </TableCell>
                                  ) : null}
                                  <TableCell className="px-4 py-3">
                                    <div className="space-y-2">
                                      <Badge variant="outline" className={statusMeta.className}>
                                        {statusMeta.label}
                                      </Badge>
                                      {row.message ? (
                                        <p
                                          className={cn(
                                            'text-xs',
                                            row.status === 'error'
                                              ? 'text-destructive'
                                              : row.status === 'warning'
                                                ? 'text-amber-700 dark:text-amber-200'
                                                : 'text-muted-foreground',
                                          )}
                                        >
                                          {row.message}
                                        </p>
                                      ) : null}
                                    </div>
                                  </TableCell>
                                </TableRow>
                              )
                            })}
                          </TableBody>
                        </Table>
                      </div>

                      {validatedImportState ? (
                        <p className="text-sm text-muted-foreground">
                          {validatedImportState.importableRows} row
                          {validatedImportState.importableRows === 1 ? '' : 's'} will be imported.{' '}
                          {validatedImportState.errorRows} row
                          {validatedImportState.errorRows === 1 ? '' : 's'} will be skipped due to
                          errors.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4">
                <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <Button type="button" variant="outline" onClick={() => closeImportFlow(false)}>
                    Cancel
                  </Button>

                  {importStep === 'select_type' ? (
                    <Button
                      type="button"
                      disabled={!importType}
                      onClick={() => setImportStep('upload')}
                    >
                      Continue
                    </Button>
                  ) : null}

                  {importStep === 'upload' ? (
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setImportStep('select_type')
                          setImportFile(null)
                          setImportDragging(false)
                          setImportPending(false)
                          setImportValidation({ status: 'idle' })
                        }}
                      >
                        Back
                      </Button>
                      <Button
                        type="button"
                        disabled={
                          !importFile || importValidation.status === 'upload_error' || importPending
                        }
                        onClick={startValidation}
                      >
                        {importPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
                        Analyze File
                      </Button>
                    </div>
                  ) : null}

                  {importStep === 'analyze' ? (
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => {
                          setImportStep('upload')
                          setImportPending(false)
                          setImportValidation({ status: 'idle' })
                        }}
                      >
                        Back
                      </Button>
                      <Button
                        type="button"
                        disabled={
                          importValidation.status !== 'validated' ||
                          importValidation.importableRows === 0
                        }
                        onClick={finishImport}
                      >
                        {importReviewButtonLabel}
                      </Button>
                    </div>
                  ) : null}
                </div>
              </DialogFooter>
            </>
          ) : null}

          {importStep === 'complete' ? (
            <>
              <DialogHeader className="border-b px-6 py-5">
                <DialogTitle>Import Complete</DialogTitle>
                <DialogDescription>
                  {selectedImportConfig
                    ? `${selectedImportConfig.label} were applied to the current academic hierarchy.`
                    : 'The selected records have been applied to the current academic hierarchy.'}
                </DialogDescription>
              </DialogHeader>

              <div className="flex-1 overflow-y-auto px-6 py-5">
                <div className="space-y-4 text-center">
                  <div className="mx-auto grid size-14 place-items-center rounded-full bg-primary/10 text-primary">
                    <Check className="size-7" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-lg font-semibold text-foreground">
                      Import finished successfully.
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {importValidation.status === 'validated'
                        ? `${importValidation.importableRows} record${
                            importValidation.importableRows === 1 ? '' : 's'
                          } were added or merged into the hierarchy.`
                        : 'The import completed successfully.'}
                    </p>
                  </div>

                  {importValidation.status === 'validated' && importValidation.warningRows > 0 ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-left dark:border-amber-500/30 dark:bg-amber-500/10">
                      <p className="text-sm font-semibold text-amber-700 dark:text-amber-200">
                        {importValidation.warningRows} warning row
                        {importValidation.warningRows === 1 ? '' : 's'} updated existing records
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Review merged records if you want to confirm the final hierarchy after
                        import.
                      </p>
                    </div>
                  ) : null}
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4">
                <Button type="button" className="w-full" onClick={() => closeImportFlow(false)}>
                  Return to Departments & Programs
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </section>
  )
}
