import type { JSX } from 'react'
import { useMemo, useState } from 'react'

import {
  Check,
  CircleAlert,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Loader2,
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
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { usePageBulkSelection } from '@/hooks/use-page-bulk-selection'

type UserRole = 'Student' | 'Faculty' | 'Dept Head' | 'Admin'

type UserRow = {
  id: string
  lastName: string
  firstName: string
  role: UserRole
  department: string
  program: string
}

type UiState = 'loaded' | 'loading' | 'error'

type UserModalMode = 'add' | 'edit'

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

type UserFormState = {
  universityId: string
  role: UserRole
  department: string
  program: string
  lastName: string
  firstName: string
}

type ImportPreviewRow = {
  index: number
  id: string
  lastName: string
  firstName: string
  role: UserRole
  department: string
  program: string
  isValid: boolean
  errorReason?: string
}

const BASE_ROWS: UserRow[] = [
  {
    id: 'UCLM-ADM-001',
    lastName: 'BAUTISTA',
    firstName: 'HELEN',
    role: 'Dept Head',
    department: 'CCS',
    program: '-',
  },
  {
    id: '11537834',
    lastName: 'CREDO',
    firstName: 'JAZEL REESE',
    role: 'Student',
    department: 'SHS',
    program: 'SH',
  },
  {
    id: '3233445',
    lastName: 'TANQUIS',
    firstName: 'JANETTE',
    role: 'Faculty',
    department: 'CCS',
    program: '-',
  },
  {
    id: '23208861',
    lastName: 'SENTE',
    firstName: 'EUGELYN',
    role: 'Student',
    department: 'SHS',
    program: 'CHTM',
  },
  {
    id: '23233457',
    lastName: 'CORTES',
    firstName: 'JUDY LOU',
    role: 'Student',
    department: 'CCS',
    program: 'BSIT',
  },
]

const MOCK_USERS: UserRow[] = Array.from({ length: 24 }, (_, index) => {
  const base = BASE_ROWS[index % BASE_ROWS.length]
  if (index < BASE_ROWS.length) return base
  return {
    ...base,
    id: `${base.id}-${String(index + 1).padStart(2, '0')}`,
  }
})

const ROLE_FILTERS: Array<{ value: UserRole | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'Student', label: 'Student' },
  { value: 'Faculty', label: 'Faculty' },
  { value: 'Dept Head', label: 'Dept Head' },
  { value: 'Admin', label: 'Admin' },
]

const DEPARTMENT_FILTERS: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'CCS', label: 'CCS' },
  { value: 'SHS', label: 'SHS' },
]

const DEPARTMENT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Select department' },
  { value: 'College of Computer Studies', label: 'College of Computer Studies' },
  { value: 'Senior High School', label: 'Senior High School' },
]

const PROGRAM_OPTIONS_BY_DEPARTMENT: Record<string, Array<{ value: string; label: string }>> = {
  'College of Computer Studies': [
    { value: '', label: 'Select program' },
    { value: 'BSIT', label: 'BSIT' },
    { value: 'BSCS', label: 'BSCS' },
  ],
  'Senior High School': [
    { value: '', label: 'Select program' },
    { value: 'SH', label: 'SH' },
  ],
}

const ROLE_OPTIONS: Array<{ value: UserRole; label: string }> = [
  { value: 'Student', label: 'Student' },
  { value: 'Faculty', label: 'Faculty' },
  { value: 'Dept Head', label: 'Dept Head' },
  { value: 'Admin', label: 'Admin' },
]

