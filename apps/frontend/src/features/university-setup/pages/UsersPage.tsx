import type { JSX, KeyboardEvent } from 'react'
import { useEffect, useMemo, useState } from 'react'

import axios from 'axios'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ChevronLeft,
  Download,
  FileSpreadsheet,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'

import {
  analyzeUniversitySetupUsersImport,
  applyUniversitySetupUsersImport,
  createUniversitySetupUser,
  downloadUniversityUsersTemplate,
  listUniversitySetupUsers,
  softDeleteUniversitySetupUser,
  type UniversitySetupUsersImportAnalyzeResponse,
  updateUniversitySetupUser,
  type UniversitySetupUser,
  type UniversitySetupUsersResponse,
} from '@/api/university-admin/users'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { StatusFilterDropdown } from '@/components/common/StatusFilterDropdown'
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
import { SelectField, type SelectFieldOption } from '@/components/ui/select-field'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  getUniversitySetupImportHelperText,
  validateUniversitySetupImportFile,
} from '@/features/university-setup/import-file-limits'
import { UniversitySetupImportGuidanceCard } from '@/features/university-setup/components/UniversitySetupImportGuidanceCard'
import {
  UniversitySetupImportIssueSummary,
  type UniversitySetupImportIssueRow,
} from '@/features/university-setup/components/UniversitySetupImportIssueSummary'
import { useImportReviewPagination } from '@/features/university-setup/components/useImportReviewPagination'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { usePageBulkSelection } from '@/hooks/use-page-bulk-selection'
import { cn } from '@/lib/utils'

const QUERY_KEY = ['university-setup', 'users']
const PAGE_SIZE_OPTIONS = [5, 10, 25]
const NO_DEPARTMENT_VALUE = '__no_department__'
const NO_PROGRAM_VALUE = '__none__'

type UserModalMode = 'add' | 'edit'

type UserFormState = {
  schoolId: string
  role: string
  departmentId: string
  programId: string
  lastName: string
  firstName: string
  middleName: string
}

type ImportStep = 'select' | 'analyze'
type ImportDuplicateMode = 'replace' | 'skip'

type ImportState = {
  open: boolean
  step: ImportStep
  file: File | null
  duplicateMode: ImportDuplicateMode
  analysis: UniversitySetupUsersImportAnalyzeResponse | null
  error: string | null
}

function emptyUserForm(): UserFormState {
  return {
    schoolId: '',
    role: 'student',
    departmentId: NO_DEPARTMENT_VALUE,
    programId: NO_PROGRAM_VALUE,
    lastName: '',
    firstName: '',
    middleName: '',
  }
}

function userFormFromRow(user: UniversitySetupUser): UserFormState {
  return {
    schoolId: user.schoolId,
    role: user.role,
    departmentId: user.departmentId != null ? String(user.departmentId) : NO_DEPARTMENT_VALUE,
    programId: user.programId != null ? String(user.programId) : NO_PROGRAM_VALUE,
    lastName: user.lastName,
    firstName: user.firstName,
    middleName: user.middleName ?? '',
  }
}

