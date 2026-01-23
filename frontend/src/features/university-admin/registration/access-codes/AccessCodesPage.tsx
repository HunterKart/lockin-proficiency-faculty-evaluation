import type { JSX } from 'react'
import { useMemo, useState } from 'react'

import { ChevronDown, Copy, Eye, EyeOff, MoreVertical, Plus, ShieldAlert } from 'lucide-react'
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
import { Separator } from '@/components/ui/separator'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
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
  usesCurrent: number
  usesLimit: number
  expiresAt: string | null
  createdAt: string
}

function maskAccessCode(code: string): string {
  const parts = code.split('-')
  if (parts.length >= 3) {
    return `${parts[0]}-••••-${parts[parts.length - 1]}`
  }
  if (code.length <= 6) return `${code.slice(0, 2)}••••`
  return `${code.slice(0, 2)}••••${code.slice(-2)}`
}

async function copyToClipboard(value: string) {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch {
    return false
  }
  return false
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
    <span className={cn('inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold', styles)}>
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

function SummaryCard({
  label,
  value,
}: {
  label: string
  value: string
}): JSX.Element {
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
    usesCurrent: 0,
    usesLimit: 1,
    expiresAt: 'Oct 12, 2024',
    createdAt: 'Sep 01, 2024',
  },
  {
    id: 'ac-2',
    code: 'AC-FAC-0941',
    role: 'Faculty',
    status: 'Active',
    usesCurrent: 0,
    usesLimit: 1,
    expiresAt: 'Dec 20, 2024',
    createdAt: 'Sep 03, 2024',
  },
  {
    id: 'ac-3',
    code: 'AC-STU-0105',
    role: 'Student',
    status: 'Used',
    usesCurrent: 1,
    usesLimit: 1,
    expiresAt: 'Sep 05, 2024',
    createdAt: 'Aug 01, 2024',
  },
  {
    id: 'ac-4',
    code: 'AC-DH-0332',
    role: 'Department Head',
    status: 'Expired',
    usesCurrent: 0,
    usesLimit: 1,
    expiresAt: 'Aug 01, 2024',
    createdAt: 'Jul 01, 2024',
  },
  {
    id: 'ac-5',
    code: 'AC-STU-0774',
    role: 'Student',
    status: 'Active',
    usesCurrent: 0,
    usesLimit: 1,
    expiresAt: 'Nov 15, 2024',
    createdAt: 'Sep 10, 2024',
  },
]

export default function AccessCodesPage(): JSX.Element {
  const [mode, setMode] = useState<'list' | 'generate'>('list')

  const [records, setRecords] = useState<AccessCodeRecord[]>(SEED_CODES)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<'all' | AccessCodeRole>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | AccessCodeStatus>('all')

  const [revealedCodes, setRevealedCodes] = useState<Record<string, boolean>>({})

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)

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
    setDetailsOpen(true)
  }

  const closeDetails = () => {
    setDetailsOpen(false)
    setSelectedId(null)
  }

  const handleCopy = async (value: string) => {
    const ok = await copyToClipboard(value)
    if (ok) toast.success('Code copied to clipboard.')
    else toast.error('Unable to copy code. Please copy manually.')
  }

  const confirmDeactivate = () => {
    if (!confirmDeactivateId) return
    setRecords((prev) =>
      prev.map((item) => (item.id === confirmDeactivateId ? { ...item, status: 'Inactive' } : item)),
    )
    toast.success('Access code deactivated.')
    setConfirmDeactivateId(null)
  }

  if (mode === 'generate') {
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
          </div>
          <Button type="button" variant="outline" onClick={() => setMode('list')}>
            Cancel
          </Button>
        </header>

        <div className="rounded-xl border border-dashed border-border bg-muted/20 p-8 text-center text-sm text-muted-foreground">
          Access Code generation UI (frontend-only) will render here.
        </div>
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
        <Button type="button" className="gap-2" onClick={() => setMode('generate')}>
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
                <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)]">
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
                <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)]">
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

      <Sheet open={detailsOpen} onOpenChange={(open) => (open ? setDetailsOpen(true) : closeDetails())}>
        <SheetContent className="sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>Access Code Details</SheetTitle>
            <SheetDescription>View usage, status, and expiration information.</SheetDescription>
          </SheetHeader>

          {selected ? (
            <div className="space-y-5 px-4">
              <div className="rounded-xl border border-border bg-muted/10 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Access Code
                </p>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <p className="font-mono text-lg font-semibold tracking-widest text-foreground">
                    {revealedCodes[selected.id] ? selected.code : maskAccessCode(selected.code)}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-2"
                    onClick={() =>
                      setRevealedCodes((prev) => ({ ...prev, [selected.id]: !(prev[selected.id] ?? false) }))
                    }
                  >
                    {revealedCodes[selected.id] ? (
                      <EyeOff className="h-4 w-4" aria-hidden />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden />
                    )}
                    {revealedCodes[selected.id] ? 'Hide' : 'Reveal'}
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <RolePill role={selected.role} />
                <StatusPill status={selected.status} />
              </div>

              <Separator />

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Usage</p>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {selected.usesCurrent}/{selected.usesLimit}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Expiration
                  </p>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {selected.expiresAt ?? 'No expiry'}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Created</p>
                  <p className="mt-1 text-sm font-semibold text-foreground">{selected.createdAt}</p>
                </div>
              </div>
            </div>
          ) : (
            <div className="px-4 text-sm text-muted-foreground">No access code selected.</div>
          )}

          <SheetFooter>
            {selected ? (
              <div className="flex w-full flex-col gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full justify-center gap-2"
                  onClick={() => void handleCopy(selected.code)}
                >
                  <Copy className="h-4 w-4" aria-hidden />
                  Copy Code
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  className="w-full justify-center gap-2"
                  onClick={() => setConfirmDeactivateId(selected.id)}
                  disabled={selected.status !== 'Active'}
                >
                  <ShieldAlert className="h-4 w-4" aria-hidden />
                  Deactivate Code
                </Button>
              </div>
            ) : null}
          </SheetFooter>
        </SheetContent>
      </Sheet>

      <Dialog open={confirmDeactivateId != null} onOpenChange={(open) => (!open ? setConfirmDeactivateId(null) : undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Deactivate Access Code</DialogTitle>
            <DialogDescription>
              This access code will no longer be redeemable. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <Separator />
          <DialogFooter className="gap-2 sm:gap-0">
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