const IMPORT_PREVIEW_ROWS: ImportPreviewRow[] = [
  {
    index: 1,
    id: 'UCLM-ADM-001',
    lastName: 'BAUTISTA',
    firstName: 'HELEN',
    role: 'Dept Head',
    department: 'CCS',
    program: '-',
    isValid: true,
  },
  {
    index: 2,
    id: '11537834',
    lastName: 'CREDO',
    firstName: 'JAZEL REESE',
    role: 'Student',
    department: 'SHS',
    program: 'SH',
    isValid: true,
  },
  {
    index: 3,
    id: '3233445',
    lastName: 'TANQUIS',
    firstName: 'JANETTE',
    role: 'Faculty',
    department: 'CCS',
    program: '-',
    isValid: true,
  },
  {
    index: 4,
    id: '23435',
    lastName: 'SENTE',
    firstName: 'EUGELYN',
    role: 'Student',
    department: 'SHS',
    program: 'CHTM',
    isValid: false,
    errorReason: 'Invalid format',
  },
  {
    index: 5,
    id: '23233457',
    lastName: 'CORTES',
    firstName: 'JUDY LOU',
    role: 'Student',
    department: 'CCS',
    program: 'BSIT',
    isValid: true,
  },
]

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const val = bytes / 1024 ** idx
  return `${val.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`
}

function isAllowedImportFile(file: File): boolean {
  const name = file.name.toLowerCase()
  return name.endsWith('.csv') || name.endsWith('.xls') || name.endsWith('.xlsx')
}

