import { Fragment, type JSX, type KeyboardEvent } from 'react'
import { useEffect, useMemo, useState } from 'react'

import axios from 'axios'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  Download,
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
  deleteDepartment,
  deleteMajorDepartment,
  deleteProgram,
  downloadDepartmentsProgramsTemplate,
  type DepartmentsProgramsImportAnalyzeResponse,
  listDepartmentsPrograms,
  updateDepartment,
  updateMajorDepartment,
  updateProgram,
  type DepartmentsProgramsResponse,
  type HeadUserOption,
  type MajorDepartmentOption,
  type UniversitySetupDepartment,
} from '@/api/university-admin/university-setup'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { TablePagination } from '@/components/common/TablePagination'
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
import { UniversitySetupImportGuidanceCard } from '@/features/university-setup/components/UniversitySetupImportGuidanceCard'
import {
  UniversitySetupImportIssueSummary,
  type UniversitySetupImportIssueRow,
} from '@/features/university-setup/components/UniversitySetupImportIssueSummary'
import { useImportReviewPagination } from '@/features/university-setup/components/useImportReviewPagination'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { cn } from '@/lib/utils'

const QUERY_KEY = ['university-setup', 'departments-programs']
const PAGE_SIZE_OPTIONS = [5, 10, 25]
const UNASSIGNED_HEAD_USER_VALUE = '__none__'
const EMPTY_DEPARTMENTS: UniversitySetupDepartment[] = []
const EMPTY_MAJOR_DEPARTMENTS: MajorDepartmentOption[] = []
const EMPTY_HEAD_USERS: HeadUserOption[] = []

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
}

type MajorDepartmentManagementState = {
  open: boolean
  formOpen: boolean
  form: MajorDepartmentFormState
}

type ImportStep = 'select' | 'analyze'
type ImportDuplicateMode = 'replace' | 'skip'

type ImportState = {
  open: boolean
  step: ImportStep
  file: File | null
  duplicateMode: ImportDuplicateMode
  analysis: DepartmentsProgramsImportAnalyzeResponse | null
  error: string | null
}

