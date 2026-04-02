import type { JSX } from 'react'
import { useCallback, useMemo, useState } from 'react'

import {
  Check,
  CircleAlert,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'

import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { StatusFilterDropdown } from '@/components/common/StatusFilterDropdown'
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
import { Progress } from '@/components/ui/progress'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { usePageBulkSelection } from '@/hooks/use-page-bulk-selection'

type UiState = 'loaded' | 'loading' | 'error'

type OfferingRow = {
  id: string
  edpCode: string
  courseCode: string
  descriptiveTitle: string
  days: string
  startTime: string
  endTime: string
  room: string
  classType: string
  academicYear: string
  semester: string
  program: string
  instructor: string
  locked?: boolean
}

type OfferingModalMode = 'add' | 'edit'

type OfferingFormState = {
  edpCode: string
  courseCode: string
  days: string
  startTime: string
  endTime: string
  room: string
  classType: string
  instructor: string
}

type ImportStep = 'upload' | 'review' | 'complete'

type ImportValidationState =
  | { status: 'idle' }
  | { status: 'validating'; progress: number }
  | {
      status: 'validated'
      totalRows: number
      invalidRows: number
    }
  | { status: 'upload_error'; message: string }

type ImportPreviewRow = {
  index: number
  edpCode: string
  courseCode: string
  days: string
  startTime: string
  endTime: string
  program: string
  instructor: string
  isValid: boolean
  errorReason?: string
}

type SubjectCatalogItem = {
  courseCode: string
  descriptiveTitle: string
}

const SUBJECT_CATALOG: SubjectCatalogItem[] = [
  { courseCode: 'CC-ACCTG21', descriptiveTitle: 'Fundamentals of Accounting' },
  { courseCode: 'CC-DASTRUC21', descriptiveTitle: 'Data Structures' },
  { courseCode: 'CC-DIGILOG21', descriptiveTitle: 'Digital Logic Design' },
  { courseCode: 'CC-TWRITE21', descriptiveTitle: 'Technical Writing' },
  { courseCode: 'IT-OOPROG21', descriptiveTitle: 'Object-Oriented Programming' },
]

const COURSE_FILTER_OPTIONS = [
  { value: 'all', label: 'All Course' },
  ...SUBJECT_CATALOG.map((s) => ({ value: s.courseCode, label: s.courseCode })),
]

const INSTRUCTOR_OPTIONS = [
  { value: 'all', label: 'All Teachers' },
  { value: 'Dr. Janette Tanquis', label: 'Dr. Janette Tanquis' },
  { value: 'Prof. Maria Santos', label: 'Prof. Maria Santos' },
  { value: 'Engr. Alex Reyes', label: 'Engr. Alex Reyes' },
]

const DAYS_OPTIONS = [
  { value: 'MWF', label: 'MWF' },
  { value: 'MW', label: 'MW' },
  { value: 'TTH', label: 'TTH' },
  { value: 'TTHSU', label: 'TTHSU' },
]

const CLASS_TYPE_OPTIONS = [
  { value: 'Lecture', label: 'Lecture' },
  { value: 'Lab', label: 'Lab' },
  { value: 'Both', label: 'Both' },
]

const IMPORT_PREVIEW_ROWS: ImportPreviewRow[] = [
  {
    index: 1,
    edpCode: '49626',
    courseCode: 'CC-ACCTG21',
    days: 'MWF',
    startTime: '02:30 PM',
    endTime: '03:30 PM',
    program: 'BSIT',
    instructor: 'Dr. Janette Tanquis',
    isValid: true,
  },
  {
    index: 2,
    edpCode: '49570',
    courseCode: 'CC-DASTRUC21',
    days: 'TTH',
    startTime: '01:30 PM',
    endTime: '02:30 PM',
    program: 'BSIT',
    instructor: 'Dr. Janette Tanquis',
    isValid: true,
  },
  {
    index: 3,
    edpCode: 'EDP-XX',
    courseCode: 'CC-DIGILOG21',
    days: 'MW',
    startTime: '12:00 PM',
    endTime: '01:00 PM',
    program: 'BSIT',
    instructor: 'Dr. Janette Tanquis',
    isValid: false,
    errorReason: 'Invalid EDP code format.',
  },
  {
    index: 4,
    edpCode: '49591',
    courseCode: 'UNKNOWN',
    days: 'TTH',
    startTime: '07:30 AM',
    endTime: '09:00 AM',
    program: 'BSIT',
    instructor: 'Dr. Janette Tanquis',
    isValid: false,
    errorReason: 'Course code does not exist in Subjects.',
  },
  {
    index: 5,
    edpCode: '49605',
    courseCode: 'IT-OOPROG21',
    days: 'MW',
    startTime: '04:30 PM',
    endTime: '06:00 PM',
    program: 'BSIT',
    instructor: 'Prof. Maria Santos',
    isValid: true,
  },
]

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const val = bytes / Math.pow(1024, idx)
  return `${val.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`
}

