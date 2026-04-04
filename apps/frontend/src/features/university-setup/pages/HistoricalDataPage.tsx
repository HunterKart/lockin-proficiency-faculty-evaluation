import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Check,
  ChevronLeft,
  CircleAlert,
  Download,
  FileSpreadsheet,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'

import type { TemplateStatus, TemplateSummary } from '@/api/evaluations/templates'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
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
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { SelectField as SharedSelectField } from '@/components/ui/select-field'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { useAssignmentSchedulingTemplates } from '@/hooks/useEvaluationTemplates'
import { cn } from '@/lib/utils'

type HistoricalRowType = 'College' | 'Senior High' | 'Basic Ed'

type HistoricalTemplateBinding = {
  id: number
  name: string
  status: TemplateStatus
  version: number
}

type HistoricalArchiveRow = {
  id: string
  academicYear: string
  semester: string
  type: HistoricalRowType
  uploadedAt: string
  fileName: string
  sizeBytes: number
  evaluationTemplate: HistoricalTemplateBinding
  deleted?: boolean
}

type DeleteTarget = {
  id: string
  fileName: string
  academicYear: string
  semester: string
}

type ImportStep = 'meta' | 'upload' | 'analyze' | 'success'
type ImportFlowStep = Exclude<ImportStep, 'success'>

type AnalyzeStatus = 'valid' | 'warnings' | 'errors'

const BASE_ROWS: HistoricalArchiveRow[] = [
  {
    id: 'h-1',
    academicYear: '2022-2023',
    semester: '1st Semester',
    type: 'Basic Ed',
    uploadedAt: 'Oct 12, 2023',
    fileName: 'basic_ed_eval_2022_1st.csv',
    sizeBytes: 184_000,
    evaluationTemplate: {
      id: 1001,
      name: 'Basic Education Faculty Evaluation',
      status: 'active',
      version: 3,
    },
  },
  {
    id: 'h-2',
    academicYear: '2022-2023',
    semester: '2nd Semester',
    type: 'Senior High',
    uploadedAt: 'May 24, 2023',
    fileName: 'shs_eval_2022_2nd.xlsx',
    sizeBytes: 2_100_000,
    evaluationTemplate: {
      id: 1002,
      name: 'Senior High Faculty Evaluation',
      status: 'assigned',
      version: 4,
    },
  },
  {
    id: 'h-3',
    academicYear: '2021-2022',
    semester: '1st Semester',
    type: 'College',
    uploadedAt: 'Nov 05, 2022',
    fileName: 'college_eval_2021_1st.xlsx',
    sizeBytes: 840_000,
    evaluationTemplate: {
      id: 1003,
      name: 'College Faculty Evaluation',
      status: 'archived',
      version: 2,
    },
  },
  {
    id: 'h-4',
    academicYear: '2021-2022',
    semester: '2nd Semester',
    type: 'College',
    uploadedAt: 'Jun 18, 2022',
    fileName: 'college_eval_2021_2nd.csv',
    sizeBytes: 1_020_000,
    evaluationTemplate: {
      id: 1004,
      name: 'College Peer Evaluation',
      status: 'active',
      version: 5,
    },
  },
  {
    id: 'h-5',
    academicYear: '2021-2022',
    semester: '1st Semester',
    type: 'Senior High',
    uploadedAt: 'Jun 18, 2022',
    fileName: 'shs_eval_2021_1st.csv',
    sizeBytes: 640_000,
    evaluationTemplate: {
      id: 1005,
      name: 'Senior High Classroom Evaluation',
      status: 'archived',
      version: 1,
    },
  },
]

const TYPE_OPTIONS: Array<{ value: HistoricalRowType; label: string; description: string }> = [
  { value: 'Basic Ed', label: 'Basic Ed', description: 'Basic education archive records' },
  { value: 'Senior High', label: 'Senior High', description: 'Senior high archive records' },
  { value: 'College', label: 'College', description: 'College archive records' },
]

const SEMESTER_OPTIONS = [
  { value: '', label: 'Select semester' },
  { value: '1st Semester', label: '1st Semester' },
  { value: '2nd Semester', label: '2nd Semester' },
  { value: 'Summer', label: 'Summer' },
]

const IMPORT_ACADEMIC_YEAR_SEED = ['2026-2027', '2025-2026', '2024-2025', '2023-2024']

function newId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / Math.pow(1024, idx)
  return `${value.toFixed(value >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`
}

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 500)
}

