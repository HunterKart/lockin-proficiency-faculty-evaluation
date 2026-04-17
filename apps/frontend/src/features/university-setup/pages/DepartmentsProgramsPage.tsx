import { Fragment, type JSX, type KeyboardEvent } from 'react'
import { useEffect, useMemo, useState } from 'react'

import axios from 'axios'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import {
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  Layers3,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'

import {
  analyzeDepartmentsProgramsImport,
  applyDepartmentsProgramsImport,
  createDepartment,
  createMajorDepartment,
  createProgram,
  discardDepartmentsProgramsImportSession,
  deleteDepartment,
  deleteMajorDepartment,
  deleteProgram,
  downloadDepartmentsProgramsTemplate,
  getActiveDepartmentsProgramsImportSession,
  getDepartmentsProgramsImportSession,
  listDepartmentsProgramsImportRows,
  listDepartmentsPrograms,
  type DepartmentsProgramsImportSession,
  updateDepartment,
  updateMajorDepartment,
  updateProgram,
  type HeadUserOption,
  type MajorDepartmentOption,
  type UniversitySetupDepartment,
} from '@/api/university-admin/university-setup'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { OperationalDataEmptyState } from '@/components/common/OperationalDataEmptyState'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import {
  PageTableFillerRows,
  PageTableMessageRow,
  PageTableStateCard,
} from '@/components/common/page-table'
import { StatusFilterDropdown } from '@/components/common/StatusFilterDropdown'
import { TablePagination } from '@/components/common/TablePagination'
import { shouldRenderTablePagination } from '@/components/common/table-pagination'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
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
  shouldShowUniversitySetupImportReviewSurface,
} from '@/features/university-setup/components/university-setup-import-status'
import { useUniversitySetupImportCompletionRefresh } from '@/features/university-setup/hooks/use-university-setup-import-completion-refresh'
import { useUniversitySetupImportGuard } from '@/features/university-setup/hooks/use-university-setup-import-guard'
import { UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS } from '@/features/university-setup/query-defaults'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { cn } from '@/lib/utils'

const QUERY_KEY = ['university-setup', 'departments-programs'] as const
const PAGE_SIZE_OPTIONS = [5, 10, 25]
const UNASSIGNED_HEAD_USER_VALUE = '__none__'
const EMPTY_DEPARTMENTS: UniversitySetupDepartment[] = []
const EMPTY_MAJOR_DEPARTMENTS: MajorDepartmentOption[] = []
const EMPTY_HEAD_USERS: HeadUserOption[] = []
const IMPORT_STEPS = [
  { key: 'select', label: 'Upload File' },
  { key: 'analyze', label: 'Review & Import' },
] as const
const ADD_STRUCTURE_OPTIONS = [
  {
    value: 'departments' as const,
    label: 'Departments',
    description: 'Create a department.',
  },
  {
    value: 'programs' as const,
    label: 'Programs',
    description: 'Add programs to a department.',
  },
  {
    value: 'departments_and_programs' as const,
    label: 'Departments & Programs',
    description: 'Create both together.',
  },
] as const

type SetupType = 'departments' | 'programs' | 'departments_and_programs'
type DialogMode = 'add' | 'edit'

type ProgramDraft = {
  localId: string
  id?: number
  name: string
  programCode: string
  removed?: boolean
}

type DepartmentFormState = {
  majorDepartmentId: string
  name: string
  shortName: string
  headUserId: string
}

type DepartmentDialogState = {
  open: boolean
  mode: DialogMode
  setupType: SetupType | null
  departmentId: number | null
  selectedDepartmentId: string
  form: DepartmentFormState
  programs: ProgramDraft[]
}

type DeleteTarget =
  | { kind: 'department'; id: number; label: string }
  | { kind: 'major_department'; id: number; label: string }
  | { kind: 'program'; id: number; label: string }
  | null

type MajorDepartmentFormState = {
  id: number | null
  name: string
  shortName: string
  educationLevel: '' | 'basic_ed' | 'senior_high' | 'college'
}

type MajorDepartmentManagementState = {
  open: boolean
  formOpen: boolean
  form: MajorDepartmentFormState
}

type ImportStep = 'select' | 'analyze'
type ImportDuplicateMode = 'replace' | 'skip'
type ImportRowStatusFilter = 'all' | 'valid' | 'warning' | 'error' | 'issue'
type ImportRowTypeFilter = 'all' | 'major_department' | 'department' | 'program'

type ImportState = {
  open: boolean
  step: ImportStep
  file: File | null
  sessionId: number | null
  duplicateMode: ImportDuplicateMode
  rowStatusFilter: ImportRowStatusFilter
  rowTypeFilter: ImportRowTypeFilter
  rowPage: number
  rowPageSize: number
  error: string | null
}

function emptyMajorDepartmentForm(): MajorDepartmentFormState {
  return {
    id: null,
    name: '',
    shortName: '',
    educationLevel: '',
  }
}

function emptyDepartmentForm(): DepartmentFormState {
  return {
    majorDepartmentId: '',
    name: '',
    shortName: '',
    headUserId: UNASSIGNED_HEAD_USER_VALUE,
  }
}

