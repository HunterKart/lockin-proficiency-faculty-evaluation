import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'

import axios from 'axios'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'

import {
  createUniversitySetupUser,
  listUniversitySetupUsers,
  softDeleteUniversitySetupUser,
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
import { useDebouncedValue } from '@/hooks/use-debounce'
import { usePageBulkSelection } from '@/hooks/use-page-bulk-selection'

const QUERY_KEY = ['university-setup', 'users']
const PAGE_SIZE_OPTIONS = [5, 10, 25]
const NO_PROGRAM_VALUE = '__none__'

type UserModalMode = 'add' | 'edit'

type UserFormState = {
  schoolId: string
  role: string
  departmentId: string
  programId: string
  lastName: string
  firstName: string
}

function emptyUserForm(): UserFormState {
  return {
    schoolId: '',
    role: 'student',
    departmentId: '',
    programId: NO_PROGRAM_VALUE,
    lastName: '',
    firstName: '',
  }
}

function userFormFromRow(user: UniversitySetupUser): UserFormState {
  return {
    schoolId: user.schoolId,
    role: user.role,
    departmentId: user.departmentId != null ? String(user.departmentId) : '',
    programId: user.programId != null ? String(user.programId) : NO_PROGRAM_VALUE,
    lastName: user.lastName,
    firstName: user.firstName,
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

  const usersQuery = useQuery({
    queryKey: QUERY_KEY,
    queryFn: listUniversitySetupUsers,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  })

  const users = usersQuery.data?.users ?? []
  const meta = usersQuery.data?.meta
  const roles = meta?.roles ?? []
  const departments = meta?.departments ?? []
  const programs = meta?.programs ?? []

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

  const departmentOptions: SelectFieldOption[] = departments.map((department) => ({
    value: String(department.id),
    label: department.name,
  }))

  const programOptions: SelectFieldOption[] = programsForDepartment.map((program) => ({
    value: String(program.id),
    label: `${program.name} (${program.programCode})`,
  }))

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

  const requiresProgram = userForm.role === 'student'
  const requiredErrors = useMemo(() => {
    const errors: Partial<Record<keyof UserFormState, string>> = {}
    if (!userForm.schoolId.trim()) errors.schoolId = 'University ID is required.'
    if (!userForm.role) errors.role = 'User role is required.'
    if (!userForm.departmentId) errors.departmentId = 'Department is required.'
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
        departmentId: Number(userForm.departmentId),
        programId:
          requiresProgram && userForm.programId !== NO_PROGRAM_VALUE
            ? Number(userForm.programId)
            : null,
        firstName: userForm.firstName.trim(),
        lastName: userForm.lastName.trim(),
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
      const fallback = userModalMode === 'edit' ? 'Unable to update user.' : 'Unable to create user.'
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

  const importDisabled = true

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
              disabled={importDisabled}
              title="Import is not connected yet."
            >
              <Upload className="mr-2 size-4" />
              Import CSV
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
                    <TableCell className="text-muted-foreground">{user.programName ?? '-'}</TableCell>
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
                disabled={!requiresProgram || !userForm.departmentId}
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
