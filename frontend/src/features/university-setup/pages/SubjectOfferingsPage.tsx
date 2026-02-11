import type { JSX } from 'react'
import { useMemo, useState } from 'react'

import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Lock,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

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
  program: string
  instructor: string
  locked?: boolean
}

type OfferingModalMode = 'add' | 'edit'

type OfferingFormState = {
  edpCode: string
  subjectKey: string
  days: string
  room: string
  startTime: string
  endTime: string
  instructor: string
  program: string
}

const PROGRAM_OPTIONS = [
  { value: 'all', label: 'All Programs' },
  { value: 'BSIT', label: 'BSIT' },
  { value: 'BSCS', label: 'BSCS' },
  { value: 'BSBA', label: 'BSBA' },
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

const ROOM_OPTIONS = [
  { value: 'A35', label: 'A35' },
  { value: 'A31', label: 'A31' },
  { value: 'C4', label: 'C4' },
  { value: '212', label: '212' },
]

const SUBJECT_OPTIONS = [
  { value: 'CC-ACCTG21', label: 'CC-ACCTG21 — Fundamentals of Accounting' },
  { value: 'CC-DASTRUC21', label: 'CC-DASTRUC21 — Data Structures' },
  { value: 'CC-DIGILOG21', label: 'CC-DIGILOG21 — Digital Logic Design' },
  { value: 'CC-TWRITE21', label: 'CC-TWRITE21 — Technical Writing' },
  { value: 'IT-OOPROG21', label: 'IT-OOPROG21 — Object-Oriented Programming' },
]

const PROGRAM_FULL_OPTIONS = [
  { value: '', label: 'Select program' },
  { value: 'BSIT', label: 'BSIT (Bachelor of Science in Information Technology)' },
  { value: 'BSCS', label: 'BSCS (Bachelor of Science in Computer Science)' },
  { value: 'BSBA', label: 'BSBA (Bachelor of Science in Business Administration)' },
]

function toMinutes(time: string): number {
  const [h, m] = time.split(':').map((v) => Number(v))
  if (!Number.isFinite(h) || !Number.isFinite(m)) return NaN
  return h * 60 + m
}

function formatTimeRange(start: string, end: string): string {
  const fmt = (t: string) => {
    const [hh, mm] = t.split(':').map((v) => Number(v))
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) return t
    const mer = hh >= 12 ? 'PM' : 'AM'
    const h12 = ((hh + 11) % 12) + 1
    const padded = String(mm).padStart(2, '0')
    return `${h12}:${padded} ${mer}`
  }
  return `${fmt(start)} - ${fmt(end)}`
}