function downloadTextFile(
  filename: string,
  contents: string,
  type = 'text/plain;charset=utf-8',
): void {
  const blob = new Blob([contents], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function emptyUserForm(): UserFormState {
  return {
    universityId: '',
    role: 'Student',
    department: '',
    program: '',
    lastName: '',
    firstName: '',
  }
}

function formFromRow(row: UserRow): UserFormState {
  return {
    universityId: row.id,
    role: row.role,
    department:
      row.department === 'CCS'
        ? 'College of Computer Studies'
        : row.department === 'SHS'
          ? 'Senior High School'
          : '',
    program: row.program === '-' ? '' : row.program,
    lastName: row.lastName,
    firstName: row.firstName,
  }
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

function RoleBadge({ role }: { role: UserRole }): JSX.Element {
  const classes =
    role === 'Student'
      ? 'bg-sky-500/15 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300'
      : role === 'Faculty'
        ? 'bg-violet-500/15 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300'
        : role === 'Dept Head'
          ? 'bg-orange-500/15 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300'
          : 'bg-muted text-muted-foreground'

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${classes}`}
    >
      {role}
    </span>
  )
}

function FilterMenu<T extends string>(props: {
  label: string
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (next: T) => void
}): JSX.Element {
  const { label, value, options, onChange } = props
  const selected = options.find((o) => o.value === value)?.label ?? 'All'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" className="h-9 gap-1">
          <span className="text-muted-foreground">{label}:</span>
          <span className="text-foreground">{selected}</span>
          <ChevronDown className="ml-1 size-4 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {options.map((o) => (
          <DropdownMenuItem key={o.value} onSelect={() => onChange(o.value)}>
            {o.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function SkeletonRows({ count }: { count: number }): JSX.Element {
  return (
    <>
      {Array.from({ length: count }, (_, idx) => (
        <TableRow key={`sk-${idx}`} className="animate-pulse">
          <TableCell>
            <div className="size-4 rounded bg-muted" />
          </TableCell>
          <TableCell>
            <div className="h-4 w-28 rounded bg-muted" />
          </TableCell>
          <TableCell>
            <div className="h-4 w-24 rounded bg-muted" />
          </TableCell>
          <TableCell>
            <div className="h-4 w-24 rounded bg-muted" />
          </TableCell>
          <TableCell>
            <div className="h-6 w-20 rounded-full bg-muted" />
          </TableCell>
          <TableCell>
            <div className="h-4 w-16 rounded bg-muted" />
          </TableCell>
          <TableCell>
            <div className="h-4 w-16 rounded bg-muted" />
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

export default function UsersPage(): JSX.Element {
  const uiState: UiState = 'loaded'

  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<UserRole | 'all'>('all')
  const [departmentFilter, setDepartmentFilter] = useState<string>('all')
  const [page, setPage] = useState(1)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<UserRow | null>(null)

  const [userModalOpen, setUserModalOpen] = useState(false)
  const [userModalMode, setUserModalMode] = useState<UserModalMode>('add')
  const [userForm, setUserForm] = useState<UserFormState>(() => emptyUserForm())
  const [savePending, setSavePending] = useState(false)
  const [showValidation, setShowValidation] = useState(false)

  const [importOpen, setImportOpen] = useState(false)
  const [importStep, setImportStep] = useState<ImportStep>('upload')
  const [importDragging, setImportDragging] = useState(false)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importValidation, setImportValidation] = useState<ImportValidationState>({
    status: 'idle',
  })
  const [importPending, setImportPending] = useState(false)

  const pageSize = 5

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    return MOCK_USERS.filter((row) => {
      if (roleFilter !== 'all' && row.role !== roleFilter) return false
      if (departmentFilter !== 'all' && row.department !== departmentFilter) return false
      if (!query) return true
      return (
        row.id.toLowerCase().includes(query) ||
        row.firstName.toLowerCase().includes(query) ||
        row.lastName.toLowerCase().includes(query)
      )
    })
  }, [departmentFilter, roleFilter, search])

  const totalResults = filtered.length
  const totalPages = Math.max(1, Math.ceil(totalResults / pageSize))
  const safePage = Math.min(page, totalPages)

  const pageItems = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, safePage])

  const pageItemIds = useMemo(() => pageItems.map((row) => row.id), [pageItems])
  const bulkSelection = usePageBulkSelection(pageItemIds, { disabled: uiState !== 'loaded' })

  const rangeLabel = useMemo(() => {
    if (totalResults === 0) return 'Showing 0 results'
    const from = (safePage - 1) * pageSize + 1
    const to = Math.min(safePage * pageSize, totalResults)
    return `Showing ${from} to ${to} of ${totalResults} results`
  }, [safePage, totalResults])

  const resetToFirstPage = () => setPage(1)

  const openDelete = (row: UserRow) => {
    setDeleteTarget(row)
    setDeleteOpen(true)
  }

  const openAddUser = () => {
    setUserModalMode('add')
    setUserForm(emptyUserForm())
    setShowValidation(false)
    setSavePending(false)
    setUserModalOpen(true)
  }

  const openEditUser = (row: UserRow) => {
    setUserModalMode('edit')
    setUserForm(formFromRow(row))
    setShowValidation(false)
    setSavePending(false)
    setUserModalOpen(true)
  }

  const programOptions = useMemo(() => {
    return (
      PROGRAM_OPTIONS_BY_DEPARTMENT[userForm.department] ?? [{ value: '', label: 'Select program' }]
    )
  }, [userForm.department])

  const openImportUsers = () => {
    setImportOpen(true)
    setImportStep('upload')
    setImportFile(null)
    setImportDragging(false)
    setImportPending(false)
    setImportValidation({ status: 'idle' })
  }

  const clearImportFile = () => {
    setImportFile(null)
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
          importFile.name.toLowerCase().includes('fall')
        setImportValidation({ status: 'validated', totalRows: 150, invalidRows: hasErrors ? 1 : 0 })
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

  const requiredErrors = useMemo(() => {
    const errors: Partial<Record<keyof UserFormState, string>> = {}
    if (!userForm.universityId.trim()) errors.universityId = 'University ID is required.'
    if (!userForm.role) errors.role = 'User role is required.'
    if (!userForm.department) errors.department = 'Department is required.'
    if (!userForm.program) errors.program = 'Program is required.'
    if (!userForm.lastName.trim()) errors.lastName = 'Last name is required.'
    if (!userForm.firstName.trim()) errors.firstName = 'First name is required.'
    return errors
  }, [userForm])

  const canSubmit = Object.keys(requiredErrors).length === 0 && !savePending

  const confirmDelete = () => {
    setDeleteOpen(false)
    setDeleteTarget(null)
  }

  return (
    <section aria-label="University setup users management" className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground">
            UNIVERSITY SET UP
          </p>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">User Management</h2>
          <p className="text-sm text-muted-foreground">
            Manage faculty, students, and staff accounts across departments.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={openImportUsers}>
            <Upload className="mr-2 size-4" />
            Import CSV
          </Button>
          <Button size="sm" onClick={openAddUser}>
            <Plus className="mr-2 size-4" />
            Add User
          </Button>
        </div>
      </header>

      <div className="rounded-xl border border-border bg-background p-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-sm">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                resetToFirstPage()
              }}
              placeholder="Search by name, email, or ID..."
              aria-label="Search users"
              className="h-9 pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <FilterMenu
              label="Role"
              value={roleFilter}
              options={ROLE_FILTERS}
              onChange={(next) => {
                setRoleFilter(next)
                resetToFirstPage()
              }}
            />
            <FilterMenu
              label="Department"
              value={departmentFilter}
              options={DEPARTMENT_FILTERS}
              onChange={(next) => {
                setDepartmentFilter(next)
                resetToFirstPage()
              }}
            />
            <Button
              size="icon"
              variant="outline"
              className="h-9 w-9"
              aria-label="More filters"
              onClick={() => undefined}
            >
              <SlidersHorizontal className="size-4" />
            </Button>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">
                <input
                  ref={bulkSelection.selectAllRef}
                  type="checkbox"
                  className="size-4 rounded border-border align-middle"
                  aria-label="Select all"
                  checked={bulkSelection.allSelectedOnPage}
                  disabled={bulkSelection.headerDisabled}
                  onChange={(e) => {
                    bulkSelection.toggleAllOnPage(e.currentTarget.checked)
                  }}
                />
              </TableHead>
              <TableHead className="text-xs font-semibold text-primary">ID</TableHead>
              <TableHead className="text-xs font-semibold text-primary">LAST NAME</TableHead>
              <TableHead className="text-xs font-semibold text-primary">FIRST NAME</TableHead>
              <TableHead className="text-xs font-semibold text-primary">ROLE</TableHead>
              <TableHead className="text-xs font-semibold text-primary">DEPARTMENT</TableHead>
              <TableHead className="text-xs font-semibold text-primary">PROGRAM</TableHead>
              <TableHead className="text-right text-xs font-semibold text-primary">
                ACTION
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {uiState === 'loading' ? (
              <SkeletonRows count={5} />
            ) : uiState === 'error' ? (
              <TableRow>
                <TableCell colSpan={8} className="p-6 text-center text-sm text-destructive">
                  Unable to load users.
                </TableCell>
              </TableRow>
            ) : pageItems.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="p-6 text-center text-sm text-muted-foreground">
                  No matching users found.
                </TableCell>
              </TableRow>
            ) : (
              pageItems.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <input
                      type="checkbox"
                      className="size-4 rounded border-border align-middle"
                      aria-label={`Select user ${row.id}`}
                      checked={bulkSelection.selectedIds.has(row.id)}
                      onChange={(e) => {
                        bulkSelection.toggleOne(row.id, e.currentTarget.checked)
                      }}
                    />
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{row.id}</TableCell>
                  <TableCell className="font-medium text-foreground">{row.lastName}</TableCell>
                  <TableCell className="font-medium text-foreground">{row.firstName}</TableCell>
                  <TableCell>
                    <RoleBadge role={row.role} />
                  </TableCell>
                  <TableCell className="text-muted-foreground">{row.department}</TableCell>
                  <TableCell className="text-muted-foreground">{row.program}</TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`Edit user ${row.id}`}
                        onClick={() => openEditUser(row)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`Delete user ${row.id}`}
                        onClick={() => openDelete(row)}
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

        <div className="flex flex-col gap-3 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">{rangeLabel}</p>
          <div className="flex items-center justify-end gap-1">
            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
            >
              <ChevronLeft className="size-4" />
            </Button>

            {[1, 2, 3]
              .filter((p) => p <= totalPages)
              .map((p) => (
                <Button
                  key={p}
                  size="icon"
                  variant={p === safePage ? 'default' : 'outline'}
                  className="h-8 w-8"
                  onClick={() => setPage(p)}
                  aria-label={`Page ${p}`}
                >
                  {p}
                </Button>
              ))}

            {totalPages > 3 && <span className="px-1 text-xs text-muted-foreground">…</span>}

            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Next page"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      </div>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete user?</DialogTitle>
            <DialogDescription>
              This is a soft delete. You can restore this user later from archived records.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
            <p className="font-medium text-foreground">{deleteTarget?.id}</p>
            <p className="text-muted-foreground">
              {deleteTarget?.lastName}, {deleteTarget?.firstName}
            </p>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={confirmDelete}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={userModalOpen}
        onOpenChange={(next) => {
          if (!next) {
            setSavePending(false)
            setShowValidation(false)
          }
          setUserModalOpen(next)
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{userModalMode === 'edit' ? 'Edit User' : 'Add New User'}</DialogTitle>
            <DialogDescription>
              {userModalMode === 'edit'
                ? 'Enter the details of the user you want to modify.'
                : 'Enter the details of the user you want to add to the system.'}
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="universityId">
                University ID <span className="text-destructive">*</span>
              </Label>
              <Input
                id="universityId"
                value={userForm.universityId}
                onChange={(e) => setUserForm((prev) => ({ ...prev, universityId: e.target.value }))}
              />
              {showValidation && requiredErrors.universityId && (
                <p className="text-xs text-destructive">{requiredErrors.universityId}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="role">
                User Role <span className="text-destructive">*</span>
              </Label>
              <SelectField
                id="role"
                value={userForm.role}
                onChange={(next) => setUserForm((prev) => ({ ...prev, role: next as UserRole }))}
                options={ROLE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
              />
              {showValidation && requiredErrors.role && (
                <p className="text-xs text-destructive">{requiredErrors.role}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="department">
                Department <span className="text-destructive">*</span>
              </Label>
              <SelectField
                id="department"
                value={userForm.department}
                onChange={(next) =>
                  setUserForm((prev) => ({
                    ...prev,
                    department: next,
                    program: '',
                  }))
                }
                options={DEPARTMENT_OPTIONS}
              />
              {showValidation && requiredErrors.department && (
                <p className="text-xs text-destructive">{requiredErrors.department}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="program">
                Program <span className="text-destructive">*</span>
              </Label>
              <SelectField
                id="program"
                value={userForm.program}
                disabled={!userForm.department}
                onChange={(next) => setUserForm((prev) => ({ ...prev, program: next }))}
                options={programOptions}
              />
              {showValidation && requiredErrors.program && (
                <p className="text-xs text-destructive">{requiredErrors.program}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="lastName">
                Last Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="lastName"
                value={userForm.lastName}
                onChange={(e) => setUserForm((prev) => ({ ...prev, lastName: e.target.value }))}
              />
              {showValidation && requiredErrors.lastName && (
                <p className="text-xs text-destructive">{requiredErrors.lastName}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="firstName">
                First Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="firstName"
                value={userForm.firstName}
                onChange={(e) => setUserForm((prev) => ({ ...prev, firstName: e.target.value }))}
              />
              {showValidation && requiredErrors.firstName && (
                <p className="text-xs text-destructive">{requiredErrors.firstName}</p>
              )}
            </div>
          </div>

          <DialogFooter className="sm:justify-between">
            <Button variant="ghost" onClick={() => setUserModalOpen(false)} disabled={savePending}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (!canSubmit) {
                  setShowValidation(true)
                  return
                }
                setSavePending(true)
                window.setTimeout(() => {
                  setSavePending(false)
                  setUserModalOpen(false)
                }, 650)
              }}
              disabled={!canSubmit}
            >
              {savePending && <Loader2 className="mr-2 size-4 animate-spin" />}
              {userModalMode === 'edit' ? 'Save Changes' : 'Continue'}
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
        <DialogContent className={importStep === 'complete' ? 'sm:max-w-md' : 'sm:max-w-3xl'}>
          {importStep === 'upload' ? (
            <>
              <DialogHeader>
                <DialogTitle>Import Users</DialogTitle>
                <DialogDescription>
                  Upload your CSV or XLSX file to begin the onboarding process.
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
                        'import-users-file',
                      ) as HTMLInputElement | null
                      input?.click()
                    }}
                    onClick={() => {
                      const input = document.getElementById(
                        'import-users-file',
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
                  id="import-users-file"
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
                        'university_users_template.csv',
                        'id,last_name,first_name,role,department,program\n',
                        'text/csv;charset=utf-8',
                      )
                    }
                  >
                    Download Template
                    <Download className="ml-2 size-4" />
                  </Button>
                </div>
              </div>

              <DialogFooter className="sm:justify-between">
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
              <DialogHeader>
                <DialogTitle>Import Users</DialogTitle>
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
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-10 text-xs font-semibold text-primary">
                            #
                          </TableHead>
                          <TableHead className="text-xs font-semibold text-primary">ID</TableHead>
                          <TableHead className="text-xs font-semibold text-primary">
                            LAST NAME
                          </TableHead>
                          <TableHead className="text-xs font-semibold text-primary">
                            FIRST NAME
                          </TableHead>
                          <TableHead className="text-xs font-semibold text-primary">ROLE</TableHead>
                          <TableHead className="text-xs font-semibold text-primary">
                            DEPARTMENT
                          </TableHead>
                          <TableHead className="text-xs font-semibold text-primary">
                            PROGRAM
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
                                  r.id
                                ) : (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <span className="inline-flex cursor-help items-center gap-2">
                                        {r.id}
                                        <span className="inline-flex items-center rounded-full bg-destructive/15 px-2 py-0.5 text-[10px] font-semibold text-destructive">
                                          Invalid Format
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
                                {r.lastName}
                              </TableCell>
                              <TableCell className="font-medium text-foreground">
                                {r.firstName}
                              </TableCell>
                              <TableCell>
                                <RoleBadge role={r.role} />
                              </TableCell>
                              <TableCell className="text-muted-foreground">
                                {r.department}
                              </TableCell>
                              <TableCell className="text-muted-foreground">{r.program}</TableCell>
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

                    <div className="flex items-center justify-between border-t border-border px-4 py-3">
                      <p className="text-xs text-muted-foreground">Showing 1 to 5 of 24 results</p>
                      <div className="flex items-center gap-1">
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-8 w-8"
                          disabled
                          aria-label="Previous"
                        >
                          <ChevronLeft className="size-4" />
                        </Button>
                        <Button size="icon" className="h-8 w-8" disabled aria-label="Page 1">
                          1
                        </Button>
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-8 w-8"
                          disabled
                          aria-label="Page 2"
                        >
                          2
                        </Button>
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-8 w-8"
                          disabled
                          aria-label="Page 3"
                        >
                          3
                        </Button>
                        <span className="px-1 text-xs text-muted-foreground">…</span>
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-8 w-8"
                          disabled
                          aria-label="Next"
                        >
                          <ChevronRight className="size-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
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
                    Process Valid Rows Only
                  </Button>
                </div>
              </div>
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
                      ? `${importValidation.totalRows - importValidation.invalidRows} users successfully imported.`
                      : 'Users successfully imported.'}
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
                          'import_users_error_report.csv',
                          'row,id,error\n4,23435,Invalid format\n',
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
                <Button
                  className="w-full"
                  onClick={() => {
                    setImportOpen(false)
                    setImportStep('upload')
                    setImportFile(null)
                    setImportValidation({ status: 'idle' })
                  }}
                >
                  Go to User List
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}
