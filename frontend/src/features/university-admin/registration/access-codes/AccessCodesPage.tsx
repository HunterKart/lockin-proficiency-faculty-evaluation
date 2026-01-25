import type { JSX } from 'react'
import { useMemo, useState } from 'react'

import {
  Calendar,
  BarChart3,
  Check,
  Clock,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Info,
  Landmark,
  Lock,
  Minus,
  MoreVertical,
  Plus,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'

type AccessCodeRole = 'Student' | 'Faculty' | 'Department Head'

type AccessCodeStatus = 'Active' | 'Used' | 'Expired' | 'Inactive'

type AccessCodeRecord = {
  id: string
  code: string
  role: AccessCodeRole
  status: AccessCodeStatus
  createdBy: string
  usesCurrent: number
  usesLimit: number
  expiresAt: string | null
  createdAt: string
}

type AuditLogActor = 'System' | 'Admin' | 'User'

type AuditLogEntry = {
  id: string
  title: string
  description: string
  timestamp: string
  actor: AuditLogActor
}

function formatDateMdy(value: Date): string {
  const mm = String(value.getMonth() + 1).padStart(2, '0')
  const dd = String(value.getDate()).padStart(2, '0')
  const yyyy = String(value.getFullYear())
  return `${mm}/${dd}/${yyyy}`
}

function parseDateMdy(value: string): Date | null {
  const trimmed = value.trim()
  const match = /^([01]?\d)\/([0-3]?\d)\/(\d{4})$/.exec(trimmed)
  if (!match) return null
  const month = Number(match[1])
  const day = Number(match[2])
  const year = Number(match[3])
  if (!Number.isFinite(day) || !Number.isFinite(month) || !Number.isFinite(year)) return null
  if (month < 1 || month > 12) return null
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

function addMonths(date: Date, delta: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + delta, 1)
}

function addDays(date: Date, delta: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + delta)
}