function emptyMajorDepartmentForm(): MajorDepartmentFormState {
  return {
    id: null,
    name: '',
    shortName: '',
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
    duplicateMode: 'replace',
    analysis: null,
    error: null,
  }
}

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
  const [expandedImportDepartmentCodes, setExpandedImportDepartmentCodes] = useState<string[]>([])

  const setupQuery = useQuery({
    queryKey: QUERY_KEY,
    queryFn: listDepartmentsPrograms,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  })

  const departments = setupQuery.data?.departments ?? EMPTY_DEPARTMENTS
  const majorDepartments = setupQuery.data?.majorDepartments ?? EMPTY_MAJOR_DEPARTMENTS
  const headUsers = setupQuery.data?.headUsers ?? EMPTY_HEAD_USERS

  const filteredDepartments = useMemo(() => {
    const term = debouncedSearch.trim().toLowerCase()
    return departments.filter((department) => {
      const matchesMajor =
        majorDepartmentFilter === 'all' ||
        String(department.majorDepartmentId) === majorDepartmentFilter
      if (!matchesMajor) return false
      if (!term) return true
      const haystacks = [
        department.name,
        department.shortName ?? '',
        department.majorDepartmentName,
        department.headDisplayName ?? '',
        ...department.programs.flatMap((program) => [program.name, program.programCode]),
      ]
      return haystacks.some((value) => value.toLowerCase().includes(term))
    })
  }, [debouncedSearch, departments, majorDepartmentFilter])

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, majorDepartmentFilter])

  const totalPages = Math.max(1, Math.ceil(filteredDepartments.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedDepartments = filteredDepartments.slice((safePage - 1) * pageSize, safePage * pageSize)

  const refreshData = async (): Promise<DepartmentsProgramsResponse> => {
    const result = await queryClient.invalidateQueries({ queryKey: QUERY_KEY })
    void result
    return queryClient.fetchQuery({ queryKey: QUERY_KEY, queryFn: listDepartmentsPrograms })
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
      toast.success('Record deleted.')
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(resolveApiErrorMessage(error, 'Unable to delete the selected record.'))
    },
  })

  const saveMajorDepartmentMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: majorDepartmentManagement.form.name.trim(),
        shortName: majorDepartmentManagement.form.shortName.trim(),
      }
      if (!payload.name) {
        throw new Error('Major department name is required.')
      }
      if (!payload.shortName) {
        throw new Error('Major department code is required.')
      }
      if (majorDepartmentManagement.form.id != null) {
        return updateMajorDepartment(majorDepartmentManagement.form.id, payload)
      }
      return createMajorDepartment(payload)
    },
    onSuccess: async () => {
      await refreshData()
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
      const validation = validateUniversitySetupImportFile('departments-programs', importState.file)
      if (!validation.ok) {
        throw new Error(validation.error)
      }
      return analyzeDepartmentsProgramsImport(importState.file)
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
      return applyDepartmentsProgramsImport({
        duplicateMode: importState.duplicateMode,
        rows: analysis.rows.map((row) => ({
          rowNumber: row.rowNumber,
          rowType: row.rowType,
          entityCode: row.entityCode,
          entityName: row.entityName,
          majorDepartmentAlias: row.majorDepartmentAlias,
          departmentAlias: row.departmentAlias,
        })),
      })
    },
    onSuccess: async (summary) => {
      await refreshData()
      toast.success(
        [
          `${summary.departmentsCreated} departments created`,
          `${summary.departmentsUpdated} updated`,
          `${summary.departmentsSkipped} skipped`,
          `${summary.programsCreated} programs created`,
          `${summary.programsUpdated} updated`,
          `${summary.programsSkipped} skipped`,
        ].join(' • '),
      )
      setImportState(emptyImportState())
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
  const importAnalysis = importState.analysis
  const importHasBlockingErrors =
    importAnalysis != null &&
    (importAnalysis.errorCount > 0 || importAnalysis.globalErrors.length > 0)
  const importDepartmentNameByAlias = useMemo(() => {
    const entries = new Map<string, string>()
    for (const row of importAnalysis?.rows ?? []) {
      if (row.rowType !== 'department') continue
      const alias = row.entityCode.trim().toLowerCase()
      if (!alias) continue
      entries.set(alias, row.entityName)
    }
    return entries
  }, [importAnalysis])
  const importRowsGroupedForDisplay = useMemo(() => {
    const rows = importAnalysis?.rows ?? []
    const grouped: Array<
      | {
          kind: 'department'
          key: string
          row: (typeof rows)[number]
          programs: (typeof rows)[number][]
        }
      | {
          kind: 'program'
          key: string
          row: (typeof rows)[number]
        }
    > = []
    const departmentIndexes = new Map<string, number>()

    for (const row of rows) {
      if (row.rowType === 'department') {
        const key = row.entityCode.trim().toLowerCase()
        departmentIndexes.set(key, grouped.length)
        grouped.push({
          kind: 'department',
          key,
          row,
          programs: [],
        })
        continue
      }

      const parentKey = row.departmentAlias?.trim().toLowerCase() ?? ''
      const parentIndex = departmentIndexes.get(parentKey)
      if (parentIndex != null) {
        const parent = grouped[parentIndex]
        if (parent?.kind === 'department') {
          parent.programs.push(row)
          continue
        }
      }

      grouped.push({
        kind: 'program',
        key: `${row.rowNumber}-${row.entityCode}`,
        row,
      })
    }

    return grouped
  }, [importAnalysis])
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
    items: importRowsGroupedForDisplay,
    resetKey: importAnalysis,
  })

  useEffect(() => {
    if (!importAnalysis) {
      setExpandedImportDepartmentCodes([])
      return
    }
    setExpandedImportDepartmentCodes(
      importAnalysis.rows
        .filter((row) => row.rowType === 'department')
        .map((row) => row.entityCode.trim().toLowerCase()),
    )
  }, [importAnalysis])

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

  function toggleImportDepartment(code: string): void {
    setExpandedImportDepartmentCodes((current) =>
      current.includes(code) ? current.filter((item) => item !== code) : [...current, code],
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
        analysis: null,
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
    ;(
      document.getElementById('departments-programs-import-file') as HTMLInputElement | null
    )?.click()
  }

  const visibleProgramDrafts = dialogState.programs.filter((draft) => !draft.removed)

  return (
    <div className="space-y-6">
      <PageSectionIntro
        eyebrow="University setup"
        title="Departments & Programs"
        description="Manage your live academic structure using departments, programs, and parent-department major labels from the database."
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-muted-foreground">
          {setupQuery.isFetching
            ? 'Refreshing academic structure...'
            : `${filteredDepartments.length} departments`}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setImportState((current) => ({ ...current, open: true }))}
          >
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
              value={majorDepartmentFilter}
              onValueChange={setMajorDepartmentFilter}
              options={majorDepartmentFilterOptions}
              placeholder="Select major department"
            />
          </div>
        }
      />

      {setupQuery.isLoading ? (
        <div className="flex min-h-64 items-center justify-center rounded-xl border border-border bg-card">
          <Loader2 className="mr-3 h-5 w-5 animate-spin" />
          Loading departments and programs...
        </div>
      ) : setupQuery.isError ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive">
          {resolveApiErrorMessage(setupQuery.error, 'Unable to load departments and programs.')}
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
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagedDepartments.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={7}
                    className="py-10 text-center text-sm text-muted-foreground"
                  >
                    No departments matched your current filters.
                  </TableCell>
                </TableRow>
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
                          <Badge variant="secondary">{department.programs.length}</Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex justify-end gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              aria-label={`Edit department ${department.name}`}
                              onClick={() => openEditDialog(department)}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              aria-label={`Delete department ${department.name}`}
                              onClick={() =>
                                setDeleteTarget({
                                  kind: 'department',
                                  id: department.id,
                                  label: department.name,
                                })
                              }
                            >
                              <Trash2 className="h-4 w-4" />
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
                              <TableCell>
                                <div className="flex justify-end gap-2">
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    aria-label={`Delete program ${program.name}`}
                                    onClick={() =>
                                      setDeleteTarget({
                                        kind: 'program',
                                        id: program.id,
                                        label: program.name,
                                      })
                                    }
                                  >
                                    <Trash2 className="h-4 w-4" />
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
            </TableBody>
          </Table>

          <div className="border-t border-border px-4 py-3">
            <TablePagination
              pagination={{
                page: safePage,
                pageSize,
                totalItems: filteredDepartments.length,
                totalPages,
              }}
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
              <DialogTitle>Import Departments & Programs</DialogTitle>
              <DialogDescription className="mt-2">
                Upload a CSV, review validation results, then import it into your live academic
                structure.
              </DialogDescription>
            </div>
          </DialogHeader>

          {importState.step === 'select' ? (
            <>
              <div className="min-h-0 overflow-y-auto px-6 py-6">
                <div className="space-y-5">
                  <UniversitySetupImportGuidanceCard
                    summary="Use one row per department or program. The template already includes sample rows you can copy and replace with your own department and program names."
                    columnEntries={[
                      {
                        label: 'row_type',
                        content: (
                          <>use `department` for a department row or `program` for a program row.</>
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
                    ]}
                    beforeUploadEntries={[
                      {
                        content: (
                          <>
                            For department rows, fill in `major_department_alias` with an existing
                            major department code, like `COL`.
                          </>
                        ),
                      },
                      {
                        content: (
                          <>
                            For program rows, leave `major_department_alias` blank and put the
                            department code in `department_alias`, like `COE`.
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

                  <div className="flex items-center justify-between rounded-xl border border-border bg-card p-4 shadow-sm">
                    <div className="flex items-center gap-3">
                      <div className="grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground">
                        <Download className="size-5" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-foreground">Need a template?</p>
                        <p className="text-xs text-muted-foreground">
                          Download a beginner-friendly sample CSV with example department and
                          program rows.
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      className="text-primary"
                      onClick={downloadDepartmentsProgramsTemplate}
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
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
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
                            Existing departments or programs matched by code will follow one global
                            action.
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
                            {importAnalysis.duplicateMatches.length} duplicate match
                            {importAnalysis.duplicateMatches.length === 1 ? '' : 'es'} detected
                          </p>
                          {importAnalysis.duplicateMatches.map((match) => (
                            <p key={`${match.rowType}-${match.rowNumber}-${match.entityCode}`}>
                              Row {match.rowNumber}: {match.entityCode} matches existing{' '}
                              {match.rowType === 'department' ? 'department' : 'program'} "
                              {match.existingName}".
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
                            <TableHead className="w-12" />
                            <TableHead>Row</TableHead>
                            <TableHead>Type</TableHead>
                            <TableHead>Code</TableHead>
                            <TableHead>Name</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead>Notes</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {importReviewPagination.pagedItems.map((entry) => {
                            if (entry.kind === 'program') {
                              const row = entry.row
                              const parentDepartmentName =
                                row.departmentAlias != null
                                  ? (importDepartmentNameByAlias.get(
                                      row.departmentAlias.trim().toLowerCase(),
                                    ) ?? row.departmentAlias)
                                  : null
                              return (
                                <TableRow key={entry.key} className="bg-muted/20">
                                  <TableCell />
                                  <TableCell>{row.rowNumber}</TableCell>
                                  <TableCell>
                                    <Badge variant="outline">Program</Badge>
                                  </TableCell>
                                  <TableCell>{row.entityCode}</TableCell>
                                  <TableCell>
                                    <div className="pl-6">
                                      <p className="font-medium text-foreground">
                                        {row.entityName}
                                      </p>
                                      <p className="mt-1 text-xs text-muted-foreground">
                                        Under {parentDepartmentName}
                                      </p>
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
                              )
                            }

                            const expanded = expandedImportDepartmentCodes.includes(entry.key)
                            return (
                              <Fragment key={entry.key}>
                                <TableRow>
                                  <TableCell>
                                    {entry.programs.length > 0 ? (
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        aria-label={`${expanded ? 'Collapse' : 'Expand'} ${entry.row.entityName}`}
                                        onClick={() => toggleImportDepartment(entry.key)}
                                      >
                                        {expanded ? (
                                          <ChevronDown className="h-4 w-4" />
                                        ) : (
                                          <ChevronRight className="h-4 w-4" />
                                        )}
                                      </Button>
                                    ) : null}
                                  </TableCell>
                                  <TableCell>{entry.row.rowNumber}</TableCell>
                                  <TableCell>
                                    <Badge variant="secondary">Department</Badge>
                                  </TableCell>
                                  <TableCell>{entry.row.entityCode}</TableCell>
                                  <TableCell>
                                    <div>
                                      <p className="font-medium text-foreground">
                                        {entry.row.entityName}
                                      </p>
                                      <p className="mt-1 text-xs text-muted-foreground">
                                        {entry.programs.length} linked program
                                        {entry.programs.length === 1 ? '' : 's'}
                                      </p>
                                    </div>
                                  </TableCell>
                                  <TableCell>
                                    <Badge
                                      variant={
                                        entry.row.status === 'error'
                                          ? 'destructive'
                                          : entry.row.status === 'warning'
                                            ? 'secondary'
                                            : 'outline'
                                      }
                                    >
                                      {entry.row.status}
                                    </Badge>
                                  </TableCell>
                                  <TableCell className="text-sm text-muted-foreground">
                                    {entry.row.messages.length
                                      ? entry.row.messages.join(' ')
                                      : 'Ready to import.'}
                                  </TableCell>
                                </TableRow>
                                {expanded
                                  ? entry.programs.map((row) => (
                                      <TableRow
                                        key={`${row.rowType}-${row.rowNumber}-${row.entityCode}`}
                                        className="bg-muted/20"
                                      >
                                        <TableCell />
                                        <TableCell>{row.rowNumber}</TableCell>
                                        <TableCell>
                                          <Badge variant="outline">Program</Badge>
                                        </TableCell>
                                        <TableCell>{row.entityCode}</TableCell>
                                        <TableCell>
                                          <div className="pl-6">
                                            <p className="font-medium text-foreground">
                                              {row.entityName}
                                            </p>
                                            <p className="mt-1 text-xs text-muted-foreground">
                                              Under {entry.row.entityName}
                                            </p>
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
                                  : null}
                              </Fragment>
                            )
                          })}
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
                  <ChevronLeft className="mr-2 h-4 w-4" />
                  Back
                </Button>
                <Button
                  onClick={() => applyImportMutation.mutate()}
                  disabled={importHasBlockingErrors || applyImportMutation.isPending}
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
                    <TableHead>Linked Departments</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredMajorDepartments.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={4}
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
                                aria-label={`Delete major department ${majorDepartment.name}`}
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
            <DialogDescription>
              {dialogState.mode === 'edit'
                ? 'Update the department details and keep its programs aligned with the database.'
                : 'Create departments and programs using the live university-setup API.'}
            </DialogDescription>
          </DialogHeader>

          {dialogState.mode === 'add' && dialogState.setupType == null ? (
            <div className="grid gap-3 md:grid-cols-3">
              {[
                {
                  value: 'departments' as const,
                  label: 'Departments',
                  description: 'Create a child department under an existing major department.',
                },
                {
                  value: 'programs' as const,
                  label: 'Programs',
                  description: 'Add one or more programs under an existing department.',
                },
                {
                  value: 'departments_and_programs' as const,
                  label: 'Departments & Programs',
                  description: 'Create a department and its programs together.',
                },
              ].map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className="rounded-xl border border-border bg-card p-4 text-left shadow-sm transition hover:border-primary"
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
                  <div className="font-medium">{option.label}</div>
                  <p className="mt-2 text-sm text-muted-foreground">{option.description}</p>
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
            <DialogTitle>Delete Record</DialogTitle>
            <DialogDescription>
              {deleteTarget == null
                ? ''
                : `Delete ${deleteTarget.label}? This change is persisted immediately.`}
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
                  Deleting
                </>
              ) : (
                'Delete'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
