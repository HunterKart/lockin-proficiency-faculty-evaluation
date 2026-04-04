import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'

import axios from 'axios'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'

import { fetchAcademicModalities, fetchAcademicTerms } from '@/api/academic'
import {
  createUniversitySetupSubjectOffering,
  deleteUniversitySetupSubjectOffering,
  listUniversitySetupSubjectOfferings,
  updateUniversitySetupSubjectOffering,
  type UniversitySetupSubjectOffering,
  type UniversitySetupSubjectOfferingsResponse,
} from '@/api/university-admin/subject-offerings'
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
import { SelectField as SharedSelectField, type SelectFieldOption } from '@/components/ui/select-field'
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

const QUERY_KEY = ['university-setup', 'subject-offerings']
const ACADEMIC_TERMS_QUERY_KEY = ['academic', 'terms']
const MODALITIES_QUERY_KEY = ['academic', 'modalities']
const PAGE_SIZE_OPTIONS = [5, 10, 25]
const DAYS_OPTIONS = [
  { value: 'MWF', label: 'MWF' },
  { value: 'MW', label: 'MW' },
  { value: 'TTH', label: 'TTH' },
  { value: 'TTHSU', label: 'TTHSU' },
]
const SUBJECT_TYPE_OPTIONS = [
  { value: 'Standard', label: 'Standard' },
  { value: 'Elective', label: 'Elective' },
  { value: 'Lab', label: 'Lab' },
  { value: 'Other', label: 'Other' },
]

type OfferingModalMode = 'add' | 'edit'

type OfferingFormState = {
  edpCode: string
  subjectId: string
  days: string
  startTime: string
  endTime: string
  room: string
  modalityId: string
  subjectType: string
  facultyId: string
  schoolTermId: string
}

function emptyOfferingForm(): OfferingFormState {
  return {
    edpCode: '',
    subjectId: '',
    days: '',
    startTime: '',
    endTime: '',
    room: '',
    modalityId: '',
    subjectType: '',
    facultyId: '',
    schoolTermId: '',
  }
}

function offeringFormFromRow(row: UniversitySetupSubjectOffering): OfferingFormState {
  return {
    edpCode: row.edpCode,
    subjectId: String(row.subjectId),
    days: row.days ?? '',
    startTime: row.startTime ?? '',
    endTime: row.endTime ?? '',
    room: row.room ?? '',
    modalityId: row.modalityId != null ? String(row.modalityId) : '',
    subjectType: row.subjectType,
    facultyId: String(row.facultyId),
    schoolTermId: String(row.schoolTermId),
  }
}

function resolveApiErrorMessage(error: unknown, fallback: string): string {
  if (!axios.isAxiosError(error)) return fallback
  const payload = error.response?.data as { error?: { message?: string | null } | null } | undefined
  const message = payload?.error?.message
  if (typeof message === 'string' && message.trim().length > 0) return message.trim()
  if (typeof error.message === 'string' && error.message.trim().length > 0) {
    return `${fallback} ${error.message.trim()}`
  }
  return fallback
}

function toMinutes(time: string): number {
  const match = time.trim().match(/^(\d{2}):(\d{2})$/)
  if (!match) return Number.NaN
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return Number.NaN
  return hours * 60 + minutes
}

function formatTimeRange(start: string | null, end: string | null): string {
  if (!start || !end) return 'No schedule'
  const formatValue = (value: string) => {
    const [hourText, minuteText] = value.split(':')
    const hours = Number(hourText)
    const minutes = Number(minuteText)
    const meridiem = hours >= 12 ? 'PM' : 'AM'
    const displayHour = ((hours + 11) % 12) + 1
    return `${displayHour}:${String(minutes).padStart(2, '0')} ${meridiem}`
  }
  return `${formatValue(start)} – ${formatValue(end)}`
}

function formatSchedule(row: UniversitySetupSubjectOffering): string {
  if (!row.days || !row.startTime || !row.endTime) return 'No schedule'
  return `${row.days} • ${formatTimeRange(row.startTime, row.endTime)}`
}

