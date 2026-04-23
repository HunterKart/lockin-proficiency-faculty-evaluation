import type { JSX, KeyboardEvent } from 'react'
import { useEffect, useMemo, useState } from 'react'

import axios from 'axios'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Check,
  ChevronDown,
  ChevronLeft,
  FileSpreadsheet,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'

import { fetchAcademicModalities, fetchAcademicTerms } from '@/api/academic'
import {
  analyzeUniversitySetupSubjectOfferingsImport,
  applyUniversitySetupSubjectOfferingsImport,
  createUniversitySetupSubjectOffering,
  discardUniversitySetupSubjectOfferingsImportSession,
  deleteUniversitySetupSubjectOffering,
  downloadSubjectOfferingsTemplate,
  getActiveUniversitySetupSubjectOfferingsImportSession,
  getUniversitySetupSubjectOfferingsImportSession,
  listUniversitySetupSubjectOfferingFacultyOptions,
  listUniversitySetupSubjectOfferingSubjectOptions,
  listUniversitySetupSubjectOfferings,
  listUniversitySetupSubjectOfferingsImportRows,
  type UniversitySetupSubjectOfferingFacultyOption,
  type UniversitySetupSubjectOfferingsImportSession,
  updateUniversitySetupSubjectOffering,
  type UniversitySetupSubjectOffering,
  type UniversitySetupSubjectOfferingSubjectOption,
} from '@/api/university-admin/subject-offerings'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { OperationalDataEmptyState } from '@/components/common/OperationalDataEmptyState'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { PageTableFillerRows, PageTableMessageRow } from '@/components/common/page-table'
import { TablePagination } from '@/components/common/TablePagination'
import { shouldRenderTablePagination } from '@/components/common/table-pagination'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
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
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  getUniversitySetupImportHelperText,
  validateUniversitySetupImportFile,
} from '@/features/university-setup/import-file-limits'
import {
  refreshUniversitySetupImportViews,
  refreshUniversitySetupReadiness,
} from '@/features/university-setup/components/import-refresh'
import { UniversitySetupImportGuidanceCard } from '@/features/university-setup/components/UniversitySetupImportGuidanceCard'
import {
  UniversitySetupImportIssueSummary,
  type UniversitySetupImportIssueRow,
} from '@/features/university-setup/components/UniversitySetupImportIssueSummary'
import { UniversitySetupImportStatusPanel } from '@/features/university-setup/components/UniversitySetupImportStatusPanel'
import { UniversitySetupImportStepIndicator } from '@/features/university-setup/components/UniversitySetupImportStepIndicator'
import { UniversitySetupTemplateDownloadCard } from '@/features/university-setup/components/UniversitySetupTemplateDownloadCard'
import {
  isUniversitySetupImportDiscardable,
  isUniversitySetupImportPending,
  isUniversitySetupImportTerminal,
  shouldShowUniversitySetupImportReviewSurface,
} from '@/features/university-setup/components/university-setup-import-status'
import {
  formatUniversitySetupImportRowNotes,
  getUniversitySetupImportRowStatusClassName,
} from '@/features/university-setup/components/import-row-presentation'
import { useUniversitySetupImportCompletionRefresh } from '@/features/university-setup/hooks/use-university-setup-import-completion-refresh'
import { useUniversitySetupImportGuard } from '@/features/university-setup/hooks/use-university-setup-import-guard'
import {
  UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  ensureUniversitySetupReadinessItem,
  getCachedUniversitySetupReadinessItem,
} from '@/features/university-setup/query-defaults'
import {
  LookupSelectField,
  type LookupSelectOption,
} from '@/features/university-setup/components/LookupSelectField'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { usePageBulkSelection } from '@/hooks/use-page-bulk-selection'
import { cn } from '@/lib/utils'

const QUERY_KEY = ['university-setup', 'subject-offerings'] as const
const SUBJECT_OPTIONS_QUERY_KEY = [
  'university-setup',
  'subject-offerings',
  'subject-options',
] as const
const FACULTY_OPTIONS_QUERY_KEY = [
  'university-setup',
  'subject-offerings',
  'faculty-options',
] as const
const ACADEMIC_TERMS_QUERY_KEY = ['academic', 'terms', 'all']
const MODALITIES_QUERY_KEY = ['academic', 'modalities']
const PAGE_SIZE_OPTIONS = [5, 10, 25]
const CURRENT_TERM_FILTER_VALUE = 'current'
const ALL_TERM_FILTER_VALUE = 'all'
const IMPORT_STEPS = [
  { key: 'select', label: 'Upload File' },
  { key: 'analyze', label: 'Review & Import' },
] as const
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
type ImportStep = 'select' | 'analyze'
type ImportDuplicateMode = 'replace' | 'skip'
type ImportInstructorConflictMode = 'use_existing' | 'skip_affected'
type ImportRowStatusFilter = 'all' | 'valid' | 'warning' | 'error' | 'issue'
type SubjectOfferingsTermFilter =
  | typeof CURRENT_TERM_FILTER_VALUE
  | typeof ALL_TERM_FILTER_VALUE
  | `${number}`
type SearchableFilterOption = {
  value: string
  label: string
  searchLabel?: string
}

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

