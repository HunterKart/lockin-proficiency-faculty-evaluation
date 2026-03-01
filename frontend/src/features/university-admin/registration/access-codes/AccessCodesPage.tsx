import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import axios from 'axios'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Info,
  Loader2,
  Minus,
  Plus,
  RefreshCcw,
  RotateCcw,
  Search,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

import {
  archiveAccessCode,
  confirmAccessCode,
  discardAccessCodePreview,
  getAccessCodeAuditLog,
  getAccessCodeDetail,
  listAccessCodes,
  previewAccessCode,
  reactivateAccessCode,
  restoreAccessCode,
  revokeAccessCode,
  type AccessCodeAuditLogEntry,
  type AccessCodeDetail,
  type AccessCodeListItem,
  type AccessCodeRole,
  type AccessCodeStatus,
  type AccessCodeTab,
  updateAccessCode,
} from '@/api/university-admin/access-codes'
import { getMyPreferences, updateMyPreferences, type UserPreferences } from '@/api/users'
import {
  KpiHiddenInlineNotice,
  KpiVisibilityToggleButton,
} from '@/components/common/KpiVisibilityControls'
import { StatusFilterDropdown } from '@/components/common/StatusFilterDropdown'
import { TablePagination } from '@/components/common/TablePagination'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Checkbox } from '@/components/ui/checkbox'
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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { useDelayedFlag } from '@/hooks/use-delayed-flag'
import { cn } from '@/lib/utils'

const LIST_QUERY_KEY = 'university-admin-access-codes'
const DETAIL_QUERY_KEY = 'university-admin-access-code-detail'
const AUDIT_QUERY_KEY = 'university-admin-access-code-audit'
const REVOKE_CONFIRMATION_PHRASE = 'Revoke Access Code'
const ARCHIVE_CONFIRMATION_PHRASE = 'Archive Access Code'
const GENERATE_WARNING_MEDIUM =
  'High usage limit. Consider switching to Unlimited if you expect many signups.'
const GENERATE_WARNING_HIGH =
  'Very high usage limit. Consider switching to Unlimited to avoid frequent edits later.'
const REGISTRATION_KPI_PREF_SECTION_KEY = 'registration_management'
const REGISTRATION_KPI_PREF_HIDDEN_KEY = 'kpis_hidden'

const ROLE_OPTIONS: { value: AccessCodeRole; label: string }[] = [
  { value: 'student', label: 'Student' },
  { value: 'faculty', label: 'Faculty' },
  { value: 'department_head', label: 'Department Head' },
]
const ROLE_FILTER_OPTIONS: Array<{ value: 'all' | AccessCodeRole; label: string }> = [
  { value: 'all', label: 'All Roles' },
  ...ROLE_OPTIONS,
]
type AccessCodeStatusFilter = 'all' | AccessCodeStatus | 'archived'

const STATUS_FILTER_OPTIONS: Array<{ value: AccessCodeStatusFilter; label: string }> = [
  { value: 'all', label: 'All statuses' },
  { value: 'active', label: 'Active' },
  { value: 'used', label: 'Used' },
  { value: 'expired', label: 'Expired' },
  { value: 'revoked', label: 'Revoked' },
  { value: 'archived', label: 'Archived' },
]
const PAGE_SIZE_OPTIONS = [5, 10, 25, 50, 100]
type AccessCodeDisplayStatus = AccessCodeStatus | 'archived'
export type AccessCodesPageMode = 'list' | 'generate'

type SelectedAccessCodeMeta = {
  version: number
  status: AccessCodeStatus
  archived: boolean
  code: string
}

type AccessCodesPageProps = {
  mode?: AccessCodesPageMode
  onModeChange?: (mode: AccessCodesPageMode) => void
  onGenerateInProgressChange?: (isInProgress: boolean) => void
}

function readRegistrationKpisHidden(preferences: UserPreferences | undefined): boolean {
  const adminGroupState = preferences?.admin_group_state
  if (!adminGroupState || typeof adminGroupState !== 'object') return false
  const section = adminGroupState[REGISTRATION_KPI_PREF_SECTION_KEY]
  if (!section || typeof section !== 'object') return false
  return (section as Record<string, unknown>)[REGISTRATION_KPI_PREF_HIDDEN_KEY] === true
}

function buildAdminGroupStateWithRegistrationKpiVisibility(
  adminGroupState: Record<string, unknown> | null | undefined,
  hidden: boolean,
): Record<string, unknown> {
  const nextState =
    adminGroupState && typeof adminGroupState === 'object' ? { ...adminGroupState } : {}
  const existingSection = nextState[REGISTRATION_KPI_PREF_SECTION_KEY]
  const nextSection =
    existingSection && typeof existingSection === 'object'
      ? { ...(existingSection as Record<string, unknown>) }
      : {}
  nextSection[REGISTRATION_KPI_PREF_HIDDEN_KEY] = hidden
  nextState[REGISTRATION_KPI_PREF_SECTION_KEY] = nextSection
  return nextState
}

function roleLabel(role: AccessCodeRole): string {
  return ROLE_OPTIONS.find((option) => option.value === role)?.label ?? role
}

function statusLabel(status: AccessCodeDisplayStatus): string {
  switch (status) {
    case 'active':
      return 'Active'
    case 'archived':
      return 'Archived'
    case 'used':
      return 'Used'
    case 'expired':
      return 'Expired'
    case 'revoked':
      return 'Revoked'
    default:
      return status
  }
}

function formatDateYmd(value: Date): string {
  const yyyy = String(value.getFullYear())
  const mm = String(value.getMonth() + 1).padStart(2, '0')
  const dd = String(value.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function parseDateYmd(value: string): Date | null {
  const trimmed = value.trim()
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const candidate = new Date(year, month - 1, day)
  if (
    candidate.getFullYear() !== year ||
    candidate.getMonth() !== month - 1 ||
    candidate.getDate() !== day
  ) {
    return null
  }
  return candidate
}

function addDays(value: Date, days: number): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate() + days)
}

function formatIsoForDisplay(value: string | null): string {
  if (!value) return 'No expiry'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return 'No expiry'
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function formatIsoDateTime(value: string | null): string {
  if (!value) return '—'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return '—'
  return parsed.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function toIsoFromYmd(value: string): string | null {
  const parsed = parseDateYmd(value)
  if (!parsed) return null
  return new Date(
    Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 0, 0, 0),
  ).toISOString()
}

function toYmdFromIso(value: string | null): string {
  if (!value) return ''
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return ''
  return formatDateYmd(parsed)
}

function isFutureDateYmd(value: string): boolean {
  const parsed = parseDateYmd(value)
  if (!parsed) return false
  const nowDate = new Date()
  const today = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate())
  return parsed > today
}

function minExpiryDateLocal(): Date {
  const current = new Date()
  return addDays(new Date(current.getFullYear(), current.getMonth(), current.getDate()), 1)
}

function formatYmdForDatePicker(value: string, emptyLabel: string): string {
  const parsed = parseDateYmd(value)
  if (!parsed) return emptyLabel
  return parsed.toLocaleDateString('en-US')
}

function buildAutoAccessCodePreview(role: AccessCodeRole): string {
  const roleToken = role === 'faculty' ? 'FAC' : role === 'department_head' ? 'DH' : 'STU'
  return `UCLM-${roleToken}-XXXXXXXX`
}

function maskAccessCode(value: string): string {
  if (value.length <= 4) return '••••'
  return `${value.slice(0, 2)}••••${value.slice(-2)}`
}

function maskSecureCodeDisplay(): string {
  return '•••• •••• ••••'
}

function maskPreviewCode(value: string): string {
  return value.replace(/[A-Z0-9]/g, '•')
}

function calculateUsagePercent(item: AccessCodeListItem | AccessCodeDetail): number {
  if (item.usesLimit == null) return 0
  return Math.min(100, (item.usesCurrent / Math.max(item.usesLimit, 1)) * 100)
}

function parseUsageLimitInput(value: string): number | null {
  if (value.trim().length === 0) return null
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || !Number.isFinite(parsed)) return null
  return parsed
}

function resolveApiErrorMessage(error: unknown, fallback: string): string {
  if (!axios.isAxiosError(error)) return fallback
  const payload = error.response?.data as { error?: { message?: string | null } | null } | undefined
  const message = payload?.error?.message
  if (typeof message === 'string' && message.trim().length > 0) return message.trim()
  return fallback
}

function resolveApiErrorCode(error: unknown): string | null {
  if (!axios.isAxiosError(error)) return null
  const payload = error.response?.data as { error?: { code?: string | null } | null } | undefined
  const code = payload?.error?.code
  if (typeof code !== 'string' || code.trim().length === 0) return null
  return code.trim()
}

async function copyToClipboard(value: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch {
    // Fallback path below.
  }

  try {
    if (typeof document === 'undefined') return false
    const textarea = document.createElement('textarea')
    textarea.value = value
    textarea.setAttribute('readonly', 'true')
    textarea.style.position = 'fixed'
    textarea.style.top = '-9999px'
    document.body.appendChild(textarea)
    textarea.select()
    const copied = document.execCommand('copy')
    document.body.removeChild(textarea)
    return copied
  } catch {
    return false
  }
}

function StatusPill({
  status,
  archived = false,
}: {
  status: AccessCodeStatus
  archived?: boolean
}): JSX.Element {
  const displayStatus: AccessCodeDisplayStatus = archived ? 'archived' : status
  const styles =
    displayStatus === 'active'
      ? 'bg-emerald-500/15 text-emerald-700'
      : displayStatus === 'used'
        ? 'bg-slate-500/15 text-slate-700'
        : displayStatus === 'expired'
          ? 'bg-red-500/15 text-red-700'
          : displayStatus === 'archived'
            ? 'bg-amber-500/15 text-amber-700'
            : 'bg-muted text-muted-foreground'

  const dot =
    displayStatus === 'active'
      ? 'bg-emerald-600'
      : displayStatus === 'used'
        ? 'bg-slate-600'
        : displayStatus === 'expired'
          ? 'bg-red-600'
          : displayStatus === 'archived'
            ? 'bg-amber-600'
            : 'bg-muted-foreground'

  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold',
        styles,
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', dot)} />
      {statusLabel(displayStatus)}
    </span>
  )
}

function RolePill({ role }: { role: AccessCodeRole }): JSX.Element {
  const styles =
    role === 'student'
      ? 'bg-indigo-500/15 text-indigo-700'
      : role === 'faculty'
        ? 'bg-violet-500/15 text-violet-700'
        : 'bg-amber-500/15 text-amber-700'
  return (
    <span className={cn('rounded-full px-3 py-1 text-xs font-semibold', styles)}>
      {roleLabel(role)}
    </span>
  )
}

function isAccessCodeDetail(
  item: AccessCodeListItem | AccessCodeDetail | null,
): item is AccessCodeDetail {
  return Boolean(item && 'createdBy' in item)
}