function isAllowedImportFile(file: File): boolean {
  const name = file.name.toLowerCase()
  return name.endsWith('.csv') || name.endsWith('.xls') || name.endsWith('.xlsx')
}

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

function toMinutes(time: string): number {
  const trimmed = time.trim()
  if (!trimmed) return NaN
  const normalized = trimmed.toUpperCase()

  const ampmMatch = normalized.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/)
  if (ampmMatch) {
    const hh = Number(ampmMatch[1])
    const mm = Number(ampmMatch[2])
    const mer = ampmMatch[3]
    if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 1 || hh > 12 || mm < 0 || mm > 59)
      return NaN
    const hour24 = mer === 'AM' ? (hh === 12 ? 0 : hh) : hh === 12 ? 12 : hh + 12
    return hour24 * 60 + mm
  }

  const match24 = normalized.match(/^(\d{1,2}):(\d{2})$/)
  if (match24) {
    const hh = Number(match24[1])
    const mm = Number(match24[2])
    if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59)
      return NaN
    return hh * 60 + mm
  }

  return NaN
}

function formatTimeRange(start: string, end: string): string {
  const fmt = (t: string) => {
    const minutes = toMinutes(t)
    if (!Number.isFinite(minutes)) return t
    const hh = Math.floor(minutes / 60)
    const mm = minutes % 60
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) return t
    const mer = hh >= 12 ? 'PM' : 'AM'
    const h12 = ((hh + 11) % 12) + 1
    const padded = String(mm).padStart(2, '0')
    return `${h12}:${padded} ${mer}`
  }
  return `${fmt(start)} - ${fmt(end)}`
}

function formatSchedule(days: string, start: string, end: string): string {
  const timeRange = formatTimeRange(start, end).replace(' - ', ' – ')
  return `${days} • ${timeRange}`
}

function formatAcademicTerm(academicYear: string, semester: string): string {
  return `${academicYear} · ${semester}`
}

function emptyOfferingForm(): OfferingFormState {
  return {
    edpCode: '',
    courseCode: '',
    days: '',
    startTime: '',
    endTime: '',
    room: '',
    classType: '',
    instructor: '',
  }
}

function SelectField(props: {
  id: string
  label: string
  value: string
  placeholder: string
  options: Array<{ value: string; label: string }>
  onChange: (value: string) => void
  disabled?: boolean
  error?: string
}): JSX.Element {
  const hasError = !!props.error
  const selectOptions = props.options.filter((option) => option.value !== '')
  return (
    <div className="space-y-1.5">
      <SharedSelectField
        id={props.id}
        label={props.label}
        value={props.value}
        options={selectOptions}
        onValueChange={props.onChange}
        disabled={props.disabled}
        placeholder={props.placeholder}
        ariaInvalid={hasError}
      />
      {hasError && <p className="text-xs text-destructive">{props.error}</p>}
    </div>
  )
}