function emptyOfferingForm(): OfferingFormState {
  return {
    edpCode: '',
    subjectKey: '',
    days: '',
    room: '',
    startTime: '',
    endTime: '',
    instructor: '',
    program: '',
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
  const current = props.options.find((o) => o.value === props.value)
  const triggerText = current?.label ?? props.placeholder
  const hasError = !!props.error
  return (
    <div className="space-y-1.5">
      <label htmlFor={props.id} className="text-sm font-medium text-foreground">
        {props.label}
      </label>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            id={props.id}
            type="button"
            variant="outline"
            className={
              hasError
                ? 'w-full justify-between border-destructive text-foreground'
                : 'w-full justify-between text-foreground'
            }
            disabled={props.disabled}
          >
            <span className={props.value ? '' : 'text-muted-foreground'}>{triggerText}</span>
            <ChevronDown className="ml-2 size-4 text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)]">
          {props.options.map((opt) => {
            return (
              <DropdownMenuItem
                key={opt.value}
                onClick={() => props.onChange(opt.value)}
                className={opt.value === props.value ? 'font-semibold' : ''}
              >
                {opt.label}
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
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
    room: 'A35',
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
    room: 'A31',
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
    room: 'A35',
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
    room: 'C4',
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
    room: '212',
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
  const uiState: UiState = 'loaded'

  const [search, setSearch] = useState('')
  const [programFilter, setProgramFilter] = useState<string>('all')
  const [teacherFilter, setTeacherFilter] = useState<string>('all')

  const [page, setPage] = useState(1)
  const pageSize = 5

  const [offeringModalOpen, setOfferingModalOpen] = useState(false)
  const [offeringModalMode, setOfferingModalMode] = useState<OfferingModalMode>('add')
  const [offeringEditingId, setOfferingEditingId] = useState<string | null>(null)
  const [offeringForm, setOfferingForm] = useState<OfferingFormState>(() => emptyOfferingForm())
  const [showValidation, setShowValidation] = useState(false)
  const [savePending, setSavePending] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof OfferingFormState | 'timeRange', string>>>({})

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<OfferingRow | null>(null)

  const [importOpen, setImportOpen] = useState(false)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return MOCK_OFFERINGS.filter((row) => {
      if (programFilter !== 'all' && row.program !== programFilter) return false
      if (teacherFilter !== 'all' && row.instructor !== teacherFilter) return false
      if (!q) return true
      return (
        row.edpCode.toLowerCase().includes(q) ||
        row.courseCode.toLowerCase().includes(q) ||
        row.descriptiveTitle.toLowerCase().includes(q)
      )
    })
  }, [programFilter, search, teacherFilter])

  const totalResults = filtered.length
  const totalPages = Math.max(1, Math.ceil(totalResults / pageSize))
  const safePage = Math.min(Math.max(page, 1), totalPages)
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, safePage])

  const rangeLabel = useMemo(() => {
    if (totalResults === 0) return 'Showing 0 results'
    const from = (safePage - 1) * pageSize + 1
    const to = Math.min(safePage * pageSize, totalResults)
    return `Showing ${from} to ${to} of ${totalResults} results`
  }, [safePage, totalResults])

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
      subjectKey: row.courseCode,
      days: row.days,
      room: row.room,
      startTime: row.startTime,
      endTime: row.endTime,
      instructor: row.instructor,
      program: row.program,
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

  const validateOfferingForm = (): Partial<Record<keyof OfferingFormState | 'timeRange', string>> => {
    const errors: Partial<Record<keyof OfferingFormState | 'timeRange', string>> = {}
    const required: Array<keyof OfferingFormState> = [
      'edpCode',
      'subjectKey',
      'days',
      'room',
      'startTime',
      'endTime',
      'instructor',
      'program',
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

    if (
      offeringForm.days &&
      offeringForm.startTime &&
      offeringForm.endTime &&
      offeringForm.room &&
      Number.isFinite(start) &&
      Number.isFinite(end)
    ) {
      const conflicts = MOCK_OFFERINGS.some((o) => {
        if (offeringModalMode === 'edit' && o.id === offeringEditingId) return false
        if (o.days !== offeringForm.days) return false
        if (o.room !== offeringForm.room) return false
        const s = toMinutes(o.startTime)
        const e = toMinutes(o.endTime)
        return start < e && end > s
      })
      if (conflicts) errors.room = 'Room has an existing schedule during this time.'
    }

    return errors
  }

  const canSave = useMemo(() => {
    if (offeringModalMode === 'edit' && offeringIsLocked) return false
    const errors = validateOfferingForm()
    return Object.keys(errors).length === 0
  }, [offeringForm, offeringIsLocked, offeringModalMode, offeringEditingId])

  return (
    <section aria-label="University setup subject offerings" className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground">UNIVERSITY SET UP</p>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">Subject Offerings Management</h2>
          <p className="text-sm text-muted-foreground">
            Manage class schedules and faculty assignments for the current semester.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setImportOpen(true)}>
            <Upload className="mr-2 size-4" />
            Import Offerings
          </Button>
          <Button size="sm" onClick={openAddOffering}>
            <Plus className="mr-2 size-4" />
            Add Offerings
          </Button>
        </div>
      </header>

      <div className="rounded-xl border border-border bg-background p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="w-full lg:max-w-md">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  resetToFirstPage()
                }}
                placeholder="Search by EDP code, subject code, or description…"
                aria-label="Search subject offerings"
                className="pl-9"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" className="justify-between">
                  {programFilter === 'all' ? 'Filter by Program' : programFilter}
                  <ChevronDown className="ml-2 size-4 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-48">
                {PROGRAM_OPTIONS.map((opt) => {
                  return (
                    <DropdownMenuItem
                      key={opt.value}
                      onClick={() => {
                        setProgramFilter(opt.value)
                        resetToFirstPage()
                      }}
                      className={programFilter === opt.value ? 'font-semibold' : ''}
                    >
                      {opt.label}
                    </DropdownMenuItem>
                  )
                })}
              </DropdownMenuContent>
            </DropdownMenu>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" className="justify-between">
                  {teacherFilter === 'all' ? 'Filter by Teacher' : teacherFilter}
                  <ChevronDown className="ml-2 size-4 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-56">
                {INSTRUCTOR_OPTIONS.map((opt) => {
                  return (
                    <DropdownMenuItem
                      key={opt.value}
                      onClick={() => {
                        setTeacherFilter(opt.value)
                        resetToFirstPage()
                      }}
                      className={teacherFilter === opt.value ? 'font-semibold' : ''}
                    >
                      {opt.label}
                    </DropdownMenuItem>
                  )
                })}
              </DropdownMenuContent>
            </DropdownMenu>

            <Button size="icon" variant="outline" className="h-9 w-9" aria-label="Advanced filters" onClick={() => undefined}>
              <SlidersHorizontal className="size-4" />
            </Button>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <input
                  type="checkbox"
                  aria-label="Select all offerings"
                  className="h-4 w-4 rounded border-border bg-background"
                  onChange={() => undefined}
                />
              </TableHead>
              <TableHead className="text-xs font-semibold text-primary">EDP CODE</TableHead>
              <TableHead className="text-xs font-semibold text-primary">COURSE CODE</TableHead>
              <TableHead className="text-xs font-semibold text-primary">DAYS</TableHead>
              <TableHead className="text-xs font-semibold text-primary">TIME</TableHead>
              <TableHead className="text-xs font-semibold text-primary">ROOM</TableHead>
              <TableHead className="text-xs font-semibold text-primary">COURSE</TableHead>
              <TableHead className="text-xs font-semibold text-primary">INSTRUCTOR</TableHead>
              <TableHead className="text-right text-xs font-semibold text-primary">ACTION</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {uiState === 'loading' ? (
              <TableRow>
                <TableCell colSpan={9} className="p-8 text-center text-sm text-muted-foreground">
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="size-4 animate-spin" />
                    Loading offerings…
                  </span>
                </TableCell>
              </TableRow>
            ) : uiState === 'error' ? (
              <TableRow>
                <TableCell colSpan={9} className="p-8 text-center text-sm text-muted-foreground">
                  Unable to load offerings. Please try again.
                </TableCell>
              </TableRow>
            ) : totalResults === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="p-8 text-center text-sm text-muted-foreground">
                  {search.trim() || programFilter !== 'all' || teacherFilter !== 'all'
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
                      <input
                        type="checkbox"
                        aria-label={`Select offering ${row.edpCode}`}
                        className="h-4 w-4 rounded border-border bg-background"
                        onChange={() => undefined}
                      />
                    </TableCell>
                    <TableCell className="font-medium text-foreground">{row.edpCode}</TableCell>
                    <TableCell className="text-muted-foreground">{row.courseCode}</TableCell>
                    <TableCell className="text-muted-foreground">{row.days}</TableCell>
                    <TableCell className="text-muted-foreground">{formatTimeRange(row.startTime, row.endTime)}</TableCell>
                    <TableCell className="text-muted-foreground">{row.room}</TableCell>
                    <TableCell className="text-muted-foreground">{row.program}</TableCell>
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
                          {actionDisabled && <TooltipContent sideOffset={6}>Locked – cannot modify</TooltipContent>}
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
                          {actionDisabled && <TooltipContent sideOffset={6}>Locked – cannot modify</TooltipContent>}
                        </Tooltip>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>

        <div className="flex flex-col gap-3 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">{rangeLabel}</p>

          <div className="flex flex-wrap items-center justify-end gap-1">
            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={safePage === 1 || totalResults === 0}
              aria-label="Previous page"
            >
              <ChevronLeft className="size-4" />
            </Button>

            {Array.from({ length: Math.min(totalPages, 3) }, (_, i) => i + 1).map((p) => (
              <Button
                key={p}
                size="icon"
                variant={p === safePage ? 'default' : 'outline'}
                className="h-8 w-8"
                onClick={() => setPage(p)}
                disabled={totalResults === 0}
                aria-label={`Page ${p}`}
              >
                {p}
              </Button>
            ))}

            {totalPages > 4 && <span className="px-2 text-sm text-muted-foreground">…</span>}

            {totalPages > 3 && (
              <Button
                size="icon"
                variant={totalPages === safePage ? 'default' : 'outline'}
                className="h-8 w-8"
                onClick={() => setPage(totalPages)}
                disabled={totalResults === 0}
                aria-label={`Page ${totalPages}`}
              >
                {totalPages}
              </Button>
            )}

            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage === totalPages || totalResults === 0}
              aria-label="Next page"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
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
          <DialogHeader>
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
            <DialogDescription>Enter the details for the Subject Offerings entry.</DialogDescription>
          </DialogHeader>

          <div className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="edpCode" className="text-sm font-medium text-foreground">
                    EDP Code
                  </label>
                  <Input
                    id="edpCode"
                    value={offeringForm.edpCode}
                    onChange={(e) => setOfferingForm((p) => ({ ...p, edpCode: e.target.value }))}
                    placeholder="e.g., 49626"
                    disabled={savePending || (offeringModalMode === 'edit' && offeringIsLocked)}
                    className={
                      showValidation && (fieldErrors.edpCode || validateOfferingForm().edpCode)
                        ? 'border-destructive'
                        : ''
                    }
                  />
                  {showValidation && (fieldErrors.edpCode || validateOfferingForm().edpCode) && (
                    <p className="text-xs text-destructive">{fieldErrors.edpCode ?? validateOfferingForm().edpCode}</p>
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
                  error={showValidation ? fieldErrors.days ?? validateOfferingForm().days : undefined}
                />

                <SelectField
                  id="room"
                  label="Room"
                  value={offeringForm.room}
                  placeholder="Select room"
                  options={ROOM_OPTIONS}
                  disabled={savePending || (offeringModalMode === 'edit' && offeringIsLocked)}
                  onChange={(v) => setOfferingForm((p) => ({ ...p, room: v }))}
                  error={showValidation ? fieldErrors.room ?? validateOfferingForm().room : undefined}
                />
              </div>

              <div className="space-y-4">
                <SelectField
                  id="subjectKey"
                  label="Subject / Descriptive Title"
                  value={offeringForm.subjectKey}
                  placeholder="Select subject"
                  options={SUBJECT_OPTIONS}
                  disabled={savePending || (offeringModalMode === 'edit' && offeringIsLocked)}
                  onChange={(v) => setOfferingForm((p) => ({ ...p, subjectKey: v }))}
                  error={showValidation ? fieldErrors.subjectKey ?? validateOfferingForm().subjectKey : undefined}
                />

                <div className="space-y-1.5">
                  <p className="text-sm font-medium text-foreground">Time Range</p>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Input
                        type="time"
                        value={offeringForm.startTime}
                        onChange={(e) => setOfferingForm((p) => ({ ...p, startTime: e.target.value }))}
                        disabled={savePending || (offeringModalMode === 'edit' && offeringIsLocked)}
                        className={showValidation && (fieldErrors.startTime || validateOfferingForm().startTime) ? 'border-destructive' : ''}
                        aria-label="Start time"
                      />
                      {showValidation && (fieldErrors.startTime || validateOfferingForm().startTime) && (
                        <p className="text-xs text-destructive">{fieldErrors.startTime ?? validateOfferingForm().startTime}</p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <Input
                        type="time"
                        value={offeringForm.endTime}
                        onChange={(e) => setOfferingForm((p) => ({ ...p, endTime: e.target.value }))}
                        disabled={savePending || (offeringModalMode === 'edit' && offeringIsLocked)}
                        className={showValidation && (fieldErrors.endTime || validateOfferingForm().endTime) ? 'border-destructive' : ''}
                        aria-label="End time"
                      />
                      {showValidation && (fieldErrors.endTime || validateOfferingForm().endTime) && (
                        <p className="text-xs text-destructive">{fieldErrors.endTime ?? validateOfferingForm().endTime}</p>
                      )}
                    </div>
                  </div>
                  {showValidation && (fieldErrors.timeRange || validateOfferingForm().timeRange) && (
                    <p className="text-xs text-destructive">{fieldErrors.timeRange ?? validateOfferingForm().timeRange}</p>
                  )}
                </div>

                <SelectField
                  id="instructor"
                  label="Instructor"
                  value={offeringForm.instructor}
                  placeholder="Select instructor"
                  options={INSTRUCTOR_OPTIONS.filter((o) => o.value !== 'all')}
                  disabled={savePending || (offeringModalMode === 'edit' && offeringIsLocked)}
                  onChange={(v) => setOfferingForm((p) => ({ ...p, instructor: v }))}
                  error={showValidation ? fieldErrors.instructor ?? validateOfferingForm().instructor : undefined}
                />
              </div>
            </div>

            <SelectField
              id="program"
              label="Program"
              value={offeringForm.program}
              placeholder="Select program"
              options={PROGRAM_FULL_OPTIONS}
              disabled={savePending || (offeringModalMode === 'edit' && offeringIsLocked)}
              onChange={(v) => setOfferingForm((p) => ({ ...p, program: v }))}
              error={showValidation ? fieldErrors.program ?? validateOfferingForm().program : undefined}
            />
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOfferingModalOpen(false)} disabled={savePending}>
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
              {offeringModalMode === 'edit' ? 'Save Changes' : 'Add Offerings'}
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
            <DialogTitle>Delete offering?</DialogTitle>
            <DialogDescription>
              This will remove the offering from active schedules. You can restore it later if needed.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-xl border border-border bg-muted/10 p-4 text-sm">
            <p className="font-medium text-foreground">{deleteTarget?.edpCode ?? '—'}</p>
            <p className="text-muted-foreground">
              {deleteTarget ? `${deleteTarget.courseCode} · ${deleteTarget.program}` : ''}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => setDeleteOpen(false)}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Import Offerings</DialogTitle>
            <DialogDescription>Upload your CSV or XLSX file to bulk add subject offerings.</DialogDescription>
          </DialogHeader>
          <div className="rounded-xl border border-dashed border-border bg-muted/10 p-8 text-center">
            <div className="mx-auto grid size-12 place-items-center rounded-full bg-primary/10 text-primary">
              <Upload className="size-6" />
            </div>
            <p className="mt-3 text-sm font-semibold text-foreground">Click to upload or drag and drop</p>
            <p className="mt-1 text-xs text-muted-foreground">CSV, XLS, or XLSX files only (Max. 10MB)</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setImportOpen(false)}>
              Cancel
            </Button>
            <Button disabled>
              Upload & Preview
              <ChevronRight className="ml-2 size-4" />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