function SelectField(props: {
  id: string
  label: string
  value: string
  placeholder: string
  options: SelectFieldOption[]
  onChange: (value: string) => void
  error?: string
  disabled?: boolean
}): JSX.Element {
  return (
    <div className="space-y-1.5">
      <SharedSelectField
        id={props.id}
        label={props.label}
        value={props.value}
        options={props.options}
        onValueChange={props.onChange}
        placeholder={props.placeholder}
        disabled={props.disabled}
        ariaInvalid={!!props.error}
      />
      {props.error ? <p className="text-xs text-destructive">{props.error}</p> : null}
    </div>
  )
}

function SkeletonRows({ count }: { count: number }): JSX.Element {
  return (
    <>
      {Array.from({ length: count }, (_, idx) => (
        <TableRow key={`offering-sk-${idx}`} className="animate-pulse">
          <TableCell>
            <div className="size-4 rounded bg-muted" />
          </TableCell>
          <TableCell>
            <div className="h-4 w-20 rounded bg-muted" />
          </TableCell>
          <TableCell>
            <div className="h-4 w-24 rounded bg-muted" />
          </TableCell>
          <TableCell>
            <div className="h-4 w-40 rounded bg-muted" />
          </TableCell>
          <TableCell>
            <div className="h-4 w-36 rounded bg-muted" />
          </TableCell>
          <TableCell>
            <div className="h-4 w-28 rounded bg-muted" />
          </TableCell>
          <TableCell className="text-right">
            <div className="ml-auto flex w-[4.5rem] items-center justify-end gap-2">
              <div className="size-8 rounded bg-muted" />
              <div className="size-8 rounded bg-muted" />
            </div>
          </TableCell>
        </TableRow>
      ))}
    </>
  )
}