type ImportState = {
  open: boolean
  step: ImportStep
  file: File | null
  sessionId: number | null
  duplicateMode: ImportDuplicateMode
  instructorConflictMode: ImportInstructorConflictMode
  rowStatusFilter: ImportRowStatusFilter
  rowPage: number
  rowPageSize: number
  error: string | null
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

function emptyImportState(): ImportState {
  return {
    open: false,
    step: 'select',
    file: null,
    sessionId: null,
    duplicateMode: 'replace',
    instructorConflictMode: 'use_existing',
    rowStatusFilter: 'all',
    rowPage: 1,
    rowPageSize: 5,
    error: null,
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

function parseImportSessionId(search: unknown): number | null {
  const raw = searchToObject(search).importSessionId
  const parsed = typeof raw === 'string' ? Number(raw) : Number.NaN
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

function SearchableFilterDropdown({
  value,
  options,
  allValue,
  triggerPlaceholder,
  allOptionLabel,
  searchPlaceholder,
  emptyMessage,
  ariaLabel,
  searchValue,
  onSearchValueChange,
  loading = false,
  onValueChange,
}: {
  value: string
  options: SearchableFilterOption[]
  allValue: string
  triggerPlaceholder: string
  allOptionLabel: string
  searchPlaceholder: string
  emptyMessage: string
  ariaLabel: string
  searchValue: string
  onSearchValueChange: (value: string) => void
  loading?: boolean
  onValueChange: (value: string) => void
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const selectedOption = options.find((option) => option.value === value) ?? null

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        if (!nextOpen) {
          onSearchValueChange('')
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          className="h-11 min-w-56 justify-between rounded-xl bg-background px-4 text-left text-sm font-medium shadow-none"
        >
          <span
            className={cn('truncate', selectedOption ? 'text-foreground' : 'text-muted-foreground')}
          >
            {selectedOption ? selectedOption.label : triggerPlaceholder}
          </span>
          <ChevronDown className="ml-3 size-4 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-0">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder={searchPlaceholder}
            value={searchValue}
            onValueChange={onSearchValueChange}
            autoFocus
          />
          <CommandList
            className="max-h-56"
            data-testid={`${ariaLabel.toLowerCase().replace(/\s+/g, '-')}-options`}
          >
            <CommandEmpty>{loading ? 'Loading options…' : emptyMessage}</CommandEmpty>
            <CommandGroup>
              <CommandItem
                value={allOptionLabel}
                onSelect={() => {
                  onValueChange(allValue)
                  setOpen(false)
                }}
                className="gap-3 px-3 py-3"
              >
                <Check
                  className={cn(
                    'size-4 shrink-0 text-primary transition-opacity',
                    value === allValue ? 'opacity-100' : 'opacity-0',
                  )}
                />
                <span>{allOptionLabel}</span>
              </CommandItem>
              {options.map((option) => {
                const isSelected = option.value === value
                return (
                  <CommandItem
                    key={option.value}
                    value={option.searchLabel ?? option.label}
                    onSelect={() => {
                      onValueChange(option.value)
                      setOpen(false)
                    }}
                    className="gap-3 px-3 py-3"
                  >
                    <Check
                      className={cn(
                        'size-4 shrink-0 text-primary transition-opacity',
                        isSelected ? 'opacity-100' : 'opacity-0',
                      )}
                    />
                    <span className="truncate">{option.label}</span>
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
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

function buildSubjectOfferingTermFilterOptions(
  terms: Awaited<ReturnType<typeof fetchAcademicTerms>>,
): Array<{ value: SubjectOfferingsTermFilter; label: string }> {
  const options: Array<{ value: SubjectOfferingsTermFilter; label: string }> = [
    { value: CURRENT_TERM_FILTER_VALUE, label: 'Current / active terms' },
    { value: ALL_TERM_FILTER_VALUE, label: 'All terms' },
  ]
  for (const schoolYear of terms) {
    for (const term of schoolYear.terms) {
      options.push({
        value: String(term.id) as SubjectOfferingsTermFilter,
        label: `${schoolYear.year_start}-${schoolYear.year_end} · ${term.label}`,
      })
    }
  }
  return options
}

function normalizeSubjectOfferingsTermFilter(
  value: string | null | undefined,
): SubjectOfferingsTermFilter {
  if (value === ALL_TERM_FILTER_VALUE) return ALL_TERM_FILTER_VALUE
  if (value === CURRENT_TERM_FILTER_VALUE) return CURRENT_TERM_FILTER_VALUE
  return /^\d+$/.test(value ?? '')
    ? (value as SubjectOfferingsTermFilter)
    : CURRENT_TERM_FILTER_VALUE
}

function formatDisplayedEdpCode(edpCode: string): string {
  return edpCode.trim().padStart(8, '0')
}

function formatSubjectLookupLabel(option: UniversitySetupSubjectOfferingSubjectOption): string {
  return option.descriptiveTitle
    ? `${option.courseCode} — ${option.descriptiveTitle}`
    : option.courseCode
}

function buildSubjectLookupOptions(
  base: UniversitySetupSubjectOfferingSubjectOption[],
  current: UniversitySetupSubjectOffering | null,
): UniversitySetupSubjectOfferingSubjectOption[] {
  if (current == null || base.some((option) => option.id === current.subjectId)) {
    return base
  }
  return [
    {
      id: current.subjectId,
      courseCode: current.courseCode,
      descriptiveTitle: current.descriptiveTitle,
    },
    ...base,
  ]
}

function buildFacultyLookupOptions(
  base: UniversitySetupSubjectOfferingFacultyOption[],
  current: UniversitySetupSubjectOffering | null,
): UniversitySetupSubjectOfferingFacultyOption[] {
  if (current == null || base.some((option) => option.id === current.facultyId)) {
    return base
  }
  return [
    {
      id: current.facultyId,
      fullName: current.instructorName,
    },
    ...base,
  ]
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
  const navigate = useNavigate()
  const location = useRouterState({ select: (state) => state.location })
  const searchImportSessionId = parseImportSessionId(location.search)
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 250)
  const [termFilter, setTermFilter] =
    useState<SubjectOfferingsTermFilter>(CURRENT_TERM_FILTER_VALUE)
  const [hasManuallyChangedTermFilter, setHasManuallyChangedTermFilter] = useState(false)
  const [courseFilter, setCourseFilter] = useState('all')
  const [teacherFilter, setTeacherFilter] = useState('all')
  const [subjectFilterSearch, setSubjectFilterSearch] = useState('')
  const [facultyFilterSearch, setFacultyFilterSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const [offeringModalOpen, setOfferingModalOpen] = useState(false)
  const [offeringModalMode, setOfferingModalMode] = useState<OfferingModalMode>('add')
  const [editingOfferingId, setEditingOfferingId] = useState<number | null>(null)
  const [offeringForm, setOfferingForm] = useState<OfferingFormState>(emptyOfferingForm)
  const [subjectLookupSearch, setSubjectLookupSearch] = useState('')
  const [facultyLookupSearch, setFacultyLookupSearch] = useState('')
  const debouncedSubjectFilterSearch = useDebouncedValue(subjectFilterSearch, 250)
  const debouncedFacultyFilterSearch = useDebouncedValue(facultyFilterSearch, 250)
  const debouncedSubjectLookupSearch = useDebouncedValue(subjectLookupSearch, 250)
  const debouncedFacultyLookupSearch = useDebouncedValue(facultyLookupSearch, 250)
  const [edpCodeUnlocked, setEdpCodeUnlocked] = useState(false)
  const [showValidation, setShowValidation] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<UniversitySetupSubjectOffering | null>(null)
  const [unlockEdpConfirmOpen, setUnlockEdpConfirmOpen] = useState(false)
  const [importState, setImportState] = useState<ImportState>(emptyImportState)
  const [importDragging, setImportDragging] = useState(false)
  const [backgroundImportSessionId, setBackgroundImportSessionId] = useState<number | null>(null)
  const [offeringsReadiness, setOfferingsReadiness] = useState(() =>
    getCachedUniversitySetupReadinessItem(queryClient, 'university_setup_subject_offerings'),
  )
  const selectedSchoolTermId =
    termFilter !== CURRENT_TERM_FILTER_VALUE && termFilter !== ALL_TERM_FILTER_VALUE
      ? Number.parseInt(termFilter, 10)
      : null
  const useCurrentTermScope = termFilter === CURRENT_TERM_FILTER_VALUE
  const selectedSubjectFilter = courseFilter !== 'all' ? Number.parseInt(courseFilter, 10) : null
  const selectedFacultyFilter = teacherFilter !== 'all' ? Number.parseInt(teacherFilter, 10) : null
  const offeringsListQueryKey = useMemo(
    () =>
      [
        ...QUERY_KEY,
        debouncedSearch,
        termFilter,
        courseFilter,
        teacherFilter,
        page,
        pageSize,
      ] as const,
    [courseFilter, debouncedSearch, page, pageSize, teacherFilter, termFilter],
  )

  const offeringsQuery = useQuery({
    queryKey: offeringsListQueryKey,
    queryFn: () =>
      listUniversitySetupSubjectOfferings({
        q: debouncedSearch,
        subjectId: Number.isInteger(selectedSubjectFilter) ? selectedSubjectFilter : null,
        facultyId: Number.isInteger(selectedFacultyFilter) ? selectedFacultyFilter : null,
        schoolTermId: Number.isInteger(selectedSchoolTermId) ? selectedSchoolTermId : null,
        currentOnly: useCurrentTermScope,
        includeOptions: false,
        includeRecords: true,
        page,
        pageSize,
      }),
    placeholderData: keepPreviousData,
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })
  const subjectFilterOptionsQuery = useQuery({
    queryKey: [...SUBJECT_OPTIONS_QUERY_KEY, 'filter', debouncedSubjectFilterSearch] as const,
    queryFn: () =>
      listUniversitySetupSubjectOfferingSubjectOptions({
        q: debouncedSubjectFilterSearch,
        limit: 25,
      }),
    placeholderData: keepPreviousData,
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })
  const facultyFilterOptionsQuery = useQuery({
    queryKey: [...FACULTY_OPTIONS_QUERY_KEY, 'filter', debouncedFacultyFilterSearch] as const,
    queryFn: () =>
      listUniversitySetupSubjectOfferingFacultyOptions({
        q: debouncedFacultyFilterSearch,
        limit: 25,
      }),
    placeholderData: keepPreviousData,
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })
  const subjectLookupOptionsQuery = useQuery({
    queryKey: [...SUBJECT_OPTIONS_QUERY_KEY, 'dialog', debouncedSubjectLookupSearch] as const,
    queryFn: () =>
      listUniversitySetupSubjectOfferingSubjectOptions({
        q: debouncedSubjectLookupSearch,
        limit: 25,
      }),
    enabled: offeringModalOpen,
    placeholderData: keepPreviousData,
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })
  const facultyLookupOptionsQuery = useQuery({
    queryKey: [...FACULTY_OPTIONS_QUERY_KEY, 'dialog', debouncedFacultyLookupSearch] as const,
    queryFn: () =>
      listUniversitySetupSubjectOfferingFacultyOptions({
        q: debouncedFacultyLookupSearch,
        limit: 25,
      }),
    enabled: offeringModalOpen,
    placeholderData: keepPreviousData,
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })
  const termsQuery = useQuery({
    queryKey: ACADEMIC_TERMS_QUERY_KEY,
    queryFn: () => fetchAcademicTerms({ includeInactive: true }),
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })
  const modalitiesQuery = useQuery({
    queryKey: MODALITIES_QUERY_KEY,
    queryFn: fetchAcademicModalities,
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })

  const offeringsResponse = offeringsQuery.data
  const offerings = useMemo(
    () => offeringsResponse?.offerings ?? [],
    [offeringsResponse?.offerings],
  )
  const subjects = useMemo(
    () => subjectFilterOptionsQuery.data ?? [],
    [subjectFilterOptionsQuery.data],
  )
  const faculty = useMemo(
    () => facultyFilterOptionsQuery.data ?? [],
    [facultyFilterOptionsQuery.data],
  )
  const subjectLookupOptions = useMemo(
    () => subjectLookupOptionsQuery.data ?? [],
    [subjectLookupOptionsQuery.data],
  )
  const facultyLookupOptions = useMemo(
    () => facultyLookupOptionsQuery.data ?? [],
    [facultyLookupOptionsQuery.data],
  )
  const terms = useMemo(() => termsQuery.data ?? [], [termsQuery.data])
  const modalities = useMemo(() => modalitiesQuery.data ?? [], [modalitiesQuery.data])
  const termFilterOptions = useMemo(() => buildSubjectOfferingTermFilterOptions(terms), [terms])
  const offeringsBlockedReason =
    offeringsReadiness?.status === 'blocked' ? offeringsReadiness.message : null
  const recommendedTermFilter = normalizeSubjectOfferingsTermFilter(
    offeringsResponse?.scopeMeta?.recommendedDefaultTermFilter,
  )
  const latestTermWithData = offeringsResponse?.scopeMeta?.latestTermWithData ?? null

  const refreshOfferings = async (): Promise<void> => {
    await queryClient.refetchQueries({
      queryKey: offeringsListQueryKey,
      exact: true,
    })
  }

  const courseFilterOptions = useMemo(() => {
    return subjects.map((subject) => ({
      value: String(subject.id),
      label: subject.descriptiveTitle
        ? `${subject.courseCode} — ${subject.descriptiveTitle}`
        : subject.courseCode,
      searchLabel: `${subject.courseCode} ${subject.descriptiveTitle ?? ''}`.trim(),
    }))
  }, [subjects])

  const teacherFilterOptions = useMemo(() => {
    return faculty.map((item) => ({
      value: String(item.id),
      label: item.fullName,
    }))
  }, [faculty])

  const selectedOffering = useMemo(
    () => offerings.find((offering) => offering.id === editingOfferingId) ?? null,
    [editingOfferingId, offerings],
  )
  const subjectDialogOptions = useMemo(
    () => buildSubjectLookupOptions(subjectLookupOptions, selectedOffering),
    [selectedOffering, subjectLookupOptions],
  )
  const facultyDialogOptions = useMemo(
    () => buildFacultyLookupOptions(facultyLookupOptions, selectedOffering),
    [facultyLookupOptions, selectedOffering],
  )
  const subjectOptions: SelectFieldOption[] = useMemo(
    () =>
      subjectDialogOptions.map((subject) => ({
        value: String(subject.id),
        label: formatSubjectLookupLabel(subject),
      })),
    [subjectDialogOptions],
  )

  const facultyOptions: SelectFieldOption[] = useMemo(
    () =>
      facultyDialogOptions.map((member) => ({ value: String(member.id), label: member.fullName })),
    [facultyDialogOptions],
  )
  const selectedSubjectOption = useMemo<LookupSelectOption | null>(
    () =>
      subjectDialogOptions
        .map((subject) => ({
          value: String(subject.id),
          label: formatSubjectLookupLabel(subject),
        }))
        .find((option) => option.value === offeringForm.subjectId) ?? null,
    [offeringForm.subjectId, subjectDialogOptions],
  )
  const selectedFacultyOption = useMemo<LookupSelectOption | null>(
    () =>
      facultyDialogOptions
        .map((member) => ({
          value: String(member.id),
          label: member.fullName,
        }))
        .find((option) => option.value === offeringForm.facultyId) ?? null,
    [facultyDialogOptions, offeringForm.facultyId],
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

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, termFilter, courseFilter, teacherFilter])

  useEffect(() => {
    if (hasManuallyChangedTermFilter) return
    if (offeringsQuery.isLoading || offeringsQuery.isError) return
    if (termFilter === recommendedTermFilter) return
    setTermFilter(recommendedTermFilter)
  }, [
    hasManuallyChangedTermFilter,
    offeringsQuery.isError,
    offeringsQuery.isLoading,
    recommendedTermFilter,
    termFilter,
  ])

  useEffect(() => {
    if (searchImportSessionId == null) return
    setImportState((current) => ({
      ...current,
      open: true,
      step: 'analyze',
      sessionId: searchImportSessionId,
      error: null,
    }))
    const searchObject = searchToObject(location.search)
    delete searchObject.importSessionId
    void navigate({ to: location.pathname, search: searchObject, replace: true })
  }, [location.pathname, location.search, navigate, searchImportSessionId])

  const pageRows = offerings
  const bulkSelection = usePageBulkSelection(
    pageRows.map((row) => String(row.id)),
    { disabled: offeringsQuery.isLoading || offeringsQuery.isError },
  )
  const hasActiveTableFilters =
    search.trim().length > 0 ||
    termFilter !== CURRENT_TERM_FILTER_VALUE ||
    courseFilter !== 'all' ||
    teacherFilter !== 'all'
  const shouldShowCurrentTermFallbackEmptyState =
    termFilter === CURRENT_TERM_FILTER_VALUE &&
    hasManuallyChangedTermFilter &&
    offeringsResponse?.scopeMeta?.hasAnyRecords === true &&
    offeringsResponse?.scopeMeta?.currentScopeHasRecords === false &&
    latestTermWithData != null
  const importSessionQuery = useQuery({
    queryKey: [...QUERY_KEY, 'import', 'session', importState.sessionId],
    queryFn: () => getUniversitySetupSubjectOfferingsImportSession(importState.sessionId as number),
    enabled: importState.open && importState.sessionId != null,
    refetchInterval: (query) => {
      const session = query.state.data as UniversitySetupSubjectOfferingsImportSession | undefined
      if (!session) return false
      return session.status === 'analysis_queued' ||
        session.status === 'analyzing' ||
        session.status === 'apply_queued' ||
        session.status === 'applying'
        ? 2000
        : false
    },
  })
  useUniversitySetupImportCompletionRefresh({
    sessionId: backgroundImportSessionId,
    sourceQueryKey: QUERY_KEY,
    sessionQueryKeyPrefix: [...QUERY_KEY, 'import', 'session'],
    getSession: getUniversitySetupSubjectOfferingsImportSession,
    onTerminalStatus: (session) => {
      if (isUniversitySetupImportTerminal(session.status)) {
        setImportState(emptyImportState())
      }
    },
    onSettled: () => setBackgroundImportSessionId(null),
  })
  const importRowsQuery = useQuery({
    queryKey: [
      ...QUERY_KEY,
      'import',
      'rows',
      importState.sessionId,
      importState.rowPage,
      importState.rowPageSize,
      importState.rowStatusFilter,
    ],
    queryFn: () =>
      listUniversitySetupSubjectOfferingsImportRows({
        sessionId: importState.sessionId as number,
        page: importState.rowPage,
        pageSize: importState.rowPageSize,
        status: importState.rowStatusFilter,
      }),
    enabled:
      importState.open &&
      importState.sessionId != null &&
      importSessionQuery.data?.hasStagedRows === true &&
      importSessionQuery.data.status !== 'analysis_queued' &&
      importSessionQuery.data.status !== 'analyzing',
    placeholderData: keepPreviousData,
  })
  const importSession = importSessionQuery.data
  const canLoadImportIssueRows = importSession?.hasStagedRows === true
  const importRowsData = importRowsQuery.data?.rows
  const importRows = useMemo(() => importRowsData ?? [], [importRowsData])
  const importHasBlockingErrors =
    importSession != null && (importSession.errorCount > 0 || importSession.globalErrors.length > 0)
  const importStatusErrorMessage = importSessionQuery.isError
    ? resolveApiErrorMessage(importSessionQuery.error, 'Unable to refresh import status.')
    : null
  const importIsPending = isUniversitySetupImportPending(importSession?.status)
  const importShowsReviewSurface = shouldShowUniversitySetupImportReviewSurface(importSession)
  const importNeedsStatusPanel =
    importSessionQuery.isLoading ||
    importSessionQuery.isError ||
    importSession == null ||
    importIsPending ||
    importSession.status === 'apply_failed' ||
    importSession.status === 'expired' ||
    (importSession.status === 'analysis_failed' && !importShowsReviewSurface)
  const importCanApply = importSession?.status === 'ready_for_apply' && !importHasBlockingErrors
  const importDialogDirty =
    importState.open && (importState.file != null || importState.sessionId != null)
  const importCanKeepForLater = importState.sessionId != null
  const importCanDiscard =
    importState.sessionId == null || isUniversitySetupImportDiscardable(importSession?.status)
  const uploadStepHasReviewSession = importState.sessionId != null

  const discardImportMutation = useMutation({
    mutationFn: async () => {
      if (importState.sessionId == null) return
      await discardUniversitySetupSubjectOfferingsImportSession(importState.sessionId)
    },
    onSuccess: async () => {
      if (importState.sessionId != null) {
        queryClient.removeQueries({
          queryKey: [...QUERY_KEY, 'import', 'session', importState.sessionId],
        })
        queryClient.removeQueries({
          queryKey: [...QUERY_KEY, 'import', 'rows', importState.sessionId],
        })
      }
      setImportState(emptyImportState())
      setImportDragging(false)
      await refreshUniversitySetupImportViews({
        queryClient,
        sourceQueryKey: QUERY_KEY,
        includeReadiness: true,
      })
    },
    onError: (error) => {
      toast.error(resolveApiErrorMessage(error, 'Unable to discard this import review.'))
    },
  })

  const closeImportDialog = () => {
    setImportState(emptyImportState())
    setImportDragging(false)
  }

  const keepImportDraft = () => {
    setImportState((current) => ({
      ...current,
      open: false,
      error: null,
    }))
    setImportDragging(false)
  }

  const discardImportDraft = async () => {
    if (importState.sessionId == null) {
      closeImportDialog()
      return
    }
    if (!isUniversitySetupImportDiscardable(importSession?.status)) {
      throw new Error('This import review cannot be discarded while processing is still active.')
    }
    await discardImportMutation.mutateAsync()
  }

  const importGuard = useUniversitySetupImportGuard({
    isDirty: importDialogDirty,
    canKeepForLater: importCanKeepForLater,
    canDiscard: importCanDiscard,
    isDiscarding: discardImportMutation.isPending,
    onCloseClean: closeImportDialog,
    onKeepForLater: keepImportDraft,
    onDiscard: discardImportDraft,
  })
  const importIssueSummaryQuery = useQuery({
    queryKey: [...QUERY_KEY, 'import', 'rows', importState.sessionId, 'issue-summary'],
    queryFn: () =>
      listUniversitySetupSubjectOfferingsImportRows({
        sessionId: importState.sessionId as number,
        page: 1,
        pageSize: 25,
        status: 'issue',
      }),
    enabled:
      importState.open &&
      importState.step === 'analyze' &&
      importState.sessionId != null &&
      canLoadImportIssueRows &&
      shouldShowUniversitySetupImportReviewSurface(importSessionQuery.data),
  })
  const importIssueRows = useMemo<UniversitySetupImportIssueRow[]>(
    () =>
      (importIssueSummaryQuery.data?.rows ?? [])
        .filter(
          (row): row is typeof row & { status: 'warning' | 'error' } => row.status !== 'valid',
        )
        .map((row) => ({
          rowNumber: row.rowNumber,
          status: row.status,
          messages: row.messages,
        })),
    [importIssueSummaryQuery.data?.rows],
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
    !subjectLookupOptionsQuery.isLoading &&
    !facultyLookupOptionsQuery.isLoading &&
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
      await refreshUniversitySetupReadiness(queryClient)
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
      await refreshUniversitySetupReadiness(queryClient)
      toast.success('Offering archived.')
      setDeleteOpen(false)
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(resolveApiErrorMessage(error, 'Unable to archive offering.'))
    },
  })

  const analyzeImportMutation = useMutation({
    mutationFn: async () => {
      if (importState.file == null) {
        throw new Error('Choose a CSV file to analyze.')
      }
      if (importState.sessionId != null) {
        if (!isUniversitySetupImportDiscardable(importSession?.status)) {
          throw new Error(
            'Discard the current review session or wait for it to finish before analyzing a different file.',
          )
        }
        await discardUniversitySetupSubjectOfferingsImportSession(importState.sessionId)
      }
      const validation = validateUniversitySetupImportFile('subject-offerings', importState.file)
      if (!validation.ok) {
        throw new Error(validation.error)
      }
      return analyzeUniversitySetupSubjectOfferingsImport(importState.file)
    },
    onSuccess: (session) => {
      queryClient.setQueryData([...QUERY_KEY, 'import', 'session', session.sessionId], session)
      setImportState((current) => ({
        ...current,
        step: 'analyze',
        sessionId: session.sessionId,
        error: null,
        rowPage: 1,
      }))
      void refreshUniversitySetupImportViews({
        queryClient,
        sourceQueryKey: QUERY_KEY,
        includeSourceData: false,
        includeReadiness: true,
      })
    },
    onError: (error) => {
      const fallback = error instanceof Error ? error.message : 'Unable to analyze the import file.'
      setImportState((current) => ({
        ...current,
        error: resolveApiErrorMessage(error, fallback),
      }))
    },
  })

  const applyImportMutation = useMutation({
    mutationFn: async () => {
      if (importState.sessionId == null) {
        throw new Error('Analyze the CSV file before importing.')
      }
      return applyUniversitySetupSubjectOfferingsImport({
        sessionId: importState.sessionId,
        duplicateMode: importState.duplicateMode,
        instructorConflictMode: importState.instructorConflictMode,
      })
    },
    onSuccess: async (session) => {
      queryClient.setQueryData([...QUERY_KEY, 'import', 'session', session.sessionId], session)
      if (isUniversitySetupImportPending(session.status)) {
        setBackgroundImportSessionId(session.sessionId)
      }
      const summary = session.result
      setImportState(emptyImportState())
      setImportDragging(false)
      if (summary) {
        await refreshOfferings()
        await refreshUniversitySetupImportViews({
          queryClient,
          sourceQueryKey: QUERY_KEY,
          includeReadiness: true,
        })
        toast.success(
          [
            `${summary.offeringsCreated} offerings created`,
            `${summary.offeringsUpdated} updated`,
            `${summary.offeringsSkipped} skipped`,
          ].join(' • '),
        )
      } else {
        void refreshUniversitySetupImportViews({
          queryClient,
          sourceQueryKey: QUERY_KEY,
          includeSourceData: false,
          includeReadiness: true,
        })
        toast.success('Subject offerings import queued.')
      }
    },
    onError: (error) => {
      const fallback = error instanceof Error ? error.message : 'Unable to apply the import.'
      toast.error(resolveApiErrorMessage(error, fallback))
    },
  })

  const openAddOffering = () => {
    void (async () => {
      const ready = await ensureSubjectOfferingsReady(
        'Unable to check subject offering prerequisites.',
      )
      if (!ready) return
      setOfferingModalMode('add')
      setEditingOfferingId(null)
      setOfferingForm(emptyOfferingForm())
      setEdpCodeUnlocked(true)
      setShowValidation(false)
      setOfferingModalOpen(true)
    })()
  }

  const openEditOffering = (row: UniversitySetupSubjectOffering) => {
    setOfferingModalMode('edit')
    setEditingOfferingId(row.id)
    setOfferingForm(offeringFormFromRow(row))
    setEdpCodeUnlocked(false)
    setShowValidation(false)
    setOfferingModalOpen(true)
  }

  function selectImportFile(file: File | null): void {
    setImportDragging(false)
    if (file == null) {
      setImportState((current) => ({
        ...current,
        file: null,
        sessionId: null,
        step: 'select',
        error: null,
      }))
      return
    }
    const validation = validateUniversitySetupImportFile('subject-offerings', file)
    if (!validation.ok) {
      setImportState((current) => ({
        ...current,
        file: null,
        sessionId: null,
        step: 'select',
        error: validation.error,
      }))
      return
    }
    setImportState((current) => ({
      ...current,
      file,
      sessionId: null,
      step: 'select',
      error: null,
    }))
  }

  async function ensureSubjectOfferingsReady(fallback: string): Promise<boolean> {
    try {
      const readiness = await ensureUniversitySetupReadinessItem(
        queryClient,
        'university_setup_subject_offerings',
      )
      setOfferingsReadiness(readiness)
      if (readiness?.status === 'blocked') {
        toast.error(readiness.message)
        return false
      }
      return true
    } catch (error) {
      toast.error(resolveApiErrorMessage(error, fallback))
      return false
    }
  }

  async function openImportDialog(): Promise<void> {
    try {
      const activeSession = await getActiveUniversitySetupSubjectOfferingsImportSession()
      if (activeSession != null && !isUniversitySetupImportTerminal(activeSession.status)) {
        queryClient.setQueryData(
          [...QUERY_KEY, 'import', 'session', activeSession.sessionId],
          activeSession,
        )
        setImportState({
          ...emptyImportState(),
          open: true,
          step: 'analyze',
          sessionId: activeSession.sessionId,
        })
        return
      }
    } catch (error) {
      toast.error(resolveApiErrorMessage(error, 'Unable to restore the latest import draft.'))
    }
    if (importState.sessionId == null && importState.file != null) {
      setImportState((current) => ({ ...current, open: true }))
      return
    }
    if (
      !(await ensureSubjectOfferingsReady('Unable to check subject offering import prerequisites.'))
    ) {
      return
    }
    setImportState({ ...emptyImportState(), open: true })
  }

  function handleImportDropzoneKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    ;(document.getElementById('subject-offerings-import-file') as HTMLInputElement | null)?.click()
  }

  function clearTableFilters(): void {
    setSearch('')
    setHasManuallyChangedTermFilter(false)
    setTermFilter(CURRENT_TERM_FILTER_VALUE)
    setCourseFilter('all')
    setTeacherFilter('all')
    setPage(1)
  }

  return (
    <section aria-label="University setup subject offerings" className="space-y-6">
      <PageSectionIntro
        eyebrow="University Setup"
        title="Subject Offerings"
        description="Manage scheduled offerings across academic terms."
        actions={
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <Button
                    variant="outline"
                    disabled={offeringsBlockedReason != null}
                    onClick={() => void openImportDialog()}
                  >
                    <Upload className="mr-2 size-4" />
                    Import
                  </Button>
                </span>
              </TooltipTrigger>
              {offeringsBlockedReason ? (
                <TooltipContent sideOffset={6}>{offeringsBlockedReason}</TooltipContent>
              ) : null}
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <Button disabled={offeringsBlockedReason != null} onClick={openAddOffering}>
                    <Plus className="mr-2 size-4" />
                    Add offering
                  </Button>
                </span>
              </TooltipTrigger>
              {offeringsBlockedReason ? (
                <TooltipContent sideOffset={6}>{offeringsBlockedReason}</TooltipContent>
              ) : null}
            </Tooltip>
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
            <div className="w-full sm:w-64">
              <SharedSelectField
                id="subject-offerings-term-filter"
                label="Subject offerings academic term filter"
                labelClassName="sr-only"
                value={termFilter}
                onValueChange={(value) => {
                  setHasManuallyChangedTermFilter(true)
                  setTermFilter(value as SubjectOfferingsTermFilter)
                }}
                options={termFilterOptions}
                placeholder="Current / active terms"
                triggerClassName="h-11 px-4"
              />
            </div>
            <SearchableFilterDropdown
              value={courseFilter}
              options={courseFilterOptions}
              allValue="all"
              onValueChange={setCourseFilter}
              triggerPlaceholder="Filter by Subject"
              allOptionLabel="All subjects"
              searchPlaceholder="Search subjects"
              emptyMessage="No subjects found."
              ariaLabel="Filter offerings by subject"
              searchValue={subjectFilterSearch}
              onSearchValueChange={setSubjectFilterSearch}
              loading={subjectFilterOptionsQuery.isLoading}
            />
            <SearchableFilterDropdown
              value={teacherFilter}
              options={teacherFilterOptions}
              allValue="all"
              onValueChange={setTeacherFilter}
              triggerPlaceholder="Filter by Teacher"
              allOptionLabel="All teachers"
              searchPlaceholder="Search teachers"
              emptyMessage="No teachers found."
              ariaLabel="Filter offerings by teacher"
              searchValue={facultyFilterSearch}
              onSearchValueChange={setFacultyFilterSearch}
              loading={facultyFilterOptionsQuery.isLoading}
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
              <PageTableMessageRow
                colSpan={7}
                pageSize={pageSize}
                className="text-center text-sm text-muted-foreground"
              >
                {resolveApiErrorMessage(offeringsQuery.error, 'Unable to load offerings.')}
              </PageTableMessageRow>
            ) : offerings.length === 0 ? (
              <PageTableMessageRow colSpan={7} pageSize={pageSize}>
                <OperationalDataEmptyState
                  title={
                    shouldShowCurrentTermFallbackEmptyState
                      ? 'No current / active term offerings'
                      : hasActiveTableFilters
                        ? 'No offerings match current filters'
                        : 'No offerings yet'
                  }
                  description={
                    shouldShowCurrentTermFallbackEmptyState
                      ? `No offerings found in current / active terms. Latest available offerings are in ${latestTermWithData.academicTermLabel}.`
                      : hasActiveTableFilters
                        ? 'Clear search or filters to review more subject offerings.'
                        : 'Add or import offerings to build your term schedule.'
                  }
                  icon={<FileSpreadsheet className="size-5" aria-hidden="true" />}
                  actionLabel={
                    shouldShowCurrentTermFallbackEmptyState
                      ? 'View latest term'
                      : hasActiveTableFilters || offeringsBlockedReason == null
                        ? hasActiveTableFilters
                          ? 'Clear filters'
                          : 'Add offering'
                        : undefined
                  }
                  actionVariant={
                    shouldShowCurrentTermFallbackEmptyState || hasActiveTableFilters
                      ? 'outline'
                      : 'default'
                  }
                  onAction={
                    shouldShowCurrentTermFallbackEmptyState
                      ? () => {
                          setHasManuallyChangedTermFilter(true)
                          setTermFilter(
                            String(latestTermWithData.schoolTermId) as SubjectOfferingsTermFilter,
                          )
                        }
                      : hasActiveTableFilters
                        ? clearTableFilters
                        : offeringsBlockedReason == null
                          ? openAddOffering
                          : undefined
                  }
                />
              </PageTableMessageRow>
            ) : (
              pageRows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <Checkbox
                      aria-label={`Select offering ${formatDisplayedEdpCode(row.edpCode)}`}
                      checked={bulkSelection.selectedIds.has(String(row.id))}
                      onChange={(e) =>
                        bulkSelection.toggleOne(String(row.id), e.currentTarget.checked)
                      }
                    />
                  </TableCell>
                  <TableCell className="font-semibold text-foreground tabular-nums">
                    {formatDisplayedEdpCode(row.edpCode)}
                  </TableCell>
                  <TableCell className="font-medium text-foreground">{row.courseCode}</TableCell>
                  <TableCell className="font-medium text-foreground">
                    {formatSchedule(row)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{row.academicTermLabel}</TableCell>
                  <TableCell className="text-muted-foreground">{row.instructorName}</TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`Edit offering ${formatDisplayedEdpCode(row.edpCode)}`}
                        onClick={() => openEditOffering(row)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`Archive offering ${formatDisplayedEdpCode(row.edpCode)}`}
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
            {!offeringsQuery.isLoading && !offeringsQuery.isError && offerings.length > 0
              ? PageTableFillerRows({
                  colSpan: 7,
                  rowCount: pageRows.length,
                  pageSize,
                })
              : null}
          </TableBody>
        </Table>

        {shouldRenderTablePagination(
          offeringsQuery.data?.pagination ?? {
            page,
            pageSize,
            totalItems: 0,
            totalPages: 1,
          },
        ) ? (
          <div className="border-t border-border px-4 py-3">
            <TablePagination
              pagination={
                offeringsQuery.data?.pagination ?? {
                  page,
                  pageSize,
                  totalItems: 0,
                  totalPages: 1,
                }
              }
              onPageChange={setPage}
              onPageSizeChange={(nextPageSize) => {
                setPageSize(nextPageSize)
                setPage(1)
              }}
              pageSizeOptions={PAGE_SIZE_OPTIONS}
              showFirstLastButtons={false}
            />
          </div>
        ) : null}
      </div>

      <Dialog
        open={importState.open}
        onOpenChange={(open) => {
          if (!open) {
            importGuard.requestClose()
          } else {
            setImportState((current) => ({ ...current, open }))
          }
        }}
      >
        <DialogContent className="flex max-h-[85vh] flex-col overflow-hidden p-0 sm:max-w-5xl">
          <DialogHeader className="border-b px-6 py-5">
            <DialogTitle>Import Subject Offerings</DialogTitle>
            <DialogDescription>
              Upload CSV, review results, then import offerings.
            </DialogDescription>
          </DialogHeader>

          <UniversitySetupImportStepIndicator
            steps={[...IMPORT_STEPS]}
            currentStep={importState.step}
            onStepChange={(step) =>
              setImportState((current) => ({ ...current, step: step as ImportStep }))
            }
            canNavigateToStep={(step) => step === 'select' || importState.sessionId != null}
            ariaLabel="Subject offerings import steps"
          />

          {importState.step === 'select' ? (
            <>
              <div className="min-h-0 overflow-y-auto px-6 py-6">
                <div className="space-y-5">
                  <UniversitySetupImportGuidanceCard
                    summary="Use one row per subject offering and keep system references exact."
                    columnEntries={[
                      {
                        label: 'academic_year',
                        content: (
                          <>
                            the school year label exactly as used in the system, like `2025-2026`.
                          </>
                        ),
                      },
                      {
                        label: 'term',
                        content: (
                          <>the semester name exactly as used in the system, like `1st Semester`.</>
                        ),
                      },
                      {
                        label: 'delivery_mode',
                        content: (
                          <>the class delivery mode, like `Face-to-Face`, `Hybrid`, or `Online`.</>
                        ),
                      },
                      {
                        label: 'offering_code',
                        content: <>the unique offering code for that class section.</>,
                      },
                      {
                        label: 'subject_code',
                        content: <>an existing subject code from the Subjects page.</>,
                      },
                      {
                        label: 'faculty_school_id',
                        content: <>the School ID of an existing instructor or department head.</>,
                      },
                    ]}
                    beforeUploadEntries={[
                      {
                        content: (
                          <>`subject_type` must be `Standard`, `Elective`, `Lab`, or `Other`.</>
                        ),
                      },
                      {
                        content: (
                          <>
                            `days` should match your usual meeting pattern, like `MWF`, `MW`, or
                            `TTh`.
                          </>
                        ),
                      },
                      {
                        content: (
                          <>
                            `start_time` and `end_time` must use 24-hour time like `08:00` or
                            `13:30`.
                          </>
                        ),
                      },
                      {
                        content: (
                          <>
                            Subject codes, faculty School IDs, modalities, and academic terms must
                            already exist in the system.
                          </>
                        ),
                      },
                      {
                        content: (
                          <>
                            Keep the header row exactly as it is in the template, and save the file
                            as CSV before uploading.
                          </>
                        ),
                      },
                    ]}
                  />

                  <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
                    {!importState.file ? (
                      <div
                        role="button"
                        tabIndex={0}
                        aria-label="Open CSV picker"
                        onClick={() =>
                          (
                            document.getElementById(
                              'subject-offerings-import-file',
                            ) as HTMLInputElement | null
                          )?.click()
                        }
                        onKeyDown={handleImportDropzoneKeyDown}
                        onDragOver={(event) => {
                          event.preventDefault()
                          setImportDragging(true)
                        }}
                        onDragLeave={() => setImportDragging(false)}
                        onDrop={(event) => {
                          event.preventDefault()
                          setImportDragging(false)
                          const dropped = event.dataTransfer.files?.[0] ?? null
                          selectImportFile(dropped)
                        }}
                        className={cn(
                          'rounded-xl border border-dashed px-6 py-14 text-center transition-colors',
                          importDragging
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
                              {getUniversitySetupImportHelperText('subject-offerings')}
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
                                {importState.file.name}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                Ready to analyze. You can replace the file before continuing.
                              </p>
                            </div>
                          </div>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-9 w-9"
                            aria-label="Remove file"
                            onClick={() => selectImportFile(null)}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      </div>
                    )}

                    <label htmlFor="subject-offerings-import-file" className="sr-only">
                      CSV File
                    </label>
                    <Input
                      id="subject-offerings-import-file"
                      type="file"
                      accept=".csv,text/csv"
                      className="hidden"
                      onChange={(event) => {
                        const file = event.target.files?.[0] ?? null
                        selectImportFile(file)
                      }}
                    />

                    {importState.error ? (
                      <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                        {importState.error}
                      </div>
                    ) : null}
                  </div>

                  <UniversitySetupTemplateDownloadCard
                    description="Download sample CSV with example subject offering rows."
                    onClick={downloadSubjectOfferingsTemplate}
                  />
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                <Button variant="outline" onClick={importGuard.requestClose}>
                  Cancel
                </Button>
                <Button
                  onClick={() => {
                    if (uploadStepHasReviewSession) {
                      setImportState((current) => ({ ...current, step: 'analyze', error: null }))
                      return
                    }
                    analyzeImportMutation.mutate()
                  }}
                  disabled={
                    uploadStepHasReviewSession
                      ? false
                      : importState.file == null || analyzeImportMutation.isPending
                  }
                >
                  {!uploadStepHasReviewSession && analyzeImportMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : null}
                  {uploadStepHasReviewSession ? 'Continue' : 'Analyze File'}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <div className="min-h-0 overflow-y-auto px-6 py-6">
                <div className="space-y-5">
                  {importNeedsStatusPanel ? (
                    <UniversitySetupImportStatusPanel
                      status={importSession?.status}
                      isLoading={importSessionQuery.isLoading}
                      isError={importSessionQuery.isError}
                      errorMessage={
                        importStatusErrorMessage ??
                        importSession?.lastErrorMessage ??
                        importSession?.globalErrors[0] ??
                        null
                      }
                    />
                  ) : null}
                  {!importNeedsStatusPanel ? (
                    <>
                      <div className="rounded-xl border border-border bg-muted/10 p-5">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="font-medium text-foreground">Validation summary</p>
                            <p className="text-sm text-muted-foreground">
                              Review detected rows, duplicates, warnings, and blocking issues before
                              you apply the import.
                            </p>
                          </div>
                        </div>
                        <div className="mt-5 grid gap-3 sm:grid-cols-4">
                          <div className="rounded-lg border border-border bg-background px-4 py-3">
                            <p className="text-xs font-semibold text-muted-foreground">
                              ROWS DETECTED
                            </p>
                            <p className="mt-1 text-lg font-semibold text-foreground">
                              {importSession?.rowsDetected ?? 0}
                            </p>
                          </div>
                          <div className="rounded-lg border border-border bg-background px-4 py-3">
                            <p className="text-xs font-semibold text-muted-foreground">
                              VALID ROWS
                            </p>
                            <p className="mt-1 text-lg font-semibold text-foreground">
                              {importSession?.validRows ?? 0}
                            </p>
                          </div>
                          <div className="rounded-lg border border-border bg-background px-4 py-3">
                            <p className="text-xs font-semibold text-muted-foreground">WARNINGS</p>
                            <p className="mt-1 text-lg font-semibold text-foreground">
                              {importSession?.warningCount ?? 0}
                            </p>
                          </div>
                          <div className="rounded-lg border border-border bg-background px-4 py-3">
                            <p className="text-xs font-semibold text-muted-foreground">ERRORS</p>
                            <p className="mt-1 text-lg font-semibold text-foreground">
                              {importSession?.errorCount ?? 0}
                            </p>
                          </div>
                        </div>
                      </div>

                      <UniversitySetupImportIssueSummary
                        rows={importIssueRows}
                        totalRows={importIssueSummaryQuery.data?.pagination.totalItems}
                      />

                      {importSession?.globalErrors.length ? (
                        <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
                          {importSession.globalErrors.map((message) => (
                            <p key={message}>{message}</p>
                          ))}
                          {!canLoadImportIssueRows ? (
                            <p className="mt-3">
                              Row preview is unavailable because the file failed before rows could
                              be staged. Fix the file and analyze again.
                            </p>
                          ) : null}
                        </div>
                      ) : null}

                      {importSession?.duplicateMatches.length ? (
                        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
                          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                            <div>
                              <p className="font-medium text-foreground">Duplicate handling</p>
                              <p className="text-sm text-muted-foreground">
                                Existing offerings matched by EDP code will follow one global
                                action.
                              </p>
                            </div>
                            <div className="w-full lg:w-72">
                              <SharedSelectField
                                id="offering-import-duplicate-mode"
                                label="Duplicate mode"
                                value={importState.duplicateMode}
                                onValueChange={(value) =>
                                  setImportState((current) => ({
                                    ...current,
                                    duplicateMode: value as ImportDuplicateMode,
                                  }))
                                }
                                options={[
                                  { value: 'replace', label: 'Replace existing' },
                                  { value: 'skip', label: 'Skip duplicates' },
                                ]}
                                placeholder="Select duplicate mode"
                              />
                            </div>
                          </div>
                          <div className="mt-4 rounded-lg border border-border bg-background px-4 py-3 text-sm text-muted-foreground">
                            <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
                              <p className="font-medium text-foreground">
                                {importSession.duplicateMatches.length} duplicate match
                                {importSession.duplicateMatches.length === 1 ? '' : 'es'} detected
                              </p>
                              {importSession.duplicateMatches.map((match) => (
                                <p key={`${match.rowNumber}-${match.edpCode}`}>
                                  Row {match.rowNumber}: {formatDisplayedEdpCode(match.edpCode)}{' '}
                                  matches existing offering {match.existingCourseCode} (
                                  {match.existingAcademicTermLabel}).
                                </p>
                              ))}
                            </div>
                          </div>
                        </div>
                      ) : null}

                      {importSession?.instructorConflicts?.length ? (
                        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
                          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                            <div>
                              <p className="font-medium text-foreground">Instructor ID conflicts</p>
                              <p className="text-sm text-muted-foreground">
                                These rows matched an existing instructor only after trimming
                                leading zeros from the School ID.
                              </p>
                            </div>
                            <div className="w-full lg:w-72">
                              <SharedSelectField
                                id="offering-import-instructor-conflict-mode"
                                label="Conflict mode"
                                value={importState.instructorConflictMode}
                                onValueChange={(value) =>
                                  setImportState((current) => ({
                                    ...current,
                                    instructorConflictMode: value as ImportInstructorConflictMode,
                                  }))
                                }
                                options={[
                                  { value: 'use_existing', label: 'Use existing instructor' },
                                  { value: 'skip_affected', label: 'Skip affected rows' },
                                ]}
                                placeholder="Select conflict mode"
                              />
                            </div>
                          </div>
                          <div className="mt-4 rounded-lg border border-border bg-background px-4 py-3 text-sm text-muted-foreground">
                            <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
                              <p className="font-medium text-foreground">
                                {importSession.instructorConflicts.length} instructor conflict
                                {importSession.instructorConflicts.length === 1 ? '' : 's'} detected
                              </p>
                              {(importSession.instructorConflicts ?? []).map((conflict) => (
                                <p key={`${conflict.rowNumber}-${conflict.facultySchoolId}`}>
                                  Row {conflict.rowNumber}: {conflict.facultySchoolId} only differs
                                  by leading zeros from existing School ID{' '}
                                  {conflict.existingSchoolId} for "{conflict.existingFullName}".
                                </p>
                              ))}
                            </div>
                          </div>
                        </div>
                      ) : null}

                      <div className="rounded-xl border border-border bg-card shadow-sm">
                        <div className="max-h-[38vh] overflow-auto">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Row</TableHead>
                                <TableHead>EDP Code</TableHead>
                                <TableHead>Course</TableHead>
                                <TableHead>Instructor</TableHead>
                                <TableHead>Academic Term</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead>Notes</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {importRowsQuery.isLoading ? (
                                <TableRow>
                                  <TableCell
                                    colSpan={7}
                                    className="p-6 text-center text-sm text-muted-foreground"
                                  >
                                    Loading review rows...
                                  </TableCell>
                                </TableRow>
                              ) : importRowsQuery.isError ? (
                                <TableRow>
                                  <TableCell
                                    colSpan={7}
                                    className="p-6 text-center text-sm text-destructive"
                                  >
                                    {resolveApiErrorMessage(
                                      importRowsQuery.error,
                                      'Unable to load import review rows.',
                                    )}
                                  </TableCell>
                                </TableRow>
                              ) : importRows.length === 0 ? (
                                <TableRow>
                                  <TableCell
                                    colSpan={7}
                                    className="p-6 text-center text-sm text-muted-foreground"
                                  >
                                    No rows match selected review filters.
                                  </TableCell>
                                </TableRow>
                              ) : (
                                importRows.map((row) => (
                                  <TableRow key={`${row.rowNumber}-${row.edpCode}`}>
                                    <TableCell>{row.rowNumber}</TableCell>
                                    <TableCell className="font-semibold text-foreground tabular-nums">
                                      {formatDisplayedEdpCode(row.edpCode)}
                                    </TableCell>
                                    <TableCell>
                                      <div>
                                        <p className="font-medium text-foreground">
                                          {row.courseCode ?? row.subjectCode}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                          {row.descriptiveTitle ?? 'No descriptive title'}
                                        </p>
                                      </div>
                                    </TableCell>
                                    <TableCell>
                                      {row.instructorName ?? row.facultySchoolId}
                                    </TableCell>
                                    <TableCell>
                                      {row.academicTermLabel ??
                                        `${row.academicYearLabel} · ${row.semester}`}
                                    </TableCell>
                                    <TableCell>
                                      <span
                                        className={cn(
                                          'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize',
                                          getUniversitySetupImportRowStatusClassName(row.status),
                                        )}
                                      >
                                        {row.status}
                                      </span>
                                    </TableCell>
                                    <TableCell className="text-sm text-muted-foreground">
                                      {formatUniversitySetupImportRowNotes(
                                        row.status,
                                        row.messages,
                                      )}
                                    </TableCell>
                                  </TableRow>
                                ))
                              )}
                            </TableBody>
                          </Table>
                        </div>
                        {shouldRenderTablePagination(
                          importRowsQuery.data?.pagination ?? {
                            page: importState.rowPage,
                            pageSize: importState.rowPageSize,
                            totalItems: 0,
                            totalPages: 1,
                          },
                        ) ? (
                          <div className="border-t border-border px-4 py-3">
                            <TablePagination
                              pagination={
                                importRowsQuery.data?.pagination ?? {
                                  page: importState.rowPage,
                                  pageSize: importState.rowPageSize,
                                  totalItems: 0,
                                  totalPages: 1,
                                }
                              }
                              onPageChange={(nextPage) =>
                                setImportState((current) => ({ ...current, rowPage: nextPage }))
                              }
                              onPageSizeChange={(nextPageSize) =>
                                setImportState((current) => ({
                                  ...current,
                                  rowPage: 1,
                                  rowPageSize: nextPageSize,
                                }))
                              }
                              pageSizeOptions={PAGE_SIZE_OPTIONS}
                              showFirstLastButtons={false}
                            />
                          </div>
                        ) : null}
                      </div>
                    </>
                  ) : null}
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    onClick={() => void importGuard.requestDiscardConfirmation()}
                    disabled={!importCanDiscard || discardImportMutation.isPending}
                  >
                    Discard Review
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() =>
                      setImportState((current) => ({
                        ...current,
                        step: 'select',
                      }))
                    }
                  >
                    <ChevronLeft className="mr-2 h-4 w-4" />
                    Back
                  </Button>
                </div>
                <Button
                  onClick={() => applyImportMutation.mutate()}
                  disabled={!importCanApply || applyImportMutation.isPending}
                >
                  {applyImportMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : null}
                  Import Rows
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
      {importGuard.dialog}

      <Dialog
        open={offeringModalOpen}
        onOpenChange={(next) => {
          if (!next) {
            setEditingOfferingId(null)
            setOfferingForm(emptyOfferingForm())
            setEdpCodeUnlocked(false)
            setUnlockEdpConfirmOpen(false)
            setShowValidation(false)
            setSubjectLookupSearch('')
            setFacultyLookupSearch('')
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
            {subjectLookupOptionsQuery.isError || facultyLookupOptionsQuery.isError ? (
              <p className="sm:col-span-2 text-sm text-destructive">
                {resolveApiErrorMessage(
                  subjectLookupOptionsQuery.error ?? facultyLookupOptionsQuery.error,
                  'Unable to load subject or instructor options.',
                )}
              </p>
            ) : null}
            <div className="space-y-1.5">
              <label htmlFor="edpCode" className="text-sm font-medium text-foreground">
                EDP Code
              </label>
              <Input
                id="edpCode"
                value={offeringForm.edpCode}
                onChange={(e) => setOfferingForm((prev) => ({ ...prev, edpCode: e.target.value }))}
                placeholder="e.g., 49626"
                disabled={
                  saveMutation.isPending || (offeringModalMode === 'edit' && !edpCodeUnlocked)
                }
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

            <div className="space-y-1.5">
              <label htmlFor="subjectId" className="text-sm font-medium text-foreground">
                Course Code
              </label>
              <LookupSelectField
                id="subjectId"
                value={offeringForm.subjectId}
                options={subjectOptions}
                selectedOption={selectedSubjectOption}
                placeholder="Select course code"
                searchPlaceholder="Search subjects"
                emptyMessage="No subjects found."
                disabled={saveMutation.isPending}
                loading={subjectLookupOptionsQuery.isLoading}
                onValueChange={(value) =>
                  setOfferingForm((prev) => ({ ...prev, subjectId: value }))
                }
                ariaInvalid={showValidation && !!requiredErrors.subjectId}
                searchValue={subjectLookupSearch}
                onSearchValueChange={setSubjectLookupSearch}
              />
              {showValidation && requiredErrors.subjectId ? (
                <p className="text-xs text-destructive">{requiredErrors.subjectId}</p>
              ) : null}
            </div>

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

            <div className="space-y-1.5">
              <label htmlFor="facultyId" className="text-sm font-medium text-foreground">
                Instructor
              </label>
              <LookupSelectField
                id="facultyId"
                value={offeringForm.facultyId}
                options={facultyOptions}
                selectedOption={selectedFacultyOption}
                placeholder="Select instructor"
                searchPlaceholder="Search instructors"
                emptyMessage="No instructors found."
                disabled={saveMutation.isPending}
                loading={facultyLookupOptionsQuery.isLoading}
                onValueChange={(value) =>
                  setOfferingForm((prev) => ({ ...prev, facultyId: value }))
                }
                ariaInvalid={showValidation && !!requiredErrors.facultyId}
                searchValue={facultyLookupSearch}
                onSearchValueChange={setFacultyLookupSearch}
              />
              {showValidation && requiredErrors.facultyId ? (
                <p className="text-xs text-destructive">{requiredErrors.facultyId}</p>
              ) : null}
            </div>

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
            <DialogTitle>Archive offering?</DialogTitle>
            <DialogDescription>
              This will archive the offering if it is not linked to enrollments or evaluation
              records.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-xl border border-border bg-muted/10 p-4 text-sm">
            <p className="font-medium text-foreground">
              {deleteTarget?.edpCode ? formatDisplayedEdpCode(deleteTarget.edpCode) : '—'}
            </p>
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
              Archive
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