function SummaryCard({
  label,
  value,
  icon,
  accentClass,
  iconClass,
  onClick,
  ariaLabel,
}: {
  label: string
  value: string
  icon: JSX.Element
  accentClass: string
  iconClass: string
  onClick?: () => void
  ariaLabel?: string
}): JSX.Element {
  const cardContent = (
    <>
      <div className={cn('h-1 w-full', accentClass)} />
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {label}
          </p>
          <span
            className={cn('inline-flex h-8 w-8 items-center justify-center rounded-md', iconClass)}
          >
            {icon}
          </span>
        </div>
        <p className="mt-2 text-2xl font-semibold text-foreground">{value}</p>
      </div>
    </>
  )

  if (onClick == null) {
    return (
      <div className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
        {cardContent}
      </div>
    )
  }

  return (
    <button
      type="button"
      aria-label={ariaLabel ?? label}
      onClick={onClick}
      className="w-full cursor-pointer overflow-hidden rounded-xl border border-border bg-background text-left shadow-sm transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {cardContent}
    </button>
  )
}

function GenerateStepper({
  step,
  onStepChange,
  isStepEnabled,
}: {
  step: 1 | 2 | 3
  onStepChange: (step: 1 | 2 | 3) => void
  isStepEnabled: (step: 1 | 2 | 3) => boolean
}): JSX.Element {
  const steps: Array<{ value: 1 | 2 | 3; label: string }> = [
    { value: 1, label: 'Configure' },
    { value: 2, label: 'Review' },
    { value: 3, label: 'Generated' },
  ]

  return (
    <div className="flex items-start gap-3">
      {steps.map(({ value, label }) => (
        <div key={value} className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onStepChange(value)}
            disabled={!isStepEnabled(value)}
            className={cn(
              'group flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold transition-colors',
              step === value
                ? 'bg-primary text-primary-foreground'
                : step > value
                  ? 'bg-primary/15 text-primary'
                  : 'bg-muted text-muted-foreground',
              isStepEnabled(value)
                ? 'cursor-pointer hover:bg-primary/20'
                : 'cursor-not-allowed opacity-70',
            )}
            aria-label={`Go to ${label} step`}
          >
            {step > value ? <Check className="h-4 w-4" aria-hidden /> : value}
          </button>
          <div className="flex flex-col items-start gap-1">
            <span
              className={cn(
                'text-[11px] font-medium text-muted-foreground',
                step === value ? 'text-primary' : undefined,
              )}
            >
              {label}
            </span>
            {value < 3 ? <div className="h-px w-12 bg-border" aria-hidden /> : null}
          </div>
        </div>
      ))}
    </div>
  )
}

function AuditActorLabel(entry: AccessCodeAuditLogEntry): string {
  if (entry.actorType === 'system') return 'System'
  if (entry.actorUser?.fullName) return entry.actorUser.fullName
  return entry.actorType === 'admin' ? 'Admin' : 'User'
}