const BASE_OFFERINGS: OfferingRow[] = [
  {
    id: 'OFR-001',
    edpCode: '49626',
    courseCode: 'CC-ACCTG21',
    descriptiveTitle: 'Fundamentals of Accounting',
    days: 'TTHSU',
    startTime: '14:30',
    endTime: '15:30',
    room: 'Room 302',
    classType: 'Lecture',
    academicYear: '2025-2026',
    semester: '1st Semester',
    program: 'BSIT',
    instructor: 'Dr. Janette Tanquis',
  },
  {
    id: 'OFR-002',
    edpCode: '49570',
    courseCode: 'CC-DASTRUC21',
    descriptiveTitle: 'Data Structures',
    days: 'TTH',
    startTime: '13:30',
    endTime: '14:30',
    room: 'Lab 204',
    classType: 'Both',
    academicYear: '2025-2026',
    semester: '1st Semester',
    program: 'BSIT',
    instructor: 'Dr. Janette Tanquis',
  },
  {
    id: 'OFR-003',
    edpCode: '49584',
    courseCode: 'CC-DIGILOG21',
    descriptiveTitle: 'Digital Logic Design',
    days: 'MW',
    startTime: '12:00',
    endTime: '13:00',
    room: 'Room 214',
    classType: 'Lecture',
    academicYear: '2025-2026',
    semester: '1st Semester',
    program: 'BSIT',
    instructor: 'Dr. Janette Tanquis',
  },
  {
    id: 'OFR-004',
    edpCode: '49591',
    courseCode: 'CC-TWRITE21',
    descriptiveTitle: 'Technical Writing',
    days: 'TTH',
    startTime: '07:30',
    endTime: '09:00',
    room: 'Room 118',
    classType: 'Lecture',
    academicYear: '2025-2026',
    semester: '1st Semester',
    program: 'BSIT',
    instructor: 'Dr. Janette Tanquis',
    locked: true,
  },
  {
    id: 'OFR-005',
    edpCode: '49605',
    courseCode: 'IT-OOPROG21',
    descriptiveTitle: 'Object-Oriented Programming',
    days: 'MW',
    startTime: '16:30',
    endTime: '18:00',
    room: 'Lab 310',
    classType: 'Lab',
    academicYear: '2025-2026',
    semester: '1st Semester',
    program: 'BSIT',
    instructor: 'Dr. Janette Tanquis',
  },
]

const MOCK_OFFERINGS: OfferingRow[] = Array.from({ length: 24 }, (_, idx) => {
  const base = BASE_OFFERINGS[idx % BASE_OFFERINGS.length]
  if (idx < BASE_OFFERINGS.length) return base
  return {
    ...base,
    id: `${base.id}-${String(idx + 1).padStart(2, '0')}`,
    edpCode: String(Number(base.edpCode) + idx * 7),
    locked: idx % 11 === 0,
  }
})