function isAllowedImportFile(file: File): boolean {
  const allowed = ['.csv', '.xls', '.xlsx']
  const lower = file.name.toLowerCase()
  const okExt = allowed.some((ext) => lower.endsWith(ext))
  const maxBytes = 10 * 1024 * 1024
  return okExt && file.size <= maxBytes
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

function isEligibleHistoricalTemplate(template: TemplateSummary): boolean {
  return (
    template.intended_evaluator === 'student' &&
    (template.status === 'active' ||
      template.status === 'assigned' ||
      template.status === 'archived')
  )
}

function formatTemplateStatus(status: TemplateStatus): string {
  if (status === 'assigned') return 'Assigned'
  return status.charAt(0).toUpperCase() + status.slice(1)
}

function formatTemplateLabel(template: HistoricalTemplateBinding): string {
  return `${template.name} · ${formatTemplateStatus(template.status)} · v${template.version}`
}

function toHistoricalTemplateBinding(template: TemplateSummary): HistoricalTemplateBinding {
  return {
    id: template.id,
    name: template.name,
    status: template.status,
    version: template.version,
  }
}

function SelectField(props: {
  id: string
  label?: string
  value: string
  onChange: (next: string) => void
  options: Array<{ value: string; label: string }>
  placeholder?: string
  disabled?: boolean
  ariaInvalid?: boolean
  containerClassName?: string
}): JSX.Element {
  const {
    id,
    label,
    value,
    onChange,
    options,
    placeholder,
    disabled,
    ariaInvalid,
    containerClassName,
  } = props
  const resolvedPlaceholder = placeholder ?? options[0]?.label ?? 'Select an option'
  const selectOptions = options.filter((option) => option.value !== '')
  return (
    <SharedSelectField
      id={id}
      label={label}
      value={value}
      onValueChange={onChange}
      options={selectOptions}
      disabled={disabled}
      placeholder={resolvedPlaceholder}
      ariaInvalid={ariaInvalid}
      containerClassName={containerClassName}
      triggerClassName="h-11 px-4"
    />
  )
}

function stepLabel(step: ImportFlowStep): string {
  if (step === 'meta') return 'Fill Up'
  if (step === 'upload') return 'Upload File'
  return 'Analyze File'
}

function HistoricalImportStepIndicator({
  currentStep,
}: {
  currentStep: ImportFlowStep
}): JSX.Element {
  const steps: ImportFlowStep[] = ['meta', 'upload', 'analyze']
  const currentIndex = steps.indexOf(currentStep)

  return (
    <ol className="grid gap-2 border-b border-border px-6 py-4 sm:grid-cols-3">
      {steps.map((step, index) => {
        const isCurrent = step === currentStep
        const isComplete = index < currentIndex

        return (
          <li
            key={step}
            className={cn(
              'flex items-center gap-3 rounded-lg border px-3 py-3 text-sm',
              isCurrent
                ? 'border-primary/40 bg-primary/5 text-foreground'
                : isComplete
                  ? 'border-border bg-muted/20 text-foreground'
                  : 'border-border/80 bg-background text-muted-foreground',
            )}
          >
            <span
              className={cn(
                'flex size-7 shrink-0 items-center justify-center rounded-md border text-xs font-semibold',
                isCurrent
                  ? 'border-primary/40 bg-primary text-primary-foreground'
                  : isComplete
                    ? 'border-border bg-background'
                    : 'border-border bg-muted/30',
              )}
            >
              {isComplete ? <Check className="size-4" /> : index + 1}
            </span>
            <span className="font-medium">{stepLabel(step)}</span>
          </li>
        )
      })}
    </ol>
  )
}

function EvaluationFormAvailabilityNotice({
  title,
  description,
  actionLabel,
  onOpenTemplates,
}: {
  title: string
  description: string
  actionLabel: string
  onOpenTemplates: () => void
}): JSX.Element {
  return (
    <div className="rounded-xl border border-dashed border-amber-400/60 bg-amber-50/70 p-4 text-sm text-amber-950">
      <div className="flex items-start gap-3">
        <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <div className="space-y-2">
          <p className="font-semibold">{title}</p>
          <p>{description}</p>
          <Button type="button" variant="secondary" onClick={onOpenTemplates}>
            {actionLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}

function EvaluationFormRecoveryChoiceDialog({
  open,
  onOpenChange,
  onImport,
  onCreate,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImport: () => void
  onCreate: () => void
}): JSX.Element {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(92vw,30rem)] rounded-xl">
        <DialogHeader>
          <DialogTitle>Open Evaluation Form</DialogTitle>
          <DialogDescription>
            Choose how you want to prepare the evaluation form template before returning to
            historical evaluations import.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Button type="button" onClick={onImport}>
            Import Form
          </Button>
          <Button type="button" variant="outline" onClick={onCreate}>
            Create Template
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export default function HistoricalDataPage(): JSX.Element {
  const navigate = useNavigate()
  const location = useRouterState({ select: (state) => state.location })
  const schedulingTemplatesQuery = useAssignmentSchedulingTemplates()
  const [archiveRows, setArchiveRows] = useState<HistoricalArchiveRow[]>(() => BASE_ROWS)
  const [search, setSearch] = useState('')
  const [yearFilter, setYearFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const debouncedSearch = useDebouncedValue(search, 250)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const selectAllRef = useRef<HTMLInputElement>(null)

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null)

  const [importOpen, setImportOpen] = useState(false)
  const [templateRecoveryChoiceOpen, setTemplateRecoveryChoiceOpen] = useState(false)
  const [importStep, setImportStep] = useState<ImportStep>('meta')
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importDragging, setImportDragging] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)

  const [metaType, setMetaType] = useState<HistoricalRowType | ''>('')
  const [metaAcademicYear, setMetaAcademicYear] = useState('')
  const [metaSemester, setMetaSemester] = useState('')
  const [metaTemplateId, setMetaTemplateId] = useState('')
  const [showMetaValidation, setShowMetaValidation] = useState(false)

  const [analyzeRowsDetected, setAnalyzeRowsDetected] = useState<number | null>(null)
  const [analyzeStatus, setAnalyzeStatus] = useState<AnalyzeStatus>('valid')
  const [analyzeErrorCount, setAnalyzeErrorCount] = useState(0)
  const [completedInfo, setCompletedInfo] = useState<{
    uploadedAt: string
    academicYear: string
    semester: string
    sizeLabel: string
    evaluationTemplate: HistoricalTemplateBinding
  } | null>(null)
  const eligibleTemplates = useMemo(
    () => (schedulingTemplatesQuery.data ?? []).filter(isEligibleHistoricalTemplate),
    [schedulingTemplatesQuery.data],
  )
  const selectedTemplate = useMemo(
    () => eligibleTemplates.find((template) => String(template.id) === metaTemplateId) ?? null,
    [eligibleTemplates, metaTemplateId],
  )
  const metaReady =
    metaType !== '' && metaAcademicYear !== '' && metaSemester !== '' && selectedTemplate != null
  const analyzedRowCount = analyzeRowsDetected ?? 0
  const analyzedIssueCount =
    analyzeStatus === 'errors' ? analyzeErrorCount : analyzeStatus === 'warnings' ? 1 : 0
  const analyzedValidRows =
    analyzeStatus === 'errors'
      ? Math.max(analyzedRowCount - analyzeErrorCount, 0)
      : analyzedRowCount
  const analyzeSummaryMessage =
    analyzeStatus === 'errors'
      ? 'File could not be imported due to validation errors.'
      : analyzeStatus === 'warnings'
        ? 'Historical file can be imported with warnings.'
        : 'Historical file is ready to import.'
  const analyzeSummaryDetails =
    analyzeStatus === 'errors'
      ? [
          `${analyzeErrorCount} critical errors were detected during archive validation.`,
          'Download the error report, correct the file, and upload it again.',
        ]
      : analyzeStatus === 'warnings'
        ? [
            'Warnings were detected, but the archive import can still proceed.',
            'Please verify the file format for audit accuracy before confirming.',
          ]
        : [
            'Required file structure was validated.',
            'Archive metadata aligns with the selected academic year and semester.',
            'The file can be stored as a historical reference archive.',
          ]

  const importAcademicYearOptions = useMemo(() => {
    const years = Array.from(
      new Set([
        ...IMPORT_ACADEMIC_YEAR_SEED,
        ...archiveRows.filter((row) => !row.deleted).map((row) => row.academicYear),
      ]),
    ).sort((a, b) => b.localeCompare(a))

    return years.map((academicYear) => ({ value: academicYear, label: academicYear }))
  }, [archiveRows])

  const templateOptions = useMemo(
    () =>
      eligibleTemplates.map((template) => ({
        value: String(template.id),
        label: formatTemplateLabel(toHistoricalTemplateBinding(template)),
      })),
    [eligibleTemplates],
  )

  const yearOptions = useMemo(() => {
    const years = Array.from(
      new Set(archiveRows.filter((r) => !r.deleted).map((r) => r.academicYear)),
    ).sort((a, b) => b.localeCompare(a))
    return [
      { value: 'all', label: 'All Academic Years' },
      ...years.map((y) => ({ value: y, label: y })),
    ]
  }, [archiveRows])

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase()
    return archiveRows
      .filter((r) => !r.deleted)
      .filter((r) => {
        if (yearFilter !== 'all' && r.academicYear !== yearFilter) return false
        if (!q) return true
        return (
          r.fileName.toLowerCase().includes(q) ||
          r.type.toLowerCase().includes(q) ||
          r.semester.toLowerCase().includes(q) ||
          r.uploadedAt.toLowerCase().includes(q) ||
          r.evaluationTemplate.name.toLowerCase().includes(q) ||
          formatTemplateLabel(r.evaluationTemplate).toLowerCase().includes(q)
        )
      })
  }, [archiveRows, debouncedSearch, yearFilter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, pageSize, safePage])

  const visibleRowIds = useMemo(() => pageRows.map((r) => r.id), [pageRows])
  const visibleSelectedCount = useMemo(() => {
    let count = 0
    for (const id of visibleRowIds) {
      if (selectedIds.has(id)) count += 1
    }
    return count
  }, [selectedIds, visibleRowIds])
  const allVisibleSelected =
    visibleRowIds.length > 0 && visibleSelectedCount === visibleRowIds.length
  const someVisibleSelected = visibleSelectedCount > 0 && !allVisibleSelected

  useEffect(() => {
    if (!selectAllRef.current) return
    selectAllRef.current.indeterminate = someVisibleSelected
  }, [someVisibleSelected])

  const toggleRowSelection = (rowId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(rowId)) next.delete(rowId)
      else next.add(rowId)
      return next
    })
  }

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (allVisibleSelected) {
        for (const id of visibleRowIds) next.delete(id)
      } else {
        for (const id of visibleRowIds) next.add(id)
      }
      return next
    })
  }

  const requestDelete = (r: HistoricalArchiveRow) => {
    setDeleteTarget({
      id: r.id,
      fileName: r.fileName,
      academicYear: r.academicYear,
      semester: r.semester,
    })
    setDeleteOpen(true)
  }

  const confirmDelete = () => {
    if (!deleteTarget) return
    setArchiveRows((prev) =>
      prev.map((x) => (x.id === deleteTarget.id ? { ...x, deleted: true } : x)),
    )
    setDeleteOpen(false)
    setDeleteTarget(null)
  }

  const resetImport = useCallback(() => {
    setImportStep('meta')
    setImportFile(null)
    setImportDragging(false)
    setImportError(null)
    setTemplateRecoveryChoiceOpen(false)
    setMetaType('')
    setMetaAcademicYear('')
    setMetaSemester('')
    setMetaTemplateId('')
    setShowMetaValidation(false)
    setAnalyzeRowsDetected(null)
    setAnalyzeStatus('valid')
    setAnalyzeErrorCount(0)
    setCompletedInfo(null)
  }, [])

  const selectFile = (file: File) => {
    if (!isAllowedImportFile(file)) {
      setImportFile(null)
      setImportError('Invalid file. Please upload a CSV/XLS/XLSX file (Max. 10MB).')
      return
    }
    setImportFile(file)
    setImportError(null)
  }

  const confirmArchive = () => {
    if (!importFile) return
    if (!metaType || !metaAcademicYear || !metaSemester || !selectedTemplate) return

    const uploadedAt = new Date().toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    })
    const academicYear = metaAcademicYear
    const nextRow: HistoricalArchiveRow = {
      id: newId('hist'),
      academicYear,
      semester: metaSemester,
      type: metaType,
      uploadedAt,
      fileName: importFile.name,
      sizeBytes: importFile.size,
      evaluationTemplate: toHistoricalTemplateBinding(selectedTemplate),
    }
    setArchiveRows((prev) => [nextRow, ...prev])
    setCompletedInfo({
      uploadedAt,
      academicYear,
      semester: metaSemester,
      sizeLabel: formatBytes(nextRow.sizeBytes),
      evaluationTemplate: nextRow.evaluationTemplate,
    })
    setImportStep('success')
  }

  const openSchoolYearManager = () => {
    void navigate({
      to: location.pathname,
      search: {
        ...searchToObject(location.search),
        view: 'evaluation_assignment',
        manageSchoolYears: 'open',
      },
    })
  }

  const openEvaluationForm = (mode: 'create' | 'import') => {
    setTemplateRecoveryChoiceOpen(false)
    setImportOpen(false)
    resetImport()
    void navigate({
      to: location.pathname,
      search: {
        ...searchToObject(location.search),
        view: 'evaluation_form',
        templateMode: mode,
      },
    })
  }

  return (
    <section aria-label="University setup historical evaluations" className="space-y-6">
      <PageSectionIntro
        eyebrow="University Setup"
        title="Historical Evaluations"
        description="Manage archived historical evaluation imports and their mapped evaluation form templates for audit and review."
        actions={
          <Button
            onClick={() => {
              resetImport()
              setImportOpen(true)
            }}
          >
            <Upload className="mr-2 size-4" />
            Import historical evaluations
          </Button>
        }
      />

      <FiltersToolbar
        search={
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
              placeholder="Search historical evaluation files"
              aria-label="Search historical evaluation files"
              className="pl-9"
            />
          </div>
        }
        filters={
          <div className="w-full sm:w-60">
            <SelectField
              id="historical-year-filter"
              value={yearFilter}
              onChange={(next) => {
                setYearFilter(next)
                setPage(1)
              }}
              options={yearOptions}
            />
          </div>
        }
      />

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  ref={selectAllRef}
                  checked={allVisibleSelected}
                  disabled={visibleRowIds.length === 0}
                  onChange={toggleSelectAllVisible}
                  aria-label="Select all"
                />
              </TableHead>
              <TableHead>Academic Year</TableHead>
              <TableHead>Semester</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Evaluation Form</TableHead>
              <TableHead>Date Uploaded</TableHead>
              <TableHead className="w-24 text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="p-8 text-center text-sm text-muted-foreground">
                  {archiveRows.filter((r) => !r.deleted).length === 0
                    ? 'No historical evaluations uploaded yet.'
                    : 'No matching files found.'}
                </TableCell>
              </TableRow>
            ) : (
              pageRows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Checkbox
                      checked={selectedIds.has(r.id)}
                      onChange={() => toggleRowSelection(r.id)}
                      aria-label={`Select ${r.fileName}`}
                    />
                  </TableCell>
                  <TableCell className="font-medium text-foreground">{r.academicYear}</TableCell>
                  <TableCell className="text-muted-foreground">{r.semester}</TableCell>
                  <TableCell className="text-muted-foreground">{r.type}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatTemplateLabel(r.evaluationTemplate)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{r.uploadedAt}</TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label="Download archive"
                        onClick={() => {
                          downloadTextFile(
                            r.fileName,
                            `academicYear,semester,type,evaluationForm,uploadedAt,fileName,size\n${r.academicYear},${r.semester},${r.type},${formatTemplateLabel(r.evaluationTemplate)},${r.uploadedAt},${r.fileName},${formatBytes(r.sizeBytes)}\n`,
                            'text/csv;charset=utf-8',
                          )
                        }}
                      >
                        <Download className="size-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-destructive"
                        aria-label="Delete archive"
                        onClick={() => requestDelete(r)}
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
              totalItems: filtered.length,
              totalPages,
            }}
            onPageChange={setPage}
            onPageSizeChange={(nextPageSize) => {
              setPageSize(nextPageSize)
              setPage(1)
            }}
            pageSizeOptions={[5, 10, 25]}
            showFirstLastButtons={false}
          />
        </div>
      </div>

      <Dialog
        open={deleteOpen}
        onOpenChange={(next) => {
          setDeleteOpen(next)
          if (!next) setDeleteTarget(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
            <DialogTitle>Delete archived file?</DialogTitle>
            <DialogDescription>
              This will remove the file from the archive list. You can restore later.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-xl border border-border bg-muted/10 p-4 text-sm">
            <p className="font-medium text-foreground">{deleteTarget?.fileName ?? '—'}</p>
            <p className="text-muted-foreground">
              {deleteTarget ? `${deleteTarget.academicYear} · ${deleteTarget.semester}` : ''}
            </p>
          </div>

          <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4">
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={confirmDelete} disabled={!deleteTarget}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={importOpen}
        onOpenChange={(next) => {
          if (!next) resetImport()
          setImportOpen(next)
        }}
      >
        {importStep === 'success' ? (
          <DialogContent className="sm:max-w-md">
            <>
              <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
                <DialogTitle>File Successfully Imported</DialogTitle>
              </DialogHeader>

              <div className="space-y-4 text-center">
                <div className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-300">
                  <Check className="size-7" />
                </div>
                <div className="space-y-1">
                  <p className="text-lg font-semibold text-foreground">
                    File successfully imported
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {importFile?.name ?? 'The file'} has been securely stored in the repository and
                    is now available in historical evaluations.
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-muted/10 p-4 text-left">
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">DATE UPLOADED</p>
                      <p className="font-medium text-foreground">
                        {completedInfo?.uploadedAt ?? '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">FILE SIZE</p>
                      <p className="font-medium text-foreground">
                        {completedInfo?.sizeLabel ?? '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">TYPE</p>
                      <p className="font-medium text-foreground">{metaType || '—'}</p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">ACADEMIC YEAR</p>
                      <p className="font-medium text-foreground">
                        {completedInfo?.academicYear ?? '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">SEMESTER</p>
                      <p className="font-medium text-foreground">
                        {completedInfo?.semester ?? '—'}
                      </p>
                    </div>
                    <div className="col-span-2">
                      <p className="text-xs font-semibold text-muted-foreground">EVALUATION FORM</p>
                      <p className="font-medium text-foreground">
                        {completedInfo
                          ? formatTemplateLabel(completedInfo.evaluationTemplate)
                          : '—'}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4 sm:flex sm:justify-between">
                <Button variant="outline" onClick={() => setImportOpen(false)}>
                  Close
                </Button>
                <Button onClick={() => setImportOpen(false)}>Go to Historical Evaluations</Button>
              </DialogFooter>
            </>
          </DialogContent>
        ) : (
          <DialogContent
            className={cn(
              'max-h-[calc(100vh-1.5rem)] max-w-[calc(100vw-1.5rem)] grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0',
              importStep === 'meta' ? 'sm:max-w-4xl' : 'lg:max-w-5xl',
            )}
          >
            <DialogHeader className="border-b px-6 py-5">
              <DialogTitle>Import Historical Evaluations</DialogTitle>
              <DialogDescription>
                Upload a historical evaluation file and map it to the evaluation form template used
                for that dataset.
              </DialogDescription>
            </DialogHeader>

            <HistoricalImportStepIndicator currentStep={importStep} />

            {importStep === 'meta' ? (
              <>
                <div data-testid="historical-import-modal-body" className="min-h-0 overflow-y-auto">
                  <div className="divide-y divide-border">
                    <div className="space-y-3 px-6 py-5">
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-foreground">Type</p>
                        <p className="text-sm leading-6 text-muted-foreground">
                          Choose which archive collection this upload belongs to.
                        </p>
                      </div>

                      <div className="space-y-3">
                        <RadioGroup
                          value={metaType}
                          onValueChange={(nextValue) => setMetaType(nextValue as HistoricalRowType)}
                          className="grid gap-3 md:grid-cols-3"
                        >
                          {TYPE_OPTIONS.map((opt) => {
                            const active = metaType === opt.value
                            return (
                              <label
                                key={opt.value}
                                htmlFor={`historical-type-${opt.value}`}
                                className={
                                  active
                                    ? 'flex min-h-[6.75rem] cursor-pointer flex-col justify-between rounded-lg border border-primary bg-primary/5 px-4 py-3 transition-colors'
                                    : 'flex min-h-[6.75rem] cursor-pointer flex-col justify-between rounded-lg border border-border bg-background px-4 py-3 transition-colors hover:border-muted-foreground/40 hover:bg-muted/20'
                                }
                              >
                                <div className="flex items-start justify-between gap-4">
                                  <p className="font-semibold text-foreground">{opt.label}</p>
                                  <RadioGroupItem
                                    id={`historical-type-${opt.value}`}
                                    value={opt.value}
                                    aria-label={opt.label}
                                  />
                                </div>
                                <p className="text-sm leading-5 text-muted-foreground">
                                  {opt.description}
                                </p>
                              </label>
                            )
                          })}
                        </RadioGroup>

                        <div className="min-h-4">
                          {showMetaValidation && !metaType ? (
                            <p className="text-xs text-destructive">Type is required.</p>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div className="px-6 py-5">
                      <div className="grid gap-4 md:grid-cols-2">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <Label htmlFor="historical-academic-year">Academic Year</Label>
                            <Button
                              type="button"
                              variant="ghost"
                              className="h-auto p-0 text-xs font-medium text-primary underline underline-offset-2 hover:bg-transparent hover:text-primary/80"
                              onClick={openSchoolYearManager}
                            >
                              Manage school years
                            </Button>
                          </div>
                          <SharedSelectField
                            id="historical-academic-year"
                            value={metaAcademicYear}
                            onValueChange={setMetaAcademicYear}
                            options={importAcademicYearOptions}
                            placeholder="Select academic year"
                            ariaInvalid={showMetaValidation && metaAcademicYear === ''}
                            triggerClassName="h-11 px-4"
                          />
                          <div className="min-h-4">
                            {showMetaValidation && metaAcademicYear === '' ? (
                              <p className="text-xs text-destructive">Academic year is required.</p>
                            ) : null}
                          </div>
                        </div>

                        <div className="space-y-2">
                          <SelectField
                            id="historicalSemester"
                            label="Semester"
                            value={metaSemester}
                            onChange={setMetaSemester}
                            options={SEMESTER_OPTIONS}
                            placeholder="Select semester"
                            ariaInvalid={showMetaValidation && !metaSemester}
                          />
                          <div className="min-h-4">
                            {showMetaValidation && !metaSemester ? (
                              <p className="text-xs text-destructive">Semester is required.</p>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="px-6 py-5">
                      <div className="space-y-1.5">
                        {schedulingTemplatesQuery.isLoading ? (
                          <SharedSelectField
                            id="historical-template"
                            value=""
                            onValueChange={() => undefined}
                            options={[]}
                            disabled
                            placeholder="Loading evaluation form templates"
                            triggerClassName="h-11 px-4"
                          />
                        ) : schedulingTemplatesQuery.isError ? (
                          <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
                            Unable to load evaluation form templates right now. Close this dialog
                            and try again.
                          </div>
                        ) : eligibleTemplates.length === 0 ? (
                          <EvaluationFormAvailabilityNotice
                            title="A student evaluation form template is required before you can import historical evaluations."
                            description="This university does not have a student evaluation form template available for historical imports yet. Open Evaluation Form to import one or create one manually, then return here to continue."
                            actionLabel="Open Evaluation Form"
                            onOpenTemplates={() => setTemplateRecoveryChoiceOpen(true)}
                          />
                        ) : (
                          <>
                            <SelectField
                              id="historical-template"
                              label="Evaluation Form Template"
                              value={metaTemplateId}
                              onChange={setMetaTemplateId}
                              options={templateOptions}
                              placeholder="Select an evaluation form template"
                              ariaInvalid={showMetaValidation && metaTemplateId === ''}
                            />
                            <p className="pt-1 text-sm text-muted-foreground">
                              Historical evaluations currently support student evaluation forms
                              only.
                            </p>
                          </>
                        )}
                        <div className="min-h-4">
                          {showMetaValidation &&
                          metaTemplateId === '' &&
                          eligibleTemplates.length > 0 ? (
                            <p className="text-xs text-destructive">
                              Evaluation form template is required.
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                  <Button variant="outline" onClick={() => setImportOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    onClick={() => {
                      setShowMetaValidation(true)
                      if (!metaReady) return
                      setImportStep('upload')
                    }}
                    disabled={
                      schedulingTemplatesQuery.isLoading ||
                      schedulingTemplatesQuery.isError ||
                      eligibleTemplates.length === 0
                    }
                  >
                    Continue
                  </Button>
                </DialogFooter>
              </>
            ) : importStep === 'upload' ? (
              <>
                <div data-testid="historical-import-modal-body" className="min-h-0 overflow-y-auto">
                  <div className="space-y-4 px-6 py-6">
                    <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-muted/10 p-4 text-sm sm:grid-cols-3">
                      <div>
                        <p className="text-xs font-semibold text-muted-foreground">TYPE</p>
                        <p className="font-medium text-foreground">{metaType || '—'}</p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-muted-foreground">ACADEMIC YEAR</p>
                        <p className="font-medium text-foreground">{metaAcademicYear || '—'}</p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-muted-foreground">SEMESTER</p>
                        <p className="font-medium text-foreground">{metaSemester || '—'}</p>
                      </div>
                      <div className="sm:col-span-3">
                        <p className="text-xs font-semibold text-muted-foreground">
                          EVALUATION FORM
                        </p>
                        <p className="font-medium text-foreground">
                          {selectedTemplate
                            ? formatTemplateLabel(toHistoricalTemplateBinding(selectedTemplate))
                            : '—'}
                        </p>
                      </div>
                    </div>

                    {!importFile ? (
                      <div
                        role="button"
                        tabIndex={0}
                        aria-label="Upload CSV/XLS/XLSX"
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter' && e.key !== ' ') return
                          ;(
                            document.getElementById(
                              'historical-import-file',
                            ) as HTMLInputElement | null
                          )?.click()
                        }}
                        onClick={() =>
                          (
                            document.getElementById(
                              'historical-import-file',
                            ) as HTMLInputElement | null
                          )?.click()
                        }
                        onDragOver={(e) => {
                          e.preventDefault()
                          setImportDragging(true)
                        }}
                        onDragLeave={() => setImportDragging(false)}
                        onDrop={(e) => {
                          e.preventDefault()
                          setImportDragging(false)
                          const dropped = e.dataTransfer.files?.[0]
                          if (dropped) selectFile(dropped)
                        }}
                        className={
                          importDragging
                            ? 'rounded-xl border border-dashed border-primary bg-primary/5 p-12 text-center transition'
                            : 'rounded-xl border border-dashed border-border bg-muted/10 p-12 text-center transition'
                        }
                      >
                        <div className="mx-auto flex max-w-md flex-col items-center gap-3">
                          <div className="grid size-12 place-items-center rounded-xl bg-primary/10 text-primary">
                            <Upload className="size-5" />
                          </div>
                          <div className="space-y-1">
                            <p className="text-sm font-semibold text-foreground">
                              Click to upload or drag and drop
                            </p>
                            <p className="text-sm text-muted-foreground">
                              CSV or XLSX files only (Max. 10MB)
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
                                {importFile.name}
                              </p>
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
                            onClick={() => {
                              setImportFile(null)
                              setImportError(null)
                            }}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">Uploading progress</span>
                            <span className="font-medium text-foreground">100%</span>
                          </div>
                          <div className="bg-primary/20 relative h-2 w-full overflow-hidden rounded-full">
                            <div className="bg-primary h-full w-full" />
                          </div>
                        </div>
                      </div>
                    )}

                    <input
                      id="historical-import-file"
                      type="file"
                      accept=".csv,.xls,.xlsx"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) selectFile(f)
                        e.currentTarget.value = ''
                      }}
                    />

                    {importError ? (
                      <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                        {importError}
                      </div>
                    ) : null}

                    <div className="flex items-center justify-between rounded-xl border border-border bg-background p-4">
                      <div className="flex items-center gap-3">
                        <div className="grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground">
                          <Download className="size-5" />
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-foreground">Need a template?</p>
                          <p className="text-xs text-muted-foreground">
                            Download a starter file for consistent columns.
                          </p>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-primary"
                        onClick={() =>
                          downloadTextFile(
                            'historical_evaluations_template.csv',
                            'academic_year,semester,type,evaluation_form_template\n',
                            'text/csv;charset=utf-8',
                          )
                        }
                      >
                        Download Template
                        <Download className="ml-2 size-4" />
                      </Button>
                    </div>
                  </div>
                </div>

                <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                  <Button variant="outline" onClick={() => setImportOpen(false)}>
                    Cancel
                  </Button>
                  <div className="flex items-center gap-3">
                    <Button variant="outline" onClick={() => setImportStep('meta')}>
                      <ChevronLeft className="mr-2 size-4" />
                      Back
                    </Button>
                    <Button
                      onClick={() => {
                        if (!importFile || importError) return
                        const name = importFile.name.toLowerCase()
                        setAnalyzeRowsDetected(150)
                        if (name.includes('error')) {
                          setAnalyzeStatus('errors')
                          setAnalyzeErrorCount(12)
                        } else if (name.includes('warn')) {
                          setAnalyzeStatus('warnings')
                          setAnalyzeErrorCount(0)
                        } else {
                          setAnalyzeStatus('valid')
                          setAnalyzeErrorCount(0)
                        }
                        setImportStep('analyze')
                      }}
                      disabled={!importFile || !!importError}
                    >
                      Analyze File
                    </Button>
                  </div>
                </DialogFooter>
              </>
            ) : (
              <>
                <div data-testid="historical-import-modal-body" className="min-h-0 overflow-y-auto">
                  <div className="space-y-6 px-6 py-6">
                    <div className="space-y-4">
                      <div className="rounded-xl border border-border bg-muted/10 p-5">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="font-medium text-foreground">Validation summary</p>
                            <p className="text-sm text-muted-foreground">
                              File structure validation, required header checks, and
                              archive-readiness checks.
                            </p>
                          </div>
                          <span
                            className={cn(
                              'inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold',
                              analyzeStatus === 'errors'
                                ? 'bg-destructive/10 text-destructive'
                                : analyzeStatus === 'warnings'
                                  ? 'bg-orange-500/10 text-orange-700 dark:text-orange-300'
                                  : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
                            )}
                          >
                            {analyzeStatus === 'errors'
                              ? 'Validation errors'
                              : analyzeStatus === 'warnings'
                                ? 'Warnings detected'
                                : 'Ready to import'}
                          </span>
                        </div>

                        <div className="mt-5 grid gap-3 sm:grid-cols-3">
                          <div className="rounded-lg border border-border bg-background px-4 py-3">
                            <p className="text-xs font-semibold text-muted-foreground">
                              ROWS DETECTED
                            </p>
                            <p className="mt-1 text-lg font-semibold text-foreground">
                              {analyzedRowCount}
                            </p>
                          </div>
                          <div className="rounded-lg border border-border bg-background px-4 py-3">
                            <p className="text-xs font-semibold text-muted-foreground">
                              VALID ROWS
                            </p>
                            <p className="mt-1 text-lg font-semibold text-foreground">
                              {analyzedValidRows}
                            </p>
                          </div>
                          <div className="rounded-lg border border-border bg-background px-4 py-3">
                            <p className="text-xs font-semibold text-muted-foreground">
                              ISSUES FOUND
                            </p>
                            <p className="mt-1 text-lg font-semibold text-foreground">
                              {analyzedIssueCount}
                            </p>
                          </div>
                        </div>

                        <div
                          className={cn(
                            'mt-5 rounded-lg border px-4 py-4',
                            analyzeStatus === 'errors'
                              ? 'border-destructive/30 bg-destructive/10'
                              : analyzeStatus === 'warnings'
                                ? 'border-orange-500/30 bg-orange-500/10'
                                : 'border-emerald-500/30 bg-emerald-500/10',
                          )}
                        >
                          <div className="flex items-start gap-3">
                            <div
                              className={cn(
                                'grid size-9 place-items-center rounded-lg',
                                analyzeStatus === 'errors'
                                  ? 'bg-destructive/10 text-destructive'
                                  : analyzeStatus === 'warnings'
                                    ? 'bg-orange-500/10 text-orange-700 dark:text-orange-300'
                                    : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
                              )}
                            >
                              {analyzeStatus === 'errors' ? (
                                <CircleAlert className="size-5" />
                              ) : analyzeStatus === 'warnings' ? (
                                <CircleAlert className="size-5" />
                              ) : (
                                <Check className="size-5" />
                              )}
                            </div>
                            <div className="space-y-1">
                              <p className="font-medium text-foreground">{analyzeSummaryMessage}</p>
                              <ul className="space-y-1 text-sm text-muted-foreground">
                                {analyzeSummaryDetails.map((detail) => (
                                  <li key={detail}>{detail}</li>
                                ))}
                              </ul>
                              {analyzeStatus === 'errors' ? (
                                <div className="pt-2">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() =>
                                      downloadTextFile(
                                        'historical_import_error_report.txt',
                                        'ERROR REPORT\n- Missing required headers\n- Invalid file structure\n',
                                        'text/plain;charset=utf-8',
                                      )
                                    }
                                  >
                                    Download Error Report
                                  </Button>
                                </div>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="rounded-xl border border-border bg-background p-5">
                        <p className="font-medium text-foreground">Import details</p>
                        <div className="mt-4 space-y-4 text-sm">
                          <div className="flex items-start justify-between gap-3">
                            <span className="text-muted-foreground">Type</span>
                            <span className="font-medium text-foreground">{metaType || '-'}</span>
                          </div>
                          <div className="flex items-start justify-between gap-3">
                            <span className="text-muted-foreground">Academic Year</span>
                            <span className="font-medium text-foreground">
                              {metaAcademicYear || '-'}
                            </span>
                          </div>
                          <div className="flex items-start justify-between gap-3">
                            <span className="text-muted-foreground">Semester</span>
                            <span className="font-medium text-foreground">
                              {metaSemester || '-'}
                            </span>
                          </div>
                          <div className="flex items-start justify-between gap-3">
                            <span className="text-muted-foreground">Evaluation form</span>
                            <span className="text-right font-medium text-foreground">
                              {selectedTemplate
                                ? formatTemplateLabel(toHistoricalTemplateBinding(selectedTemplate))
                                : '-'}
                            </span>
                          </div>
                          <div className="flex items-start justify-between gap-3">
                            <span className="text-muted-foreground">File name</span>
                            <span className="text-right font-medium text-foreground">
                              {importFile?.name ?? '-'}
                            </span>
                          </div>
                          <div className="flex items-start justify-between gap-3">
                            <span className="text-muted-foreground">File size</span>
                            <span className="font-medium text-foreground">
                              {importFile ? formatBytes(importFile.size) : '-'}
                            </span>
                          </div>
                          <div className="flex items-start justify-between gap-3">
                            <span className="text-muted-foreground">Archive policy</span>
                            <span className="text-right text-muted-foreground">
                              This file will be stored as an immutable object for audit and
                              historical reference.
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                  <Button variant="outline" onClick={() => setImportOpen(false)}>
                    Cancel
                  </Button>
                  <div className="flex items-center gap-3">
                    <Button variant="outline" onClick={() => setImportStep('upload')}>
                      <ChevronLeft className="mr-2 size-4" />
                      Back
                    </Button>
                    <Button
                      onClick={() => {
                        if (!importFile) return
                        confirmArchive()
                      }}
                      disabled={analyzeStatus === 'errors'}
                    >
                      Import Historical Evaluations
                    </Button>
                  </div>
                </DialogFooter>
              </>
            )}
          </DialogContent>
        )}
      </Dialog>

      <EvaluationFormRecoveryChoiceDialog
        open={templateRecoveryChoiceOpen}
        onOpenChange={setTemplateRecoveryChoiceOpen}
        onImport={() => openEvaluationForm('import')}
        onCreate={() => openEvaluationForm('create')}
      />
    </section>
  )
}