export default function SubjectOfferingsPage(): JSX.Element {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 250)
  const [courseFilter, setCourseFilter] = useState('all')
  const [teacherFilter, setTeacherFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const [offeringModalOpen, setOfferingModalOpen] = useState(false)
  const [offeringModalMode, setOfferingModalMode] = useState<OfferingModalMode>('add')
  const [editingOfferingId, setEditingOfferingId] = useState<number | null>(null)
  const [offeringForm, setOfferingForm] = useState<OfferingFormState>(emptyOfferingForm)
  const [edpCodeUnlocked, setEdpCodeUnlocked] = useState(false)
  const [showValidation, setShowValidation] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<UniversitySetupSubjectOffering | null>(null)
  const [unlockEdpConfirmOpen, setUnlockEdpConfirmOpen] = useState(false)

  const offeringsQuery = useQuery({
    queryKey: QUERY_KEY,
    queryFn: listUniversitySetupSubjectOfferings,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  })
  const termsQuery = useQuery({
    queryKey: ACADEMIC_TERMS_QUERY_KEY,
    queryFn: fetchAcademicTerms,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  })
  const modalitiesQuery = useQuery({
    queryKey: MODALITIES_QUERY_KEY,
    queryFn: fetchAcademicModalities,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  })

  const offeringsResponse = offeringsQuery.data
  const offerings = offeringsResponse?.offerings ?? []
  const subjects = offeringsResponse?.subjects ?? []
  const faculty = offeringsResponse?.faculty ?? []
  const terms = termsQuery.data ?? []
  const modalities = modalitiesQuery.data ?? []

  const refreshOfferings = async (): Promise<UniversitySetupSubjectOfferingsResponse> => {
    const result = await queryClient.invalidateQueries({ queryKey: QUERY_KEY })
    void result
    return queryClient.fetchQuery({
      queryKey: QUERY_KEY,
      queryFn: listUniversitySetupSubjectOfferings,
    })
  }

  const courseFilterOptions = useMemo(() => {
    const values = Array.from(new Set(offerings.map((item) => item.courseCode))).sort((a, b) =>
      a.localeCompare(b),
    )
    return [{ value: 'all', label: 'All Course' }, ...values.map((value) => ({ value, label: value }))]
  }, [offerings])

  const teacherFilterOptions = useMemo(() => {
    const values = Array.from(new Set(offerings.map((item) => item.instructorName))).sort((a, b) =>
      a.localeCompare(b),
    )
    return [{ value: 'all', label: 'All Teachers' }, ...values.map((value) => ({ value, label: value }))]
  }, [offerings])

  const subjectOptions: SelectFieldOption[] = useMemo(
    () =>
      subjects.map((subject) => ({
        value: String(subject.id),
        label: subject.descriptiveTitle
          ? `${subject.courseCode} — ${subject.descriptiveTitle}`
          : subject.courseCode,
      })),
    [subjects],
  )

  const facultyOptions: SelectFieldOption[] = useMemo(
    () => faculty.map((member) => ({ value: String(member.id), label: member.fullName })),
    [faculty],
  )

  const termOptions: SelectFieldOption[] = useMemo(
    () =>
      terms.flatMap((schoolYear) =>
        schoolYear.terms.map((term) => ({
          value: String(term.id),
          label: `${schoolYear.year_start}-${schoolYear.year_end} · ${term.label}`,
        })),
      ),
    [terms],
  )

  const modalityOptions: SelectFieldOption[] = useMemo(
    () => modalities.map((modality) => ({ value: String(modality.id), label: modality.label })),
    [modalities],
  )

  const filteredOfferings = useMemo(() => {
    const term = debouncedSearch.trim().toLowerCase()
    return offerings.filter((row) => {
      if (courseFilter !== 'all' && row.courseCode !== courseFilter) return false
      if (teacherFilter !== 'all' && row.instructorName !== teacherFilter) return false
      if (!term) return true
      return (
        row.edpCode.toLowerCase().includes(term) ||
        row.courseCode.toLowerCase().includes(term) ||
        (row.descriptiveTitle ?? '').toLowerCase().includes(term)
      )
    })
  }, [courseFilter, debouncedSearch, offerings, teacherFilter])

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, courseFilter, teacherFilter])

  const totalPages = Math.max(1, Math.ceil(filteredOfferings.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pageRows = filteredOfferings.slice((safePage - 1) * pageSize, safePage * pageSize)
  const bulkSelection = usePageBulkSelection(
    pageRows.map((row) => String(row.id)),
    { disabled: offeringsQuery.isLoading || offeringsQuery.isError },
  )

  const requiredErrors = useMemo(() => {
    const errors: Partial<Record<keyof OfferingFormState | 'timeRange', string>> = {}
    if (offeringModalMode === 'add' && !offeringForm.edpCode.trim()) {
      errors.edpCode = 'EDP code is required.'
    }
    if (!offeringForm.subjectId) errors.subjectId = 'Course code is required.'
    if (!offeringForm.days) errors.days = 'Days is required.'
    if (!offeringForm.startTime) errors.startTime = 'Start time is required.'
    if (!offeringForm.endTime) errors.endTime = 'End time is required.'
    if (!offeringForm.room.trim()) errors.room = 'Room is required.'
    if (!offeringForm.modalityId) errors.modalityId = 'Modality is required.'
    if (!offeringForm.subjectType) errors.subjectType = 'Subject type is required.'
    if (!offeringForm.facultyId) errors.facultyId = 'Instructor is required.'
    if (!offeringForm.schoolTermId) errors.schoolTermId = 'Academic term is required.'
    if (offeringForm.startTime && offeringForm.endTime) {
      const start = toMinutes(offeringForm.startTime)
      const end = toMinutes(offeringForm.endTime)
      if (Number.isFinite(start) && Number.isFinite(end) && start >= end) {
        errors.timeRange = 'Start time must be earlier than end time.'
      }
    }
    return errors
  }, [offeringForm, offeringModalMode])

  const canSave =
    Object.keys(requiredErrors).length === 0 &&
    !offeringsQuery.isLoading &&
    !termsQuery.isLoading &&
    !modalitiesQuery.isLoading

  const saveMutation = useMutation({
    mutationFn: async () => {
      const basePayload = {
        subjectId: Number(offeringForm.subjectId),
        facultyId: Number(offeringForm.facultyId),
        schoolTermId: Number(offeringForm.schoolTermId),
        modalityId: Number(offeringForm.modalityId),
        subjectType: offeringForm.subjectType,
        days: offeringForm.days,
        startTime: offeringForm.startTime,
        endTime: offeringForm.endTime,
        room: offeringForm.room.trim(),
      }
      if (offeringModalMode === 'edit' && editingOfferingId != null) {
        return updateUniversitySetupSubjectOffering(editingOfferingId, {
          ...basePayload,
          edpCode: offeringForm.edpCode.trim(),
        })
      }
      return createUniversitySetupSubjectOffering({
        ...basePayload,
        edpCode: offeringForm.edpCode.trim(),
      })
    },
    onSuccess: async () => {
      await refreshOfferings()
      toast.success(offeringModalMode === 'edit' ? 'Offering updated.' : 'Offering created.')
      setOfferingModalOpen(false)
      setEditingOfferingId(null)
      setEdpCodeUnlocked(false)
      setShowValidation(false)
      setOfferingForm(emptyOfferingForm())
    },
    onError: (error) => {
      const fallback =
        offeringModalMode === 'edit' ? 'Unable to update offering.' : 'Unable to create offering.'
      toast.error(resolveApiErrorMessage(error, fallback))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (deleteTarget == null) return
      await deleteUniversitySetupSubjectOffering(deleteTarget.id)
    },
    onSuccess: async () => {
      await refreshOfferings()
      toast.success('Offering deleted.')
      setDeleteOpen(false)
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(resolveApiErrorMessage(error, 'Unable to delete offering.'))
    },
  })

  const openAddOffering = () => {
    setOfferingModalMode('add')
    setEditingOfferingId(null)
    setOfferingForm(emptyOfferingForm())
    setEdpCodeUnlocked(true)
    setShowValidation(false)
    setOfferingModalOpen(true)
  }

  const openEditOffering = (row: UniversitySetupSubjectOffering) => {
    setOfferingModalMode('edit')
    setEditingOfferingId(row.id)
    setOfferingForm(offeringFormFromRow(row))
    setEdpCodeUnlocked(false)
    setShowValidation(false)
    setOfferingModalOpen(true)
  }

  return (
    <section aria-label="University setup subject offerings" className="space-y-6">
      <PageSectionIntro
        eyebrow="University Setup"
        title="Subject Offerings"
        description="Manage scheduled offerings, program assignments, and instructor readiness records for the current term."
        actions={
          <>
            <Button variant="outline" disabled title="Import offerings is not yet implemented.">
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
              onChange={(e) => setSearch(e.target.value)}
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
              options={courseFilterOptions}
              allValue="all"
              onValueChange={setCourseFilter}
              triggerPlaceholder="Filter by Course"
              allOptionLabel="All courses"
              ariaLabel="Filter offerings by course"
            />
            <StatusFilterDropdown
              value={teacherFilter}
              options={teacherFilterOptions}
              allValue="all"
              onValueChange={setTeacherFilter}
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
                  onChange={(e) => bulkSelection.toggleAllOnPage(e.currentTarget.checked)}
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
            {offeringsQuery.isLoading ? (
              <SkeletonRows count={pageSize} />
            ) : offeringsQuery.isError ? (
              <TableRow>
                <TableCell colSpan={7} className="p-8 text-center text-sm text-muted-foreground">
                  {resolveApiErrorMessage(offeringsQuery.error, 'Unable to load offerings.')}
                </TableCell>
              </TableRow>
            ) : filteredOfferings.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="p-8 text-center text-sm text-muted-foreground">
                  {search.trim() || courseFilter !== 'all' || teacherFilter !== 'all'
                    ? 'No offerings match your current filters.'
                    : 'No offerings available yet.'}
                </TableCell>
              </TableRow>
            ) : (
              pageRows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <Checkbox
                      aria-label={`Select offering ${row.edpCode}`}
                      checked={bulkSelection.selectedIds.has(String(row.id))}
                      onChange={(e) =>
                        bulkSelection.toggleOne(String(row.id), e.currentTarget.checked)
                      }
                    />
                  </TableCell>
                  <TableCell className="font-semibold text-foreground tabular-nums">
                    {row.edpCode}
                  </TableCell>
                  <TableCell className="font-medium text-foreground">{row.courseCode}</TableCell>
                  <TableCell className="font-medium text-foreground">{formatSchedule(row)}</TableCell>
                  <TableCell className="text-muted-foreground">{row.academicTermLabel}</TableCell>
                  <TableCell className="text-muted-foreground">{row.instructorName}</TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`Edit offering ${row.edpCode}`}
                        onClick={() => openEditOffering(row)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`Delete offering ${row.edpCode}`}
                        onClick={() => {
                          setDeleteTarget(row)
                          setDeleteOpen(true)
                        }}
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
              totalItems: filteredOfferings.length,
              totalPages,
            }}
            onPageChange={setPage}
            onPageSizeChange={(nextPageSize) => {
              setPageSize(nextPageSize)
              setPage(1)
            }}
            pageSizeOptions={PAGE_SIZE_OPTIONS}
            showFirstLastButtons={false}
          />
        </div>
      </div>

      <Dialog
        open={offeringModalOpen}
        onOpenChange={(next) => {
          if (!next) {
            setEditingOfferingId(null)
            setOfferingForm(emptyOfferingForm())
            setEdpCodeUnlocked(false)
            setUnlockEdpConfirmOpen(false)
            setShowValidation(false)
          }
          setOfferingModalOpen(next)
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
            <DialogTitle>
              {offeringModalMode === 'edit' ? 'Edit Offering Details' : 'Add Offering Details'}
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
                onChange={(e) => setOfferingForm((prev) => ({ ...prev, edpCode: e.target.value }))}
                placeholder="e.g., 49626"
                disabled={saveMutation.isPending || (offeringModalMode === 'edit' && !edpCodeUnlocked)}
              />
              {showValidation && requiredErrors.edpCode ? (
                <p className="text-xs text-destructive">{requiredErrors.edpCode}</p>
              ) : null}
              {offeringModalMode === 'edit' ? (
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">
                    {edpCodeUnlocked
                      ? 'EDP code is unlocked for this edit.'
                      : 'EDP code is locked until you confirm you want to change it.'}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={saveMutation.isPending || edpCodeUnlocked}
                    onClick={() => setUnlockEdpConfirmOpen(true)}
                  >
                    Unlock
                  </Button>
                </div>
              ) : null}
            </div>

            <SelectField
              id="subjectId"
              label="Course Code"
              value={offeringForm.subjectId}
              placeholder="Select course code"
              options={subjectOptions}
              disabled={saveMutation.isPending}
              onChange={(value) => setOfferingForm((prev) => ({ ...prev, subjectId: value }))}
              error={showValidation ? requiredErrors.subjectId : undefined}
            />

            <SelectField
              id="days"
              label="Days"
              value={offeringForm.days}
              placeholder="Select days"
              options={DAYS_OPTIONS}
              disabled={saveMutation.isPending}
              onChange={(value) => setOfferingForm((prev) => ({ ...prev, days: value }))}
              error={showValidation ? requiredErrors.days : undefined}
            />

            <div className="space-y-1.5">
              <p className="text-sm font-medium text-foreground">Time</p>
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                <Input
                  type="time"
                  value={offeringForm.startTime}
                  onChange={(e) =>
                    setOfferingForm((prev) => ({ ...prev, startTime: e.target.value }))
                  }
                  disabled={saveMutation.isPending}
                  aria-label="Start time"
                  step={60}
                />
                <span className="text-sm text-muted-foreground">-</span>
                <Input
                  type="time"
                  value={offeringForm.endTime}
                  onChange={(e) =>
                    setOfferingForm((prev) => ({ ...prev, endTime: e.target.value }))
                  }
                  disabled={saveMutation.isPending}
                  aria-label="End time"
                  step={60}
                />
              </div>
              {showValidation && requiredErrors.startTime ? (
                <p className="text-xs text-destructive">{requiredErrors.startTime}</p>
              ) : null}
              {showValidation && requiredErrors.endTime ? (
                <p className="text-xs text-destructive">{requiredErrors.endTime}</p>
              ) : null}
              {showValidation && requiredErrors.timeRange ? (
                <p className="text-xs text-destructive">{requiredErrors.timeRange}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="room" className="text-sm font-medium text-foreground">
                Room
              </label>
              <Input
                id="room"
                value={offeringForm.room}
                onChange={(e) => setOfferingForm((prev) => ({ ...prev, room: e.target.value }))}
                placeholder="e.g., Room 302"
                disabled={saveMutation.isPending}
              />
              {showValidation && requiredErrors.room ? (
                <p className="text-xs text-destructive">{requiredErrors.room}</p>
              ) : null}
            </div>

            <SelectField
              id="facultyId"
              label="Instructor"
              value={offeringForm.facultyId}
              placeholder="Select instructor"
              options={facultyOptions}
              disabled={saveMutation.isPending}
              onChange={(value) => setOfferingForm((prev) => ({ ...prev, facultyId: value }))}
              error={showValidation ? requiredErrors.facultyId : undefined}
            />

            <SelectField
              id="schoolTermId"
              label="Academic Term"
              value={offeringForm.schoolTermId}
              placeholder="Select academic term"
              options={termOptions}
              disabled={saveMutation.isPending}
              onChange={(value) => setOfferingForm((prev) => ({ ...prev, schoolTermId: value }))}
              error={showValidation ? requiredErrors.schoolTermId : undefined}
            />

            <SelectField
              id="modalityId"
              label="Modality"
              value={offeringForm.modalityId}
              placeholder="Select modality"
              options={modalityOptions}
              disabled={saveMutation.isPending}
              onChange={(value) => setOfferingForm((prev) => ({ ...prev, modalityId: value }))}
              error={showValidation ? requiredErrors.modalityId : undefined}
            />

            <div className="sm:col-span-2">
              <SelectField
                id="subjectType"
                label="Subject Type"
                value={offeringForm.subjectType}
                placeholder="Select subject type"
                options={SUBJECT_TYPE_OPTIONS}
                disabled={saveMutation.isPending}
                onChange={(value) => setOfferingForm((prev) => ({ ...prev, subjectType: value }))}
                error={showValidation ? requiredErrors.subjectType : undefined}
              />
            </div>
          </div>

          <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4">
            <Button
              variant="outline"
              onClick={() => setOfferingModalOpen(false)}
              disabled={saveMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                setShowValidation(true)
                if (!canSave) return
                saveMutation.mutate()
              }}
              disabled={!canSave || saveMutation.isPending}
            >
              {saveMutation.isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
              {offeringModalMode === 'edit' ? 'Edit Offerings' : 'Add Offerings'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={unlockEdpConfirmOpen} onOpenChange={setUnlockEdpConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
            <DialogTitle>Unlock EDP code?</DialogTitle>
            <DialogDescription>
              Changing the EDP code will update the offering identifier. Make sure you really want
              to modify it before saving.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4">
            <Button variant="outline" onClick={() => setUnlockEdpConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                setEdpCodeUnlocked(true)
                setUnlockEdpConfirmOpen(false)
              }}
            >
              Unlock EDP Code
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteOpen}
        onOpenChange={(next) => {
          if (!next && !deleteMutation.isPending) {
            setDeleteTarget(null)
          }
          setDeleteOpen(next)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
            <DialogTitle>Delete offering?</DialogTitle>
            <DialogDescription>
              This will permanently remove the offering if it is not linked to enrollments or
              evaluation records.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-xl border border-border bg-muted/10 p-4 text-sm">
            <p className="font-medium text-foreground">{deleteTarget?.edpCode ?? '—'}</p>
            <p className="text-muted-foreground">
              {deleteTarget ? `${deleteTarget.courseCode} · ${deleteTarget.academicTermLabel}` : ''}
            </p>
          </div>
          <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4">
            <Button
              variant="outline"
              onClick={() => setDeleteOpen(false)}
              disabled={deleteMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