export default function SubjectOfferingsPage(): JSX.Element {
  const [uiState] = useState<UiState>('loaded')

  const [search, setSearch] = useState('')
  const [courseFilter, setCourseFilter] = useState<string>('all')
  const [teacherFilter, setTeacherFilter] = useState<string>('all')

  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const debouncedSearch = useDebouncedValue(search, 250)

  const [offeringModalOpen, setOfferingModalOpen] = useState(false)
  const [offeringModalMode, setOfferingModalMode] = useState<OfferingModalMode>('add')
  const [offeringEditingId, setOfferingEditingId] = useState<string | null>(null)
  const [offeringForm, setOfferingForm] = useState<OfferingFormState>(() => emptyOfferingForm())
  const [showValidation, setShowValidation] = useState(false)
  const [savePending, setSavePending] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<keyof OfferingFormState | 'timeRange', string>>
  >({})

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<OfferingRow | null>(null)

  const [importOpen, setImportOpen] = useState(false)
  const [importStep, setImportStep] = useState<ImportStep>('upload')
  const [importDragging, setImportDragging] = useState(false)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importValidation, setImportValidation] = useState<ImportValidationState>({
    status: 'idle',
  })
  const [importPending, setImportPending] = useState(false)

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase()
    return MOCK_OFFERINGS.filter((row) => {
      if (courseFilter !== 'all' && row.courseCode !== courseFilter) return false
      if (teacherFilter !== 'all' && row.instructor !== teacherFilter) return false
      if (!q) return true
      return (
        row.edpCode.toLowerCase().includes(q) ||
        row.courseCode.toLowerCase().includes(q) ||
        row.descriptiveTitle.toLowerCase().includes(q)
      )
    })
  }, [courseFilter, debouncedSearch, teacherFilter])

  const totalResults = filtered.length
  const totalPages = Math.max(1, Math.ceil(totalResults / pageSize))
  const safePage = Math.min(Math.max(page, 1), totalPages)
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, pageSize, safePage])

  const pageRowIds = useMemo(() => pageRows.map((r) => r.id), [pageRows])
  const bulkSelection = usePageBulkSelection(pageRowIds, { disabled: uiState !== 'loaded' })

  const offeringBeingEdited = useMemo(() => {
    if (!offeringEditingId) return null
    return MOCK_OFFERINGS.find((o) => o.id === offeringEditingId) ?? null
  }, [offeringEditingId])

  const offeringIsLocked = !!offeringBeingEdited?.locked

  const resetToFirstPage = () => setPage(1)

  const openAddOffering = () => {
    setOfferingModalMode('add')
    setOfferingEditingId(null)
    setOfferingForm(emptyOfferingForm())
    setFieldErrors({})
    setShowValidation(false)
    setSavePending(false)
    setOfferingModalOpen(true)
  }

  const openEditOffering = (row: OfferingRow) => {
    setOfferingModalMode('edit')
    setOfferingEditingId(row.id)
    setOfferingForm({
      edpCode: row.edpCode,
      courseCode: row.courseCode,
      days: row.days,
      startTime: row.startTime,
      endTime: row.endTime,
      room: row.room,
      classType: row.classType,
      instructor: row.instructor,
    })
    setFieldErrors({})
    setShowValidation(false)
    setSavePending(false)
    setOfferingModalOpen(true)
  }

  const openDeleteOffering = (row: OfferingRow) => {
    setDeleteTarget(row)
    setDeleteOpen(true)
  }

  const openImportOfferings = () => {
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
      setImportValidation({
        status: 'upload_error',
        message: 'Unsupported file type. Please upload CSV, XLS, or XLSX.',
      })
      return
    }
    if (file.size > maxBytes) {
      setImportFile(null)
      setImportValidation({
        status: 'upload_error',
        message: 'File is too large. Max file size is 10MB.',
      })
      return
    }
    setImportFile(file)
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
        setImportValidation({ status: 'validated', totalRows: 150, invalidRows: hasErrors ? 2 : 0 })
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

  const validateOfferingForm = useCallback((): Partial<
    Record<keyof OfferingFormState | 'timeRange', string>
  > => {
    const errors: Partial<Record<keyof OfferingFormState | 'timeRange', string>> = {}
    const schedulingFieldsChangedFromOriginal =
      offeringModalMode !== 'edit' ||
      !offeringBeingEdited ||
      offeringForm.days !== offeringBeingEdited.days ||
      offeringForm.startTime !== offeringBeingEdited.startTime ||
      offeringForm.endTime !== offeringBeingEdited.endTime ||
      offeringForm.instructor.trim() !== offeringBeingEdited.instructor.trim()
    const required: Array<keyof OfferingFormState> = [
      'edpCode',
      'courseCode',
      'days',
      'startTime',
      'endTime',
      'room',
      'classType',
      'instructor',
    ]
    for (const k of required) {
      if (!offeringForm[k].trim()) errors[k] = 'This field is required.'
    }

    if (offeringModalMode === 'add' && offeringForm.edpCode.trim()) {
      const exists = MOCK_OFFERINGS.some((o) => o.edpCode.trim() === offeringForm.edpCode.trim())
      if (exists) errors.edpCode = 'EDP code must be unique.'
    }

    const start = toMinutes(offeringForm.startTime)
    const end = toMinutes(offeringForm.endTime)
    if (Number.isFinite(start) && Number.isFinite(end) && start >= end) {
      errors.timeRange = 'Start time must be earlier than end time.'
    }

    if (
      schedulingFieldsChangedFromOriginal &&
      offeringForm.days &&
      offeringForm.startTime &&
      offeringForm.endTime &&
      offeringForm.instructor &&
      Number.isFinite(start) &&
      Number.isFinite(end)
    ) {
      const conflicts = MOCK_OFFERINGS.some((o) => {
        if (offeringModalMode === 'edit' && o.id === offeringEditingId) return false
        if (o.days !== offeringForm.days) return false
        if (o.instructor !== offeringForm.instructor) return false
        const s = toMinutes(o.startTime)
        const e = toMinutes(o.endTime)
        return start < e && end > s
      })
      if (conflicts) errors.instructor = 'Instructor has an existing schedule during this time.'
    }

    return errors
  }, [offeringBeingEdited, offeringEditingId, offeringForm, offeringModalMode])

  const canSave = useMemo(() => {
    if (offeringModalMode === 'edit' && offeringIsLocked) return false
    const errors = validateOfferingForm()
    return Object.keys(errors).length === 0
  }, [offeringIsLocked, offeringModalMode, validateOfferingForm])

  return (
    <section aria-label="University setup subject offerings" className="space-y-6">
      <PageSectionIntro
        eyebrow="University Setup"
        title="Subject Offerings"
        description="Manage scheduled offerings, program assignments, and instructor readiness records for the current term."
        actions={
          <>
            <Button variant="outline" onClick={openImportOfferings}>
              <Upload className="mr-2 size-4" />
              Import offerings
            </Button>
            <Button onClick={openAddOffering}>
              <Plus className="mr-2 size-4" />
              Add offering
            </Button>
          </>
        }
      />

      <FiltersToolbar
        search={
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                resetToFirstPage()
              }}
              placeholder="Search by EDP code, subject code, or description"
              aria-label="Search subject offerings"
              className="pl-9"
            />
          </div>
        }
        filters={
          <>
            <StatusFilterDropdown
              value={courseFilter}
              options={COURSE_FILTER_OPTIONS}
              allValue="all"
              onValueChange={(next) => {
                setCourseFilter(next)
                resetToFirstPage()
              }}
              triggerPlaceholder="Filter by Course"
              allOptionLabel="All courses"
              ariaLabel="Filter offerings by course"
            />
            <StatusFilterDropdown
              value={teacherFilter}
              options={INSTRUCTOR_OPTIONS}
              allValue="all"
              onValueChange={(next) => {
                setTeacherFilter(next)
                resetToFirstPage()
              }}
              triggerPlaceholder="Filter by Teacher"
              allOptionLabel="All teachers"
              ariaLabel="Filter offerings by teacher"
            />
          </>
        }
      />

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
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
              <TableHead className="w-[8.5rem]">EDP Code</TableHead>
              <TableHead className="w-[11rem]">Course Code</TableHead>
              <TableHead className="w-[15rem]">Schedule</TableHead>
              <TableHead className="w-[14rem]">Academic Term</TableHead>
              <TableHead className="w-[13rem]">Instructor</TableHead>
              <TableHead className="w-[6.5rem] text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {uiState === 'loading' ? (
              <TableRow>
                <TableCell colSpan={7} className="p-8 text-center text-sm text-muted-foreground">
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="size-4 animate-spin" />
                    Loading offerings…
                  </span>
                </TableCell>
              </TableRow>
            ) : uiState === 'error' ? (
              <TableRow>
                <TableCell colSpan={7} className="p-8 text-center text-sm text-muted-foreground">
                  Unable to load offerings. Please try again.
                </TableCell>
              </TableRow>
            ) : totalResults === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="p-8 text-center text-sm text-muted-foreground">
                  {search.trim() || courseFilter !== 'all' || teacherFilter !== 'all'
                    ? 'No offerings match your current filters.'
                    : 'No offerings available yet.'}
                </TableCell>
              </TableRow>
            ) : (
              pageRows.map((row) => {
                const actionDisabled = !!row.locked
                return (
                  <TableRow key={row.id}>
                    <TableCell>
                      <Checkbox
                        aria-label={`Select offering ${row.edpCode}`}
                        checked={bulkSelection.selectedIds.has(row.id)}
                        onChange={(e) => {
                          bulkSelection.toggleOne(row.id, e.currentTarget.checked)
                        }}
                      />
                    </TableCell>
                    <TableCell className="font-semibold text-foreground tabular-nums">
                      {row.edpCode}
                    </TableCell>
                    <TableCell className="font-medium text-foreground">{row.courseCode}</TableCell>
                    <TableCell className="font-medium text-foreground">
                      {formatSchedule(row.days, row.startTime, row.endTime)}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatAcademicTerm(row.academicYear, row.semester)}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{row.instructor}</TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8"
                                aria-label="Edit offering"
                                disabled={actionDisabled}
                                onClick={() => openEditOffering(row)}
                              >
                                <Pencil className="size-4" />
                              </Button>
                            </span>
                          </TooltipTrigger>
                          {actionDisabled && (
                            <TooltipContent sideOffset={6}>Locked – cannot modify</TooltipContent>
                          )}
                        </Tooltip>

                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8"
                                aria-label="Delete offering"
                                disabled={actionDisabled}
                                onClick={() => openDeleteOffering(row)}
                              >
                                <Trash2 className="size-4" />
                              </Button>
                            </span>
                          </TooltipTrigger>
                          {actionDisabled && (
                            <TooltipContent sideOffset={6}>Locked – cannot modify</TooltipContent>
                          )}
                        </Tooltip>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })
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

      <Dialog
        open={offeringModalOpen}
        onOpenChange={(next) => {
          setOfferingModalOpen(next)
          if (!next) {
            setOfferingEditingId(null)
            setOfferingForm(emptyOfferingForm())
            setShowValidation(false)
            setSavePending(false)
            setFieldErrors({})
          }
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
            <DialogTitle>
              <span className="inline-flex items-center gap-2">
                {offeringModalMode === 'edit' ? 'Edit Offering Details' : 'Add Offering Details'}
                {offeringModalMode === 'edit' && offeringIsLocked && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                    <Lock className="size-3" />
                    Locked – cannot modify
                  </span>
                )}
              </span>
            </DialogTitle>
            <DialogDescription>
              Enter the details for the Subject Offerings entry.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="edpCode" className="text-sm font-medium text-foreground">
                EDP Code
              </label>
              <Input
                id="edpCode"
                value={offeringForm.edpCode}
                onChange={(e) => setOfferingForm((p) => ({ ...p, edpCode: e.target.value }))}
                placeholder="e.g., 49626"
                disabled={savePending || offeringModalMode === 'edit'}
                className={
                  showValidation && (fieldErrors.edpCode || validateOfferingForm().edpCode)
                    ? 'border-destructive'
                    : ''
                }
              />
              {showValidation && (fieldErrors.edpCode || validateOfferingForm().edpCode) && (
                <p className="text-xs text-destructive">
                  {fieldErrors.edpCode ?? validateOfferingForm().edpCode}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="courseCode" className="text-sm font-medium text-foreground">
                Course Code
              </label>
              <Input
                id="courseCode"
                value={offeringForm.courseCode}
                onChange={(e) => setOfferingForm((p) => ({ ...p, courseCode: e.target.value }))}
                placeholder="e.g., CC-ACCTG21"
                disabled={savePending || (offeringModalMode === 'edit' && offeringIsLocked)}
                className={
                  showValidation && (fieldErrors.courseCode || validateOfferingForm().courseCode)
                    ? 'border-destructive'
                    : ''
                }
              />
              {showValidation && (fieldErrors.courseCode || validateOfferingForm().courseCode) && (
                <p className="text-xs text-destructive">
                  {fieldErrors.courseCode ?? validateOfferingForm().courseCode}
                </p>
              )}
            </div>

            <SelectField
              id="days"
              label="Days"
              value={offeringForm.days}
              placeholder="Select days"
              options={DAYS_OPTIONS}
              disabled={savePending || (offeringModalMode === 'edit' && offeringIsLocked)}
              onChange={(v) => setOfferingForm((p) => ({ ...p, days: v }))}
              error={showValidation ? (fieldErrors.days ?? validateOfferingForm().days) : undefined}
            />

            <div className="space-y-1.5">
              <p className="text-sm font-medium text-foreground">Time</p>
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                <div className="space-y-1">
                  <div className="relative">
                    <Input
                      type="time"
                      value={offeringForm.startTime}
                      onChange={(e) =>
                        setOfferingForm((p) => ({ ...p, startTime: e.target.value }))
                      }
                      disabled={savePending || (offeringModalMode === 'edit' && offeringIsLocked)}
                      className={
                        showValidation &&
                        (fieldErrors.startTime || validateOfferingForm().startTime)
                          ? 'border-destructive'
                          : ''
                      }
                      aria-label="Start time"
                      step={60}
                    />
                  </div>
                  {showValidation &&
                    (fieldErrors.startTime || validateOfferingForm().startTime) && (
                      <p className="text-xs text-destructive">
                        {fieldErrors.startTime ?? validateOfferingForm().startTime}
                      </p>
                    )}
                </div>

                <span className="text-sm text-muted-foreground">-</span>

                <div className="space-y-1">
                  <div className="relative">
                    <Input
                      type="time"
                      value={offeringForm.endTime}
                      onChange={(e) => setOfferingForm((p) => ({ ...p, endTime: e.target.value }))}
                      disabled={savePending || (offeringModalMode === 'edit' && offeringIsLocked)}
                      className={
                        showValidation && (fieldErrors.endTime || validateOfferingForm().endTime)
                          ? 'border-destructive'
                          : ''
                      }
                      aria-label="End time"
                      step={60}
                    />
                  </div>
                  {showValidation && (fieldErrors.endTime || validateOfferingForm().endTime) && (
                    <p className="text-xs text-destructive">
                      {fieldErrors.endTime ?? validateOfferingForm().endTime}
                    </p>
                  )}
                </div>
              </div>
              {showValidation && (fieldErrors.timeRange || validateOfferingForm().timeRange) && (
                <p className="text-xs text-destructive">
                  {fieldErrors.timeRange ?? validateOfferingForm().timeRange}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="room" className="text-sm font-medium text-foreground">
                Room
              </label>
              <Input
                id="room"
                value={offeringForm.room}
                onChange={(e) => setOfferingForm((p) => ({ ...p, room: e.target.value }))}
                placeholder="e.g., Room 302"
                disabled={savePending || (offeringModalMode === 'edit' && offeringIsLocked)}
                className={
                  showValidation && (fieldErrors.room || validateOfferingForm().room)
                    ? 'border-destructive'
                    : ''
                }
              />
              {showValidation && (fieldErrors.room || validateOfferingForm().room) && (
                <p className="text-xs text-destructive">
                  {fieldErrors.room ?? validateOfferingForm().room}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="instructor" className="text-sm font-medium text-foreground">
                Instructor
              </label>
              <Input
                id="instructor"
                value={offeringForm.instructor}
                onChange={(e) => setOfferingForm((p) => ({ ...p, instructor: e.target.value }))}
                placeholder="e.g., Dr. Janette Tanquis"
                disabled={savePending || (offeringModalMode === 'edit' && offeringIsLocked)}
                className={
                  showValidation && (fieldErrors.instructor || validateOfferingForm().instructor)
                    ? 'border-destructive'
                    : ''
                }
              />
              {showValidation && (fieldErrors.instructor || validateOfferingForm().instructor) && (
                <p className="text-xs text-destructive">
                  {fieldErrors.instructor ?? validateOfferingForm().instructor}
                </p>
              )}
            </div>

            <div className="sm:col-span-2">
              <SelectField
                id="classType"
                label="Class Type"
                value={offeringForm.classType}
                placeholder="Select class type"
                options={CLASS_TYPE_OPTIONS}
                disabled={savePending || (offeringModalMode === 'edit' && offeringIsLocked)}
                onChange={(v) => setOfferingForm((p) => ({ ...p, classType: v }))}
                error={
                  showValidation
                    ? (fieldErrors.classType ?? validateOfferingForm().classType)
                    : undefined
                }
              />
            </div>
          </div>

          <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4">
            <Button
              variant="outline"
              onClick={() => setOfferingModalOpen(false)}
              disabled={savePending}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                setShowValidation(true)
                const errors = validateOfferingForm()
                setFieldErrors(errors)
                if (Object.keys(errors).length > 0) return
                setSavePending(true)
                window.setTimeout(() => {
                  setSavePending(false)
                  setOfferingModalOpen(false)
                }, 650)
              }}
              disabled={!canSave || savePending}
            >
              {savePending && <Loader2 className="mr-2 size-4 animate-spin" />}
              {offeringModalMode === 'edit' ? 'Edit Offerings' : 'Add Offerings'}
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
          <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
            <DialogTitle>Delete offering?</DialogTitle>
            <DialogDescription>
              This will remove the offering from active schedules. You can restore it later if
              needed.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-xl border border-border bg-muted/10 p-4 text-sm">
            <p className="font-medium text-foreground">{deleteTarget?.edpCode ?? '—'}</p>
            <p className="text-muted-foreground">
              {deleteTarget ? `${deleteTarget.courseCode} · ${deleteTarget.program}` : ''}
            </p>
          </div>
          <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4">
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => setDeleteOpen(false)}>
              Delete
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
                ? 'max-h-[calc(100vh-2rem)] max-w-[calc(100vw-2rem)] overflow-hidden sm:max-w-6xl lg:max-w-[78rem] grid-rows-[auto_minmax(0,1fr)_auto]'
                : 'sm:max-w-3xl'
          }
        >
          {importStep === 'upload' ? (
            <>
              <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
                <DialogTitle>Import Subject Offerings</DialogTitle>
                <DialogDescription>
                  Upload your CSV or XLSX file to bulk add subject offerings and class schedules.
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
                        'import-offerings-file',
                      ) as HTMLInputElement | null
                      input?.click()
                    }}
                    onClick={() => {
                      const input = document.getElementById(
                        'import-offerings-file',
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
                  id="import-offerings-file"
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
                        'subject_offerings_template.csv',
                        'edp_code,course_code,days,start_time,end_time,program,instructor\n',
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
                <DialogTitle>Import Subject Offerings</DialogTitle>
                <DialogDescription>
                  Review and validate your data before importing.
                </DialogDescription>
              </DialogHeader>

              <div
                data-testid="subject-offerings-import-review-body"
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
                          Found {importValidation.invalidRows} error
                          {importValidation.invalidRows === 1 ? '' : 's'} in your file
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
                        <span className="size-2 rounded-full bg-muted" /> Valid
                      </span>
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <span className="size-2 rounded-full bg-destructive" /> Invalid
                      </span>
                    </div>
                  </div>

                  <div className="overflow-hidden rounded-xl border border-border bg-muted/10">
                    <Table className="min-w-[58rem]">
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-10 text-xs font-semibold text-primary">
                            #
                          </TableHead>
                          <TableHead className="text-xs font-semibold text-primary">
                            EDP CODE
                          </TableHead>
                          <TableHead className="text-xs font-semibold text-primary">
                            COURSE CODE
                          </TableHead>
                          <TableHead className="text-xs font-semibold text-primary">DAYS</TableHead>
                          <TableHead className="text-xs font-semibold text-primary">TIME</TableHead>
                          <TableHead className="text-xs font-semibold text-primary">
                            PROGRAM
                          </TableHead>
                          <TableHead className="text-xs font-semibold text-primary">
                            INSTRUCTOR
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
                              <TableCell
                                className={
                                  r.isValid
                                    ? 'text-xs text-muted-foreground'
                                    : 'text-xs text-destructive'
                                }
                              >
                                {r.isValid ? (
                                  r.edpCode
                                ) : (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <span className="inline-flex cursor-help items-center gap-2">
                                        {r.edpCode}
                                        <span className="inline-flex items-center rounded-full bg-destructive/15 px-2 py-0.5 text-[10px] font-semibold text-destructive">
                                          Invalid
                                        </span>
                                      </span>
                                    </TooltipTrigger>
                                    <TooltipContent sideOffset={6}>
                                      {r.errorReason ?? 'Invalid row'}
                                    </TooltipContent>
                                  </Tooltip>
                                )}
                              </TableCell>
                              <TableCell className="font-medium text-foreground">
                                {r.courseCode}
                              </TableCell>
                              <TableCell className="text-muted-foreground">{r.days}</TableCell>
                              <TableCell className="text-muted-foreground">
                                {formatTimeRange(r.startTime, r.endTime)}
                              </TableCell>
                              <TableCell className="text-muted-foreground">{r.program}</TableCell>
                              <TableCell className="text-muted-foreground">
                                {r.instructor}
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
                  onClick={() => {
                    clearImportFile()
                    setImportStep('upload')
                  }}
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
                  <Button
                    onClick={finishImport}
                    disabled={
                      importValidation.status !== 'validated' ||
                      importPending ||
                      importValidation.totalRows - importValidation.invalidRows <= 0
                    }
                  >
                    {importPending && <Loader2 className="mr-2 size-4 animate-spin" />}
                    {importValidation.status === 'validated' && importValidation.invalidRows > 0
                      ? 'Process Valid Rows Only'
                      : 'Import All Rows'}
                  </Button>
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
                      ? `${importValidation.totalRows - importValidation.invalidRows} Subject Offerings successfully imported.`
                      : 'Subject Offerings successfully imported.'}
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
                          'import_subject_offerings_error_report.csv',
                          'row,edp_code,error\n3,EDP-XX,Invalid EDP code format\n4,49591,Course code does not exist\n',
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
                    setImportDragging(false)
                    setImportPending(false)
                    setImportValidation({ status: 'idle' })
                  }}
                >
                  Go to List
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}