function parseLongDate(value: string | null): Date | null {
  if (!value) return null
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return null
  return parsed
}

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}`
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

function MiniCalendar({
  month,
  selected,
  onMonthChange,
  onSelect,
}: {
  month: Date
  selected: Date | null
  onMonthChange: (next: Date) => void
  onSelect: (date: Date) => void
}): JSX.Element {
  const firstOfMonth = useMemo(() => new Date(month.getFullYear(), month.getMonth(), 1), [month])
  const startDay = firstOfMonth.getDay()
  const daysInMonth = useMemo(
    () => new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate(),
    [month],
  )
  const today = useMemo(() => new Date(), [])
  const weeks = useMemo(() => {
    const cells: Array<Date | null> = []
    for (let i = 0; i < startDay; i += 1) cells.push(null)
    for (let day = 1; day <= daysInMonth; day += 1) {
      cells.push(new Date(month.getFullYear(), month.getMonth(), day))
    }
    while (cells.length % 7 !== 0) cells.push(null)
    const chunks: Array<Array<Date | null>> = []
    for (let i = 0; i < cells.length; i += 7) chunks.push(cells.slice(i, i + 7))
    return chunks
  }, [daysInMonth, month, startDay])

  const monthLabel = useMemo(
    () => month.toLocaleString(undefined, { month: 'long', year: 'numeric' }),
    [month],
  )

  return (
    <div className="w-72 rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-md">
      <div className="flex items-center justify-between">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          onClick={() => onMonthChange(addMonths(month, -1))}
          aria-label="Previous month"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </Button>
        <p className="text-sm font-semibold text-foreground">{monthLabel}</p>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          onClick={() => onMonthChange(addMonths(month, 1))}
          aria-label="Next month"
        >
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Button>
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-muted-foreground">
        <div>Su</div>
        <div>Mo</div>
        <div>Tu</div>
        <div>We</div>
        <div>Th</div>
        <div>Fr</div>
        <div>Sa</div>
      </div>

      <div className="mt-2 grid gap-1">
        {weeks.map((week, idx) => (
          <div key={`${monthKey(month)}-${idx}`} className="grid grid-cols-7 gap-1">
            {week.map((cell, cellIdx) => {
              if (!cell) {
                return <div key={`empty-${idx}-${cellIdx}`} className="h-9" />
              }

              const isSelected = selected ? isSameDay(cell, selected) : false
              const isToday = isSameDay(cell, today)

              return (
                <button
                  key={cell.toISOString()}
                  type="button"
                  className={cn(
                    'h-9 rounded-md text-sm font-medium transition-colors',
                    isSelected
                      ? 'bg-primary text-primary-foreground'
                      : 'hover:bg-muted text-foreground',
                    !isSelected && isToday
                      ? 'border border-primary/40'
                      : 'border border-transparent',
                  )}
                  onClick={() => onSelect(cell)}
                >
                  {cell.getDate()}
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

function buildAutoAccessCodePreview(role: AccessCodeRole): string {
  const suffix = role === 'Faculty' ? 'FAC' : role === 'Department Head' ? 'DH' : 'STU'
  return `UCLM-${suffix}-0001`
}

function formatDateLongMdy(value: string): string {
  const parsed = parseDateMdy(value)
  if (!parsed) return 'No expiry'
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function GenerateStepper({ step }: { step: 1 | 2 | 3 }): JSX.Element {
  return (
    <div className="flex items-center gap-3">
      <div className="flex items-center gap-2">
        <span
          className={cn(
            'flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold',
            step === 1 ? 'bg-primary text-primary-foreground' : 'bg-primary/15 text-primary',
          )}
        >
          {step > 1 ? <Check className="h-4 w-4" aria-hidden /> : 1}
        </span>
        <span
          className={cn(
            'text-xs font-semibold',
            step === 1 ? 'text-foreground' : 'text-muted-foreground',
          )}
        >
          Configuration
        </span>
      </div>
      <div className="h-px w-20 bg-border" aria-hidden />
      <div className="flex items-center gap-2">
        <span
          className={cn(
            'flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold',
            step === 2
              ? 'bg-primary text-primary-foreground'
              : step > 2
                ? 'bg-primary/15 text-primary'
                : 'bg-muted text-muted-foreground',
          )}
        >
          {step > 2 ? <Check className="h-4 w-4" aria-hidden /> : 2}
        </span>
        <span
          className={cn(
            'text-xs font-semibold',
            step === 2 ? 'text-foreground' : 'text-muted-foreground',
          )}
        >
          Review
        </span>
      </div>
    </div>
  )
}

function maskAccessCode(code: string): string {
  if (code.length < 6) return '••••••'
  return `${code.slice(0, 2)}••••${code.slice(-2)}`
}

function maskSecureCodeDisplay(): string {
  return '•••• •••• •••• ••••'
}

async function copyToClipboard(value: string) {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch {
    // Fall back below
  }

  try {
    if (typeof document === 'undefined') return false
    const textarea = document.createElement('textarea')
    textarea.value = value
    textarea.setAttribute('readonly', 'true')
    textarea.style.position = 'fixed'
    textarea.style.top = '-1000px'
    textarea.style.left = '-1000px'
    document.body.appendChild(textarea)
    textarea.select()
    textarea.setSelectionRange(0, textarea.value.length)
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}

function StatusPill({ status }: { status: AccessCodeStatus }): JSX.Element {
  const styles =
    status === 'Active'
      ? 'bg-emerald-500/15 text-emerald-700'
      : status === 'Used'
        ? 'bg-slate-500/15 text-slate-700'
        : status === 'Expired'
          ? 'bg-red-500/15 text-red-700'
          : 'bg-muted text-muted-foreground'

  const dot =
    status === 'Active'
      ? 'bg-emerald-600'
      : status === 'Used'
        ? 'bg-slate-600'
        : status === 'Expired'
          ? 'bg-red-600'
          : 'bg-muted-foreground'

  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold',
        styles,
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', dot)} />
      {status}
    </span>
  )
}

function RolePill({ role }: { role: AccessCodeRole }): JSX.Element {
  const styles =
    role === 'Student'
      ? 'bg-indigo-500/15 text-indigo-700'
      : role === 'Faculty'
        ? 'bg-violet-500/15 text-violet-700'
        : 'bg-amber-500/15 text-amber-700'
  return <span className={cn('rounded-full px-3 py-1 text-xs font-semibold', styles)}>{role}</span>
}

function SummaryCard({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="rounded-xl border border-border bg-background p-4 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold text-foreground">{value}</p>
    </div>
  )
}

const SEED_CODES: AccessCodeRecord[] = [
  {
    id: 'ac-1',
    code: 'AC-STU-0882',
    role: 'Student',
    status: 'Active',
    createdBy: 'University Admin',
    usesCurrent: 0,
    usesLimit: 1,
    expiresAt: 'Oct 12, 2024',
    createdAt: 'Sep 01, 2024',
  },
  {
    id: 'ac-2',
    code: 'AC-FAC-3411',
    role: 'Faculty',
    status: 'Active',
    createdBy: 'University Admin',
    usesCurrent: 12,
    usesLimit: 50,
    expiresAt: 'Dec 31, 2024',
    createdAt: 'Sep 03, 2024',
  },
  {
    id: 'ac-3',
    code: 'AC-DH-9021',
    role: 'Department Head',
    status: 'Used',
    createdBy: 'System',
    usesCurrent: 1,
    usesLimit: 1,
    expiresAt: 'Sep 05, 2024',
    createdAt: 'Aug 01, 2024',
  },
  {
    id: 'ac-4',
    code: 'AC-STU-1443',
    role: 'Student',
    status: 'Expired',
    createdBy: 'System',
    usesCurrent: 0,
    usesLimit: 1,
    expiresAt: 'Aug 01, 2024',
    createdAt: 'Jul 01, 2024',
  },
  {
    id: 'ac-5',
    code: 'AC-FAC-7760',
    role: 'Faculty',
    status: 'Active',
    createdBy: 'University Admin',
    usesCurrent: 0,
    usesLimit: 1,
    expiresAt: 'Nov 15, 2024',
    createdAt: 'Sep 10, 2024',
  },
]

const AUDIT_LOGS: Record<string, AuditLogEntry[]> = {
  'ac-1': [
    {
      id: 'ac-1-created',
      title: 'Code Created',
      description: 'Access code generated with configured limits and expiry.',
      timestamp: 'Sep 01, 2024 • 09:12 AM',
      actor: 'Admin',
    },
  ],
  'ac-2': [
    {
      id: 'ac-2-created',
      title: 'Code Created',
      description: 'Access code generated with configured limits and expiry.',
      timestamp: 'Sep 03, 2024 • 10:48 AM',
      actor: 'Admin',
    },
    {
      id: 'ac-2-updated',
      title: 'Code Updated',
      description: 'Usage limits updated.',
      timestamp: 'Sep 04, 2024 • 01:15 PM',
      actor: 'Admin',
    },
  ],
  'ac-3': [
    {
      id: 'ac-3-created',
      title: 'Code Created',
      description: 'Access code generated with configured limits and expiry.',
      timestamp: 'Aug 01, 2024 • 08:00 AM',
      actor: 'System',
    },
    {
      id: 'ac-3-registered',
      title: 'User Registered',
      description: 'User registered using this access code.',
      timestamp: 'Aug 01, 2024 • 08:26 AM',
      actor: 'User',
    },
    {
      id: 'ac-3-max',
      title: 'Code Reached Max Usage',
      description: 'Access code reached its maximum redemption count.',
      timestamp: 'Aug 01, 2024 • 08:26 AM',
      actor: 'System',
    },
  ],
  'ac-4': [
    {
      id: 'ac-4-created',
      title: 'Code Created',
      description: 'Access code generated with configured limits and expiry.',
      timestamp: 'Jul 01, 2024 • 09:00 AM',
      actor: 'System',
    },
    {
      id: 'ac-4-expired',
      title: 'Code Expired',
      description: 'Access code expired and is no longer redeemable.',
      timestamp: 'Aug 01, 2024 • 12:00 AM',
      actor: 'System',
    },
  ],
  'ac-5': [
    {
      id: 'ac-5-created',
      title: 'Code Created',
      description: 'Access code generated with configured limits and expiry.',
      timestamp: 'Sep 10, 2024 • 02:40 PM',
      actor: 'Admin',
    },
  ],
}

const UNIVERSITY_NAME = 'University of Cebu Lapu-Lapu and Mandaue'

export default function AccessCodesPage(): JSX.Element {
  const [mode, setMode] = useState<'list' | 'generate'>('list')

  const [generateStep, setGenerateStep] = useState<1 | 2 | 3>(1)
  const [generateRole, setGenerateRole] = useState<AccessCodeRole>('Student')
  const [codeMode, setCodeMode] = useState<'auto' | 'custom'>('auto')
  const [customAccessCode, setCustomAccessCode] = useState('UCLM-STU-0001')
  const [generatedCode, setGeneratedCode] = useState<string>('')
  const [maxUses, setMaxUses] = useState(50)
  const [expiryEnabled, setExpiryEnabled] = useState(true)
  const [expirationDate, setExpirationDate] = useState('12/31/2026')
  const [expiryCalendarOpen, setExpiryCalendarOpen] = useState(false)
  const [expiryCalendarMonth, setExpiryCalendarMonth] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1)
  })
  const [activeStatus, setActiveStatus] = useState(true)

  const [records, setRecords] = useState<AccessCodeRecord[]>(SEED_CODES)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<'all' | AccessCodeRole>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | AccessCodeStatus>('all')

  const [revealedCodes, setRevealedCodes] = useState<Record<string, boolean>>({})

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [auditOpen, setAuditOpen] = useState(false)

  const [editUsageOpen, setEditUsageOpen] = useState(false)
  const [editUsageLimit, setEditUsageLimit] = useState('50')
  const [editUnlimitedUses, setEditUnlimitedUses] = useState(false)

  const [extendExpiryOpen, setExtendExpiryOpen] = useState(false)
  const [extendNewExpiry, setExtendNewExpiry] = useState('')
  const [extendNoExpiry, setExtendNoExpiry] = useState(false)
  const [extendQuickSelect, setExtendQuickSelect] = useState<'30' | '90' | 'none' | 'no-expiry'>(
    'none',
  )
  const [extendCalendarOpen, setExtendCalendarOpen] = useState(false)
  const [extendCalendarMonth, setExtendCalendarMonth] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1)
  })

  const [confirmDeactivateId, setConfirmDeactivateId] = useState<string | null>(null)

  const selected = useMemo(
    () => records.find((item) => item.id === selectedId) ?? null,
    [records, selectedId],
  )

  const stats = useMemo(() => {
    return {
      active: records.filter((r) => r.status === 'Active').length,
      used: records.filter((r) => r.status === 'Used').length,
      expired: records.filter((r) => r.status === 'Expired').length,
      total: records.length,
    }
  }, [records])

  const filtered = useMemo(() => {
    const normalized = search.trim().toLowerCase()
    return records.filter((record) => {
      const matchSearch =
        normalized.length === 0 ||
        record.code.toLowerCase().includes(normalized) ||
        maskAccessCode(record.code).toLowerCase().includes(normalized)
      const matchRole = roleFilter === 'all' || record.role === roleFilter
      const matchStatus = statusFilter === 'all' || record.status === statusFilter
      return matchSearch && matchRole && matchStatus
    })
  }, [records, roleFilter, search, statusFilter])

  const openDetails = (id: string) => {
    setSelectedId(id)
    setAuditOpen(false)
    setDetailsOpen(true)
  }

  const closeDetails = () => {
    setDetailsOpen(false)
    setSelectedId(null)
    setAuditOpen(false)
    setEditUsageOpen(false)
    setExtendExpiryOpen(false)
  }

  const openEditUsage = () => {
    if (!selected) return
    setEditUnlimitedUses(false)
    setEditUsageLimit(String(selected.usesLimit || 50))
    setEditUsageOpen(true)
  }

  const openExtendExpiry = () => {
    if (!selected) return
    const current = parseLongDate(selected.expiresAt)
    const initial = current ? formatDateMdy(addDays(current, 30)) : ''
    setExtendNoExpiry(false)
    setExtendQuickSelect('30')
    setExtendNewExpiry(initial)
    setExtendExpiryOpen(true)
  }

  const handleCopy = async (value: string) => {
    const ok = await copyToClipboard(value)
    if (ok) toast.success('Code copied to clipboard.')
    else toast.error('Unable to copy code. Please copy manually.')
  }

  const confirmDeactivate = () => {
    if (!confirmDeactivateId) return
    setRecords((prev) =>
      prev.map((item) =>
        item.id === confirmDeactivateId ? { ...item, status: 'Inactive' } : item,
      ),
    )
    toast.success('Access code deactivated.')
    setConfirmDeactivateId(null)
  }

  const openGenerate = () => {
    setGenerateStep(1)
    setMode('generate')
  }

  const cancelGenerate = () => {
    setMode('list')
  }

  const accessCodePreview =
    codeMode === 'custom' ? customAccessCode : buildAutoAccessCodePreview(generateRole)

  if (mode === 'generate') {
    if (generateStep === 3) {
      const secureCode = generatedCode || accessCodePreview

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
                The access code for {generateRole} has been created and is ready to share.
              </p>

              <div className="mt-7 w-full overflow-hidden rounded-xl border border-border bg-background">
                <div className="flex items-center justify-between border-b border-border bg-muted/20 px-4 py-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Secure Code
                  </p>
                  <StatusPill status={activeStatus ? 'Active' : 'Inactive'} />
                </div>
                <div className="flex items-center justify-between gap-4 px-5 py-5">
                  <p className="font-mono text-3xl font-semibold tracking-widest text-foreground">
                    {secureCode}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-10 w-10"
                    aria-label="Copy secure code"
                    onClick={() => void handleCopy(secureCode)}
                  >
                    <Copy className="h-5 w-5" aria-hidden />
                  </Button>
                </div>
              </div>

              {expiryEnabled ? (
                <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-700">
                  <Clock className="h-4 w-4" aria-hidden />
                  Expires in 24 hours
                </div>
              ) : null}

              <div className="mt-8 w-full space-y-3">
                <Button
                  type="button"
                  className="w-full justify-center gap-2"
                  onClick={() => void handleCopy(secureCode)}
                >
                  <Copy className="h-4 w-4" aria-hidden />
                  Copy Code
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={() => {
                    setGeneratedCode('')
                    setGenerateStep(1)
                  }}
                >
                  Generate Another
                </Button>
                <button
                  type="button"
                  className="mx-auto inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"
                  onClick={cancelGenerate}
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

    return (
      <section aria-label="Generate access code" className="space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
              Generate Access Code
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Create secure entry credentials for students and faculty members.
            </p>
            <div className="mt-4">
              <GenerateStepper step={generateStep} />
            </div>
          </div>
        </header>

        {generateStep === 1 ? (
          <div className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
            <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
              <div>
                <p className="text-sm font-semibold text-foreground">Configuration Details</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Review the configuration settings for this access code before proceeding.
                </p>
              </div>
              <span className="shrink-0 rounded-md border border-border bg-muted/30 px-3 py-1 text-xs font-semibold text-muted-foreground">
                ID: NEW-SESSION
              </span>
            </div>

            <div className="space-y-6 px-6 py-6">
              <div className="grid gap-6 md:grid-cols-2">
                <div>
                  <Label>University Context</Label>
                  <div className="relative mt-2">
                    <Input value={UNIVERSITY_NAME} disabled className="pr-10" />
                    <Lock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  </div>
                </div>

                <div>
                  <Label>User Role</Label>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" className="mt-2 w-full justify-between">
                        <span className="text-sm font-medium">{generateRole}</span>
                        <ChevronDown className="h-4 w-4 opacity-60" aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="start"
                      className="w-[var(--radix-dropdown-menu-trigger-width)]"
                    >
                      {(['Student', 'Faculty', 'Department Head'] as AccessCodeRole[]).map(
                        (role) => (
                          <DropdownMenuItem
                            key={role}
                            onSelect={(event) => {
                              event.preventDefault()
                              setGenerateRole(role)
                            }}
                          >
                            {role}
                          </DropdownMenuItem>
                        ),
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>

              <div className="grid gap-6 md:grid-cols-2">
                <div>
                  <Label>Code Generation Mode</Label>
                  <div className="mt-2 inline-flex overflow-hidden rounded-md border border-border bg-background">
                    <button
                      type="button"
                      onClick={() => setCodeMode('auto')}
                      className={cn(
                        'px-4 py-2 text-xs font-semibold transition-colors',
                        codeMode === 'auto'
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-background text-muted-foreground hover:bg-muted',
                      )}
                    >
                      Auto-generate
                    </button>
                    <button
                      type="button"
                      onClick={() => setCodeMode('custom')}
                      className={cn(
                        'px-4 py-2 text-xs font-semibold transition-colors',
                        codeMode === 'custom'
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-background text-muted-foreground hover:bg-muted',
                      )}
                    >
                      Custom
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Access codes follow a secure pattern to ensure uniqueness.
                  </p>
                </div>

                <div
                  className={cn(codeMode === 'custom' ? 'opacity-100' : 'opacity-0 md:opacity-0')}
                >
                  {codeMode === 'custom' ? (
                    <div className="transition-opacity">
                      <Label>Custom Access Code</Label>
                      <Input
                        value={customAccessCode}
                        onChange={(event) => setCustomAccessCode(event.target.value)}
                        className="mt-2 font-mono"
                      />
                    </div>
                  ) : (
                    <div className="hidden md:block" aria-hidden />
                  )}
                </div>
              </div>

              <div className="grid gap-6 md:grid-cols-2">
                <div>
                  <Label>Max Uses (Redemptions)</Label>
                  <div className="mt-2 flex items-center overflow-hidden rounded-md border border-border bg-background">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-10 w-10 rounded-none"
                      onClick={() => setMaxUses((prev) => Math.max(1, prev - 1))}
                      aria-label="Decrease max uses"
                    >
                      <Minus className="h-4 w-4" aria-hidden />
                    </Button>
                    <div className="flex-1 border-x border-border px-3">
                      <Input
                        value={maxUses}
                        onChange={(event) => {
                          const next = Number(event.target.value)
                          setMaxUses(Number.isFinite(next) ? Math.max(1, next) : 1)
                        }}
                        className="h-10 border-0 px-0 text-center focus-visible:ring-0"
                        type="number"
                        min={1}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-10 w-10 rounded-none"
                      onClick={() => setMaxUses((prev) => Math.min(9999, prev + 1))}
                      aria-label="Increase max uses"
                    >
                      <Plus className="h-4 w-4" aria-hidden />
                    </Button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-4">
                    <Label>Expiration Date</Label>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-muted-foreground">
                        Enable expiry
                      </span>
                      <Switch checked={expiryEnabled} onCheckedChange={setExpiryEnabled} />
                    </div>
                  </div>
                  <div className="relative mt-2">
                    <Input
                      placeholder="mm/dd/yyyy"
                      value={expirationDate}
                      onChange={(event) => setExpirationDate(event.target.value)}
                      disabled={!expiryEnabled}
                      className="pr-10"
                    />
                    <Popover open={expiryCalendarOpen} onOpenChange={setExpiryCalendarOpen}>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          aria-label="Open calendar"
                          disabled={!expiryEnabled}
                          className={cn(
                            'absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 transition-colors',
                            expiryEnabled
                              ? 'text-muted-foreground hover:bg-muted hover:text-foreground'
                              : 'cursor-not-allowed text-muted-foreground/50',
                          )}
                          onClick={() => {
                            if (!expiryEnabled) return
                            const parsed = parseDateMdy(expirationDate)
                            const base = parsed ?? new Date()
                            setExpiryCalendarMonth(new Date(base.getFullYear(), base.getMonth(), 1))
                          }}
                        >
                          <Calendar className="h-4 w-4" aria-hidden />
                        </button>
                      </PopoverTrigger>
                      <PopoverContent
                        align="end"
                        className="w-auto border-0 bg-transparent p-0 shadow-none"
                      >
                        <MiniCalendar
                          month={expiryCalendarMonth}
                          selected={parseDateMdy(expirationDate)}
                          onMonthChange={(next) => setExpiryCalendarMonth(next)}
                          onSelect={(date) => {
                            setExpirationDate(formatDateMdy(date))
                            setExpiryCalendarOpen(false)
                          }}
                        />
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-muted/10 px-4 py-4">
                <div className="flex items-center justify-between gap-6">
                  <div>
                    <p className="text-sm font-semibold text-foreground">Active Status</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Make this code usable immediately upon creation.
                    </p>
                  </div>
                  <Switch checked={activeStatus} onCheckedChange={setActiveStatus} />
                </div>
              </div>

              <div className="flex items-center justify-between">
                <Button type="button" variant="ghost" onClick={cancelGenerate}>
                  Cancel
                </Button>
                <Button type="button" onClick={() => setGenerateStep(2)}>
                  Continue
                </Button>
              </div>
            </div>
          </div>
        ) : generateStep === 2 ? (
          <div className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
            <div className="border-b border-border px-6 py-4">
              <p className="text-sm font-semibold text-foreground">Review Configuration</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Please verify the details below before generating the access code.
              </p>
            </div>

            <div className="space-y-6 px-6 py-6">
              <div className="flex items-start gap-4">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Landmark className="h-5 w-5" aria-hidden />
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Target Institution
                  </p>
                  <p className="mt-1 text-sm font-semibold text-foreground">{UNIVERSITY_NAME}</p>
                </div>
              </div>

              <div className="mx-auto w-full max-w-md rounded-full border border-border bg-background">
                <div className="flex items-center justify-between">
                  <div className="flex items-stretch">
                    <div className="flex items-center rounded-l-full border-r border-border bg-muted/30 px-4 py-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Access Code
                      </p>
                    </div>
                    <div className="flex items-center px-6 py-2">
                      <p className="font-mono text-base font-semibold tracking-widest text-foreground">
                        {accessCodePreview}
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="mr-2 h-9 w-9"
                    aria-label="Copy access code"
                    onClick={() => void handleCopy(accessCodePreview)}
                  >
                    <Copy className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
              </div>

              <div className="grid gap-6 md:grid-cols-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Assigned Role
                  </p>
                  <p className="mt-1 text-sm font-semibold text-foreground">{generateRole}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Valid Until
                  </p>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {expiryEnabled ? formatDateLongMdy(expirationDate) : 'No expiry'}
                  </p>
                </div>
              </div>

              <Separator />

              <div className="grid gap-6 md:grid-cols-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Usage Limit
                  </p>
                  <p className="mt-1 text-sm font-semibold text-foreground">{maxUses} Uses</p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Initial Status
                  </p>
                  <div className="mt-2">
                    <StatusPill status={activeStatus ? 'Active' : 'Inactive'} />
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-md border border-border bg-muted/30 px-4 py-3">
                <Info className="mt-0.5 h-4 w-4 text-muted-foreground" aria-hidden />
                <p className="text-xs text-muted-foreground">
                  This code will be immediately available for redemption upon generation. An audit
                  log entry will be created.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-border px-6 py-4">
              <Button type="button" variant="ghost" onClick={() => setGenerateStep(1)}>
                Back
              </Button>
              <Button
                type="button"
                className="min-w-44"
                onClick={() => {
                  setGeneratedCode(accessCodePreview)
                  setGenerateStep(3)
                }}
              >
                Generate Code
              </Button>
            </div>
          </div>
        ) : null}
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

      <div className="space-y-6">
        <div className="grid gap-4 md:grid-cols-4">
          <SummaryCard label="Active Codes" value={stats.active.toLocaleString()} />
          <SummaryCard label="Used Codes" value={stats.used.toLocaleString()} />
          <SummaryCard label="Expired Codes" value={stats.expired.toLocaleString()} />
          <SummaryCard label="Total Generated" value={stats.total.toLocaleString()} />
        </div>

        <div className="rounded-xl border border-border bg-background p-4 shadow-sm">
          <div className="grid gap-4 md:grid-cols-12 md:items-end">
            <div className="md:col-span-5">
              <Label htmlFor="access-code-search">Search</Label>
              <Input
                id="access-code-search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search access code"
                className="mt-2"
              />
            </div>
            <div className="md:col-span-3">
              <Label>Role</Label>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="mt-2 w-full justify-between">
                    <span className="text-sm font-medium">
                      {roleFilter === 'all' ? 'All Roles' : roleFilter}
                    </span>
                    <ChevronDown className="h-4 w-4 opacity-60" aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-[var(--radix-dropdown-menu-trigger-width)]"
                >
                  {(['all', 'Student', 'Faculty', 'Department Head'] as const).map((role) => (
                    <DropdownMenuItem
                      key={role}
                      onSelect={(event) => {
                        event.preventDefault()
                        setRoleFilter(role)
                      }}
                    >
                      {role === 'all' ? 'All Roles' : role}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div className="md:col-span-3">
              <Label>Status</Label>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="mt-2 w-full justify-between">
                    <span className="text-sm font-medium">
                      {statusFilter === 'all' ? 'All Statuses' : statusFilter}
                    </span>
                    <ChevronDown className="h-4 w-4 opacity-60" aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-[var(--radix-dropdown-menu-trigger-width)]"
                >
                  {(['all', 'Active', 'Used', 'Expired', 'Inactive'] as const).map((status) => (
                    <DropdownMenuItem
                      key={status}
                      onSelect={(event) => {
                        event.preventDefault()
                        setStatusFilter(status)
                      }}
                    >
                      {status === 'all' ? 'All Statuses' : status}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div className="md:col-span-1">
              <Button
                type="button"
                variant="outline"
                className="mt-6 w-full"
                onClick={() => {
                  setSearch('')
                  setRoleFilter('all')
                  setStatusFilter('all')
                }}
              >
                Reset
              </Button>
            </div>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Access Code</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Usage</TableHead>
                <TableHead>Expiration</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((record) => {
                const isRevealed = revealedCodes[record.id] ?? false
                return (
                  <TableRow key={record.id}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-sm font-semibold tracking-wide text-foreground">
                          {isRevealed ? record.code : maskAccessCode(record.code)}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2"
                          onClick={() =>
                            setRevealedCodes((prev) => ({ ...prev, [record.id]: !isRevealed }))
                          }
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
                      <StatusPill status={record.status} />
                    </TableCell>
                    <TableCell>
                      <span className="text-sm font-medium text-foreground">
                        {record.usesCurrent}/{record.usesLimit}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm text-muted-foreground">
                        {record.expiresAt ?? 'No expiry'}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" aria-label="Row actions">
                            <MoreVertical className="h-4 w-4" aria-hidden />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={(event) => {
                              event.preventDefault()
                              openDetails(record.id)
                            }}
                          >
                            View
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={(event) => {
                              event.preventDefault()
                              void handleCopy(record.code)
                            }}
                          >
                            Copy
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-destructive"
                            onSelect={(event) => {
                              event.preventDefault()
                              setConfirmDeactivateId(record.id)
                            }}
                          >
                            Deactivate
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          {filtered.length === 0 ? (
            <div className="border-t border-border p-6 text-center text-sm text-muted-foreground">
              No access codes found.
            </div>
          ) : null}
        </div>
      </div>

      <Dialog
        open={detailsOpen}
        onOpenChange={(open) => (open ? setDetailsOpen(true) : closeDetails())}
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
                {selected ? (
                  <div className="space-y-6">
                    <div>
                      <p className="text-xs font-semibold text-foreground">Secure Access Code</p>
                      <div className="mt-3 flex items-center justify-between gap-3 rounded-md border border-border bg-muted/10 px-4 py-3">
                        <p className="font-mono text-sm font-semibold tracking-widest text-foreground">
                          {revealedCodes[selected.id] ? selected.code : maskSecureCodeDisplay()}
                        </p>
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            aria-label={
                              revealedCodes[selected.id] ? 'Hide access code' : 'Reveal access code'
                            }
                            onClick={() =>
                              setRevealedCodes((prev) => ({
                                ...prev,
                                [selected.id]: !(prev[selected.id] ?? false),
                              }))
                            }
                          >
                            {revealedCodes[selected.id] ? (
                              <EyeOff className="h-4 w-4" aria-hidden />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden />
                            )}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            className="h-8 gap-2"
                            onClick={() => void handleCopy(selected.code)}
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
                            {selected.role}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Created By
                          </p>
                          <p className="mt-1 text-sm font-semibold text-foreground">
                            {selected.createdBy}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Date Created
                          </p>
                          <p className="mt-1 text-sm font-semibold text-foreground">
                            {selected.createdAt}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Expiry Date
                          </p>
                          <p className="mt-1 text-sm font-semibold text-foreground">
                            {selected.expiresAt ?? 'No expiry'}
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
                          {selected.usesCurrent} / {selected.usesLimit}
                        </p>
                      </div>
                      <div className="mt-4">
                        <Progress
                          value={Math.min(
                            100,
                            (selected.usesCurrent / Math.max(1, selected.usesLimit)) * 100,
                          )}
                        />
                        <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
                          <span>{selected.usesCurrent} utilized</span>
                          <span>
                            {Math.max(0, selected.usesLimit - selected.usesCurrent)} remaining
                          </span>
                        </div>
                      </div>
                    </div>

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
                {selected ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full"
                        onClick={openEditUsage}
                      >
                        Edit Limits
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full"
                        onClick={openExtendExpiry}
                      >
                        Extend Expiry
                      </Button>
                    </div>
                    <Button
                      type="button"
                      variant="destructive"
                      className="w-full"
                      onClick={() => setConfirmDeactivateId(selected.id)}
                      disabled={selected.status !== 'Active'}
                    >
                      Deactivate Code
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>

            {auditOpen && selected ? (
              <div className="flex w-full flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-sm sm:w-[360px]">
                <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-5">
                  <div>
                    <p className="text-sm font-semibold text-foreground">Audit Log</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      History for code: {selected.code}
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
                  <div className="space-y-4">
                    {(AUDIT_LOGS[selected.id] ?? []).map((entry) => (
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
                          <span>{entry.timestamp}</span>
                          <span>{entry.actor}</span>
                        </div>
                      </div>
                    ))}
                    {(AUDIT_LOGS[selected.id] ?? []).length === 0 ? (
                      <div className="rounded-lg border border-border bg-muted/10 p-4 text-xs text-muted-foreground">
                        No audit entries available.
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={editUsageOpen} onOpenChange={setEditUsageOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader className="text-left">
            <DialogTitle>Edit Code Usage</DialogTitle>
            <DialogDescription>
              Set the maximum number of times this code can be used.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-6">
            <div className="rounded-xl border border-border bg-background p-4 shadow-sm">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-muted/20">
                    <BarChart3 className="h-5 w-5 text-muted-foreground" aria-hidden />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-foreground">Current code usage</p>
                  </div>
                </div>
                <p className="text-sm font-semibold text-foreground">
                  {selected ? `${selected.usesCurrent} uses` : '—'}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <Label>New Usage Limit</Label>
              <Input
                value={editUsageLimit}
                onChange={(event) => {
                  const next = event.target.value.replace(/[^0-9]/g, '')
                  setEditUsageLimit(next)
                }}
                inputMode="numeric"
                disabled={editUnlimitedUses}
                className={cn(
                  'h-12 text-base font-semibold',
                  editUnlimitedUses ? 'bg-muted/40 text-muted-foreground' : undefined,
                )}
              />
            </div>

            <div className="flex items-start justify-between gap-4 rounded-xl border border-border bg-background p-4">
              <div>
                <p className="text-sm font-semibold text-foreground">Unlimited uses</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Code can be redeemed an infinite number of times
                </p>
              </div>
              <Switch checked={editUnlimitedUses} onCheckedChange={setEditUnlimitedUses} />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-3">
            <Button type="button" variant="outline" onClick={() => setEditUsageOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => {
                toast.success('Changes saved.')
                setEditUsageOpen(false)
              }}
            >
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={extendExpiryOpen} onOpenChange={setExtendExpiryOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader className="text-left">
            <DialogTitle>Extend Expiration Date</DialogTitle>
          </DialogHeader>

          {(() => {
            const currentExpiryDate = selected ? parseLongDate(selected.expiresAt) : null
            const badgeMonth = currentExpiryDate
              ? currentExpiryDate.toLocaleString('en-US', { month: 'short' }).toUpperCase()
              : '—'
            const badgeDay = currentExpiryDate
              ? String(currentExpiryDate.getDate()).padStart(2, '0')
              : '—'
            const currentExpiryLabel = currentExpiryDate
              ? currentExpiryDate.toLocaleDateString('en-US', {
                  month: 'long',
                  day: 'numeric',
                  year: 'numeric',
                })
              : 'No expiry'

            return (
              <div className="space-y-6">
                <div className="rounded-xl border border-border bg-background p-4 shadow-sm">
                  <div className="flex items-center gap-4">
                    <div className="flex h-12 w-12 flex-col items-center justify-center rounded-lg border border-border bg-blue-50 text-blue-700">
                      <span className="text-[10px] font-semibold tracking-wide">{badgeMonth}</span>
                      <span className="text-base font-semibold leading-none">{badgeDay}</span>
                    </div>
                    <div className="flex-1">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Current Expiry
                      </p>
                      <p className="mt-1 text-sm font-semibold text-foreground">
                        {currentExpiryLabel}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>New Expiration Date</Label>
                  <div className="relative">
                    <Popover open={extendCalendarOpen} onOpenChange={setExtendCalendarOpen}>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          aria-label="Open calendar"
                          disabled={extendNoExpiry}
                          className={cn(
                            'absolute left-2.5 top-1/2 -translate-y-1/2 rounded-md p-2 transition-colors',
                            extendNoExpiry
                              ? 'cursor-not-allowed text-muted-foreground/50'
                              : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                          )}
                          onClick={() => {
                            if (extendNoExpiry) return
                            setExtendQuickSelect('none')
                            const parsed = parseDateMdy(extendNewExpiry)
                            const base = parsed ?? currentExpiryDate ?? new Date()
                            setExtendCalendarMonth(new Date(base.getFullYear(), base.getMonth(), 1))
                          }}
                        >
                          <Calendar className="h-4 w-4" aria-hidden />
                        </button>
                      </PopoverTrigger>
                      <PopoverContent
                        align="start"
                        className="w-auto border-0 bg-transparent p-0 shadow-none"
                      >
                        <MiniCalendar
                          month={extendCalendarMonth}
                          selected={parseDateMdy(extendNewExpiry)}
                          onMonthChange={(next) => setExtendCalendarMonth(next)}
                          onSelect={(date) => {
                            setExtendNoExpiry(false)
                            setExtendQuickSelect('none')
                            setExtendNewExpiry(formatDateMdy(date))
                            setExtendCalendarOpen(false)
                          }}
                        />
                      </PopoverContent>
                    </Popover>
                    <Input
                      value={extendNoExpiry ? 'No Expiry' : extendNewExpiry}
                      onChange={(event) => {
                        setExtendNoExpiry(false)
                        setExtendQuickSelect('none')
                        setExtendNewExpiry(event.target.value)
                      }}
                      placeholder="01/30/2025"
                      disabled={extendNoExpiry}
                      className={cn(
                        'h-12 pl-11 text-sm font-semibold',
                        extendNoExpiry ? 'bg-muted/40 text-muted-foreground' : undefined,
                      )}
                      inputMode="numeric"
                    />
                  </div>
                </div>

                <div className="space-y-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Quick Select
                  </p>
                  <div className="grid grid-cols-3 gap-3">
                    <button
                      type="button"
                      className={cn(
                        'h-11 rounded-lg border border-border bg-background text-sm font-semibold text-foreground transition-colors hover:bg-muted',
                        extendQuickSelect === '30' ? 'border-primary bg-primary/10 text-primary' : '',
                      )}
                      onClick={() => {
                        const base = currentExpiryDate ?? new Date()
                        setExtendNoExpiry(false)
                        setExtendQuickSelect('30')
                        setExtendNewExpiry(formatDateMdy(addDays(base, 30)))
                      }}
                    >
                      + 30 Days
                    </button>
                    <button
                      type="button"
                      className={cn(
                        'h-11 rounded-lg border border-border bg-background text-sm font-semibold text-foreground transition-colors hover:bg-muted',
                        extendQuickSelect === '90' ? 'border-primary bg-primary/10 text-primary' : '',
                      )}
                      onClick={() => {
                        const base = currentExpiryDate ?? new Date()
                        setExtendNoExpiry(false)
                        setExtendQuickSelect('90')
                        setExtendNewExpiry(formatDateMdy(addDays(base, 90)))
                      }}
                    >
                      + 90 Days
                    </button>
                    <button
                      type="button"
                      className={cn(
                        'h-11 rounded-lg border border-border bg-background text-sm font-semibold text-foreground transition-colors hover:bg-muted',
                        extendQuickSelect === 'no-expiry'
                          ? 'border-primary bg-primary/10 text-primary'
                          : '',
                      )}
                      onClick={() => {
                        setExtendNoExpiry(true)
                        setExtendQuickSelect('no-expiry')
                        setExtendNewExpiry('')
                      }}
                    >
                      No Expiry
                    </button>
                  </div>
                </div>

                <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-4 text-blue-700">
                  <Info className="mt-0.5 h-5 w-5" aria-hidden />
                  <p className="text-sm">
                    Extending the expiry date will grant users additional time to redeem this access
                    code. All usage limits will remain the same.
                  </p>
                </div>
              </div>
            )
          })()}

          <DialogFooter className="gap-2 sm:gap-3">
            <Button type="button" variant="outline" onClick={() => setExtendExpiryOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              className="gap-2"
              onClick={() => {
                toast.success('Expiry updated.')
                setExtendExpiryOpen(false)
              }}
            >
              Confirm Extension
              <Check className="h-4 w-4" aria-hidden />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={confirmDeactivateId != null}
        onOpenChange={(open) => (!open ? setConfirmDeactivateId(null) : undefined)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Deactivate Access Code</DialogTitle>
            <DialogDescription>
              This access code will no longer be redeemable. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <Separator />
          <DialogFooter className="gap-2 sm:gap-3">
            <Button type="button" variant="outline" onClick={() => setConfirmDeactivateId(null)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={confirmDeactivate}>
              Deactivate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