function emptyImportState(): ImportState {
  return {
    open: false,
    step: 'select',
    file: null,
    duplicateMode: 'replace',
    analysis: null,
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

function roleLabel(role: string): string {
  if (role === 'student') return 'Student'
  if (role === 'faculty') return 'Faculty'
  if (role === 'department_head') return 'Dept Head'
  return role
}

function roleBadgeClasses(role: string): string {
  if (role === 'student') return 'bg-sky-500/15 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300'
  if (role === 'faculty')
    return 'bg-violet-500/15 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300'
  if (role === 'department_head')
    return 'bg-orange-500/15 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300'
  return 'bg-muted text-muted-foreground'
}

function UserRoleBadge({ role }: { role: string }): JSX.Element {
  return (
    <Badge className={roleBadgeClasses(role)} variant="outline">
      {roleLabel(role)}
    </Badge>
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
            <div className="h-4 w-24 rounded bg-muted" />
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
            <div className="h-4 w-24 rounded bg-muted" />
          </TableCell>
          <TableCell>
            <div className="h-4 w-20 rounded bg-muted" />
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
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 250)
  const [roleFilter, setRoleFilter] = useState<string>('all')
  const [departmentFilter, setDepartmentFilter] = useState<string>('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const [userModalOpen, setUserModalOpen] = useState(false)
  const [userModalMode, setUserModalMode] = useState<UserModalMode>('add')
  const [editingUserId, setEditingUserId] = useState<number | null>(null)
  const [userForm, setUserForm] = useState<UserFormState>(emptyUserForm)
  const [showValidation, setShowValidation] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<UniversitySetupUser | null>(null)
  const [importState, setImportState] = useState<ImportState>(emptyImportState)
  const [importDragging, setImportDragging] = useState(false)

  const usersQuery = useQuery({
    queryKey: QUERY_KEY,
    queryFn: listUniversitySetupUsers,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  })

  const users = useMemo(() => usersQuery.data?.users ?? [], [usersQuery.data?.users])
  const meta = usersQuery.data?.meta
  const roles = useMemo(() => meta?.roles ?? [], [meta?.roles])
  const departments = useMemo(() => meta?.departments ?? [], [meta?.departments])
  const programs = useMemo(() => meta?.programs ?? [], [meta?.programs])

  const refreshUsers = async (): Promise<UniversitySetupUsersResponse> => {
    const result = await queryClient.invalidateQueries({ queryKey: QUERY_KEY })
    void result
    return queryClient.fetchQuery({ queryKey: QUERY_KEY, queryFn: listUniversitySetupUsers })
  }

  const programsForDepartment = useMemo(() => {
    const departmentId = Number(userForm.departmentId)
    if (!Number.isInteger(departmentId) || departmentId <= 0) return []
    return programs.filter((program) => program.departmentId === departmentId)
  }, [programs, userForm.departmentId])

  const roleFilterOptions = useMemo(
    () => [
      { value: 'all', label: 'All' },
      ...roles.map((role) => ({ value: role.name, label: role.label })),
    ],
    [roles],
  )

  const departmentFilterOptions = useMemo(
    () => [
      { value: 'all', label: 'All' },
      ...departments.map((department) => ({
        value: String(department.id),
        label: department.shortName ?? department.name,
      })),
    ],
    [departments],
  )

  const roleOptions: SelectFieldOption[] = roles.map((role) => ({
    value: role.name,
    label: role.label,
  }))

  const departmentOptions: SelectFieldOption[] = [
    { value: NO_DEPARTMENT_VALUE, label: 'None' },
    ...departments.map((department) => ({
      value: String(department.id),
      label: department.name,
    })),
  ]

  const programOptions: SelectFieldOption[] = [
    { value: NO_PROGRAM_VALUE, label: 'None' },
    ...programsForDepartment.map((program) => ({
      value: String(program.id),
      label: `${program.name} (${program.programCode})`,
    })),
  ]

  const filteredUsers = useMemo(() => {
    const term = debouncedSearch.trim().toLowerCase()
    return users.filter((user) => {
      if (roleFilter !== 'all' && user.role !== roleFilter) return false
      if (departmentFilter !== 'all' && String(user.departmentId) !== departmentFilter) return false
      if (!term) return true
      const haystacks = [
        user.schoolId,
        user.username,
        user.firstName,
        user.lastName,
        roleLabel(user.role),
        user.departmentName ?? '',
        user.programName ?? '',
      ]
      return haystacks.some((value) => value.toLowerCase().includes(term))
    })
  }, [debouncedSearch, departmentFilter, roleFilter, users])

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, roleFilter, departmentFilter])

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pageItems = filteredUsers.slice((safePage - 1) * pageSize, safePage * pageSize)
  const bulkSelection = usePageBulkSelection(
    pageItems.map((user) => String(user.id)),
    { disabled: usersQuery.isLoading || usersQuery.isError },
  )
  const importAnalysis = importState.analysis
  const importHasBlockingErrors =
    importAnalysis != null &&
    (importAnalysis.errorCount > 0 || importAnalysis.globalErrors.length > 0)
  const importErrorRows = useMemo<UniversitySetupImportIssueRow[]>(
    () =>
      (importAnalysis?.rows ?? [])
        .filter((row) => row.status === 'error')
        .map((row) => ({
          rowNumber: row.rowNumber,
          status: 'error' as const,
          messages: row.messages,
        })),
    [importAnalysis],
  )
  const importReviewPagination = useImportReviewPagination({
    items: importAnalysis?.rows ?? [],
    resetKey: importAnalysis,
  })

  const requiresProgram = userForm.role === 'student'
  const requiredErrors = useMemo(() => {
    const errors: Partial<Record<keyof UserFormState, string>> = {}
    if (!userForm.schoolId.trim()) errors.schoolId = 'School ID is required.'
    if (!userForm.role) errors.role = 'User role is required.'
    if (requiresProgram && userForm.departmentId === NO_DEPARTMENT_VALUE) {
      errors.departmentId = 'Department is required for students.'
    }
    if (requiresProgram && (!userForm.programId || userForm.programId === NO_PROGRAM_VALUE)) {
      errors.programId = 'Program is required for students.'
    }
    if (!userForm.lastName.trim()) errors.lastName = 'Last name is required.'
    if (!userForm.firstName.trim()) errors.firstName = 'First name is required.'
    return errors
  }, [requiresProgram, userForm])

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        schoolId: userForm.schoolId.trim(),
        role: userForm.role,
        departmentId:
          userForm.departmentId !== NO_DEPARTMENT_VALUE ? Number(userForm.departmentId) : null,
        programId:
          requiresProgram && userForm.programId !== NO_PROGRAM_VALUE
            ? Number(userForm.programId)
            : null,
        firstName: userForm.firstName.trim(),
        lastName: userForm.lastName.trim(),
        middleName: userForm.middleName.trim() || null,
      }
      if (userModalMode === 'edit' && editingUserId != null) {
        return updateUniversitySetupUser(editingUserId, payload)
      }
      return createUniversitySetupUser(payload)
    },
    onSuccess: async () => {
      await refreshUsers()
      toast.success(userModalMode === 'edit' ? 'User updated.' : 'User created.')
      setUserModalOpen(false)
      setEditingUserId(null)
      setShowValidation(false)
      setUserForm(emptyUserForm())
    },
    onError: (error) => {
      const fallback =
        userModalMode === 'edit' ? 'Unable to update user.' : 'Unable to create user.'
      toast.error(resolveApiErrorMessage(error, fallback))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (deleteTarget == null) return
      await softDeleteUniversitySetupUser(deleteTarget.id)
    },
    onSuccess: async () => {
      await refreshUsers()
      toast.success('User deleted.')
      setDeleteOpen(false)
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(resolveApiErrorMessage(error, 'Unable to delete user.'))
    },
  })

  const analyzeImportMutation = useMutation({
    mutationFn: async () => {
      if (importState.file == null) {
        throw new Error('Choose a CSV file to analyze.')
      }
      const validation = validateUniversitySetupImportFile('users', importState.file)
      if (!validation.ok) {
        throw new Error(validation.error)
      }
      return analyzeUniversitySetupUsersImport(importState.file)
    },
    onSuccess: (analysis) => {
      setImportState((current) => ({
        ...current,
        step: 'analyze',
        analysis,
        error: null,
      }))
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
      const analysis = importState.analysis
      if (analysis == null) {
        throw new Error('Analyze the CSV file before importing.')
      }
      return applyUniversitySetupUsersImport({
        duplicateMode: importState.duplicateMode,
        rows: analysis.rows.map((row) => ({
          rowNumber: row.rowNumber,
          role: row.role,
          schoolId: row.schoolId,
          lastName: row.lastName,
          firstName: row.firstName,
          middleName: row.middleName,
          departmentAlias: row.departmentAlias,
          programCode: row.programCode,
          assignAsDepartmentHead: row.assignAsDepartmentHead,
        })),
      })
    },
    onSuccess: async (summary) => {
      await refreshUsers()
      toast.success(
        [
          `${summary.usersCreated} users created`,
          `${summary.usersUpdated} updated`,
          `${summary.usersSkipped} skipped`,
          `${summary.departmentHeadAssignmentsApplied} department-head assignments applied`,
        ].join(' • '),
      )
      setImportState(emptyImportState())
      setImportDragging(false)
    },
    onError: (error) => {
      const fallback = error instanceof Error ? error.message : 'Unable to apply the import.'
      toast.error(resolveApiErrorMessage(error, fallback))
    },
  })

  function openAddUser(): void {
    setUserModalMode('add')
    setEditingUserId(null)
    setUserForm(emptyUserForm())
    setShowValidation(false)
    setUserModalOpen(true)
  }

  function openEditUser(user: UniversitySetupUser): void {
    setUserModalMode('edit')
    setEditingUserId(user.id)
    setUserForm(userFormFromRow(user))
    setShowValidation(false)
    setUserModalOpen(true)
  }

  function openDelete(user: UniversitySetupUser): void {
    setDeleteTarget(user)
    setDeleteOpen(true)
  }

  function selectImportFile(file: File | null): void {
    setImportDragging(false)
    if (file == null) {
      setImportState((current) => ({
        ...current,
        file: null,
        analysis: null,
        step: 'select',
        error: null,
      }))
      return
    }
    const validation = validateUniversitySetupImportFile('users', file)
    if (!validation.ok) {
      setImportState((current) => ({
        ...current,
        file: null,
        analysis: null,
        step: 'select',
        error: validation.error,
      }))
      return
    }
    setImportState((current) => ({
      ...current,
      file,
      analysis: null,
      step: 'select',
      error: null,
    }))
  }

  function handleImportDropzoneKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    ;(document.getElementById('users-import-file') as HTMLInputElement | null)?.click()
  }

  return (
    <section aria-label="University setup users management" className="space-y-6">
      <PageSectionIntro
        eyebrow="University Setup"
        title="Users"
        description="Manage faculty, students, and department-head records backed by your university tenant data."
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => setImportState((current) => ({ ...current, open: true }))}
            >
              <Upload className="mr-2 size-4" />
              Import
            </Button>
            <Button onClick={openAddUser}>
              <Plus className="mr-2 size-4" />
              Add user
            </Button>
          </>
        }
      />

      <FiltersToolbar
        search={
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by name, username, or ID"
              aria-label="Search users"
              className="pl-9"
            />
          </div>
        }
        filters={
          <>
            <StatusFilterDropdown
              value={roleFilter}
              options={roleFilterOptions}
              allValue="all"
              onValueChange={setRoleFilter}
              triggerPlaceholder="Filter by Role"
              allOptionLabel="All roles"
              ariaLabel="Filter users by role"
            />
            <StatusFilterDropdown
              value={departmentFilter}
              options={departmentFilterOptions}
              allValue="all"
              onValueChange={setDepartmentFilter}
              triggerPlaceholder="Filter by Department"
              allOptionLabel="All departments"
              ariaLabel="Filter users by department"
            />
          </>
        }
      />

      {usersQuery.isLoading ? (
        <div className="flex min-h-64 items-center justify-center rounded-xl border border-border bg-card">
          <Loader2 className="mr-3 h-5 w-5 animate-spin" />
          Loading users...
        </div>
      ) : usersQuery.isError ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive">
          {resolveApiErrorMessage(usersQuery.error, 'Unable to load users.')}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12">
                  <Checkbox
                    ref={bulkSelection.selectAllRef}
                    aria-label="Select all"
                    checked={bulkSelection.allSelectedOnPage}
                    disabled={bulkSelection.headerDisabled}
                    onChange={(event) => bulkSelection.toggleAllOnPage(event.currentTarget.checked)}
                  />
                </TableHead>
                <TableHead>ID</TableHead>
                <TableHead>Last Name</TableHead>
                <TableHead>First Name</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Program</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {usersQuery.isFetching ? (
                <SkeletonRows count={Math.min(pageSize, 5)} />
              ) : pageItems.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="p-6 text-center text-sm text-muted-foreground">
                    No matching users found.
                  </TableCell>
                </TableRow>
              ) : (
                pageItems.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell>
                      <Checkbox
                        aria-label={`Select user ${user.schoolId}`}
                        checked={bulkSelection.selectedIds.has(String(user.id))}
                        onChange={(event) =>
                          bulkSelection.toggleOne(String(user.id), event.currentTarget.checked)
                        }
                      />
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{user.schoolId}</TableCell>
                    <TableCell className="font-medium text-foreground">{user.lastName}</TableCell>
                    <TableCell className="font-medium text-foreground">{user.firstName}</TableCell>
                    <TableCell>
                      <UserRoleBadge role={user.role} />
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {user.departmentName ?? '-'}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {user.programName ?? '-'}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8"
                          aria-label={`Edit user ${user.schoolId}`}
                          onClick={() => openEditUser(user)}
                        >
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8"
                          aria-label={`Delete user ${user.schoolId}`}
                          onClick={() => openDelete(user)}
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
                totalItems: filteredUsers.length,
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
      )}

      <Dialog
        open={importState.open}
        onOpenChange={(open) => {
          setImportState((current) => (open ? { ...current, open: true } : emptyImportState()))
          setImportDragging(false)
        }}
      >
        <DialogContent className="flex max-h-[85vh] flex-col overflow-hidden p-0 sm:max-w-4xl">
          <DialogHeader>
            <div className="border-b px-6 py-5">
              <DialogTitle>Import Users</DialogTitle>
              <DialogDescription className="mt-2">
                Upload a CSV, review validation results, then import users into your university
                account list.
              </DialogDescription>
            </div>
          </DialogHeader>

          {importState.step === 'select' ? (
            <>
              <div className="min-h-0 overflow-y-auto px-6 py-6">
                <div className="space-y-5">
                  <UniversitySetupImportGuidanceCard
                    summary="Use the template as your guide. Usernames are generated automatically, and new users start with a password that matches that generated username."
                    columnEntries={[
                      {
                        label: 'role',
                        content: <>use `student`, `faculty`, or `department_head`.</>,
                      },
                      { label: 'school_id', content: <>the School ID for the user.</> },
                      {
                        label: 'department_alias',
                        content: (
                          <>
                            the existing department code from Departments &amp; Programs, such as
                            `COE`.
                          </>
                        ),
                      },
                      { label: 'program_code', content: <>only fill this in for student rows.</> },
                    ]}
                    beforeUploadEntries={[
                      {
                        content: (
                          <>
                            Keep the header row exactly as it appears in the template and save the
                            file as CSV.
                          </>
                        ),
                      },
                      {
                        content: (
                          <>
                            Use `assign_as_department_head=true` only when that department head
                            should become the official assigned head of the listed department.
                          </>
                        ),
                      },
                      {
                        content: (
                          <>Faculty and department-head rows should leave `program_code` blank.</>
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
                            document.getElementById('users-import-file') as HTMLInputElement | null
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
                          selectImportFile(event.dataTransfer.files?.[0] ?? null)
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
                              {getUniversitySetupImportHelperText('users')}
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

                    <Label htmlFor="users-import-file" className="sr-only">
                      Users import file
                    </Label>
                    <Input
                      id="users-import-file"
                      type="file"
                      accept=".csv,text/csv"
                      className="hidden"
                      onChange={(event) => selectImportFile(event.target.files?.[0] ?? null)}
                    />

                    {importState.error ? (
                      <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                        {importState.error}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-border bg-card p-4 shadow-sm">
                    <div className="flex items-center gap-3">
                      <div className="grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground">
                        <Download className="size-5" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-foreground">Need a template?</p>
                        <p className="text-xs text-muted-foreground">
                          Download a beginner-friendly sample CSV with example student, faculty, and
                          department-head rows.
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      className="text-primary"
                      onClick={downloadUniversityUsersTemplate}
                    >
                      Download Template
                      <Download className="ml-2 size-4" />
                    </Button>
                  </div>
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                <Button variant="outline" onClick={() => setImportState(emptyImportState())}>
                  Cancel
                </Button>
                <Button
                  onClick={() => analyzeImportMutation.mutate()}
                  disabled={importState.file == null || analyzeImportMutation.isPending}
                >
                  {analyzeImportMutation.isPending ? (
                    <Loader2 className="mr-2 size-4 animate-spin" />
                  ) : null}
                  Analyze File
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <div className="min-h-0 overflow-y-auto px-6 py-6">
                <div className="space-y-5">
                  <div className="rounded-xl border border-border bg-muted/10 p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-medium text-foreground">Validation summary</p>
                        <p className="text-sm text-muted-foreground">
                          Review detected rows, duplicates, warnings, and blocking issues before you
                          apply the import.
                        </p>
                      </div>
                      <Badge variant={importHasBlockingErrors ? 'destructive' : 'secondary'}>
                        {importHasBlockingErrors ? 'Action required' : 'Ready to import'}
                      </Badge>
                    </div>

                    <div className="mt-5 grid gap-3 sm:grid-cols-4">
                      <div className="rounded-lg border border-border bg-background px-4 py-3">
                        <p className="text-xs font-semibold text-muted-foreground">ROWS DETECTED</p>
                        <p className="mt-1 text-lg font-semibold text-foreground">
                          {importAnalysis?.rowsDetected ?? 0}
                        </p>
                      </div>
                      <div className="rounded-lg border border-border bg-background px-4 py-3">
                        <p className="text-xs font-semibold text-muted-foreground">VALID ROWS</p>
                        <p className="mt-1 text-lg font-semibold text-foreground">
                          {importAnalysis?.validRows ?? 0}
                        </p>
                      </div>
                      <div className="rounded-lg border border-border bg-background px-4 py-3">
                        <p className="text-xs font-semibold text-muted-foreground">WARNINGS</p>
                        <p className="mt-1 text-lg font-semibold text-foreground">
                          {importAnalysis?.warningCount ?? 0}
                        </p>
                      </div>
                      <div className="rounded-lg border border-border bg-background px-4 py-3">
                        <p className="text-xs font-semibold text-muted-foreground">ERRORS</p>
                        <p className="mt-1 text-lg font-semibold text-foreground">
                          {importAnalysis?.errorCount ?? 0}
                        </p>
                      </div>
                    </div>
                  </div>

                  <UniversitySetupImportIssueSummary rows={importErrorRows} />

                  {importAnalysis?.globalErrors.length ? (
                    <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
                      {importAnalysis.globalErrors.map((message) => (
                        <p key={message}>{message}</p>
                      ))}
                    </div>
                  ) : null}

                  {importAnalysis?.duplicateMatches.length ? (
                    <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div>
                          <p className="font-medium text-foreground">Duplicate handling</p>
                          <p className="text-sm text-muted-foreground">
                            Existing users matched by School ID will follow one global action.
                          </p>
                        </div>
                        <div className="w-full lg:w-72">
                          <SelectField
                            id="user-import-duplicate-mode"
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
                            {importAnalysis.duplicateMatches.length} duplicate match
                            {importAnalysis.duplicateMatches.length === 1 ? '' : 'es'} detected
                          </p>
                          {importAnalysis.duplicateMatches.map((match) => (
                            <p key={`${match.rowNumber}-${match.schoolId}`}>
                              Row {match.rowNumber}: {match.schoolId} matches existing user "
                              {match.existingFullName}" ({match.existingUsername}).
                            </p>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : null}

                  <div className="rounded-xl border border-border bg-card shadow-sm">
                    <div className="max-h-[40vh] overflow-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Row</TableHead>
                            <TableHead>Role</TableHead>
                            <TableHead>School ID</TableHead>
                            <TableHead>Name</TableHead>
                            <TableHead>Assignment</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead>Notes</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {importReviewPagination.pagedItems.map((row) => (
                            <TableRow
                              key={`${row.rowNumber}-${row.schoolId}`}
                              className={row.assignAsDepartmentHead ? 'bg-orange-500/5' : undefined}
                            >
                              <TableCell>{row.rowNumber}</TableCell>
                              <TableCell>
                                <UserRoleBadge role={row.role} />
                              </TableCell>
                              <TableCell>{row.schoolId}</TableCell>
                              <TableCell>
                                <div>
                                  <p className="font-medium text-foreground">
                                    {row.lastName}, {row.firstName}
                                    {row.middleName ? ` ${row.middleName}` : ''}
                                  </p>
                                  {row.assignAsDepartmentHead ? (
                                    <p className="mt-1 text-xs font-medium text-orange-700 dark:text-orange-300">
                                      Will also become the assigned department head
                                    </p>
                                  ) : null}
                                </div>
                              </TableCell>
                              <TableCell>
                                <div className="space-y-1 text-sm text-muted-foreground">
                                  <p>{row.departmentName ?? row.departmentAlias}</p>
                                  <p>{row.programName ?? row.programCode ?? 'No program'}</p>
                                </div>
                              </TableCell>
                              <TableCell>
                                <Badge
                                  variant={
                                    row.status === 'error'
                                      ? 'destructive'
                                      : row.status === 'warning'
                                        ? 'secondary'
                                        : 'outline'
                                  }
                                >
                                  {row.status}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-sm text-muted-foreground">
                                {row.messages.length ? row.messages.join(' ') : 'Ready to import.'}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                    <div className="border-t border-border px-4 py-3">
                      <TablePagination
                        pagination={importReviewPagination.pagination}
                        onPageChange={importReviewPagination.setPage}
                        onPageSizeChange={importReviewPagination.setPageSize}
                        pageSizeOptions={PAGE_SIZE_OPTIONS}
                        showFirstLastButtons={false}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                <Button
                  variant="outline"
                  onClick={() =>
                    setImportState((current) => ({
                      ...current,
                      step: 'select',
                    }))
                  }
                >
                  <ChevronLeft className="mr-2 size-4" />
                  Back
                </Button>
                <Button
                  onClick={() => applyImportMutation.mutate()}
                  disabled={importHasBlockingErrors || applyImportMutation.isPending}
                >
                  {applyImportMutation.isPending ? (
                    <Loader2 className="mr-2 size-4 animate-spin" />
                  ) : null}
                  Import Rows
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={userModalOpen}
        onOpenChange={(next) => {
          if (!next) {
            setShowValidation(false)
            setEditingUserId(null)
          }
          setUserModalOpen(next)
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
            <DialogTitle>{userModalMode === 'edit' ? 'Edit User' : 'Add New User'}</DialogTitle>
            <DialogDescription>
              {userModalMode === 'edit'
                ? 'Update the selected user record.'
                : 'Enter the details of the user you want to add to the system.'}
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="schoolId">
                School ID <span className="text-destructive">*</span>
              </Label>
              <Input
                id="schoolId"
                value={userForm.schoolId}
                onChange={(event) =>
                  setUserForm((current) => ({ ...current, schoolId: event.target.value }))
                }
              />
              <p className="text-xs text-muted-foreground">
                Letters, numbers, <code>_</code>, and <code>-</code> are allowed.
              </p>
              {showValidation && requiredErrors.schoolId ? (
                <p className="text-xs text-destructive">{requiredErrors.schoolId}</p>
              ) : null}
            </div>

            <div className="space-y-2">
              <SelectField
                id="role"
                label="User Role *"
                value={userForm.role}
                onValueChange={(value) =>
                  setUserForm((current) => ({
                    ...current,
                    role: value,
                    programId: value === 'student' ? current.programId : NO_PROGRAM_VALUE,
                  }))
                }
                options={roleOptions}
                placeholder="Select user role"
              />
              {showValidation && requiredErrors.role ? (
                <p className="text-xs text-destructive">{requiredErrors.role}</p>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor="lastName">
                Last Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="lastName"
                value={userForm.lastName}
                onChange={(event) =>
                  setUserForm((current) => ({ ...current, lastName: event.target.value }))
                }
              />
              {showValidation && requiredErrors.lastName ? (
                <p className="text-xs text-destructive">{requiredErrors.lastName}</p>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor="firstName">
                First Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="firstName"
                value={userForm.firstName}
                onChange={(event) =>
                  setUserForm((current) => ({ ...current, firstName: event.target.value }))
                }
              />
              {showValidation && requiredErrors.firstName ? (
                <p className="text-xs text-destructive">{requiredErrors.firstName}</p>
              ) : null}
            </div>

            <div className="space-y-2">
              <SelectField
                id="department"
                label="Department *"
                value={userForm.departmentId}
                onValueChange={(value) =>
                  setUserForm((current) => ({
                    ...current,
                    departmentId: value,
                    programId: NO_PROGRAM_VALUE,
                  }))
                }
                options={departmentOptions}
                placeholder="Select department"
              />
              {showValidation && requiredErrors.departmentId ? (
                <p className="text-xs text-destructive">{requiredErrors.departmentId}</p>
              ) : null}
            </div>

            <div className="space-y-2">
              <SelectField
                id="program"
                label={requiresProgram ? 'Program *' : 'Program'}
                value={requiresProgram ? userForm.programId : NO_PROGRAM_VALUE}
                disabled={!requiresProgram || userForm.departmentId === NO_DEPARTMENT_VALUE}
                onValueChange={(value) =>
                  setUserForm((current) => ({ ...current, programId: value }))
                }
                options={programOptions}
                placeholder={requiresProgram ? 'Select program' : 'Program not required'}
              />
              {showValidation && requiredErrors.programId ? (
                <p className="text-xs text-destructive">{requiredErrors.programId}</p>
              ) : null}
            </div>
          </div>

          <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4 sm:justify-between">
            <Button
              variant="ghost"
              onClick={() => setUserModalOpen(false)}
              disabled={saveMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (Object.keys(requiredErrors).length > 0) {
                  setShowValidation(true)
                  return
                }
                saveMutation.mutate()
              }}
              disabled={saveMutation.isPending}
            >
              {saveMutation.isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
              {userModalMode === 'edit' ? 'Save Changes' : 'Continue'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
            <DialogTitle>Delete user?</DialogTitle>
            <DialogDescription>
              This is a soft delete. The selected user will be marked inactive.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
            <p className="font-medium text-foreground">{deleteTarget?.schoolId}</p>
            <p className="text-muted-foreground">
              {deleteTarget?.lastName}, {deleteTarget?.firstName}
            </p>
          </div>

          <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4">
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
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