function emptyImportState(): ImportState {
  return {
    open: false,
    step: 'select',
    file: null,
    sessionId: null,
    duplicateMode: 'replace',
    rowStatusFilter: 'all',
    rowTypeFilter: 'all',
    rowPage: 1,
    rowPageSize: 5,
    error: null,
  }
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

function getImportRowTypeLabel(rowType: ImportRowTypeFilter | 'major_department'): string {
  if (rowType === 'major_department') return 'Major Department'
  if (rowType === 'department') return 'Department'
  return 'Program'
}

function getDuplicateKindLabel(
  kind: 'major_department' | 'department' | 'program' | 'head_user',
): string {
  if (kind === 'major_department') return 'major department'
  if (kind === 'department') return 'department'
  if (kind === 'program') return 'program'
  return 'department head user'
}

function formatMajorDepartmentEducationLevel(
  value: 'basic_ed' | 'senior_high' | 'college' | null,
): string {
  if (value === 'basic_ed') return 'Basic Ed'
  if (value === 'senior_high') return 'Senior High'
  if (value === 'college') return 'College'
  return 'Unassigned'
}

const MAJOR_DEPARTMENT_EDUCATION_LEVEL_OPTIONS: SelectFieldOption[] = [
  { value: 'basic_ed', label: 'Basic Ed' },
  { value: 'senior_high', label: 'Senior High' },
  { value: 'college', label: 'College' },
]

function emptyDialogState(): DepartmentDialogState {
  return {
    open: false,
    mode: 'add',
    setupType: null,
    departmentId: null,
    selectedDepartmentId: '',
    form: emptyDepartmentForm(),
    programs: [],
  }
}

function makeDraft(program?: { id?: number; name: string; programCode: string }): ProgramDraft {
  return {
    localId:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`,
    id: program?.id,
    name: program?.name ?? '',
    programCode: program?.programCode ?? '',
  }
}

function getAddStructureDialogDescription(state: DepartmentDialogState): string | undefined {
  if (state.mode === 'edit') {
    return 'Update the department details and program rows.'
  }
  if (state.setupType == null) {
    return 'Choose what to add.'
  }
  if (state.setupType === 'departments') {
    return 'Enter the department details.'
  }
  if (state.setupType === 'programs') {
    return 'Choose a department, then add the program rows.'
  }
  return 'Enter the department details, then add the program rows.'
}

function resolveApiErrorMessage(error: unknown, fallback: string): string {
  if (!axios.isAxiosError(error)) return fallback
  const payload = error.response?.data as { error?: { message?: string | null } | null } | undefined
  const message = payload?.error?.message
  if (typeof message === 'string' && message.trim().length > 0) return message.trim()
  return fallback
}

function buildHeadUserOptions(headUsers: HeadUserOption[]): SelectFieldOption[] {
  return [
    { value: UNASSIGNED_HEAD_USER_VALUE, label: 'Unassigned' },
    ...headUsers.map((user) => ({
      value: String(user.id),
      label: user.assignedDepartmentName
        ? `${user.fullName} (${user.assignedDepartmentName})`
        : user.fullName,
    })),
  ]
}

function buildMajorDepartmentOptions(options: MajorDepartmentOption[]): SelectFieldOption[] {
  return options.map((option) => ({
    value: String(option.id),
    label: option.shortName ? `${option.name} (${option.shortName})` : option.name,
  }))
}

function buildDepartmentOptions(departments: UniversitySetupDepartment[]): SelectFieldOption[] {
  return departments.map((department) => ({
    value: String(department.id),
    label: department.shortName ? `${department.name} (${department.shortName})` : department.name,
  }))
}

function normalizedKey(value: string | null | undefined): string {
  return value?.trim().toLowerCase() ?? ''
}

function findDepartmentDuplicateMessage(args: {
  departments: UniversitySetupDepartment[]
  departmentId: number | null
  name: string
  shortName: string
}): string | null {
  const departmentNameKey = normalizedKey(args.name)
  if (departmentNameKey) {
    const duplicateByName = args.departments.find(
      (department) =>
        department.id !== args.departmentId && normalizedKey(department.name) === departmentNameKey,
    )
    if (duplicateByName) {
      return 'This department name already exists in your university.'
    }
  }

  const departmentCodeKey = normalizedKey(args.shortName)
  if (departmentCodeKey) {
    const duplicateByCode = args.departments.find(
      (department) =>
        department.id !== args.departmentId &&
        normalizedKey(department.shortName) === departmentCodeKey,
    )
    if (duplicateByCode) {
      return 'This department code already exists in your university.'
    }
  }

  return null
}

function findProgramDuplicateMessage(args: {
  departments: UniversitySetupDepartment[]
  drafts: ProgramDraft[]
}): string | null {
  const activeDrafts = args.drafts.filter((draft) => !draft.removed)
  const seenProgramNames = new Set<string>()
  const seenProgramCodes = new Set<string>()

  for (const draft of activeDrafts) {
    const programNameKey = normalizedKey(draft.name)
    if (programNameKey) {
      if (seenProgramNames.has(programNameKey)) {
        return 'Program names must be unique within your university.'
      }
      seenProgramNames.add(programNameKey)
    }

    const programCodeKey = normalizedKey(draft.programCode)
    if (programCodeKey) {
      if (seenProgramCodes.has(programCodeKey)) {
        return 'Program codes must be unique within your university.'
      }
      seenProgramCodes.add(programCodeKey)
    }
  }

  const existingPrograms = args.departments.flatMap((department) => department.programs)
  for (const draft of activeDrafts) {
    const duplicateByName = existingPrograms.find(
      (program) =>
        program.id !== draft.id && normalizedKey(program.name) === normalizedKey(draft.name),
    )
    if (duplicateByName) {
      return 'This program name already exists in your university.'
    }

    const duplicateByCode = existingPrograms.find(
      (program) =>
        program.id !== draft.id &&
        normalizedKey(program.programCode) === normalizedKey(draft.programCode),
    )
    if (duplicateByCode) {
      return 'This program code already exists in your university.'
    }
  }

  return null
}

async function syncProgramsForDepartment(args: {
  departmentId: number
  original: ProgramDraft[]
  next: ProgramDraft[]
}): Promise<void> {
  const originalById = new Map(
    args.original.filter((item) => item.id != null).map((item) => [item.id!, item]),
  )

  for (const draft of args.next) {
    if (draft.removed) continue
    const payload = {
      name: draft.name.trim(),
      programCode: draft.programCode.trim(),
    }
    if (draft.id == null) {
      await createProgram(args.departmentId, payload)
      continue
    }
    const before = originalById.get(draft.id)
    if (
      before == null ||
      before.name.trim() !== payload.name ||
      before.programCode.trim() !== payload.programCode
    ) {
      await updateProgram(draft.id, payload)
    }
  }

  for (const draft of args.next) {
    if (draft.id != null && draft.removed) {
      await deleteProgram(draft.id)
    }
  }
}

export default function DepartmentsProgramsPage(): JSX.Element {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const location = useRouterState({ select: (state) => state.location })
  const searchImportSessionId = parseImportSessionId(location.search)
  const [searchTerm, setSearchTerm] = useState('')
  const debouncedSearch = useDebouncedValue(searchTerm, 250)
  const [majorDepartmentFilter, setMajorDepartmentFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const [expandedDepartmentIds, setExpandedDepartmentIds] = useState<number[]>([])
  const [dialogState, setDialogState] = useState<DepartmentDialogState>(emptyDialogState)
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>(null)
  const [majorDepartmentManagement, setMajorDepartmentManagement] =
    useState<MajorDepartmentManagementState>({
      open: false,
      formOpen: false,
      form: emptyMajorDepartmentForm(),
    })
  const [majorDepartmentSearch, setMajorDepartmentSearch] = useState('')
  const [importState, setImportState] = useState<ImportState>(emptyImportState)
  const [importDragging, setImportDragging] = useState(false)
  const [backgroundImportSessionId, setBackgroundImportSessionId] = useState<number | null>(null)
  const selectedMajorDepartmentId =
    majorDepartmentFilter !== 'all' ? Number.parseInt(majorDepartmentFilter, 10) : null
  const setupQueryKey = useMemo(
    () => [...QUERY_KEY, debouncedSearch, majorDepartmentFilter, page, pageSize] as const,
    [debouncedSearch, majorDepartmentFilter, page, pageSize],
  )

  const setupQuery = useQuery({
    queryKey: setupQueryKey,
    queryFn: () =>
      listDepartmentsPrograms({
        q: debouncedSearch,
        majorDepartmentId: Number.isInteger(selectedMajorDepartmentId)
          ? selectedMajorDepartmentId
          : null,
        page,
        pageSize,
      }),
    placeholderData: keepPreviousData,
    retry: false,
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })

  const departments = setupQuery.data?.departments ?? EMPTY_DEPARTMENTS
  const majorDepartments = setupQuery.data?.majorDepartments ?? EMPTY_MAJOR_DEPARTMENTS
  const headUsers = setupQuery.data?.headUsers ?? EMPTY_HEAD_USERS

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, majorDepartmentFilter])

  const hasActiveTableFilters = searchTerm.trim().length > 0 || majorDepartmentFilter !== 'all'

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

  const pagedDepartments = departments

  const refreshData = async (): Promise<void> => {
    await queryClient.refetchQueries({
      queryKey: setupQueryKey,
      exact: true,
    })
  }

  const saveDialogMutation = useMutation({
    mutationFn: async () => {
      const setupType = dialogState.setupType
      if (setupType == null) {
        throw new Error('Choose a setup type.')
      }

      if (setupType === 'programs') {
        const departmentId = Number(dialogState.selectedDepartmentId)
        if (!Number.isInteger(departmentId) || departmentId <= 0) {
          throw new Error('Select a department.')
        }
        const drafts = dialogState.programs.filter((draft) => !draft.removed)
        if (drafts.length === 0) {
          throw new Error('Add at least one program.')
        }
        const duplicateProgramMessage = findProgramDuplicateMessage({
          departments,
          drafts: dialogState.programs,
        })
        if (duplicateProgramMessage) {
          throw new Error(duplicateProgramMessage)
        }
        for (const draft of drafts) {
          await createProgram(departmentId, {
            name: draft.name.trim(),
            programCode: draft.programCode.trim(),
          })
        }
        return
      }

      const majorDepartmentId = Number(dialogState.form.majorDepartmentId)
      if (!Number.isInteger(majorDepartmentId) || majorDepartmentId <= 0) {
        throw new Error('Select a major department.')
      }
      const payload = {
        name: dialogState.form.name.trim(),
        shortName: dialogState.form.shortName.trim() || null,
        majorDepartmentId,
        headUserId:
          dialogState.form.headUserId === UNASSIGNED_HEAD_USER_VALUE
            ? null
            : dialogState.form.headUserId
              ? Number(dialogState.form.headUserId)
              : null,
      }
      if (!payload.name) {
        throw new Error('Department name is required.')
      }
      const duplicateDepartmentMessage = findDepartmentDuplicateMessage({
        departments,
        departmentId: dialogState.departmentId,
        name: payload.name,
        shortName: payload.shortName ?? '',
      })
      if (duplicateDepartmentMessage) {
        throw new Error(duplicateDepartmentMessage)
      }
      if (setupType === 'departments_and_programs') {
        const duplicateProgramMessage = findProgramDuplicateMessage({
          departments,
          drafts: dialogState.programs,
        })
        if (duplicateProgramMessage) {
          throw new Error(duplicateProgramMessage)
        }
      }

      let departmentId = dialogState.departmentId
      if (dialogState.mode === 'edit' && departmentId != null) {
        await updateDepartment(departmentId, payload)
      } else {
        const department = await createDepartment(payload)
        departmentId = department.id
      }

      if (setupType === 'departments_and_programs') {
        const activeDrafts = dialogState.programs.filter((draft) => !draft.removed)
        if (activeDrafts.length === 0) {
          throw new Error('Add at least one program.')
        }
        if (dialogState.mode === 'edit' && departmentId != null) {
          const originalDepartment = departments.find((item) => item.id === departmentId)
          await syncProgramsForDepartment({
            departmentId,
            original: (originalDepartment?.programs ?? []).map((program) =>
              makeDraft({ id: program.id, name: program.name, programCode: program.programCode }),
            ),
            next: dialogState.programs,
          })
        } else if (departmentId != null) {
          for (const draft of activeDrafts) {
            await createProgram(departmentId, {
              name: draft.name.trim(),
              programCode: draft.programCode.trim(),
            })
          }
        }
      }
    },
    onSuccess: async () => {
      await refreshData()
      await refreshUniversitySetupReadiness(queryClient)
      toast.success('Departments and programs updated.')
      setDialogState(emptyDialogState())
    },
    onError: (error) => {
      const fallback = error instanceof Error ? error.message : 'Unable to save changes.'
      toast.error(resolveApiErrorMessage(error, fallback))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (deleteTarget == null) return
      if (deleteTarget.kind === 'department') {
        await deleteDepartment(deleteTarget.id)
        return
      }
      if (deleteTarget.kind === 'major_department') {
        await deleteMajorDepartment(deleteTarget.id)
        return
      }
      await deleteProgram(deleteTarget.id)
    },
    onSuccess: async () => {
      await refreshData()
      await refreshUniversitySetupReadiness(queryClient)
      toast.success('Record archived.')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(resolveApiErrorMessage(error, 'Unable to archive the selected record.'))
    },
  })

  const saveMajorDepartmentMutation = useMutation({
    mutationFn: async () => {
      const name = majorDepartmentManagement.form.name.trim()
      const shortName = majorDepartmentManagement.form.shortName.trim()
      const educationLevel = majorDepartmentManagement.form.educationLevel
      if (!name) {
        throw new Error('Major department name is required.')
      }
      if (!shortName) {
        throw new Error('Major department code is required.')
      }
      if (!educationLevel) {
        throw new Error('Major department education level is required.')
      }
      const payload = {
        name,
        shortName,
        educationLevel,
      }
      if (majorDepartmentManagement.form.id != null) {
        return updateMajorDepartment(majorDepartmentManagement.form.id, payload)
      }
      return createMajorDepartment(payload)
    },
    onSuccess: async () => {
      await refreshData()
      await refreshUniversitySetupReadiness(queryClient)
      toast.success(
        majorDepartmentManagement.form.id != null
          ? 'Major department updated.'
          : 'Major department created.',
      )
      setMajorDepartmentManagement((current) => ({
        ...current,
        formOpen: false,
        form: emptyMajorDepartmentForm(),
      }))
    },
    onError: (error) => {
      const fallback =
        error instanceof Error ? error.message : 'Unable to save the major department.'
      toast.error(resolveApiErrorMessage(error, fallback))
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
        await discardDepartmentsProgramsImportSession(importState.sessionId)
      }
      const validation = validateUniversitySetupImportFile('departments-programs', importState.file)
      if (!validation.ok) {
        throw new Error(validation.error)
      }
      return analyzeDepartmentsProgramsImport(importState.file)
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
      return applyDepartmentsProgramsImport({
        sessionId: importState.sessionId,
        duplicateMode: importState.duplicateMode,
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
        await refreshData()
        await refreshUniversitySetupImportViews({
          queryClient,
          sourceQueryKey: QUERY_KEY,
          includeReadiness: true,
        })
        toast.success(
          [
            `${summary.majorDepartmentsCreated} major departments created`,
            `${summary.majorDepartmentsUpdated} updated`,
            `${summary.majorDepartmentsSkipped} skipped`,
            `${summary.departmentsCreated} departments created`,
            `${summary.departmentsUpdated} updated`,
            `${summary.departmentsSkipped} skipped`,
            `${summary.programsCreated} programs created`,
            `${summary.programsUpdated} updated`,
            `${summary.programsSkipped} skipped`,
            `${summary.headUsersCreated} heads created`,
            `${summary.headUsersUpdated} heads updated`,
            `${summary.headUsersSkipped} heads skipped`,
          ].join(' • '),
        )
      } else {
        void refreshUniversitySetupImportViews({
          queryClient,
          sourceQueryKey: QUERY_KEY,
          includeSourceData: false,
          includeReadiness: true,
        })
        toast.success('Departments and programs import queued.')
      }
    },
    onError: (error) => {
      const fallback = error instanceof Error ? error.message : 'Unable to apply the import.'
      toast.error(resolveApiErrorMessage(error, fallback))
    },
  })

  const majorDepartmentFilterOptions: SelectFieldOption[] = [
    { value: 'all', label: 'All major departments' },
    ...majorDepartments.map((department) => ({
      value: String(department.id),
      label: department.name,
    })),
  ]
  const majorDepartmentOptions = buildMajorDepartmentOptions(majorDepartments)
  const headUserOptions = buildHeadUserOptions(headUsers)
  const departmentOptions = buildDepartmentOptions(departments)
  const filteredMajorDepartments = useMemo(() => {
    const query = majorDepartmentSearch.trim().toLowerCase()
    if (!query) return majorDepartments
    return majorDepartments.filter((item) =>
      [item.name, item.shortName ?? ''].some((value) => value.toLowerCase().includes(query)),
    )
  }, [majorDepartmentSearch, majorDepartments])
  const importSessionQuery = useQuery({
    queryKey: [...QUERY_KEY, 'import', 'session', importState.sessionId],
    queryFn: () => getDepartmentsProgramsImportSession(importState.sessionId as number),
    enabled: importState.open && importState.sessionId != null,
    refetchInterval: (query) => {
      const session = query.state.data as DepartmentsProgramsImportSession | undefined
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
    getSession: getDepartmentsProgramsImportSession,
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
      importState.rowTypeFilter,
    ],
    queryFn: () =>
      listDepartmentsProgramsImportRows({
        sessionId: importState.sessionId as number,
        page: importState.rowPage,
        pageSize: importState.rowPageSize,
        status: importState.rowStatusFilter,
        rowType: importState.rowTypeFilter,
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
  const importIssueSummaryQuery = useQuery({
    queryKey: [...QUERY_KEY, 'import', 'rows', importState.sessionId, 'issue-summary'],
    queryFn: () =>
      listDepartmentsProgramsImportRows({
        sessionId: importState.sessionId as number,
        page: 1,
        pageSize: 25,
        status: 'issue',
        rowType: 'all',
      }),
    enabled:
      importState.open &&
      importState.step === 'analyze' &&
      importState.sessionId != null &&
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

  const discardImportMutation = useMutation({
    mutationFn: async () => {
      if (importState.sessionId == null) return
      await discardDepartmentsProgramsImportSession(importState.sessionId)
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
  }

  const keepImportDraft = () => {
    setImportState((current) => ({
      ...current,
      open: false,
      error: null,
    }))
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

  function openCreateDialog(): void {
    setDialogState(emptyDialogState())
    setDialogState({
      ...emptyDialogState(),
      open: true,
      mode: 'add',
    })
  }

  function openCreateMajorDepartmentDialog(): void {
    setMajorDepartmentManagement((current) => ({
      ...current,
      formOpen: true,
      form: emptyMajorDepartmentForm(),
    }))
  }

  function openEditMajorDepartmentDialog(majorDepartment: MajorDepartmentOption): void {
    setMajorDepartmentManagement((current) => ({
      ...current,
      formOpen: true,
      form: {
        id: majorDepartment.id,
        name: majorDepartment.name,
        shortName: majorDepartment.shortName ?? '',
        educationLevel: majorDepartment.educationLevel ?? '',
      },
    }))
  }

  function openEditDialog(department: UniversitySetupDepartment): void {
    setDialogState({
      open: true,
      mode: 'edit',
      setupType: 'departments_and_programs',
      departmentId: department.id,
      selectedDepartmentId: String(department.id),
      form: {
        majorDepartmentId: String(department.majorDepartmentId),
        name: department.name,
        shortName: department.shortName ?? '',
        headUserId:
          department.headUserId != null
            ? String(department.headUserId)
            : UNASSIGNED_HEAD_USER_VALUE,
      },
      programs: department.programs.map((program) =>
        makeDraft({ id: program.id, name: program.name, programCode: program.programCode }),
      ),
    })
  }

  function toggleExpanded(departmentId: number): void {
    setExpandedDepartmentIds((current) =>
      current.includes(departmentId)
        ? current.filter((id) => id !== departmentId)
        : [...current, departmentId],
    )
  }

  function updateProgramDraft(localId: string, field: 'name' | 'programCode', value: string): void {
    setDialogState((current) => ({
      ...current,
      programs: current.programs.map((draft) =>
        draft.localId === localId ? { ...draft, [field]: value } : draft,
      ),
    }))
  }

  function addProgramDraft(): void {
    setDialogState((current) => ({
      ...current,
      programs: [...current.programs, makeDraft()],
    }))
  }

  function removeProgramDraft(localId: string): void {
    setDialogState((current) => ({
      ...current,
      programs: current.programs
        .map((draft) =>
          draft.localId === localId
            ? draft.id != null
              ? { ...draft, removed: true }
              : null
            : draft,
        )
        .filter(Boolean) as ProgramDraft[],
    }))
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
    const validation = validateUniversitySetupImportFile('departments-programs', file)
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

  async function openImportDialog(): Promise<void> {
    if (importState.file != null || importState.sessionId != null) {
      setImportState((current) => ({ ...current, open: true }))
      return
    }
    try {
      const activeSession = await getActiveDepartmentsProgramsImportSession()
      if (activeSession != null) {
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
    setImportState((current) => ({ ...current, open: true }))
  }

  function handleImportDropzoneKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    ;(
      document.getElementById('departments-programs-import-file') as HTMLInputElement | null
    )?.click()
  }

  function clearTableFilters(): void {
    setSearchTerm('')
    setMajorDepartmentFilter('all')
    setPage(1)
  }

  const visibleProgramDrafts = dialogState.programs.filter((draft) => !draft.removed)

  return (
    <div className="space-y-6">
      <PageSectionIntro
        eyebrow="University setup"
        title="Departments & Programs"
        description="Manage departments, programs, and major departments."
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-muted-foreground">
          {setupQuery.isFetching
            ? 'Refreshing academic structure...'
            : `${setupQuery.data?.pagination.totalItems ?? departments.length} departments`}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={() => void openImportDialog()}>
            <Upload className="mr-2 h-4 w-4" />
            Import
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              setMajorDepartmentManagement((current) => ({
                ...current,
                open: true,
                formOpen: false,
                form: emptyMajorDepartmentForm(),
              }))
            }
          >
            <Layers3 className="mr-2 h-4 w-4" />
            Manage Major Departments
          </Button>
          <Button type="button" onClick={openCreateDialog}>
            <Plus className="mr-2 h-4 w-4" />
            Add Department
          </Button>
        </div>
      </div>

      <FiltersToolbar
        search={
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search departments and programs"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="Search department, program, code, or head"
              className="pl-9"
            />
          </div>
        }
        filters={
          <div className="w-full sm:w-72">
            <SelectField
              id="major-department-filter"
              label="Filter by major department"
              labelClassName="sr-only"
              value={majorDepartmentFilter}
              onValueChange={setMajorDepartmentFilter}
              options={majorDepartmentFilterOptions}
              placeholder="All major departments"
            />
          </div>
        }
      />

      {setupQuery.isLoading ? (
        <div className="rounded-xl border border-border bg-card shadow-sm">
          <PageTableStateCard pageSize={pageSize}>
            <div className="flex items-center justify-center text-sm text-foreground">
              <Loader2 className="mr-3 h-5 w-5 animate-spin" />
              Loading departments and programs...
            </div>
          </PageTableStateCard>
        </div>
      ) : setupQuery.isError ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 shadow-sm">
          <PageTableStateCard pageSize={pageSize} className="text-center text-sm text-destructive">
            {resolveApiErrorMessage(setupQuery.error, 'Unable to load departments and programs.')}
          </PageTableStateCard>
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-card shadow-sm">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12" />
                <TableHead>Department</TableHead>
                <TableHead>Code</TableHead>
                <TableHead>Major Department</TableHead>
                <TableHead>Department Head</TableHead>
                <TableHead>Programs</TableHead>
                <TableHead className="w-[104px] text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagedDepartments.length === 0 ? (
                <PageTableMessageRow colSpan={7} pageSize={pageSize}>
                  <OperationalDataEmptyState
                    title={
                      hasActiveTableFilters
                        ? 'No departments match current filters'
                        : 'No departments yet'
                    }
                    description={
                      hasActiveTableFilters
                        ? 'Clear search or filters to review more departments and programs.'
                        : 'Add or import departments to build your academic structure.'
                    }
                    icon={<FileSpreadsheet className="size-5" aria-hidden="true" />}
                    actionLabel={hasActiveTableFilters ? 'Clear filters' : 'Add Department'}
                    actionVariant={hasActiveTableFilters ? 'outline' : 'default'}
                    onAction={hasActiveTableFilters ? clearTableFilters : openCreateDialog}
                  />
                </PageTableMessageRow>
              ) : (
                pagedDepartments.map((department) => {
                  const expanded = expandedDepartmentIds.includes(department.id)
                  return (
                    <Fragment key={department.id}>
                      <TableRow>
                        <TableCell>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${department.name}`}
                            onClick={() => toggleExpanded(department.id)}
                          >
                            {expanded ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </Button>
                        </TableCell>
                        <TableCell className="font-medium">{department.name}</TableCell>
                        <TableCell>{department.shortName ?? '-'}</TableCell>
                        <TableCell>{department.majorDepartmentName}</TableCell>
                        <TableCell>{department.headDisplayName ?? 'Unassigned'}</TableCell>
                        <TableCell>
                          <span
                            className={cn(
                              'inline-flex items-center justify-center rounded-full bg-muted text-foreground tabular-nums',
                              department.programs.length > 99
                                ? 'size-9 text-[11px]'
                                : 'size-8 text-sm',
                            )}
                          >
                            {department.programs.length > 99
                              ? '99+'
                              : String(department.programs.length)}
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              aria-label={`Edit department ${department.name}`}
                              onClick={() => openEditDialog(department)}
                            >
                              <Pencil className="size-4" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              aria-label={`Archive department ${department.name}`}
                              onClick={() =>
                                setDeleteTarget({
                                  kind: 'department',
                                  id: department.id,
                                  label: department.name,
                                })
                              }
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                      {expanded
                        ? department.programs.map((program) => (
                            <TableRow key={`program-${program.id}`} className="bg-muted/20">
                              <TableCell />
                              <TableCell className="pl-10">{program.name}</TableCell>
                              <TableCell>{program.programCode}</TableCell>
                              <TableCell colSpan={2} />
                              <TableCell>
                                <Badge variant="outline">Program</Badge>
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="inline-flex items-center gap-1">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8"
                                    aria-label={`Archive program ${program.name}`}
                                    onClick={() =>
                                      setDeleteTarget({
                                        kind: 'program',
                                        id: program.id,
                                        label: program.name,
                                      })
                                    }
                                  >
                                    <Trash2 className="size-4" />
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          ))
                        : null}
                    </Fragment>
                  )
                })
              )}
              {pagedDepartments.length > 0
                ? PageTableFillerRows({
                    colSpan: 7,
                    rowCount: pagedDepartments.length,
                    pageSize,
                  })
                : null}
            </TableBody>
          </Table>

          {shouldRenderTablePagination(
            setupQuery.data?.pagination ?? {
              page,
              pageSize,
              totalItems: 0,
              totalPages: 1,
            },
          ) ? (
            <div className="border-t border-border px-4 py-3">
              <TablePagination
                pagination={
                  setupQuery.data?.pagination ?? {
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
                isUpdating={setupQuery.isFetching && !setupQuery.isLoading}
              />
            </div>
          ) : null}
        </div>
      )}

      <Dialog
        open={importState.open}
        onOpenChange={(open) => {
          if (open) {
            setImportState((current) => ({ ...current, open: true }))
          } else {
            importGuard.requestClose()
          }
          setImportDragging(false)
        }}
      >
        <DialogContent className="flex max-h-[85vh] flex-col overflow-hidden p-0 sm:max-w-4xl">
          <DialogHeader>
            <div className="border-b px-6 py-5">
              <DialogTitle>Import Departments & Programs</DialogTitle>
              <DialogDescription className="mt-2">
                Upload CSV, review results, then import your structure.
              </DialogDescription>
            </div>
          </DialogHeader>

          <UniversitySetupImportStepIndicator
            steps={[...IMPORT_STEPS]}
            currentStep={importState.step}
            onStepChange={(step) =>
              setImportState((current) => ({ ...current, step: step as ImportStep }))
            }
            canNavigateToStep={(step) => step === 'select' || importState.sessionId != null}
            ariaLabel="Departments and programs import steps"
          />

          {importState.step === 'select' ? (
            <>
              <div className="min-h-0 overflow-y-auto px-6 py-6">
                <div className="space-y-5">
                  <UniversitySetupImportGuidanceCard
                    summary="Use one row per major department, department, or program."
                    columnEntries={[
                      {
                        label: 'row_type',
                        content: (
                          <>use stored values `major_department`, `department`, or `program`.</>
                        ),
                      },
                      {
                        label: 'entity_code',
                        content: (
                          <>the short code for that department or program, like `COE` or `BSCE`.</>
                        ),
                      },
                      {
                        label: 'entity_name',
                        content: <>the full name that should appear in the system.</>,
                      },
                      {
                        label: 'education_level',
                        content: (
                          <>
                            for `major_department` rows only, use `basic_ed`, `senior_high`, or
                            `college`.
                          </>
                        ),
                      },
                      {
                        label: 'head_*',
                        content: (
                          <>
                            department rows can optionally set `head_school_id`, `head_first_name`,
                            and `head_last_name`; old files may omit these columns and still import.
                          </>
                        ),
                      },
                    ]}
                    beforeUploadEntries={[
                      {
                        content: (
                          <>
                            For `major_department` rows, set `education_level`, then keep both alias
                            columns and all head columns blank.
                          </>
                        ),
                      },
                      {
                        content: (
                          <>
                            For department rows, leave `education_level` blank and fill in
                            `major_department_alias` with an existing or same-file major department
                            code, like `COL`.
                          </>
                        ),
                      },
                      {
                        content: (
                          <>
                            For program rows, leave `major_department_alias` blank, keep head
                            columns blank, and put the department code in `department_alias`, like
                            `COE`.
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
                        aria-label="Upload departments and programs import file"
                        onClick={() =>
                          (
                            document.getElementById(
                              'departments-programs-import-file',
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
                              {getUniversitySetupImportHelperText('departments-programs')}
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
                            onClick={() => {
                              selectImportFile(null)
                            }}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      </div>
                    )}

                    <Label htmlFor="departments-programs-import-file" className="sr-only">
                      CSV File
                    </Label>
                    <Input
                      id="departments-programs-import-file"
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
                    description="Download sample CSV with example department and program rows."
                    onClick={downloadDepartmentsProgramsTemplate}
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
                          <Badge variant={importHasBlockingErrors ? 'destructive' : 'secondary'}>
                            {importHasBlockingErrors ? 'Action required' : 'Ready to import'}
                          </Badge>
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
                        </div>
                      ) : null}

                      {importSession?.duplicateMatches.length ? (
                        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
                          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                            <div>
                              <p className="font-medium text-foreground">Duplicate handling</p>
                              <p className="text-sm text-muted-foreground">
                                Existing major departments, departments, programs, or head users
                                that match import rows will follow one global action.
                              </p>
                            </div>
                            <div className="w-full lg:w-72">
                              <SelectField
                                id="import-duplicate-mode"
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
                                <p
                                  key={`${match.rowType}-${match.duplicateKind}-${match.rowNumber}-${match.entityCode}`}
                                >
                                  Row {match.rowNumber}: {match.entityCode} matches existing{' '}
                                  {getDuplicateKindLabel(match.duplicateKind)} "{match.existingName}
                                  ".
                                </p>
                              ))}
                            </div>
                          </div>
                        </div>
                      ) : null}

                      <div className="rounded-xl border border-border bg-card shadow-sm">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
                          <div className="text-sm text-muted-foreground">
                            Review analyzed rows before importing.
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusFilterDropdown
                              value={importState.rowTypeFilter}
                              options={[
                                { value: 'all', label: 'All rows' },
                                { value: 'major_department', label: 'Major departments' },
                                { value: 'department', label: 'Departments' },
                                { value: 'program', label: 'Programs' },
                              ]}
                              allValue="all"
                              onValueChange={(value) =>
                                setImportState((current) => ({
                                  ...current,
                                  rowTypeFilter: value as ImportRowTypeFilter,
                                  rowPage: 1,
                                }))
                              }
                              triggerPlaceholder="Row type"
                              allOptionLabel="All rows"
                              ariaLabel="Filter import rows by row type"
                            />
                            <StatusFilterDropdown
                              value={importState.rowStatusFilter}
                              options={[
                                { value: 'all', label: 'All rows' },
                                { value: 'valid', label: 'Valid' },
                                { value: 'warning', label: 'Warnings' },
                                { value: 'error', label: 'Errors' },
                                { value: 'issue', label: 'Issues only' },
                              ]}
                              allValue="all"
                              onValueChange={(value) =>
                                setImportState((current) => ({
                                  ...current,
                                  rowStatusFilter: value as ImportRowStatusFilter,
                                  rowPage: 1,
                                }))
                              }
                              triggerPlaceholder="Row status"
                              allOptionLabel="All rows"
                              ariaLabel="Filter import rows by status"
                            />
                          </div>
                        </div>
                        <div className="max-h-[38vh] overflow-auto">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Row</TableHead>
                                <TableHead>Type</TableHead>
                                <TableHead>Code</TableHead>
                                <TableHead>Name</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead>Notes</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {importRowsQuery.isLoading ? (
                                <TableRow>
                                  <TableCell
                                    colSpan={6}
                                    className="p-6 text-center text-sm text-muted-foreground"
                                  >
                                    Loading review rows...
                                  </TableCell>
                                </TableRow>
                              ) : importRowsQuery.isError ? (
                                <TableRow>
                                  <TableCell
                                    colSpan={6}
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
                                    colSpan={6}
                                    className="p-6 text-center text-sm text-muted-foreground"
                                  >
                                    No rows match selected review filters.
                                  </TableCell>
                                </TableRow>
                              ) : (
                                importRows.map((row) => (
                                  <TableRow
                                    key={`${row.rowType}-${row.rowNumber}-${row.entityCode}`}
                                  >
                                    <TableCell>{row.rowNumber}</TableCell>
                                    <TableCell>
                                      <Badge
                                        variant={
                                          row.rowType === 'department'
                                            ? 'secondary'
                                            : row.rowType === 'major_department'
                                              ? 'default'
                                              : 'outline'
                                        }
                                      >
                                        {getImportRowTypeLabel(row.rowType)}
                                      </Badge>
                                    </TableCell>
                                    <TableCell>{row.entityCode}</TableCell>
                                    <TableCell>
                                      <div>
                                        <p className="font-medium text-foreground">
                                          {row.entityName}
                                        </p>
                                        {row.rowType === 'major_department' ? (
                                          <p className="mt-1 text-xs text-muted-foreground">
                                            Parent label row
                                          </p>
                                        ) : row.rowType === 'program' ? (
                                          <p className="mt-1 text-xs text-muted-foreground">
                                            {row.departmentAlias
                                              ? `Under ${row.departmentAlias}`
                                              : 'No department alias'}
                                          </p>
                                        ) : row.majorDepartmentAlias ? (
                                          <p className="mt-1 text-xs text-muted-foreground">
                                            Under {row.majorDepartmentAlias}
                                            {row.headSchoolId ? ` · Head ${row.headSchoolId}` : ''}
                                          </p>
                                        ) : null}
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
                                      {row.messages.length
                                        ? row.messages.join(' ')
                                        : 'Ready to import.'}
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
        open={majorDepartmentManagement.open}
        onOpenChange={(open) =>
          setMajorDepartmentManagement((current) => ({
            ...current,
            open,
            formOpen: open ? current.formOpen : false,
            form: open ? current.form : emptyMajorDepartmentForm(),
          }))
        }
      >
        <DialogContent className="overflow-hidden p-0 sm:max-w-5xl">
          <DialogHeader>
            <div className="border-b px-6 py-5">
              <DialogTitle>Manage Major Departments</DialogTitle>
              <DialogDescription className="mt-2">
                Manage top-level academic categories used to group departments.
              </DialogDescription>
            </div>
          </DialogHeader>

          <div className="space-y-5 px-6 py-5">
            <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="relative w-full max-w-xl">
                  <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    aria-label="Search major department"
                    value={majorDepartmentSearch}
                    onChange={(event) => setMajorDepartmentSearch(event.target.value)}
                    placeholder="Search major department"
                    className="h-12 pl-11"
                  />
                </div>
                <Button type="button" onClick={openCreateMajorDepartmentDialog}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Major Department
                </Button>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card shadow-sm">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead>Tier</TableHead>
                    <TableHead>Linked Departments</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredMajorDepartments.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="py-8 text-center text-sm text-muted-foreground"
                      >
                        No major departments found.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredMajorDepartments.map((majorDepartment) => {
                      const linkedDepartments = departments.filter(
                        (department) => department.majorDepartmentId === majorDepartment.id,
                      ).length

                      return (
                        <TableRow key={majorDepartment.id}>
                          <TableCell className="font-medium">{majorDepartment.name}</TableCell>
                          <TableCell>{majorDepartment.shortName ?? '-'}</TableCell>
                          <TableCell>
                            {formatMajorDepartmentEducationLevel(majorDepartment.educationLevel)}
                          </TableCell>
                          <TableCell>{linkedDepartments}</TableCell>
                          <TableCell>
                            <div className="flex justify-end gap-2">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={`Edit major department ${majorDepartment.name}`}
                                onClick={() => openEditMajorDepartmentDialog(majorDepartment)}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={`Archive major department ${majorDepartment.name}`}
                                onClick={() =>
                                  setDeleteTarget({
                                    kind: 'major_department',
                                    id: majorDepartment.id,
                                    label: majorDepartment.name,
                                  })
                                }
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>

              {shouldRenderTablePagination({
                page: 1,
                pageSize: 5,
                totalItems: filteredMajorDepartments.length,
                totalPages: Math.max(1, Math.ceil(filteredMajorDepartments.length / 5)),
              }) ? (
                <div className="border-t border-border px-4 py-3">
                  <TablePagination
                    pagination={{
                      page: 1,
                      pageSize: 5,
                      totalItems: filteredMajorDepartments.length,
                      totalPages: Math.max(1, Math.ceil(filteredMajorDepartments.length / 5)),
                    }}
                    onPageChange={() => undefined}
                    onPageSizeChange={() => undefined}
                    pageSizeOptions={[5]}
                    showFirstLastButtons={false}
                    disabled
                  />
                </div>
              ) : null}
            </div>

            <p className="text-sm text-muted-foreground">
              Changes here affect department forms, imports, filters, and tags shown on this page.
            </p>
          </div>

          <DialogFooter className="border-t px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                setMajorDepartmentManagement({
                  open: false,
                  formOpen: false,
                  form: emptyMajorDepartmentForm(),
                })
              }
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={majorDepartmentManagement.formOpen}
        onOpenChange={(open) =>
          setMajorDepartmentManagement((current) => ({
            ...current,
            formOpen: open,
            form: open ? current.form : emptyMajorDepartmentForm(),
          }))
        }
      >
        <DialogContent className="overflow-hidden p-0 sm:max-w-lg">
          <DialogHeader>
            <div className="border-b px-6 py-5">
              <DialogTitle>
                {majorDepartmentManagement.form.id != null
                  ? 'Edit Major Department'
                  : 'Add Major Department'}
              </DialogTitle>
            </div>
          </DialogHeader>

          <div className="grid gap-4 px-6 py-5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="major-department-name">Major Department Name *</Label>
              <Input
                id="major-department-name"
                placeholder="e.g., Graduate School"
                value={majorDepartmentManagement.form.name}
                onChange={(event) =>
                  setMajorDepartmentManagement((current) => ({
                    ...current,
                    form: { ...current.form, name: event.target.value },
                  }))
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="major-department-code">Code *</Label>
              <Input
                id="major-department-code"
                placeholder="e.g., GS"
                value={majorDepartmentManagement.form.shortName}
                onChange={(event) =>
                  setMajorDepartmentManagement((current) => ({
                    ...current,
                    form: { ...current.form, shortName: event.target.value },
                  }))
                }
              />
            </div>
            <div className="space-y-1.5">
              <SelectField
                id="major-department-education-level"
                label="Education Level *"
                value={majorDepartmentManagement.form.educationLevel}
                onValueChange={(value) =>
                  setMajorDepartmentManagement((current) => ({
                    ...current,
                    form: {
                      ...current.form,
                      educationLevel: value as MajorDepartmentFormState['educationLevel'],
                    },
                  }))
                }
                options={MAJOR_DEPARTMENT_EDUCATION_LEVEL_OPTIONS}
                placeholder="Select education level"
              />
            </div>
          </div>

          <DialogFooter className="border-t px-6 py-4">
            <div className="flex w-full justify-end gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  setMajorDepartmentManagement((current) => ({
                    ...current,
                    formOpen: false,
                    form: emptyMajorDepartmentForm(),
                  }))
                }
                disabled={saveMajorDepartmentMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => saveMajorDepartmentMutation.mutate()}
                disabled={saveMajorDepartmentMutation.isPending}
              >
                {saveMajorDepartmentMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Saving
                  </>
                ) : (
                  'Save'
                )}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialogState.open}
        onOpenChange={(open) => {
          if (!saveDialogMutation.isPending) {
            setDialogState(open ? dialogState : emptyDialogState())
          }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {dialogState.mode === 'edit'
                ? 'Edit Department & Programs'
                : 'Add Academic Structure'}
            </DialogTitle>
            <DialogDescription>{getAddStructureDialogDescription(dialogState)}</DialogDescription>
          </DialogHeader>

          {dialogState.mode === 'add' && dialogState.setupType == null ? (
            <div className="grid gap-3 md:grid-cols-3">
              {ADD_STRUCTURE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className="flex min-h-36 flex-col justify-between rounded-xl border border-border bg-card px-5 py-4 text-left transition-colors hover:border-foreground/20 hover:bg-muted/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() =>
                    setDialogState((current) => ({
                      ...current,
                      setupType: option.value,
                      programs:
                        option.value === 'programs' || option.value === 'departments_and_programs'
                          ? [makeDraft()]
                          : [],
                    }))
                  }
                >
                  <div className="space-y-3">
                    <div className="text-lg font-semibold leading-none text-foreground">
                      {option.label}
                    </div>
                    <p className="max-w-[18ch] text-sm leading-6 text-muted-foreground">
                      {option.description}
                    </p>
                  </div>
                  <div className="pt-4 text-sm font-medium text-foreground">Choose</div>
                </button>
              ))}
            </div>
          ) : (
            <div className="space-y-5">
              {dialogState.setupType === 'programs' && dialogState.mode === 'add' ? (
                <SelectField
                  id="department-selection"
                  label="Department"
                  value={dialogState.selectedDepartmentId}
                  onValueChange={(value) =>
                    setDialogState((current) => ({ ...current, selectedDepartmentId: value }))
                  }
                  options={departmentOptions}
                  placeholder="Select department"
                />
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  <SelectField
                    id="major-department"
                    label="Major Department"
                    value={dialogState.form.majorDepartmentId}
                    onValueChange={(value) =>
                      setDialogState((current) => ({
                        ...current,
                        form: { ...current.form, majorDepartmentId: value },
                      }))
                    }
                    options={majorDepartmentOptions}
                    placeholder="Select major department"
                  />
                  <SelectField
                    id="department-head"
                    label="Department Head"
                    value={dialogState.form.headUserId}
                    onValueChange={(value) =>
                      setDialogState((current) => ({
                        ...current,
                        form: { ...current.form, headUserId: value },
                      }))
                    }
                    options={headUserOptions}
                    placeholder="Select department head"
                  />
                  <div className="space-y-1.5 md:col-span-2">
                    <Label htmlFor="department-name">Department Name</Label>
                    <Input
                      id="department-name"
                      value={dialogState.form.name}
                      onChange={(event) =>
                        setDialogState((current) => ({
                          ...current,
                          form: { ...current.form, name: event.target.value },
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-1.5 md:col-span-2">
                    <Label htmlFor="department-code">Code</Label>
                    <Input
                      id="department-code"
                      value={dialogState.form.shortName}
                      onChange={(event) =>
                        setDialogState((current) => ({
                          ...current,
                          form: { ...current.form, shortName: event.target.value },
                        }))
                      }
                    />
                  </div>
                </div>
              )}

              {(dialogState.setupType === 'programs' ||
                dialogState.setupType === 'departments_and_programs') && (
                <div className="space-y-4 rounded-xl border border-border p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="font-medium">Programs</h3>
                      <p className="text-sm text-muted-foreground">
                        Add, revise, or remove program rows before saving.
                      </p>
                    </div>
                    <Button type="button" variant="outline" onClick={addProgramDraft}>
                      <Plus className="mr-2 h-4 w-4" />
                      Add Program
                    </Button>
                  </div>

                  {visibleProgramDrafts.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
                      No programs queued yet.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {visibleProgramDrafts.map((draft, index) => (
                        <div
                          key={draft.localId}
                          className="grid gap-3 rounded-lg border border-border p-3 md:grid-cols-[minmax(0,1fr)_12rem_auto]"
                        >
                          <div className="space-y-1.5">
                            <Label htmlFor={`program-name-${draft.localId}`}>Program Name</Label>
                            <Input
                              id={`program-name-${draft.localId}`}
                              value={draft.name}
                              onChange={(event) =>
                                updateProgramDraft(draft.localId, 'name', event.target.value)
                              }
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor={`program-code-${draft.localId}`}>Program Code</Label>
                            <Input
                              id={`program-code-${draft.localId}`}
                              value={draft.programCode}
                              onChange={(event) =>
                                updateProgramDraft(draft.localId, 'programCode', event.target.value)
                              }
                            />
                          </div>
                          <div className="flex items-end justify-end">
                            <Button
                              type="button"
                              variant="outline"
                              aria-label={`Remove program draft ${index + 1}`}
                              onClick={() => removeProgramDraft(draft.localId)}
                            >
                              <Trash2 className="mr-2 h-4 w-4" />
                              Remove
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            {dialogState.mode === 'add' && dialogState.setupType != null ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() =>
                  setDialogState((current) => ({
                    ...current,
                    setupType: null,
                    selectedDepartmentId: '',
                    form: emptyDepartmentForm(),
                    programs: [],
                  }))
                }
                disabled={saveDialogMutation.isPending}
              >
                <ChevronLeft className="mr-2 size-4" />
                Back
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialogState(emptyDialogState())}
              disabled={saveDialogMutation.isPending}
            >
              Cancel
            </Button>
            {dialogState.mode === 'add' && dialogState.setupType == null ? null : (
              <Button
                type="button"
                onClick={() => saveDialogMutation.mutate()}
                disabled={saveDialogMutation.isPending}
              >
                {saveDialogMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Saving
                  </>
                ) : dialogState.mode === 'edit' ? (
                  'Save Changes'
                ) : (
                  'Create'
                )}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteTarget != null}
        onOpenChange={(open) => (!open ? setDeleteTarget(null) : null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archive Record</DialogTitle>
            <DialogDescription>
              {deleteTarget == null
                ? ''
                : `Archive ${deleteTarget.label}? This record will be removed from active setup lists.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={deleteMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Archiving
                </>
              ) : (
                'Archive'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