export default function AccessCodesPage({
  mode: controlledMode,
  onModeChange,
  onGenerateInProgressChange,
}: AccessCodesPageProps = {}): JSX.Element {
  const queryClient = useQueryClient()
  const [localMode, setLocalMode] = useState<AccessCodesPageMode>(controlledMode ?? 'list')
  const mode = controlledMode ?? localMode

  const [generateStep, setGenerateStep] = useState<1 | 2 | 3>(1)
  const [generatedDetail, setGeneratedDetail] = useState<AccessCodeDetail | null>(null)
  const [generateCodePreviewVisible, setGenerateCodePreviewVisible] = useState(false)
  const [generatePreviewReservationId, setGeneratePreviewReservationId] = useState<string | null>(
    null,
  )
  const [generatePreviewCodeValue, setGeneratePreviewCodeValue] = useState<string | null>(null)
  const [generateRole, setGenerateRole] = useState<AccessCodeRole>('student')
  const [generateUsesInput, setGenerateUsesInput] = useState('50')
  const [generateUnlimited, setGenerateUnlimited] = useState(false)
  const [generateExpiryEnabled, setGenerateExpiryEnabled] = useState(true)
  const [generateExpiryDate, setGenerateExpiryDate] = useState(
    formatDateYmd(addDays(new Date(), 30)),
  )
  const [generateExpiryPickerOpen, setGenerateExpiryPickerOpen] = useState(false)
  const generateExpiryRef = useRef<HTMLButtonElement | null>(null)

  const [roleFilter, setRoleFilter] = useState<'all' | AccessCodeRole>('all')
  const [statusFilter, setStatusFilter] = useState<AccessCodeStatusFilter>('all')
  const [listPage, setListPage] = useState(1)
  const [listPageSize, setListPageSize] = useState(5)
  const [searchInput, setSearchInput] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const debouncedSearchInput = useDebouncedValue(searchInput, 280)

  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [selectedAccessCodeIds, setSelectedAccessCodeIds] = useState<number[]>([])
  const [selectedAccessCodeMeta, setSelectedAccessCodeMeta] = useState<
    Record<number, SelectedAccessCodeMeta>
  >({})
  const [bulkArchiveOpen, setBulkArchiveOpen] = useState(false)
  const [bulkArchiveInput, setBulkArchiveInput] = useState('')
  const [bulkRevokeOpen, setBulkRevokeOpen] = useState(false)
  const [bulkRevokeInput, setBulkRevokeInput] = useState('')
  const [bulkActionInProgress, setBulkActionInProgress] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [auditOpen, setAuditOpen] = useState(false)
  const [revealedCodes, setRevealedCodes] = useState<Record<number, boolean>>({})

  const [editLimitsOpen, setEditLimitsOpen] = useState(false)
  const [editExpiryOpen, setEditExpiryOpen] = useState(false)
  const [editUsesInput, setEditUsesInput] = useState('1')
  const [editUnlimited, setEditUnlimited] = useState(false)
  const [editExpiryInput, setEditExpiryInput] = useState('')
  const [editNoExpiry, setEditNoExpiry] = useState(false)
  const editUsesRef = useRef<HTMLInputElement | null>(null)
  const editExpiryRef = useRef<HTMLButtonElement | null>(null)
  const [editExpiryPickerOpen, setEditExpiryPickerOpen] = useState(false)

  const [revokeOpen, setRevokeOpen] = useState(false)
  const [revokePhrase, setRevokePhrase] = useState('')
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [archivePhrase, setArchivePhrase] = useState('')
  const [reactivateOpen, setReactivateOpen] = useState(false)
  const generatePreviewReservationRef = useRef<string | null>(null)
  const previousModeRef = useRef<AccessCodesPageMode>(mode)
  const [optimisticKpisHidden, setOptimisticKpisHidden] = useState<boolean | null>(null)

  const { data: preferences } = useQuery<UserPreferences>({
    queryKey: ['users', 'preferences'],
    queryFn: getMyPreferences,
  })

  const saveKpiVisibilityPreference = useMutation({
    mutationFn: async (hidden: boolean) => {
      const latestPreferences =
        queryClient.getQueryData<UserPreferences>(['users', 'preferences']) ?? preferences
      const adminGroupState = buildAdminGroupStateWithRegistrationKpiVisibility(
        latestPreferences?.admin_group_state ?? null,
        hidden,
      )
      return updateMyPreferences({ admin_group_state: adminGroupState })
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['users', 'preferences'], updated)
      setOptimisticKpisHidden(null)
    },
    onError: () => {
      setOptimisticKpisHidden(null)
      toast.error('Unable to save KPI visibility preference. Please try again.')
    },
  })

  const registrationKpisHidden = useMemo(
    () => optimisticKpisHidden ?? readRegistrationKpisHidden(preferences),
    [optimisticKpisHidden, preferences],
  )

  const setMode = useCallback(
    (nextMode: AccessCodesPageMode) => {
      if (controlledMode != null) {
        onModeChange?.(nextMode)
        return
      }
      setLocalMode(nextMode)
    },
    [controlledMode, onModeChange],
  )

  useEffect(() => {
    if (controlledMode == null) return
    setLocalMode(controlledMode)
  }, [controlledMode])

  useEffect(() => {
    setSearchQuery(debouncedSearchInput.trim())
  }, [debouncedSearchInput])

  useEffect(() => {
    setListPage(1)
  }, [roleFilter, statusFilter, searchQuery, listPageSize])

  useEffect(() => {
    if (!editLimitsOpen) return
    editUsesRef.current?.focus()
  }, [editLimitsOpen])

  useEffect(() => {
    if (!editExpiryOpen) return
    editExpiryRef.current?.focus()
  }, [editExpiryOpen])

  useEffect(() => {
    if (generateExpiryEnabled) return
    setGenerateExpiryPickerOpen(false)
  }, [generateExpiryEnabled])

  useEffect(() => {
    generatePreviewReservationRef.current = generatePreviewReservationId
  }, [generatePreviewReservationId])

  useEffect(() => {
    return () => {
      const reservationId = generatePreviewReservationRef.current
      if (!reservationId) return
      void discardAccessCodePreview(reservationId).catch(() => undefined)
    }
  }, [])

  const listFilterParams = useMemo<{
    tab: AccessCodeTab
    status: 'all' | AccessCodeStatus
    includeArchived: boolean
  }>(() => {
    if (statusFilter === 'all') {
      return {
        tab: 'operational',
        status: 'all',
        includeArchived: true,
      }
    }
    if (statusFilter === 'archived') {
      return {
        tab: 'archived',
        status: 'all',
        includeArchived: false,
      }
    }
    return {
      tab: 'operational',
      status: statusFilter,
      includeArchived: false,
    }
  }, [statusFilter])

  const listQuery = useQuery({
    queryKey: [
      LIST_QUERY_KEY,
      listFilterParams.tab,
      listFilterParams.status,
      listFilterParams.includeArchived,
      roleFilter,
      searchQuery,
      listPage,
      listPageSize,
    ],
    queryFn: () =>
      listAccessCodes({
        tab: listFilterParams.tab,
        role: roleFilter,
        status: listFilterParams.status,
        includeArchived: listFilterParams.includeArchived,
        q: searchQuery || undefined,
        page: listPage,
        pageSize: listPageSize,
      }),
    placeholderData: keepPreviousData,
  })
  const showInitialListLoading = listQuery.isLoading && !listQuery.data
  const showListUpdating = useDelayedFlag(listQuery.isFetching && Boolean(listQuery.data), 250)
  const showListError = listQuery.isError && !listQuery.data

  const selectedListItem = useMemo(() => {
    if (selectedId == null) return null
    return listQuery.data?.data.find((item) => item.id === selectedId) ?? null
  }, [listQuery.data?.data, selectedId])

  useEffect(() => {
    setSelectedAccessCodeIds([])
    setSelectedAccessCodeMeta({})
  }, [roleFilter, statusFilter, searchQuery, listPageSize])

  const visibleAccessCodes = useMemo(() => listQuery.data?.data ?? [], [listQuery.data?.data])
  const visibleAccessCodeIds = useMemo(
    () => visibleAccessCodes.map((record) => record.id),
    [visibleAccessCodes],
  )
  const allVisibleSelected =
    visibleAccessCodeIds.length > 0 &&
    visibleAccessCodeIds.every((id) => selectedAccessCodeIds.includes(id))
  const someVisibleSelected =
    visibleAccessCodeIds.some((id) => selectedAccessCodeIds.includes(id)) && !allVisibleSelected

  useEffect(() => {
    if (visibleAccessCodes.length === 0 || selectedAccessCodeIds.length === 0) {
      return
    }
    setSelectedAccessCodeMeta((prev) => {
      const next = { ...prev }
      for (const record of visibleAccessCodes) {
        if (selectedAccessCodeIds.includes(record.id)) {
          next[record.id] = {
            version: record.version,
            status: record.status,
            archived: record.archivedAt != null,
            code: record.code,
          }
        }
      }
      return next
    })
  }, [selectedAccessCodeIds, visibleAccessCodes])

  useEffect(() => {
    const pagination = listQuery.data?.pagination
    if (!pagination) return
    if (pagination.totalPages <= 0 && listPage !== 1) {
      setListPage(1)
      return
    }
    if (pagination.totalPages > 0 && listPage > pagination.totalPages) {
      setListPage(pagination.totalPages)
    }
  }, [listPage, listQuery.data?.pagination])

  const detailQuery = useQuery({
    queryKey: [DETAIL_QUERY_KEY, selectedId],
    queryFn: () => getAccessCodeDetail(selectedId as number),
    enabled: selectedId != null && detailsOpen,
  })

  const auditQuery = useQuery({
    queryKey: [AUDIT_QUERY_KEY, selectedId],
    queryFn: () => getAccessCodeAuditLog(selectedId as number, { page: 1, pageSize: 50 }),
    enabled: selectedId != null && detailsOpen && auditOpen,
  })

  const selectedDetail = detailQuery.data ?? selectedListItem
  const selectedIsTerminal = selectedDetail ? selectedDetail.status !== 'active' : false
  const selectedIsArchived = selectedDetail ? selectedDetail.archivedAt != null : false
  const selectedCanReactivate = selectedDetail
    ? selectedDetail.status === 'revoked' || selectedDetail.archivedAt != null
    : false
  const selectedCreatedByLabel = isAccessCodeDetail(selectedDetail)
    ? (selectedDetail.createdBy?.fullName ?? 'System (Legacy)')
    : 'System (Legacy)'

  const selectedAccessCodes = useMemo(
    () =>
      selectedAccessCodeIds
        .map((id) => {
          const meta = selectedAccessCodeMeta[id]
          if (!meta) return null
          return { id, ...meta }
        })
        .filter((record): record is { id: number } & SelectedAccessCodeMeta => record != null),
    [selectedAccessCodeIds, selectedAccessCodeMeta],
  )
  const selectedActiveAccessCodes = useMemo(
    () => selectedAccessCodes.filter((record) => !record.archived && record.status === 'active'),
    [selectedAccessCodes],
  )
  const selectedArchivableAccessCodes = useMemo(
    () =>
      selectedAccessCodes.filter(
        (record) =>
          !record.archived &&
          (record.status === 'revoked' || record.status === 'used' || record.status === 'expired'),
      ),
    [selectedAccessCodes],
  )
  const selectedArchivedAccessCodes = useMemo(
    () => selectedAccessCodes.filter((record) => record.archived),
    [selectedAccessCodes],
  )
  const selectedRevokeSkippedCount = selectedAccessCodes.length - selectedActiveAccessCodes.length
  const selectedArchiveSkippedCount =
    selectedAccessCodes.length - selectedArchivableAccessCodes.length
  const hasSelection = selectedAccessCodeIds.length > 0
  const canBulkRevoke = selectedActiveAccessCodes.length > 0
  const canBulkArchive = selectedArchivableAccessCodes.length > 0
  const canBulkRestore = selectedArchivedAccessCodes.length > 0

  useEffect(() => {
    if (hasSelection) return
    setBulkArchiveOpen(false)
    setBulkArchiveInput('')
    setBulkRevokeOpen(false)
    setBulkRevokeInput('')
  }, [hasSelection])

  const generateUsesLimit = useMemo(() => {
    const parsed = parseUsageLimitInput(generateUsesInput)
    if (parsed == null) return null
    return parsed
  }, [generateUsesInput])

  const generateUsageError = useMemo(() => {
    if (generateUnlimited) return null
    if (generateUsesInput.trim().length === 0) {
      return 'Usage limit is required unless Unlimited uses is enabled.'
    }
    if (generateUsesLimit == null || generateUsesLimit < 1) {
      return 'Usage limit must be at least 1. To make a code unusable, revoke it after creation.'
    }
    if (generateUsesLimit > 9999) {
      return 'Usage limit must be 9,999 or lower.'
    }
    return null
  }, [generateUnlimited, generateUsesInput, generateUsesLimit])

  const generateExpiryError = useMemo(() => {
    if (!generateExpiryEnabled) return null
    if (generateExpiryDate.trim().length === 0)
      return 'Expiry date is required when expiry is enabled.'
    if (!isFutureDateYmd(generateExpiryDate)) return 'Expiry date must be in the future.'
    return null
  }, [generateExpiryDate, generateExpiryEnabled])

  const generateWarning = useMemo(() => {
    if (generateUnlimited) return null
    if (generateUsageError) return null
    if (generateUsesLimit == null) return null
    if (generateUsesLimit > 500) return GENERATE_WARNING_HIGH
    if (generateUsesLimit > 100) return GENERATE_WARNING_MEDIUM
    return null
  }, [generateUnlimited, generateUsageError, generateUsesLimit])

  const canProceedGenerateStep1 = generateUsageError == null && generateExpiryError == null

  const editUsesLimit = useMemo(() => {
    const parsed = parseUsageLimitInput(editUsesInput)
    if (parsed == null) return null
    return parsed
  }, [editUsesInput])

  const editUsageError = useMemo(() => {
    if (editUnlimited) return null
    if (editUsesInput.trim().length === 0) {
      return 'Usage limit is required unless Unlimited uses is enabled.'
    }
    if (editUsesLimit == null || editUsesLimit < 1) {
      return 'Usage limit must be at least 1. To make a code unusable, revoke it after creation.'
    }
    if (editUsesLimit > 9999) {
      return 'Usage limit must be 9,999 or lower.'
    }
    if (selectedDetail && editUsesLimit < selectedDetail.usesCurrent) {
      return 'Usage limit cannot be lower than current usage.'
    }
    return null
  }, [editUnlimited, editUsesInput, editUsesLimit, selectedDetail])

  const editExpiryError = useMemo(() => {
    if (editNoExpiry) return null
    if (editExpiryInput.trim().length === 0)
      return 'Expiry date is required unless No expiry is enabled.'
    if (!isFutureDateYmd(editExpiryInput)) return 'Expiry date must be in the future.'
    return null
  }, [editExpiryInput, editNoExpiry])

  const invalidateAccessCodes = () =>
    queryClient.invalidateQueries({ queryKey: [LIST_QUERY_KEY], exact: false })

  const invalidateSelected = async (accessCodeId: number) => {
    await queryClient.invalidateQueries({ queryKey: [DETAIL_QUERY_KEY, accessCodeId] })
    await queryClient.invalidateQueries({ queryKey: [AUDIT_QUERY_KEY, accessCodeId] })
  }

  const handleMutationError = (error: unknown, fallback: string) => {
    if (
      axios.isAxiosError(error) &&
      error.response?.status === 409 &&
      resolveApiErrorCode(error) === 'ACCESS_CODE_VERSION_CONFLICT'
    ) {
      toast.error('This access code changed in another session. Refreshing data now.')
      void invalidateAccessCodes()
      if (selectedId != null) {
        void invalidateSelected(selectedId)
      }
      return
    }
    toast.error(resolveApiErrorMessage(error, fallback))
  }

  const clearGeneratePreviewState = useCallback(() => {
    setGeneratePreviewReservationId(null)
    setGeneratePreviewCodeValue(null)
    setGenerateCodePreviewVisible(false)
  }, [])

  const discardGeneratePreview = useCallback(async () => {
    const reservationId = generatePreviewReservationRef.current
    clearGeneratePreviewState()
    if (!reservationId) return
    try {
      await discardAccessCodePreview(reservationId)
    } catch (error) {
      void error
    }
  }, [clearGeneratePreviewState])

  useEffect(() => {
    const previousMode = previousModeRef.current
    if (previousMode === 'generate' && mode === 'list') {
      void discardGeneratePreview()
      setGeneratedDetail(null)
      setGenerateStep(1)
      setGenerateExpiryPickerOpen(false)
    }
    previousModeRef.current = mode
  }, [discardGeneratePreview, mode])

  useEffect(() => {
    onGenerateInProgressChange?.(mode === 'generate' && generateStep !== 3)
  }, [generateStep, mode, onGenerateInProgressChange])

  const previewMutation = useMutation({
    mutationFn: previewAccessCode,
    onSuccess: (preview) => {
      setGeneratePreviewReservationId(preview.reservationId)
      setGeneratePreviewCodeValue(preview.code)
      setGenerateCodePreviewVisible(false)
      setGenerateStep(2)
    },
    onError: (error) => {
      toast.error(resolveApiErrorMessage(error, 'Unable to prepare access-code preview.'))
    },
  })

  const confirmMutation = useMutation({
    mutationFn: confirmAccessCode,
    onSuccess: (created) => {
      setGeneratedDetail(created)
      clearGeneratePreviewState()
      setGenerateCodePreviewVisible(false)
      setGenerateStep(3)
      void invalidateAccessCodes()
      toast.success('Access code generated.')
    },
    onError: (error) => {
      const code = resolveApiErrorCode(error)
      if (code === 'ACCESS_CODE_PREVIEW_EXPIRED') {
        clearGeneratePreviewState()
        setGenerateStep(1)
        toast.error('Preview expired. Generate a fresh access code preview.')
        return
      }
      toast.error(resolveApiErrorMessage(error, 'Unable to generate access code.'))
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number
      payload: Parameters<typeof updateAccessCode>[1]
    }) => updateAccessCode(id, payload),
    onSuccess: async (updated) => {
      setEditLimitsOpen(false)
      setEditExpiryOpen(false)
      setEditExpiryPickerOpen(false)
      await invalidateAccessCodes()
      await invalidateSelected(updated.id)
      toast.success('Access code updated.')
    },
    onError: (error) => handleMutationError(error, 'Unable to update access code.'),
  })

  const revokeMutation = useMutation({
    mutationFn: ({ id, version }: { id: number; version: number }) =>
      revokeAccessCode(id, {
        version,
        confirmationPhrase: REVOKE_CONFIRMATION_PHRASE,
      }),
    onSuccess: async (updated) => {
      setRevokeOpen(false)
      setRevokePhrase('')
      await invalidateAccessCodes()
      await invalidateSelected(updated.id)
      toast.success('Access code revoked.')
    },
    onError: (error) => handleMutationError(error, 'Unable to revoke access code.'),
  })

  const archiveMutation = useMutation({
    mutationFn: ({
      id,
      version,
      confirmationPhrase,
    }: {
      id: number
      version: number
      confirmationPhrase: string
    }) => archiveAccessCode(id, { version, confirmationPhrase }),
    onSuccess: async () => {
      setArchiveOpen(false)
      setArchivePhrase('')
      await invalidateAccessCodes()
      if (selectedId != null) {
        await invalidateSelected(selectedId)
      }
      toast.success('Access code archived.')
    },
    onError: (error) => handleMutationError(error, 'Unable to archive access code.'),
  })

  const restoreMutation = useMutation({
    mutationFn: ({ id, version }: { id: number; version: number }) =>
      restoreAccessCode(id, { version }),
    onSuccess: async (updated) => {
      await invalidateAccessCodes()
      await invalidateSelected(updated.id)
      toast.success('Access code restored.')
    },
    onError: (error) => handleMutationError(error, 'Unable to restore access code.'),
  })

  const reactivateMutation = useMutation({
    mutationFn: ({ id, version }: { id: number; version: number }) =>
      reactivateAccessCode(id, { version }),
    onSuccess: async (updated) => {
      setReactivateOpen(false)
      await invalidateAccessCodes()
      await invalidateSelected(updated.id)
      toast.success('Access code reactivated.')
    },
    onError: (error) => handleMutationError(error, 'Unable to reactivate access code.'),
  })

  const openDetails = (id: number) => {
    setSelectedId(id)
    setAuditOpen(false)
    setDetailsOpen(true)
  }

  const closeDetails = () => {
    setDetailsOpen(false)
    setSelectedId(null)
    setAuditOpen(false)
    setEditLimitsOpen(false)
    setEditExpiryOpen(false)
    setEditExpiryPickerOpen(false)
    setRevokeOpen(false)
    setRevokePhrase('')
    setArchiveOpen(false)
    setArchivePhrase('')
    setReactivateOpen(false)
  }

  const openGenerate = () => {
    setGeneratedDetail(null)
    clearGeneratePreviewState()
    setGenerateStep(1)
    setGenerateExpiryPickerOpen(false)
    setMode('generate')
  }

  const returnToBaseList = () => {
    setMode('list')
  }

  const resetFilters = () => {
    setRoleFilter('all')
    setStatusFilter('all')
    setListPage(1)
    setListPageSize(5)
    setSearchInput('')
    setSearchQuery('')
  }

  const handleKpiVisibilityChange = useCallback(
    (hidden: boolean) => {
      setOptimisticKpisHidden(hidden)
      saveKpiVisibilityPreference.mutate(hidden)
    },
    [saveKpiVisibilityPreference],
  )

  const applySummaryStatusFilter = useCallback((nextStatus: 'all' | AccessCodeStatus) => {
    setStatusFilter(nextStatus)
  }, [])

  const openEditLimits = () => {
    if (!selectedDetail) return
    setEditUnlimited(selectedDetail.usesLimit == null)
    setEditUsesInput(String(selectedDetail.usesLimit ?? 100))
    setEditLimitsOpen(true)
  }

  const openEditExpiry = () => {
    if (!selectedDetail) return
    setEditNoExpiry(selectedDetail.expiresAt == null)
    setEditExpiryInput(toYmdFromIso(selectedDetail.expiresAt))
    setEditExpiryPickerOpen(false)
    setEditExpiryOpen(true)
  }

  const buildGeneratePayload = () => {
    if (!canProceedGenerateStep1) return null
    const usesLimit = generateUnlimited ? null : generateUsesLimit
    if (!generateUnlimited && usesLimit == null) {
      return null
    }
    const expiresAt = generateExpiryEnabled ? toIsoFromYmd(generateExpiryDate) : null
    if (generateExpiryEnabled && !expiresAt) {
      return null
    }
    return {
      role: generateRole,
      usesLimit,
      expiresAt,
    }
  }

  const proceedToGenerateReview = async () => {
    if (previewMutation.isPending) return
    const payload = buildGeneratePayload()
    if (!payload) return
    await discardGeneratePreview()
    try {
      await previewMutation.mutateAsync(payload)
    } catch (error) {
      void error
    }
  }

  const changeGenerateStep = (nextStep: 1 | 2 | 3) => {
    if (nextStep === 1) {
      setGenerateCodePreviewVisible(false)
      setGenerateStep(1)
      return
    }
    if (nextStep === 2) {
      if (generatePreviewReservationId != null && generateStep > 1) {
        setGenerateStep(2)
        return
      }
      if (canProceedGenerateStep1) {
        void proceedToGenerateReview()
      }
      return
    }
    if (generatedDetail != null) {
      setGenerateStep(3)
    }
  }

  const isGenerateStepEnabled = (candidateStep: 1 | 2 | 3) => {
    if (candidateStep === 1) return true
    if (candidateStep === 2)
      return generateStep > 1 || (canProceedGenerateStep1 && !previewMutation.isPending)
    return generatedDetail != null
  }

  const submitGenerate = async () => {
    if (confirmMutation.isPending) return
    if (!generatePreviewReservationId) {
      toast.error('Preview expired. Generate a fresh access-code preview.')
      setGenerateStep(1)
      return
    }

    try {
      await confirmMutation.mutateAsync({
        reservationId: generatePreviewReservationId,
      })
    } catch (error) {
      void error
    }
  }

  const submitEditLimits = async () => {
    if (!selectedDetail || updateMutation.isPending || editUsageError) return
    const usesLimit = editUnlimited ? null : editUsesLimit
    if (!editUnlimited && usesLimit == null) {
      return
    }
    try {
      await updateMutation.mutateAsync({
        id: selectedDetail.id,
        payload: {
          version: selectedDetail.version,
          usesLimit,
        },
      })
    } catch (error) {
      void error
    }
  }

  const submitEditExpiry = async () => {
    if (!selectedDetail || updateMutation.isPending || editExpiryError) return
    const expiresAt = editNoExpiry ? null : toIsoFromYmd(editExpiryInput)
    if (!editNoExpiry && !expiresAt) return
    try {
      await updateMutation.mutateAsync({
        id: selectedDetail.id,
        payload: {
          version: selectedDetail.version,
          expiresAt,
        },
      })
    } catch (error) {
      void error
    }
  }

  const submitRevoke = async () => {
    if (!selectedDetail || revokeMutation.isPending) return
    if (revokePhrase.trim() !== REVOKE_CONFIRMATION_PHRASE) {
      toast.error('Confirmation phrase is invalid.')
      return
    }
    try {
      await revokeMutation.mutateAsync({
        id: selectedDetail.id,
        version: selectedDetail.version,
      })
    } catch (error) {
      void error
    }
  }

  const submitArchive = async () => {
    if (!selectedDetail || archiveMutation.isPending) return
    if (archivePhrase.trim() !== ARCHIVE_CONFIRMATION_PHRASE) {
      toast.error('Confirmation phrase is invalid.')
      return
    }
    try {
      await archiveMutation.mutateAsync({
        id: selectedDetail.id,
        version: selectedDetail.version,
        confirmationPhrase: ARCHIVE_CONFIRMATION_PHRASE,
      })
    } catch (error) {
      void error
    }
  }

  const handleRestore = async () => {
    if (!selectedDetail || restoreMutation.isPending) return
    try {
      await restoreMutation.mutateAsync({
        id: selectedDetail.id,
        version: selectedDetail.version,
      })
    } catch (error) {
      void error
    }
  }

  const submitReactivate = async () => {
    if (!selectedDetail || reactivateMutation.isPending) return
    try {
      await reactivateMutation.mutateAsync({
        id: selectedDetail.id,
        version: selectedDetail.version,
      })
    } catch (error) {
      void error
    }
  }

  const continueWithNewCodeGeneration = () => {
    setReactivateOpen(false)
    closeDetails()
    openGenerate()
  }

  const clearBulkSelection = useCallback(() => {
    setSelectedAccessCodeIds([])
    setSelectedAccessCodeMeta({})
  }, [])

  const toggleSelectAccessCode = (record: AccessCodeListItem, checked: boolean) => {
    if (checked) {
      setSelectedAccessCodeIds((prev) => (prev.includes(record.id) ? prev : [...prev, record.id]))
      setSelectedAccessCodeMeta((prev) => ({
        ...prev,
        [record.id]: {
          version: record.version,
          status: record.status,
          archived: record.archivedAt != null,
          code: record.code,
        },
      }))
      return
    }
    setSelectedAccessCodeIds((prev) => prev.filter((id) => id !== record.id))
    setSelectedAccessCodeMeta((prev) => {
      const next = { ...prev }
      delete next[record.id]
      return next
    })
  }

  const toggleSelectAllVisible = (checked: boolean) => {
    if (checked) {
      setSelectedAccessCodeIds((prev) => Array.from(new Set([...prev, ...visibleAccessCodeIds])))
      setSelectedAccessCodeMeta((prev) => {
        const next = { ...prev }
        for (const record of visibleAccessCodes) {
          next[record.id] = {
            version: record.version,
            status: record.status,
            archived: record.archivedAt != null,
            code: record.code,
          }
        }
        return next
      })
      return
    }
    setSelectedAccessCodeIds((prev) => prev.filter((id) => !visibleAccessCodeIds.includes(id)))
    setSelectedAccessCodeMeta((prev) => {
      const next = { ...prev }
      for (const id of visibleAccessCodeIds) {
        delete next[id]
      }
      return next
    })
  }

  const handleBulkRevoke = async () => {
    if (!canBulkRevoke || bulkActionInProgress) return
    if (bulkRevokeInput.trim() !== REVOKE_CONFIRMATION_PHRASE) {
      toast.error('Confirmation phrase is invalid.')
      return
    }

    const targets = selectedActiveAccessCodes
    const skipped = selectedAccessCodes.length - targets.length
    if (targets.length === 0) {
      toast.error('No eligible access codes selected for revoke.')
      return
    }

    setBulkActionInProgress(true)
    try {
      const results = await Promise.allSettled(
        targets.map((record) =>
          revokeAccessCode(record.id, {
            version: record.version,
            confirmationPhrase: REVOKE_CONFIRMATION_PHRASE,
          }),
        ),
      )
      const succeeded = results.filter((result) => result.status === 'fulfilled').length
      const failed = results.length - succeeded
      const details: string[] = []
      if (failed > 0) details.push(`${failed} failed`)
      if (skipped > 0) details.push(`${skipped} skipped: not eligible`)

      await invalidateAccessCodes()
      if (selectedId != null) {
        await invalidateSelected(selectedId)
      }
      clearBulkSelection()
      setBulkRevokeOpen(false)
      setBulkRevokeInput('')

      if (succeeded > 0) {
        toast.success(
          `Revoked ${succeeded} access code${succeeded === 1 ? '' : 's'}${
            details.length > 0 ? ` (${details.join(', ')}).` : '.'
          }`,
        )
      }
      if (failed > 0 && succeeded === 0) {
        toast.error('Unable to revoke selected access codes.')
      }
    } catch (error) {
      void error
      toast.error('Unable to revoke selected access codes.')
    } finally {
      setBulkActionInProgress(false)
    }
  }

  const handleBulkArchive = async () => {
    if (!canBulkArchive || bulkActionInProgress) return
    if (bulkArchiveInput.trim() !== ARCHIVE_CONFIRMATION_PHRASE) {
      toast.error('Confirmation phrase is invalid.')
      return
    }

    const targets = selectedArchivableAccessCodes
    const skipped = selectedAccessCodes.length - targets.length
    if (targets.length === 0) {
      toast.error('No eligible access codes selected for archiving.')
      return
    }

    setBulkActionInProgress(true)
    try {
      const results = await Promise.allSettled(
        targets.map((record) =>
          archiveAccessCode(record.id, {
            version: record.version,
            confirmationPhrase: ARCHIVE_CONFIRMATION_PHRASE,
          }),
        ),
      )
      const succeeded = results.filter((result) => result.status === 'fulfilled').length
      const failed = results.length - succeeded
      const details: string[] = []
      if (failed > 0) details.push(`${failed} failed`)
      if (skipped > 0) details.push(`${skipped} skipped: not eligible`)

      await invalidateAccessCodes()
      if (selectedId != null) {
        await invalidateSelected(selectedId)
      }
      clearBulkSelection()
      setBulkArchiveOpen(false)
      setBulkArchiveInput('')

      if (succeeded > 0) {
        toast.success(
          `Archived ${succeeded} access code${succeeded === 1 ? '' : 's'}${
            details.length > 0 ? ` (${details.join(', ')}).` : '.'
          }`,
        )
      }
      if (failed > 0 && succeeded === 0) {
        toast.error('Unable to archive selected access codes.')
      }
    } catch (error) {
      void error
      toast.error('Unable to archive selected access codes.')
    } finally {
      setBulkActionInProgress(false)
    }
  }

  const handleBulkRestore = async () => {
    if (!canBulkRestore || bulkActionInProgress) return
    const targets = selectedArchivedAccessCodes
    if (targets.length === 0) {
      toast.error('No eligible access codes selected for restore.')
      return
    }

    setBulkActionInProgress(true)
    try {
      const results = await Promise.allSettled(
        targets.map((record) =>
          restoreAccessCode(record.id, {
            version: record.version,
          }),
        ),
      )
      const succeeded = results.filter((result) => result.status === 'fulfilled').length
      const failed = results.length - succeeded

      await invalidateAccessCodes()
      if (selectedId != null) {
        await invalidateSelected(selectedId)
      }
      clearBulkSelection()

      if (succeeded > 0) {
        toast.success(
          `Restored ${succeeded} access code${succeeded === 1 ? '' : 's'}${
            failed > 0 ? ` (${failed} failed).` : '.'
          }`,
        )
      }
      if (failed > 0 && succeeded === 0) {
        toast.error('Unable to restore selected access codes.')
      }
    } catch (error) {
      void error
      toast.error('Unable to restore selected access codes.')
    } finally {
      setBulkActionInProgress(false)
    }
  }

  const handleCopy = async (value: string) => {
    const copied = await copyToClipboard(value)
    if (copied) {
      toast.success('Code copied to clipboard.')
      return
    }
    toast.error('Unable to copy code. Please copy manually.')
  }

  const editExpirySelectedDate = parseDateYmd(editExpiryInput) ?? undefined
  const generateExpirySelectedDate = parseDateYmd(generateExpiryDate) ?? undefined
  const minSelectableExpiryDate = minExpiryDateLocal()
  const currentYear = new Date().getFullYear()
  const expiryPickerStartMonth = new Date(currentYear - 1, 0, 1)
  const expiryPickerEndMonth = new Date(currentYear + 15, 11, 1)

  if (mode === 'generate') {
    if (generateStep === 3 && generatedDetail) {
      return (
        <section aria-label="Code successfully generated" className="py-12">
          <div className="mx-auto w-full max-w-3xl rounded-2xl border border-border bg-background px-6 py-10 shadow-sm">
            <div className="mx-auto flex max-w-md flex-col items-center text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground">
                <Check className="h-6 w-6" aria-hidden />
              </div>
              <h2 className="mt-4 text-2xl font-semibold text-foreground">
                Code Successfully Generated
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                The access code for {roleLabel(generatedDetail.role)} is ready to distribute.
              </p>

              <div className="mt-7 w-full overflow-hidden rounded-xl border border-border bg-background">
                <div className="flex items-center justify-between border-b border-border bg-muted/20 px-4 py-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Secure Code
                  </p>
                  <StatusPill status={generatedDetail.status} />
                </div>
                <div className="flex items-center justify-between gap-4 px-5 py-5">
                  <p className="font-mono text-3xl font-semibold tracking-widest text-foreground">
                    {generatedDetail.code}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-10 w-10"
                    aria-label="Copy secure code"
                    onClick={() => void handleCopy(generatedDetail.code)}
                  >
                    <Copy className="h-5 w-5" aria-hidden />
                  </Button>
                </div>
              </div>

              <div className="mt-8 w-full space-y-3">
                <Button
                  type="button"
                  className="w-full justify-center gap-2"
                  onClick={() => void handleCopy(generatedDetail.code)}
                >
                  <Copy className="h-4 w-4" aria-hidden />
                  Copy Code
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={() => {
                    setGeneratedDetail(null)
                    clearGeneratePreviewState()
                    setGenerateStep(1)
                  }}
                >
                  Generate Another
                </Button>
                <button
                  type="button"
                  className="mx-auto inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"
                  onClick={returnToBaseList}
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden />
                  Back to Registration Management
                </button>
              </div>
            </div>
          </div>
        </section>
      )
    }

    const generatePatternCode = buildAutoAccessCodePreview(generateRole)
    const reviewCodeValue = generatePreviewCodeValue ?? generatePatternCode

    return (
      <section aria-label="Generate access code" className="space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
              Generate Access Code
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Create secure entry credentials for students, faculty, and department heads.
            </p>
            <div className="mt-4">
              <GenerateStepper
                step={generateStep}
                onStepChange={changeGenerateStep}
                isStepEnabled={isGenerateStepEnabled}
              />
            </div>
          </div>
        </header>

        {generateStep === 1 ? (
          <div className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
            <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
              <div>
                <p className="text-sm font-semibold text-foreground">Configuration Details</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Configure usage limits, expiry, and smart guidance options.
                </p>
              </div>
              <span className="shrink-0 rounded-md border border-border bg-muted/30 px-3 py-1 text-xs font-semibold text-muted-foreground">
                System-generated only
              </span>
            </div>

            <div className="space-y-8 px-6 py-6">
              <div className="mx-auto w-full max-w-3xl space-y-6">
                <div className="space-y-2 text-center">
                  <p className="text-sm font-semibold text-foreground">Access Code Pattern</p>
                  <div className="rounded-lg border border-border bg-muted/20 px-4 py-4">
                    <p className="font-mono text-lg font-semibold tracking-widest text-foreground">
                      {generatePatternCode}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      The final value is generated securely by the server.
                    </p>
                  </div>
                </div>

                <div>
                  <Label>User Role</Label>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {ROLE_OPTIONS.map((option) => (
                      <Button
                        key={option.value}
                        type="button"
                        variant={generateRole === option.value ? 'default' : 'outline'}
                        className="h-10"
                        onClick={() => setGenerateRole(option.value)}
                      >
                        {option.label}
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="grid gap-6 md:grid-cols-2">
                  <div>
                    <Label>Usage Limit</Label>
                    <div className="mt-2 flex items-center overflow-hidden rounded-md border border-border bg-background">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-10 w-10 rounded-none"
                        onClick={() =>
                          setGenerateUsesInput(String(Math.max(0, (generateUsesLimit ?? 1) - 1)))
                        }
                        disabled={generateUnlimited}
                        aria-label="Decrease usage limit"
                      >
                        <Minus className="h-4 w-4" aria-hidden />
                      </Button>
                      <div className="flex-1 border-x border-border px-3">
                        <Input
                          value={generateUsesInput}
                          onChange={(event) =>
                            setGenerateUsesInput(event.target.value.replace(/[^0-9]/g, ''))
                          }
                          aria-label="Generate usage limit"
                          className={cn(
                            'h-10 border-0 px-0 text-center focus-visible:ring-0',
                            generateUnlimited ? 'bg-muted/30 text-muted-foreground' : undefined,
                          )}
                          disabled={generateUnlimited}
                          inputMode="numeric"
                        />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-10 w-10 rounded-none"
                        onClick={() =>
                          setGenerateUsesInput(String(Math.min(9999, (generateUsesLimit ?? 0) + 1)))
                        }
                        disabled={generateUnlimited}
                        aria-label="Increase usage limit"
                      >
                        <Plus className="h-4 w-4" aria-hidden />
                      </Button>
                    </div>
                    {generateUsageError ? (
                      <p className="mt-2 text-xs font-medium text-destructive">
                        {generateUsageError}
                      </p>
                    ) : (
                      <p className="mt-2 text-xs text-muted-foreground">
                        If you need to disable a code later, revoke it from the details panel.
                      </p>
                    )}
                    <div className="mt-3 flex items-start justify-between gap-3 rounded-md border border-border bg-muted/10 px-3 py-3">
                      <div>
                        <p className="text-xs font-semibold text-foreground">Unlimited uses</p>
                        <p className="text-xs text-muted-foreground">No redemption limit.</p>
                      </div>
                      <Switch checked={generateUnlimited} onCheckedChange={setGenerateUnlimited} />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <Label>Expiration Date</Label>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-muted-foreground">
                          Enable expiry
                        </span>
                        <Switch
                          checked={generateExpiryEnabled}
                          onCheckedChange={setGenerateExpiryEnabled}
                        />
                      </div>
                    </div>
                    <Popover
                      open={generateExpiryPickerOpen}
                      onOpenChange={setGenerateExpiryPickerOpen}
                    >
                      <PopoverTrigger asChild>
                        <Button
                          ref={generateExpiryRef}
                          type="button"
                          variant="outline"
                          aria-label="Generate expiry date"
                          disabled={!generateExpiryEnabled}
                          className={cn(
                            'mt-2 h-10 w-full justify-between text-left font-normal',
                            !generateExpiryEnabled
                              ? 'cursor-not-allowed bg-muted/40 text-muted-foreground'
                              : !generateExpirySelectedDate
                                ? 'text-muted-foreground'
                                : undefined,
                          )}
                        >
                          <span>{formatYmdForDatePicker(generateExpiryDate, 'Pick a date')}</span>
                          <CalendarDays
                            className="h-4 w-4 shrink-0 text-muted-foreground"
                            aria-hidden
                          />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-auto p-0">
                        <Calendar
                          mode="single"
                          selected={generateExpirySelectedDate}
                          onSelect={(selected) => {
                            if (!selected) return
                            setGenerateExpiryEnabled(true)
                            setGenerateExpiryDate(formatDateYmd(selected))
                            setGenerateExpiryPickerOpen(false)
                          }}
                          disabled={(date) => date < minSelectableExpiryDate}
                          captionLayout="dropdown"
                          startMonth={expiryPickerStartMonth}
                          endMonth={expiryPickerEndMonth}
                          initialFocus
                        />
                      </PopoverContent>
                    </Popover>
                    {generateExpiryError ? (
                      <p className="mt-2 text-xs font-medium text-destructive">
                        {generateExpiryError}
                      </p>
                    ) : null}
                    <div className="mt-3 grid grid-cols-3 gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        className="h-9 text-xs"
                        onClick={() => {
                          setGenerateExpiryEnabled(true)
                          setGenerateExpiryDate(formatDateYmd(addDays(new Date(), 7)))
                        }}
                      >
                        +7 days
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-9 text-xs"
                        onClick={() => {
                          setGenerateExpiryEnabled(true)
                          setGenerateExpiryDate(formatDateYmd(addDays(new Date(), 30)))
                        }}
                      >
                        +30 days
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-9 text-xs"
                        onClick={() => {
                          setGenerateExpiryEnabled(true)
                          setGenerateExpiryDate(formatDateYmd(addDays(new Date(), 90)))
                        }}
                      >
                        +90 days
                      </Button>
                    </div>
                  </div>
                </div>

                {generateWarning ? (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-4">
                    <p className="text-sm font-medium text-amber-800">{generateWarning}</p>
                    {!generateUnlimited ? (
                      <Button
                        type="button"
                        variant="ghost"
                        className="mt-1 h-auto p-0 text-sm text-amber-900 hover:bg-transparent"
                        onClick={() => setGenerateUnlimited(true)}
                      >
                        Switch to Unlimited
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="flex items-center justify-between border-t border-border pt-4">
                <Button type="button" variant="ghost" onClick={returnToBaseList}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={() => void proceedToGenerateReview()}
                  disabled={!canProceedGenerateStep1 || previewMutation.isPending}
                >
                  {previewMutation.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                      Preparing
                    </>
                  ) : (
                    'Continue'
                  )}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
            <div className="border-b border-border px-6 py-4">
              <p className="text-sm font-semibold text-foreground">Review Configuration</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Verify details before confirming the reserved access code.
              </p>
            </div>

            <div className="space-y-6 px-6 py-6">
              <div className="rounded-xl border border-border bg-muted/20 px-6 py-5 text-center">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                  Proposed Access Code
                </p>
                <div className="mt-3 flex items-center justify-center gap-3">
                  <p className="font-mono text-3xl font-semibold tracking-widest text-foreground">
                    {generateCodePreviewVisible
                      ? reviewCodeValue
                      : maskPreviewCode(reviewCodeValue)}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9"
                    onClick={() => setGenerateCodePreviewVisible((previous) => !previous)}
                    aria-label={
                      generateCodePreviewVisible ? 'Hide preview code' : 'Reveal preview code'
                    }
                  >
                    {generateCodePreviewVisible ? (
                      <EyeOff className="h-4 w-4" aria-hidden />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden />
                    )}
                  </Button>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                <div className="rounded-xl border border-border bg-background p-4 shadow-sm">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Assigned Role
                  </p>
                  <p className="mt-1 text-lg font-semibold text-foreground">
                    {roleLabel(generateRole)}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-background p-4 shadow-sm">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Valid Until
                  </p>
                  <p className="mt-1 text-lg font-semibold text-foreground">
                    {generateExpiryEnabled
                      ? formatIsoForDisplay(toIsoFromYmd(generateExpiryDate))
                      : 'No expiry'}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-background p-4 shadow-sm">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Usage Limit
                  </p>
                  <p className="mt-1 text-lg font-semibold text-foreground">
                    {generateUnlimited
                      ? 'Unlimited'
                      : `${Math.max(generateUsesLimit ?? 0, 0)} Uses`}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-md border border-border bg-muted/30 px-4 py-3">
                <Info className="mt-0.5 h-4 w-4 text-muted-foreground" aria-hidden />
                <p className="text-xs text-muted-foreground">
                  This reserved code is shown now and is saved only when you click Generate Code.
                  Smart guidance is advisory and does not block valid submission.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-border px-6 py-4">
              <Button type="button" variant="ghost" onClick={() => changeGenerateStep(1)}>
                <ChevronLeft className="mr-2 h-4 w-4" aria-hidden />
                Back
              </Button>
              <Button
                type="button"
                className="min-w-44"
                onClick={() => void submitGenerate()}
                disabled={confirmMutation.isPending || generatePreviewReservationId == null}
              >
                {confirmMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                    Generating
                  </>
                ) : (
                  'Generate Code'
                )}
              </Button>
            </div>
          </div>
        )}
      </section>
    )
  }

  return (
    <section aria-label="Access Codes" className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Registration Management
          </p>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">Access Codes</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage and track secure entry tokens for faculty and students.
          </p>
        </div>
        <Button type="button" className="gap-2" onClick={openGenerate}>
          <Plus className="h-4 w-4" aria-hidden />
          Generate Access Code
        </Button>
      </header>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {!registrationKpisHidden ? (
          <KpiVisibilityToggleButton
            hidden={registrationKpisHidden}
            isPending={saveKpiVisibilityPreference.isPending}
            onToggle={handleKpiVisibilityChange}
            className="h-8 px-3 text-xs"
            variant="ghost"
          />
        ) : null}
      </div>

      <div className="space-y-4">
        {registrationKpisHidden ? (
          <KpiHiddenInlineNotice
            onShow={() => handleKpiVisibilityChange(false)}
            isPending={saveKpiVisibilityPreference.isPending}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-5">
            <SummaryCard
              label="Active Codes"
              value={(listQuery.data?.summary.active ?? 0).toLocaleString()}
              icon={<Check className="h-4 w-4" aria-hidden />}
              accentClass="bg-emerald-500/50"
              iconClass="bg-emerald-500/15 text-emerald-700"
              onClick={() => applySummaryStatusFilter('active')}
              ariaLabel="Filter by active codes"
            />
            <SummaryCard
              label="Used Codes"
              value={(listQuery.data?.summary.used ?? 0).toLocaleString()}
              icon={<RotateCcw className="h-4 w-4" aria-hidden />}
              accentClass="bg-blue-500/45"
              iconClass="bg-blue-500/15 text-blue-700"
              onClick={() => applySummaryStatusFilter('used')}
              ariaLabel="Filter by used codes"
            />
            <SummaryCard
              label="Expired Codes"
              value={(listQuery.data?.summary.expired ?? 0).toLocaleString()}
              icon={<CalendarDays className="h-4 w-4" aria-hidden />}
              accentClass="bg-amber-500/50"
              iconClass="bg-amber-500/15 text-amber-700"
              onClick={() => applySummaryStatusFilter('expired')}
              ariaLabel="Filter by expired codes"
            />
            <SummaryCard
              label="Revoked Codes"
              value={(listQuery.data?.summary.revoked ?? 0).toLocaleString()}
              icon={<X className="h-4 w-4" aria-hidden />}
              accentClass="bg-red-500/50"
              iconClass="bg-red-500/15 text-red-700"
              onClick={() => applySummaryStatusFilter('revoked')}
              ariaLabel="Filter by revoked codes"
            />
            <SummaryCard
              label="Total Generated"
              value={(listQuery.data?.summary.totalGenerated ?? 0).toLocaleString()}
              icon={<Plus className="h-4 w-4" aria-hidden />}
              accentClass="bg-violet-500/45"
              iconClass="bg-violet-500/15 text-violet-700"
              onClick={() => applySummaryStatusFilter('all')}
              ariaLabel="Show all statuses"
            />
          </div>
        )}

        <div className="rounded-xl border border-border bg-muted/20 p-3">
          <div className="grid gap-3 md:grid-cols-12 md:items-end">
            <div className="relative w-full md:col-span-5">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="access-code-search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                onBlur={() => setSearchQuery(searchInput.trim())}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    setSearchQuery(searchInput.trim())
                  }
                }}
                placeholder="Search access code"
                className="h-11 bg-background pl-10"
              />
            </div>
            <div className="md:col-span-3">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    className="h-11 w-full justify-between rounded-lg bg-background px-4"
                  >
                    <span className="text-sm font-medium">
                      {ROLE_FILTER_OPTIONS.find((option) => option.value === roleFilter)?.label}
                    </span>
                    <ChevronDown className="h-4 w-4 opacity-60" aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-[var(--radix-dropdown-menu-trigger-width)]"
                >
                  {ROLE_FILTER_OPTIONS.map((option) => (
                    <DropdownMenuItem
                      key={option.value}
                      onSelect={() => setRoleFilter(option.value)}
                    >
                      {option.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div className="md:col-span-3">
              <StatusFilterDropdown
                value={statusFilter}
                options={STATUS_FILTER_OPTIONS}
                allValue="all"
                onValueChange={setStatusFilter}
                align="start"
                triggerClassName="h-11 w-full rounded-lg bg-background px-4"
                matchTriggerWidth
              />
            </div>
            <div className="md:col-span-1">
              <Button
                type="button"
                variant="outline"
                className="h-11 w-full"
                onClick={resetFilters}
              >
                Reset
              </Button>
            </div>
          </div>
        </div>

        {hasSelection ? (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/50 px-4 py-3">
            <div>
              <p className="text-sm font-medium">
                Selected {selectedAccessCodeIds.length} access code
                {selectedAccessCodeIds.length === 1 ? '' : 's'}
              </p>
              <p className="text-xs text-muted-foreground">
                {selectedActiveAccessCodes.length} active (revoke),{' '}
                {selectedArchivableAccessCodes.length} terminal (archive),{' '}
                {selectedArchivedAccessCodes.length} archived (restore). Ineligible rows are skipped
                for each bulk action.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {canBulkRevoke ? (
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={bulkActionInProgress}
                  onClick={() => setBulkRevokeOpen(true)}
                >
                  {bulkActionInProgress ? 'Processing...' : 'Bulk revoke'}
                </Button>
              ) : null}
              {canBulkArchive ? (
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={bulkActionInProgress}
                  onClick={() => setBulkArchiveOpen(true)}
                >
                  {bulkActionInProgress ? 'Processing...' : 'Bulk archive'}
                </Button>
              ) : null}
              {canBulkRestore ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={bulkActionInProgress}
                  onClick={() => void handleBulkRestore()}
                >
                  {bulkActionInProgress ? 'Processing...' : 'Bulk restore'}
                </Button>
              ) : null}
              <Button variant="outline" size="sm" onClick={clearBulkSelection}>
                Clear selection
              </Button>
            </div>
          </div>
        ) : null}

        {showInitialListLoading ? (
          <div className="rounded-xl border border-dashed border-border bg-muted/20 p-4">
            <div className="space-y-3" aria-hidden="true">
              {Array.from({ length: 6 }).map((_, index) => (
                <div
                  key={`access-code-skeleton-row-${index}`}
                  className="grid grid-cols-12 items-center gap-3"
                >
                  <Skeleton className="col-span-4 h-4" />
                  <Skeleton className="col-span-2 h-4" />
                  <Skeleton className="col-span-2 h-4" />
                  <Skeleton className="col-span-2 h-4" />
                  <Skeleton className="col-span-2 h-4" />
                </div>
              ))}
            </div>
            <span className="sr-only">Loading access codes</span>
          </div>
        ) : showListError ? (
          <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-8 text-center">
            <p className="text-sm font-medium text-destructive">Unable to load access codes.</p>
            <Button
              type="button"
              variant="outline"
              className="mt-4"
              onClick={() => void listQuery.refetch()}
            >
              <RefreshCcw className="mr-2 h-4 w-4" aria-hidden />
              Retry
            </Button>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
            <Table className="table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[5%] px-4 py-3 text-center">
                    <Checkbox
                      aria-label="Select all visible access codes"
                      checked={allVisibleSelected}
                      ref={(input) => {
                        if (input) {
                          input.indeterminate = someVisibleSelected
                        }
                      }}
                      onChange={(event) => toggleSelectAllVisible(event.target.checked)}
                      disabled={visibleAccessCodes.length === 0}
                    />
                  </TableHead>
                  <TableHead className="w-[31%]">Access Code</TableHead>
                  <TableHead className="w-[16%]">Role</TableHead>
                  <TableHead className="w-[16%]">Status</TableHead>
                  <TableHead className="w-[14%]">Usage</TableHead>
                  <TableHead className="w-[16%]">Expiration</TableHead>
                  <TableHead className="w-[2%]" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {(listQuery.data?.data ?? []).map((record) => {
                  const isRevealed = revealedCodes[record.id] ?? false
                  return (
                    <TableRow
                      key={record.id}
                      data-state={
                        selectedAccessCodeIds.includes(record.id) ? 'selected' : undefined
                      }
                      role="button"
                      tabIndex={0}
                      className="cursor-pointer transition-colors hover:bg-muted/30 data-[state=selected]:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={(event) => {
                        const target = event.target as HTMLElement
                        const currentTarget = event.currentTarget as HTMLElement
                        const interactiveTarget = target.closest(
                          'input,button,a,[role="button"],label',
                        )
                        if (interactiveTarget != null && interactiveTarget !== currentTarget) {
                          return
                        }
                        openDetails(record.id)
                      }}
                      onKeyDown={(event) => {
                        const target = event.target as HTMLElement
                        const currentTarget = event.currentTarget as HTMLElement
                        const interactiveTarget = target.closest(
                          'input,button,a,[role="button"],label',
                        )
                        if (interactiveTarget != null && interactiveTarget !== currentTarget) {
                          return
                        }
                        if (event.key !== 'Enter' && event.key !== ' ') return
                        event.preventDefault()
                        openDetails(record.id)
                      }}
                    >
                      <TableCell className="w-[5%] px-4 py-3 text-center align-middle">
                        <Checkbox
                          aria-label={`Select ${record.code}`}
                          checked={selectedAccessCodeIds.includes(record.id)}
                          onChange={(event) => toggleSelectAccessCode(record, event.target.checked)}
                        />
                      </TableCell>
                      <TableCell>
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-mono text-sm font-semibold tracking-wide text-foreground">
                            {isRevealed ? record.code : maskAccessCode(record.code)}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-8 shrink-0 px-2"
                            onClick={(event) => {
                              event.stopPropagation()
                              setRevealedCodes((prev) => ({ ...prev, [record.id]: !isRevealed }))
                            }}
                            aria-label={isRevealed ? 'Hide access code' : 'Reveal access code'}
                          >
                            {isRevealed ? (
                              <EyeOff className="h-4 w-4" aria-hidden />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden />
                            )}
                          </Button>
                        </div>
                      </TableCell>
                      <TableCell>
                        <RolePill role={record.role} />
                      </TableCell>
                      <TableCell>
                        <StatusPill status={record.status} archived={record.archivedAt != null} />
                      </TableCell>
                      <TableCell>
                        <span className="text-sm font-medium text-foreground">
                          {record.usesCurrent}/{record.usesLimit ?? '∞'}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="text-sm text-muted-foreground">
                          {formatIsoForDisplay(record.expiresAt)}
                        </span>
                      </TableCell>
                      <TableCell className="text-right">
                        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
            {(listQuery.data?.data ?? []).length === 0 ? (
              <div className="border-t border-border p-6 text-center text-sm text-muted-foreground">
                No access codes found.
              </div>
            ) : null}
            {listQuery.data ? (
              <div className="border-t border-border px-4 py-3">
                <TablePagination
                  pagination={listQuery.data.pagination}
                  onPageChange={setListPage}
                  onPageSizeChange={(nextPageSize) => {
                    setListPageSize(nextPageSize)
                    setListPage(1)
                  }}
                  pageSizeOptions={PAGE_SIZE_OPTIONS}
                  isUpdating={showListUpdating}
                />
              </div>
            ) : null}
          </div>
        )}
      </div>

      <Dialog
        open={detailsOpen}
        onOpenChange={(open) => (!open ? closeDetails() : setDetailsOpen(true))}
      >
        <DialogContent
          showCloseButton={false}
          className={cn(
            'max-h-[calc(100vh-4rem)] overflow-visible border-0 bg-transparent p-0 shadow-none',
            auditOpen ? 'sm:max-w-[980px]' : 'sm:max-w-[560px]',
          )}
        >
          <div className={cn('flex flex-col gap-6', auditOpen ? 'sm:flex-row' : '')}>
            <div
              className={cn(
                'flex w-full flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-sm',
                auditOpen ? 'sm:w-[560px]' : '',
              )}
            >
              <div className="flex items-start justify-between gap-6 border-b border-border px-6 py-5">
                <div>
                  <DialogTitle className="text-base">Access Code Details</DialogTitle>
                  <DialogDescription className="mt-1 text-xs">
                    View and manage security credentials.
                  </DialogDescription>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Close"
                  onClick={closeDetails}
                >
                  <X className="h-4 w-4" aria-hidden />
                </Button>
              </div>

              <div className="max-h-[calc(100vh-12rem)] flex-1 overflow-y-auto px-6 py-6">
                {detailQuery.isLoading && selectedDetail == null ? (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    Loading access code details...
                  </div>
                ) : detailQuery.isError && selectedDetail == null ? (
                  <div className="space-y-3">
                    <p className="text-sm text-destructive">Unable to load access code details.</p>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void detailQuery.refetch()}
                    >
                      Retry
                    </Button>
                  </div>
                ) : selectedDetail ? (
                  <div className="space-y-6">
                    <div>
                      <p className="text-xs font-semibold text-foreground">Secure Access Code</p>
                      <div className="mt-3 flex items-center justify-between gap-3 rounded-md border border-border bg-muted/10 px-4 py-3">
                        <p className="font-mono text-sm font-semibold tracking-widest text-foreground">
                          {revealedCodes[selectedDetail.id]
                            ? selectedDetail.code
                            : maskSecureCodeDisplay()}
                        </p>
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            aria-label={
                              revealedCodes[selectedDetail.id]
                                ? 'Hide access code'
                                : 'Reveal access code'
                            }
                            onClick={() =>
                              setRevealedCodes((prev) => ({
                                ...prev,
                                [selectedDetail.id]: !(prev[selectedDetail.id] ?? false),
                              }))
                            }
                          >
                            {revealedCodes[selectedDetail.id] ? (
                              <EyeOff className="h-4 w-4" aria-hidden />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden />
                            )}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            className="h-8 gap-2"
                            onClick={() => void handleCopy(selectedDetail.code)}
                          >
                            <Copy className="h-4 w-4" aria-hidden />
                            Copy
                          </Button>
                        </div>
                      </div>
                    </div>

                    <div>
                      <p className="text-xs font-semibold text-foreground">Configuration</p>
                      <div className="mt-3 grid gap-y-4 gap-x-8 sm:grid-cols-2">
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Assigned Role
                          </p>
                          <p className="mt-1 text-sm font-semibold text-foreground">
                            {roleLabel(selectedDetail.role)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Created By
                          </p>
                          <p className="mt-1 text-sm font-semibold text-foreground">
                            {selectedCreatedByLabel}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Date Created
                          </p>
                          <p className="mt-1 text-sm font-semibold text-foreground">
                            {formatIsoDateTime(selectedDetail.createdAt)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Expiry Date
                          </p>
                          <p className="mt-1 text-sm font-semibold text-foreground">
                            {formatIsoForDisplay(selectedDetail.expiresAt)}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl border border-border bg-background p-4 shadow-sm">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-foreground">Usage Statistics</p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Redemptions tracked in real-time
                          </p>
                        </div>
                        <p className="text-sm font-semibold text-foreground">
                          {selectedDetail.usesCurrent} / {selectedDetail.usesLimit ?? '∞'}
                        </p>
                      </div>
                      <div className="mt-4">
                        <Progress value={calculateUsagePercent(selectedDetail)} />
                        <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
                          <span>{selectedDetail.usesCurrent} utilized</span>
                          <span>
                            {selectedDetail.usesLimit == null
                              ? 'Unlimited remaining'
                              : `${Math.max(0, selectedDetail.usesLimit - selectedDetail.usesCurrent)} remaining`}
                          </span>
                        </div>
                      </div>
                    </div>

                    {selectedDetail.archivedAt ? (
                      <div className="rounded-md border border-border bg-muted/20 px-4 py-3 text-xs text-muted-foreground">
                        Archived at {formatIsoDateTime(selectedDetail.archivedAt)}.
                        {selectedDetail.restoreUntil
                          ? ` Restore window until ${formatIsoDateTime(selectedDetail.restoreUntil)}.`
                          : ''}
                      </div>
                    ) : null}

                    <button
                      type="button"
                      className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"
                      onClick={() => setAuditOpen(true)}
                    >
                      View Audit Log
                      <ChevronRight className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                ) : (
                  <div className="text-sm text-muted-foreground">No access code selected.</div>
                )}
              </div>

              <div className="border-t border-border px-6 py-5">
                {selectedDetail ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full"
                        onClick={() => openEditLimits()}
                        disabled={selectedIsTerminal || selectedIsArchived}
                      >
                        Edit Limits
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full"
                        onClick={() => openEditExpiry()}
                        disabled={selectedIsTerminal || selectedIsArchived}
                      >
                        Edit Expiry
                      </Button>
                    </div>

                    <Button
                      type="button"
                      variant="destructive"
                      className="w-full"
                      onClick={() => {
                        setRevokePhrase('')
                        setRevokeOpen(true)
                      }}
                      disabled={selectedDetail.status !== 'active' || selectedIsArchived}
                    >
                      Revoke Code
                    </Button>

                    {selectedCanReactivate ? (
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full gap-2"
                        onClick={() => setReactivateOpen(true)}
                        disabled={reactivateMutation.isPending}
                      >
                        {reactivateMutation.isPending ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                        ) : (
                          <RotateCcw className="h-4 w-4" aria-hidden />
                        )}
                        Reactivate Code
                      </Button>
                    ) : null}

                    {selectedIsTerminal && !selectedIsArchived ? (
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full gap-2"
                        onClick={() => {
                          setArchivePhrase('')
                          setArchiveOpen(true)
                        }}
                        disabled={archiveMutation.isPending}
                      >
                        {archiveMutation.isPending ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                        ) : (
                          <Archive className="h-4 w-4" aria-hidden />
                        )}
                        Archive Code
                      </Button>
                    ) : null}

                    {selectedIsArchived ? (
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full gap-2"
                        onClick={() => void handleRestore()}
                        disabled={restoreMutation.isPending}
                      >
                        {restoreMutation.isPending ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                        ) : (
                          <RotateCcw className="h-4 w-4" aria-hidden />
                        )}
                        Restore Code
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>

            {auditOpen && selectedDetail ? (
              <div className="flex w-full flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-sm sm:w-[360px]">
                <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-5">
                  <div>
                    <p className="text-sm font-semibold text-foreground">Audit Log</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      History for code: {selectedDetail.code}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Close audit log"
                    onClick={() => setAuditOpen(false)}
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </Button>
                </div>

                <div className="max-h-[calc(100vh-12rem)] flex-1 overflow-y-auto px-5 py-5">
                  {auditQuery.isLoading ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      Loading audit entries...
                    </div>
                  ) : auditQuery.isError ? (
                    <div className="space-y-3">
                      <p className="text-sm text-destructive">Unable to load audit entries.</p>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void auditQuery.refetch()}
                      >
                        Retry
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {(auditQuery.data?.data ?? []).map((entry) => (
                        <div
                          key={entry.id}
                          className="rounded-lg border border-border bg-background p-4"
                        >
                          <div className="flex items-start justify-between gap-4">
                            <div>
                              <p className="text-sm font-semibold text-foreground">{entry.title}</p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {entry.description}
                              </p>
                            </div>
                          </div>
                          <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
                            <span>{formatIsoDateTime(entry.timestamp)}</span>
                            <span>{AuditActorLabel(entry)}</span>
                          </div>
                        </div>
                      ))}
                      {(auditQuery.data?.data ?? []).length === 0 ? (
                        <div className="rounded-lg border border-border bg-muted/10 p-4 text-xs text-muted-foreground">
                          No audit entries available.
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={editLimitsOpen} onOpenChange={setEditLimitsOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader className="text-left">
            <DialogTitle>Edit Limits</DialogTitle>
            <DialogDescription>Update usage limits for this access code.</DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label>Usage Limit</Label>
            <Input
              ref={editUsesRef}
              value={editUsesInput}
              onChange={(event) => setEditUsesInput(event.target.value.replace(/[^0-9]/g, ''))}
              aria-label="Edit usage limit"
              inputMode="numeric"
              disabled={editUnlimited}
              className={cn(
                'h-12 text-base font-semibold',
                editUnlimited ? 'bg-muted/40 text-muted-foreground' : undefined,
              )}
            />
            {editUsageError ? (
              <p className="text-xs font-medium text-destructive">{editUsageError}</p>
            ) : (
              <p className="text-xs text-muted-foreground">
                If you need to disable this code, revoke it from the details panel.
              </p>
            )}
            <div className="flex items-start justify-between gap-4 rounded-xl border border-border bg-background p-4">
              <div>
                <p className="text-sm font-semibold text-foreground">Unlimited uses</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Code can be redeemed indefinitely.
                </p>
              </div>
              <Switch checked={editUnlimited} onCheckedChange={setEditUnlimited} />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-3">
            <Button type="button" variant="outline" onClick={() => setEditLimitsOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void submitEditLimits()}
              disabled={updateMutation.isPending || editUsageError != null}
            >
              {updateMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                  Saving
                </>
              ) : (
                'Save Changes'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={editExpiryOpen}
        onOpenChange={(open) => {
          setEditExpiryOpen(open)
          if (!open) setEditExpiryPickerOpen(false)
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader className="text-left">
            <DialogTitle>Edit Expiry</DialogTitle>
            <DialogDescription>Update expiry settings for this access code.</DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label>Expiration Date</Label>
            <Popover open={editExpiryPickerOpen} onOpenChange={setEditExpiryPickerOpen}>
              <PopoverTrigger asChild>
                <Button
                  ref={editExpiryRef}
                  type="button"
                  variant="outline"
                  aria-label="Edit expiry date"
                  disabled={editNoExpiry}
                  className={cn(
                    'h-10 w-full justify-between text-left font-normal',
                    !editNoExpiry && !editExpirySelectedDate ? 'text-muted-foreground' : undefined,
                    editNoExpiry
                      ? 'cursor-not-allowed bg-muted/40 text-muted-foreground'
                      : undefined,
                  )}
                >
                  <span>{formatYmdForDatePicker(editExpiryInput, 'Pick a date')}</span>
                  <CalendarDays className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-auto p-0">
                <Calendar
                  mode="single"
                  selected={editExpirySelectedDate}
                  onSelect={(selected) => {
                    if (!selected) return
                    setEditNoExpiry(false)
                    setEditExpiryInput(formatDateYmd(selected))
                    setEditExpiryPickerOpen(false)
                  }}
                  disabled={(date) => date < minSelectableExpiryDate}
                  captionLayout="dropdown"
                  startMonth={expiryPickerStartMonth}
                  endMonth={expiryPickerEndMonth}
                  initialFocus
                />
              </PopoverContent>
            </Popover>
            {editExpiryError ? (
              <p className="text-xs font-medium text-destructive">{editExpiryError}</p>
            ) : null}
            <div className="grid grid-cols-3 gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-9 text-xs"
                onClick={() => {
                  setEditNoExpiry(false)
                  setEditExpiryInput(formatDateYmd(addDays(new Date(), 7)))
                }}
              >
                +7 days
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-9 text-xs"
                onClick={() => {
                  setEditNoExpiry(false)
                  setEditExpiryInput(formatDateYmd(addDays(new Date(), 30)))
                }}
              >
                +30 days
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-9 text-xs"
                onClick={() => {
                  setEditNoExpiry(false)
                  setEditExpiryInput(formatDateYmd(addDays(new Date(), 90)))
                }}
              >
                +90 days
              </Button>
            </div>
            <div className="flex items-start justify-between gap-4 rounded-xl border border-border bg-background p-4">
              <div>
                <p className="text-sm font-semibold text-foreground">No expiry</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Keep the code valid indefinitely.
                </p>
              </div>
              <Switch
                checked={editNoExpiry}
                onCheckedChange={(checked) => {
                  setEditNoExpiry(checked)
                  if (checked) setEditExpiryPickerOpen(false)
                }}
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-3">
            <Button type="button" variant="outline" onClick={() => setEditExpiryOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void submitEditExpiry()}
              disabled={updateMutation.isPending || editExpiryError != null}
            >
              {updateMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                  Saving
                </>
              ) : (
                'Save Changes'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={revokeOpen} onOpenChange={setRevokeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revoke Access Code</DialogTitle>
            <DialogDescription>
              Type <span className="font-semibold">{REVOKE_CONFIRMATION_PHRASE}</span> to confirm.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={revokePhrase}
            onChange={(event) => setRevokePhrase(event.target.value)}
            aria-label="Revoke confirmation phrase"
            placeholder={REVOKE_CONFIRMATION_PHRASE}
          />
          <Separator />
          <DialogFooter className="gap-2 sm:gap-3">
            <Button type="button" variant="outline" onClick={() => setRevokeOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void submitRevoke()}
              disabled={
                revokeMutation.isPending || revokePhrase.trim() !== REVOKE_CONFIRMATION_PHRASE
              }
            >
              {revokeMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                  Revoking
                </>
              ) : (
                'Revoke'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={archiveOpen}
        onOpenChange={(open) => {
          setArchiveOpen(open)
          if (!open) setArchivePhrase('')
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archive Access Code</DialogTitle>
            <DialogDescription>
              Type <span className="font-semibold">{ARCHIVE_CONFIRMATION_PHRASE}</span> to confirm.
              This code is archived now, not deleted. It is permanently deleted after 7 days. You
              can restore it before then.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={archivePhrase}
            onChange={(event) => setArchivePhrase(event.target.value)}
            aria-label="Archive confirmation phrase"
            placeholder={ARCHIVE_CONFIRMATION_PHRASE}
          />
          <Separator />
          <DialogFooter className="gap-2 sm:gap-3">
            <Button type="button" variant="outline" onClick={() => setArchiveOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void submitArchive()}
              disabled={
                archiveMutation.isPending || archivePhrase.trim() !== ARCHIVE_CONFIRMATION_PHRASE
              }
            >
              {archiveMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                  Archiving
                </>
              ) : (
                'Archive'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={reactivateOpen}
        onOpenChange={(open) => {
          setReactivateOpen(open)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reactivate Access Code</DialogTitle>
            <DialogDescription>
              Reactivating this code will make it redeemable again. Generate a new access code
              instead if you prefer cleaner audit history and distribution.
            </DialogDescription>
          </DialogHeader>
          <Separator />
          <DialogFooter className="gap-2 sm:gap-3">
            <Button type="button" variant="outline" onClick={() => setReactivateOpen(false)}>
              Cancel
            </Button>
            <Button type="button" variant="outline" onClick={continueWithNewCodeGeneration}>
              Generate New Code
            </Button>
            <Button
              type="button"
              onClick={() => void submitReactivate()}
              disabled={reactivateMutation.isPending}
            >
              {reactivateMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                  Reactivating
                </>
              ) : (
                'Continue Reactivation'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={bulkRevokeOpen}
        onOpenChange={(open) => {
          setBulkRevokeOpen(open)
          if (!open) setBulkRevokeInput('')
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Bulk Revoke Access Codes</DialogTitle>
            <DialogDescription>
              Type <span className="font-semibold">{REVOKE_CONFIRMATION_PHRASE}</span> to revoke{' '}
              {selectedActiveAccessCodes.length} selected active access code
              {selectedActiveAccessCodes.length === 1 ? '' : 's'}.
              {selectedRevokeSkippedCount > 0
                ? ` ${selectedRevokeSkippedCount} selected access code${
                    selectedRevokeSkippedCount === 1 ? ' is' : 's are'
                  } not eligible and will be skipped.`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <Input
            value={bulkRevokeInput}
            onChange={(event) => setBulkRevokeInput(event.target.value)}
            aria-label="Bulk revoke confirmation phrase"
            placeholder={REVOKE_CONFIRMATION_PHRASE}
          />
          <Separator />
          <DialogFooter className="gap-2 sm:gap-3">
            <Button type="button" variant="outline" onClick={() => setBulkRevokeOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void handleBulkRevoke()}
              disabled={
                bulkActionInProgress || bulkRevokeInput.trim() !== REVOKE_CONFIRMATION_PHRASE
              }
            >
              {bulkActionInProgress ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                  Revoking
                </>
              ) : (
                'Revoke selected'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={bulkArchiveOpen}
        onOpenChange={(open) => {
          setBulkArchiveOpen(open)
          if (!open) setBulkArchiveInput('')
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Bulk Archive Access Codes</DialogTitle>
            <DialogDescription>
              Type <span className="font-semibold">{ARCHIVE_CONFIRMATION_PHRASE}</span> to archive{' '}
              {selectedArchivableAccessCodes.length} selected terminal access code
              {selectedArchivableAccessCodes.length === 1 ? '' : 's'}.
              {selectedArchiveSkippedCount > 0
                ? ` ${selectedArchiveSkippedCount} selected access code${
                    selectedArchiveSkippedCount === 1 ? ' is' : 's are'
                  } not eligible and will be skipped.`
                : ''}{' '}
              Archived codes are not deleted immediately; they are permanently deleted after 7 days
              and can be restored before then.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={bulkArchiveInput}
            onChange={(event) => setBulkArchiveInput(event.target.value)}
            aria-label="Bulk archive confirmation phrase"
            placeholder={ARCHIVE_CONFIRMATION_PHRASE}
          />
          <Separator />
          <DialogFooter className="gap-2 sm:gap-3">
            <Button type="button" variant="outline" onClick={() => setBulkArchiveOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void handleBulkArchive()}
              disabled={
                bulkActionInProgress || bulkArchiveInput.trim() !== ARCHIVE_CONFIRMATION_PHRASE
              }
            >
              {bulkActionInProgress ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                  Archiving
                </>
              ) : (
                'Archive selected'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
