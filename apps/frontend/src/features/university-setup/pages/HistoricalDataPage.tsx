import type { ChangeEvent, DragEvent, JSX, KeyboardEvent } from 'react'
import { useEffect, useMemo, useState } from 'react'

import axios from 'axios'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Check,
  ChevronLeft,
  CircleAlert,
  Download,
  FileSpreadsheet,
  Search,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'

import {
  analyzeHistoricalEvaluationsImport,
  applyHistoricalEvaluationsImport,
  downloadHistoricalEvaluationArchive,
  downloadHistoricalEvaluationsImportTemplate,
  listHistoricalEvaluationArchives,
  type HistoricalEvaluationArchive,
  type HistoricalEvaluationsImportAnalyzeResponse,
} from '@/api/university-admin/historical-evaluations'
import type { TemplateStatus, TemplateSummary } from '@/api/evaluations/templates'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { TablePagination } from '@/components/common/TablePagination'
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
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  SelectField as SharedSelectField,
  type SelectFieldOption,
} from '@/components/ui/select-field'
import { Skeleton } from '@/components/ui/skeleton'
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

const QUERY_KEY = ['university-setup', 'historical-evaluation-archives'] as const
const PAGE_SIZE_OPTIONS = [5, 10, 25]
const IMPORT_ACADEMIC_YEAR_SEED = ['2026-2027', '2025-2026', '2024-2025', '2023-2024']

type HistoricalRowType = 'basic_ed' | 'senior_high' | 'college'
type ImportStep = 'meta' | 'upload' | 'analyze' | 'success'

type HistoricalTemplateBinding = {
  id: number
  name: string
  status: TemplateStatus
  version: number
}

type ImportState = {
  open: boolean
  step: ImportStep
  file: File | null
  error: string | null
  educationLevel: HistoricalRowType | ''
  scopeLevel: 'period' | 'semester' | 'academic_year'
  academicYearLabel: string
  semesterLabel: string
  assessmentPeriodLabel: string
  templateId: string
  showMetaValidation: boolean
  analysis: HistoricalEvaluationsImportAnalyzeResponse | null
  completed: {
    sourceLabel: string
    uploadedAt: string
    scopeLevel: 'period' | 'semester' | 'academic_year'
    academicYearLabel: string
    semesterLabel: string | null
    assessmentPeriodLabel: string | null
    evaluationTemplate: HistoricalTemplateBinding
    rowsDetected: number
    warningCount: number
  } | null
}

const TYPE_OPTIONS: Array<{ value: HistoricalRowType; label: string; description: string }> = [
  { value: 'basic_ed', label: 'Basic Ed', description: 'Basic education archive records' },
  {
    value: 'senior_high',
    label: 'Senior High',
    description: 'Senior high archive records',
  },
  { value: 'college', label: 'College', description: 'College archive records' },
]

const SEMESTER_OPTIONS: SelectFieldOption[] = [
  { value: '', label: 'Select semester' },
  { value: '1st Semester', label: '1st Semester' },
  { value: '2nd Semester', label: '2nd Semester' },
  { value: 'Summer', label: 'Summer' },
]

const SCOPE_LEVEL_OPTIONS: SelectFieldOption[] = [
  { value: 'semester', label: 'Semester Rollup' },
  { value: 'period', label: 'Assessment Period' },
  { value: 'academic_year', label: 'Academic Year Rollup' },
]

const ASSESSMENT_PERIOD_OPTIONS: SelectFieldOption[] = [
  { value: '', label: 'Select assessment period' },
  { value: 'Midterm', label: 'Midterm' },
  { value: 'Finals', label: 'Finals' },
]

const HISTORICAL_ARCHIVE_COLUMN_COUNT = 8

function emptyImportState(): ImportState {
  return {
    open: false,
    step: 'meta',
    file: null,
    error: null,
    educationLevel: '',
    scopeLevel: 'semester',
    academicYearLabel: '',
    semesterLabel: '',
    assessmentPeriodLabel: '',
    templateId: '',
    showMetaValidation: false,
    analysis: null,
    completed: null,
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / 1024 ** idx
  return `${value.toFixed(idx === 0 ? 0 : value >= 10 ? 1 : 2)} ${units[idx]}`
}

function formatUploadDate(value: string): string {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(parsed)
}

function formatArchiveTermLabel(archive: {
  scopeLevel: 'period' | 'semester' | 'academic_year'
  semesterLabel: string | null
  assessmentPeriodLabel: string | null
}): string {
  const parts = [archive.semesterLabel, archive.assessmentPeriodLabel].filter(
    (value): value is string => Boolean(value),
  )
  if (parts.length > 0) return parts.join(' · ')
  if (archive.scopeLevel === 'academic_year') return 'Academic Year'
  return '—'
}

function formatScopeLevelLabel(value: 'period' | 'semester' | 'academic_year'): string {
  if (value === 'academic_year') return 'Academic Year'
  if (value === 'semester') return 'Semester'
  return 'Assessment Period'
}

function requiresSemester(scopeLevel: ImportState['scopeLevel']): boolean {
  return scopeLevel !== 'academic_year'
}

function requiresAssessmentPeriod(scopeLevel: ImportState['scopeLevel']): boolean {
  return scopeLevel === 'period'
}

function formatAnalysisStatus(value: HistoricalEvaluationArchive['analysisStatus']): string {
  if (value === 'analyzing') return 'Analyzing'
  if (value === 'analyzed') return 'Analyzed'
  if (value === 'failed') return 'Failed'
  return 'Stored'
}

function formatLinkageStatus(value: HistoricalEvaluationArchive['linkageStatus']): string {
  if (value === 'fully_linked') return 'Fully Linked'
  if (value === 'partially_linked') return 'Partially Linked'
  return 'Unlinked'
}

function archiveResultScopeSummary(archive: HistoricalEvaluationArchive): string {
  if (archive.availableResultScopes.length === 0) {
    return archive.analysisStatus === 'analyzed' ? 'No readable scopes yet' : 'Pending analysis'
  }
  return archive.availableResultScopes.map((scope) => scope.scopeLabel).join(' | ')
}

function isAllowedImportFile(file: File): boolean {
  const lower = file.name.toLowerCase()
  const maxBytes = 10 * 1024 * 1024
  return (lower.endsWith('.csv') || lower.endsWith('.xlsx')) && file.size <= maxBytes
}

function resolveApiErrorMessage(error: unknown, fallback: string): string {
  if (!axios.isAxiosError(error)) return fallback
  const payload = error.response?.data as { error?: { message?: string | null } | null } | undefined
  const message = payload?.error?.message
  if (typeof message === 'string' && message.trim().length > 0) return message.trim()
  if (typeof error.message === 'string' && error.message.trim().length > 0) {
    if (error.message.trim().toLowerCase() === fallback.trim().toLowerCase()) {
      return fallback
    }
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

function formatEducationLevel(value: HistoricalRowType): string {
  if (value === 'basic_ed') return 'Basic Ed'
  if (value === 'senior_high') return 'Senior High'
  return 'College'
}

function stepLabel(step: Exclude<ImportStep, 'success'>): string {
  if (step === 'meta') return 'Fill Up'
  if (step === 'upload') return 'Upload File'
  return 'Analyze File'
}

function SelectField(props: {
  id: string
  label?: string
  value: string
  onChange: (next: string) => void
  options: SelectFieldOption[]
  placeholder?: string
  disabled?: boolean
  ariaInvalid?: boolean
  containerClassName?: string
  labelClassName?: string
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
    labelClassName,
  } = props
  const resolvedPlaceholder = placeholder ?? options[0]?.label ?? 'Select an option'
  const selectOptions = options.filter((option) => option.value !== '')
  return (
    <SharedSelectField
      id={id}
      label={label}
      labelClassName={labelClassName}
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

function HistoricalImportStepIndicator({
  currentStep,
}: {
  currentStep: Exclude<ImportStep, 'success'>
}): JSX.Element {
  const steps: Array<Exclude<ImportStep, 'success'>> = ['meta', 'upload', 'analyze']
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

function SkeletonRows({ count }: { count: number }): JSX.Element {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <TableRow key={`historical-skeleton-${index}`}>
          <TableCell>
            <Skeleton className="h-4 w-24" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-24" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-24" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-40" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-40" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-10 w-40" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-10 w-48" />
          </TableCell>
          <TableCell className="text-right">
            <Skeleton className="ml-auto h-8 w-8 rounded-md" />
          </TableCell>
        </TableRow>
      ))}
    </>
  )
}

export default function HistoricalDataPage(): JSX.Element {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const location = useRouterState({ select: (state) => state.location })
  const schedulingTemplatesQuery = useAssignmentSchedulingTemplates()

  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 250)
  const [academicYearFilter, setAcademicYearFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const [importState, setImportState] = useState<ImportState>(emptyImportState)
  const [isDragging, setIsDragging] = useState(false)
  const [templateRecoveryChoiceOpen, setTemplateRecoveryChoiceOpen] = useState(false)
  const [downloadingArchiveId, setDownloadingArchiveId] = useState<number | null>(null)

  const archivesQuery = useQuery({
    queryKey: QUERY_KEY,
    queryFn: listHistoricalEvaluationArchives,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  })

  const archives = useMemo(() => archivesQuery.data?.archives ?? [], [archivesQuery.data?.archives])

  const eligibleTemplates = useMemo(
    () => (schedulingTemplatesQuery.data ?? []).filter(isEligibleHistoricalTemplate),
    [schedulingTemplatesQuery.data],
  )
  const selectedTemplate = useMemo(
    () =>
      eligibleTemplates.find((template) => String(template.id) === importState.templateId) ?? null,
    [eligibleTemplates, importState.templateId],
  )
  const selectedTemplateBinding = useMemo(
    () => (selectedTemplate ? toHistoricalTemplateBinding(selectedTemplate) : null),
    [selectedTemplate],
  )
  const metaReady =
    importState.educationLevel !== '' &&
    importState.academicYearLabel !== '' &&
    (!requiresSemester(importState.scopeLevel) || importState.semesterLabel !== '') &&
    (!requiresAssessmentPeriod(importState.scopeLevel) ||
      importState.assessmentPeriodLabel !== '') &&
    selectedTemplate != null

  const importAcademicYearOptions = useMemo(() => {
    const years = Array.from(
      new Set([
        ...IMPORT_ACADEMIC_YEAR_SEED,
        ...archives.map((archive) => archive.academicYearLabel),
      ]),
    ).sort((a, b) => b.localeCompare(a))
    return years.map((academicYear) => ({ value: academicYear, label: academicYear }))
  }, [archives])

  const templateOptions = useMemo(
    () =>
      eligibleTemplates.map((template) => ({
        value: String(template.id),
        label: formatTemplateLabel(toHistoricalTemplateBinding(template)),
      })),
    [eligibleTemplates],
  )

  const academicYearOptions = useMemo(() => {
    const values = Array.from(new Set(archives.map((archive) => archive.academicYearLabel))).sort(
      (a, b) => b.localeCompare(a),
    )
    return [
      { value: 'all', label: 'All Academic Years' },
      ...values.map((value) => ({ value, label: value })),
    ]
  }, [archives])

  const filteredArchives = useMemo(() => {
    const term = debouncedSearch.trim().toLowerCase()
    return archives.filter((archive) => {
      if (academicYearFilter !== 'all' && archive.academicYearLabel !== academicYearFilter) {
        return false
      }
      if (!term) return true
      return (
        archive.academicYearLabel.toLowerCase().includes(term) ||
        (archive.semesterLabel ?? '').toLowerCase().includes(term) ||
        (archive.assessmentPeriodLabel ?? '').toLowerCase().includes(term) ||
        formatScopeLevelLabel(archive.scopeLevel).toLowerCase().includes(term) ||
        archive.sourceLabel.toLowerCase().includes(term) ||
        archive.templateNameSnapshot.toLowerCase().includes(term) ||
        formatEducationLevel(archive.educationLevel).toLowerCase().includes(term) ||
        formatAnalysisStatus(archive.analysisStatus).toLowerCase().includes(term) ||
        formatLinkageStatus(archive.linkageStatus).toLowerCase().includes(term) ||
        archive.availableResultScopes.some((scope) => scope.scopeLabel.toLowerCase().includes(term))
      )
    })
  }, [academicYearFilter, archives, debouncedSearch])

  useEffect(() => {
    setPage(1)
  }, [academicYearFilter, debouncedSearch])

  const totalPages = Math.max(1, Math.ceil(filteredArchives.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pageRows = filteredArchives.slice((safePage - 1) * pageSize, safePage * pageSize)

  const analysis = importState.analysis
  const importHasBlockingErrors =
    analysis != null && (analysis.errorCount > 0 || analysis.globalErrors.length > 0)
  const issueRows = useMemo(
    () => analysis?.rows.filter((row) => row.messages.length > 0) ?? [],
    [analysis],
  )

  const analyzeImportMutation = useMutation({
    mutationFn: async () => {
      if (importState.file == null) throw new Error('Choose a CSV or XLSX file to analyze.')
      if (!metaReady || selectedTemplate == null) {
        throw new Error('Complete the historical import details before analyzing the file.')
      }
      if (importState.educationLevel === '') {
        throw new Error('Select a historical evaluation type before analyzing the file.')
      }
      if (!isAllowedImportFile(importState.file)) {
        throw new Error('Upload a CSV or XLSX file for historical evaluations.')
      }
      return analyzeHistoricalEvaluationsImport(
        {
          sourceLabel: importState.file.name,
          educationLevel: importState.educationLevel,
          scopeLevel: importState.scopeLevel,
          academicYearLabel: importState.academicYearLabel,
          semesterLabel: requiresSemester(importState.scopeLevel)
            ? importState.semesterLabel
            : undefined,
          assessmentPeriodLabel: requiresAssessmentPeriod(importState.scopeLevel)
            ? importState.assessmentPeriodLabel
            : undefined,
          templateId: selectedTemplate.id,
          templateVersionNumber: selectedTemplate.version,
        },
        importState.file,
      )
    },
    onSuccess: (analysisResult) => {
      setImportState((current) => ({
        ...current,
        step: 'analyze',
        analysis: analysisResult,
        error: null,
      }))
    },
    onError: (error) => {
      const fallback =
        error instanceof Error ? error.message : 'Unable to analyze the historical file.'
      setImportState((current) => ({
        ...current,
        error: resolveApiErrorMessage(error, fallback),
      }))
    },
  })

  const applyImportMutation = useMutation({
    mutationFn: async () => {
      if (analysis == null || importState.file == null || selectedTemplate == null) {
        throw new Error('Analyze the file before importing.')
      }
      if (importState.educationLevel === '') {
        throw new Error('Select a historical evaluation type before importing the file.')
      }
      return applyHistoricalEvaluationsImport({
        sourceLabel: importState.file.name,
        educationLevel: importState.educationLevel,
        scopeLevel: importState.scopeLevel,
        academicYearLabel: importState.academicYearLabel,
        semesterLabel: requiresSemester(importState.scopeLevel)
          ? importState.semesterLabel
          : undefined,
        assessmentPeriodLabel: requiresAssessmentPeriod(importState.scopeLevel)
          ? importState.assessmentPeriodLabel
          : undefined,
        templateId: selectedTemplate.id,
        templateVersionNumber: selectedTemplate.version,
        rows: analysis.rows.map((row) => ({
          rowNumber: row.rowNumber,
          studentSchoolId: row.studentSchoolId,
          studentLastName: row.studentLastName,
          studentFirstName: row.studentFirstName,
          subjectOfferingEdpCode: row.subjectOfferingEdpCode,
          subjectTitle: row.subjectTitle,
          subjectSubType: row.subjectSubType,
          facultySchoolId: row.facultySchoolId,
          facultyLastName: row.facultyLastName,
          facultyFirstName: row.facultyFirstName,
          majorDepartmentLabel: row.majorDepartmentLabel,
          departmentLabel: row.departmentLabel,
          programLabel: row.programLabel,
          classSectionLabel: row.classSectionLabel,
          activeTermLabel: row.activeTermLabel,
          registeredOn: row.registeredOn,
          sections: row.sections.map((section) => ({
            sectionNumber: section.sectionNumber,
            ratingValuesCsv: section.ratingValuesCsv,
            sectionScore: section.sectionScore,
          })),
          openResponses: row.openResponses.map((response) => ({
            responseOrder: response.responseOrder,
            responseText: response.responseText,
          })),
        })),
      })
    },
    onSuccess: async (summary) => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY })
      if (selectedTemplateBinding == null || importState.file == null) return
      setImportState((current) => ({
        ...current,
        step: 'success',
        analysis: null,
        error: null,
        completed: {
          sourceLabel: importState.file?.name ?? current.file?.name ?? 'Historical file',
          uploadedAt: formatUploadDate(new Date().toISOString()),
          scopeLevel: current.scopeLevel,
          academicYearLabel: current.academicYearLabel,
          semesterLabel: requiresSemester(current.scopeLevel) ? current.semesterLabel : null,
          assessmentPeriodLabel: requiresAssessmentPeriod(current.scopeLevel)
            ? current.assessmentPeriodLabel
            : null,
          evaluationTemplate: selectedTemplateBinding,
          rowsDetected: summary.rowsDetected,
          warningCount: summary.warningCount,
        },
      }))
      toast.success(`${summary.recordsCreated} historical evaluation record(s) archived.`)
    },
    onError: (error) => {
      const fallback = error instanceof Error ? error.message : 'Unable to import the file.'
      toast.error(resolveApiErrorMessage(error, fallback))
    },
  })

  const downloadArchiveMutation = useMutation({
    mutationFn: async (archiveId: number) => {
      setDownloadingArchiveId(archiveId)
      await downloadHistoricalEvaluationArchive(archiveId)
    },
    onError: (error) => {
      toast.error(resolveApiErrorMessage(error, 'Unable to download historical archive.'))
    },
    onSettled: () => {
      setDownloadingArchiveId(null)
    },
  })

  const downloadTemplateMutation = useMutation({
    mutationFn: async () => {
      if (selectedTemplate == null) {
        throw new Error(
          'Select an evaluation form template before downloading the import template.',
        )
      }
      await downloadHistoricalEvaluationsImportTemplate({
        templateId: selectedTemplate.id,
        templateVersionNumber: selectedTemplate.version,
      })
    },
    onError: (error) => {
      const fallback =
        error instanceof Error
          ? error.message
          : 'Unable to download the historical import template.'
      toast.error(resolveApiErrorMessage(error, fallback))
    },
  })

  function openImportDialog(): void {
    setImportState({
      ...emptyImportState(),
      open: true,
    })
    setIsDragging(false)
    setTemplateRecoveryChoiceOpen(false)
  }

  function closeImportDialog(): void {
    setImportState(emptyImportState())
    setIsDragging(false)
    setTemplateRecoveryChoiceOpen(false)
  }

  function selectFile(file: File | null): void {
    setIsDragging(false)
    if (file == null) {
      setImportState((current) => ({
        ...current,
        file: null,
        error: null,
        analysis: null,
      }))
      return
    }
    if (!isAllowedImportFile(file)) {
      setImportState((current) => ({
        ...current,
        file: null,
        error: 'Unsupported file type. Upload a CSV or XLSX historical evaluation file.',
        analysis: null,
      }))
      return
    }
    setImportState((current) => ({
      ...current,
      file,
      error: null,
      analysis: null,
    }))
  }

  function handleFileInput(event: ChangeEvent<HTMLInputElement>): void {
    selectFile(event.target.files?.[0] ?? null)
    event.currentTarget.value = ''
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault()
    setIsDragging(false)
    selectFile(event.dataTransfer.files?.[0] ?? null)
  }

  function handleDropzoneKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    ;(document.getElementById('historical-import-file') as HTMLInputElement | null)?.click()
  }

  function openSchoolYearManager(): void {
    void navigate({
      to: location.pathname,
      search: {
        ...searchToObject(location.search),
        view: 'evaluation_assignment',
        manageSchoolYears: 'open',
      },
    })
  }

  function openEvaluationForm(mode: 'create' | 'import'): void {
    closeImportDialog()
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
        description="Manage imported historical evaluation archives, review template-mapped validation results, and download normalized exports for audit and analysis."
        actions={
          <Button onClick={openImportDialog}>
            <Upload className="mr-2 size-4" />
            Import Historical Evaluations
          </Button>
        }
      />

      <FiltersToolbar
        search={
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by academic year, semester, source file, or template"
              aria-label="Search historical evaluation archives"
              className="h-11 pl-9"
            />
          </div>
        }
        filters={
          <div className="w-full sm:w-60">
            <SelectField
              id="historical-academic-year-filter"
              label="Academic year filter"
              labelClassName="sr-only"
              value={academicYearFilter}
              onChange={setAcademicYearFilter}
              options={academicYearOptions}
              placeholder="All academic years"
            />
          </div>
        }
      />

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <div className="overflow-x-auto">
          <Table aria-label="Historical evaluation archives" className="min-w-[1080px]">
            <TableHeader>
              <TableRow>
                <TableHead>Academic Year</TableHead>
                <TableHead>Scope</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Evaluation Form</TableHead>
                <TableHead>Analysis</TableHead>
                <TableHead>Readable Result Scopes</TableHead>
                <TableHead>Date Uploaded</TableHead>
                <TableHead className="w-[72px] text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {archivesQuery.isLoading ? (
                <SkeletonRows count={5} />
              ) : archivesQuery.isError ? (
                <TableRow>
                  <TableCell
                    colSpan={HISTORICAL_ARCHIVE_COLUMN_COUNT}
                    className="px-6 py-16 text-center text-sm text-destructive"
                  >
                    Unable to load historical evaluation archives.
                  </TableCell>
                </TableRow>
              ) : filteredArchives.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={HISTORICAL_ARCHIVE_COLUMN_COUNT} className="px-6 py-16">
                    {archives.length === 0 ? (
                      <div className="mx-auto flex max-w-md flex-col items-center gap-3 text-center">
                        <div className="grid size-12 place-items-center rounded-lg bg-muted/40 text-muted-foreground">
                          <FileSpreadsheet className="size-5" />
                        </div>
                        <div className="space-y-1">
                          <p className="text-base font-semibold text-foreground">
                            No historical evaluation archives yet
                          </p>
                          <p className="text-sm leading-6 text-muted-foreground">
                            Import past evaluation spreadsheets to create normalized historical
                            archives for analysis and download.
                          </p>
                        </div>
                        <Button onClick={openImportDialog}>
                          <Upload className="mr-2 size-4" />
                          Import Historical Evaluations
                        </Button>
                      </div>
                    ) : (
                      <div className="text-center text-sm text-muted-foreground">
                        No historical evaluation archives match the current search or filters.
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ) : (
                pageRows.map((archive) => (
                  <TableRow key={archive.id}>
                    <TableCell className="font-semibold text-foreground">
                      {archive.academicYearLabel}
                    </TableCell>
                    <TableCell className="text-foreground">
                      <div className="space-y-1">
                        <p className="font-medium">{formatArchiveTermLabel(archive)}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatScopeLevelLabel(archive.scopeLevel)}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatEducationLevel(archive.educationLevel)}
                    </TableCell>
                    <TableCell>
                      <p className="text-foreground">
                        {archive.templateNameSnapshot} · v{archive.templateVersionNumber}
                      </p>
                    </TableCell>
                    <TableCell>
                      <div className="space-y-1 text-sm">
                        <p className="font-medium text-foreground">
                          {formatAnalysisStatus(archive.analysisStatus)}
                        </p>
                        <p className="text-muted-foreground">
                          {formatLinkageStatus(archive.linkageStatus)}
                        </p>
                        {archive.unmatchedStudentCount > 0 ||
                        archive.unmatchedFacultyCount > 0 ||
                        archive.unmatchedSubjectOfferingCount > 0 ? (
                          <p className="text-xs text-muted-foreground">
                            Unmatched: S {archive.unmatchedStudentCount} / F{' '}
                            {archive.unmatchedFacultyCount} / O{' '}
                            {archive.unmatchedSubjectOfferingCount}
                          </p>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {archive.availableResultScopes.length > 0 ? (
                        <div className="space-y-1">
                          {archive.availableResultScopes.map((scope) => (
                            <p key={scope.scopeId}>{scope.scopeLabel}</p>
                          ))}
                        </div>
                      ) : (
                        <span>{archiveResultScopeSummary(archive)}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      <p>{formatUploadDate(archive.createdAt)}</p>
                      <p className="text-xs">{archive.sourceLabel}</p>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`Download archive for ${archive.academicYearLabel} ${formatArchiveTermLabel(archive)}`}
                        disabled={
                          !archive.downloadAvailable ||
                          (downloadArchiveMutation.isPending && downloadingArchiveId === archive.id)
                        }
                        onClick={() => downloadArchiveMutation.mutate(archive.id)}
                      >
                        <Download className="size-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        <div className="border-t border-border px-4 py-3">
          <TablePagination
            pagination={{
              page: safePage,
              pageSize,
              totalItems: filteredArchives.length,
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

      <Dialog
        open={importState.open}
        onOpenChange={(next) => {
          if (!next) {
            closeImportDialog()
            return
          }
          setImportState((current) => ({ ...current, open: true }))
        }}
      >
        {importState.step === 'success' ? (
          <DialogContent className="sm:max-w-md">
            <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
              <DialogTitle>Historical Archive Created</DialogTitle>
            </DialogHeader>

            <div className="space-y-4 text-center">
              <div className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                <Check className="size-7" />
              </div>
              <div className="space-y-1">
                <p className="text-lg font-semibold text-foreground">
                  Historical evaluations archived
                </p>
                <p className="text-sm text-muted-foreground">
                  The selected file was normalized into a historical archive. The original
                  spreadsheet file is not stored.
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/10 p-4 text-left">
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">DATE UPLOADED</p>
                    <p className="font-medium text-foreground">
                      {importState.completed?.uploadedAt ?? '-'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">ROWS ARCHIVED</p>
                    <p className="font-medium text-foreground">
                      {importState.completed?.rowsDetected ?? 0}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">TYPE</p>
                    <p className="font-medium text-foreground">
                      {importState.completed
                        ? formatEducationLevel(importState.educationLevel as HistoricalRowType)
                        : '-'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">WARNINGS</p>
                    <p className="font-medium text-foreground">
                      {importState.completed?.warningCount ?? 0}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">ACADEMIC YEAR</p>
                    <p className="font-medium text-foreground">
                      {importState.completed?.academicYearLabel ?? '-'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">SCOPE</p>
                    <p className="font-medium text-foreground">
                      {importState.completed
                        ? formatScopeLevelLabel(importState.completed.scopeLevel)
                        : '-'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">TERM</p>
                    <p className="font-medium text-foreground">
                      {importState.completed
                        ? formatArchiveTermLabel({
                            scopeLevel: importState.completed.scopeLevel,
                            semesterLabel: importState.completed.semesterLabel,
                            assessmentPeriodLabel: importState.completed.assessmentPeriodLabel,
                          })
                        : '-'}
                    </p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-xs font-semibold text-muted-foreground">SOURCE LABEL</p>
                    <p className="font-medium text-foreground">
                      {importState.completed?.sourceLabel ?? '-'}
                    </p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-xs font-semibold text-muted-foreground">EVALUATION FORM</p>
                    <p className="font-medium text-foreground">
                      {importState.completed
                        ? formatTemplateLabel(importState.completed.evaluationTemplate)
                        : '-'}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4">
              <Button variant="outline" onClick={closeImportDialog}>
                Close
              </Button>
              <Button onClick={closeImportDialog}>Back to Historical Evaluations</Button>
            </DialogFooter>
          </DialogContent>
        ) : (
          <DialogContent
            className={cn(
              'max-h-[calc(100vh-2rem)] max-w-[calc(100vw-2rem)] grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0',
              importState.step === 'meta' ? 'sm:max-w-4xl' : 'lg:max-w-5xl',
            )}
          >
            <DialogHeader className="border-b px-6 py-5">
              <DialogTitle>Import Historical Evaluations</DialogTitle>
              <DialogDescription>
                Upload a historical evaluation file, validate it against the selected student
                evaluation form template, and store the normalized archive for later download.
              </DialogDescription>
            </DialogHeader>

            <HistoricalImportStepIndicator currentStep={importState.step} />

            <input
              id="historical-import-file"
              type="file"
              accept=".csv,.xlsx"
              className="hidden"
              onChange={handleFileInput}
            />

            {importState.step === 'meta' ? (
              <>
                <div data-testid="historical-import-modal-body" className="min-h-0 overflow-y-auto">
                  <div className="divide-y divide-border">
                    <div className="space-y-3 px-6 py-5">
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-foreground">Type</p>
                        <p className="text-sm leading-6 text-muted-foreground">
                          Choose which historical archive collection this upload belongs to.
                        </p>
                      </div>

                      <RadioGroup
                        value={importState.educationLevel}
                        onValueChange={(value) =>
                          setImportState((current) => ({
                            ...current,
                            educationLevel: value as HistoricalRowType,
                          }))
                        }
                        className="grid gap-3 md:grid-cols-3"
                      >
                        {TYPE_OPTIONS.map((option) => {
                          const active = importState.educationLevel === option.value
                          return (
                            <label
                              key={option.value}
                              htmlFor={`historical-type-${option.value}`}
                              className={cn(
                                'flex min-h-[6.75rem] cursor-pointer flex-col justify-between rounded-lg border px-4 py-3 transition-colors',
                                active
                                  ? 'border-primary bg-primary/5'
                                  : 'border-border bg-background hover:border-muted-foreground/40 hover:bg-muted/20',
                              )}
                            >
                              <div className="flex items-start justify-between gap-4">
                                <p className="font-semibold text-foreground">{option.label}</p>
                                <RadioGroupItem
                                  id={`historical-type-${option.value}`}
                                  value={option.value}
                                  aria-label={option.label}
                                />
                              </div>
                              <p className="text-sm leading-5 text-muted-foreground">
                                {option.description}
                              </p>
                            </label>
                          )
                        })}
                      </RadioGroup>

                      <div className="min-h-4">
                        {importState.showMetaValidation && !importState.educationLevel ? (
                          <p className="text-xs text-destructive">Type is required.</p>
                        ) : null}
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
                            value={importState.academicYearLabel}
                            onValueChange={(value) =>
                              setImportState((current) => ({
                                ...current,
                                academicYearLabel: value,
                              }))
                            }
                            options={importAcademicYearOptions}
                            placeholder="Select academic year"
                            ariaInvalid={
                              importState.showMetaValidation && importState.academicYearLabel === ''
                            }
                            triggerClassName="h-11 px-4"
                          />
                          <div className="min-h-4">
                            {importState.showMetaValidation &&
                            importState.academicYearLabel === '' ? (
                              <p className="text-xs text-destructive">Academic year is required.</p>
                            ) : null}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <SelectField
                            id="historical-scope-level"
                            label="Scope"
                            value={importState.scopeLevel}
                            onChange={(value) =>
                              setImportState((current) => {
                                const nextScopeLevel = value as ImportState['scopeLevel']
                                return {
                                  ...current,
                                  scopeLevel: nextScopeLevel,
                                  semesterLabel: requiresSemester(nextScopeLevel)
                                    ? current.semesterLabel
                                    : '',
                                  assessmentPeriodLabel: requiresAssessmentPeriod(nextScopeLevel)
                                    ? current.assessmentPeriodLabel
                                    : '',
                                }
                              })
                            }
                            options={SCOPE_LEVEL_OPTIONS}
                            placeholder="Select scope"
                          />
                          <p className="min-h-4 text-xs text-muted-foreground">
                            Choose whether this archive represents one assessment period, one
                            semester, or one whole academic year.
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="px-6 py-5">
                      <div
                        className={cn(
                          'grid gap-4',
                          requiresSemester(importState.scopeLevel) ? 'md:grid-cols-2' : '',
                        )}
                      >
                        {requiresSemester(importState.scopeLevel) ? (
                          <div className="space-y-2">
                            <SelectField
                              id="historical-semester"
                              label="Semester"
                              value={importState.semesterLabel}
                              onChange={(value) =>
                                setImportState((current) => ({
                                  ...current,
                                  semesterLabel: value,
                                }))
                              }
                              options={SEMESTER_OPTIONS}
                              placeholder="Select semester"
                              ariaInvalid={
                                importState.showMetaValidation && !importState.semesterLabel
                              }
                            />
                            <div className="min-h-4">
                              {importState.showMetaValidation && !importState.semesterLabel ? (
                                <p className="text-xs text-destructive">Semester is required.</p>
                              ) : null}
                            </div>
                          </div>
                        ) : null}

                        {requiresAssessmentPeriod(importState.scopeLevel) ? (
                          <div className="space-y-2">
                            <SelectField
                              id="historical-assessment-period"
                              label="Assessment Period"
                              value={importState.assessmentPeriodLabel}
                              onChange={(value) =>
                                setImportState((current) => ({
                                  ...current,
                                  assessmentPeriodLabel: value,
                                }))
                              }
                              options={ASSESSMENT_PERIOD_OPTIONS}
                              placeholder="Select assessment period"
                              ariaInvalid={
                                importState.showMetaValidation && !importState.assessmentPeriodLabel
                              }
                            />
                            <div className="min-h-4">
                              {importState.showMetaValidation &&
                              !importState.assessmentPeriodLabel ? (
                                <p className="text-xs text-destructive">
                                  Assessment period is required.
                                </p>
                              ) : null}
                            </div>
                          </div>
                        ) : null}

                        {!requiresSemester(importState.scopeLevel) &&
                        !requiresAssessmentPeriod(importState.scopeLevel) ? (
                          <div className="rounded-xl border border-dashed border-border px-4 py-4 text-sm text-muted-foreground">
                            Academic-year rollups use the selected academic year only. No semester
                            or assessment period is required for this archive.
                          </div>
                        ) : null}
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
                            description="This university does not have a student evaluation form template available for historical imports yet. Open Evaluation Form to import one or create one, then return here to continue."
                            actionLabel="Open Evaluation Form"
                            onOpenTemplates={() => setTemplateRecoveryChoiceOpen(true)}
                          />
                        ) : (
                          <>
                            <SelectField
                              id="historical-template"
                              label="Evaluation Form Template"
                              value={importState.templateId}
                              onChange={(value) =>
                                setImportState((current) => ({
                                  ...current,
                                  templateId: value,
                                }))
                              }
                              options={templateOptions}
                              placeholder="Select an evaluation form template"
                              ariaInvalid={
                                importState.showMetaValidation && importState.templateId === ''
                              }
                            />
                            <p className="pt-1 text-sm text-muted-foreground">
                              Historical evaluations currently support student evaluation forms
                              only.
                            </p>
                          </>
                        )}
                        <div className="min-h-4">
                          {importState.showMetaValidation &&
                          importState.templateId === '' &&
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
                  <Button variant="outline" onClick={closeImportDialog}>
                    Cancel
                  </Button>
                  <Button
                    onClick={() =>
                      setImportState((current) => {
                        if (metaReady) {
                          return {
                            ...current,
                            step: 'upload',
                            showMetaValidation: true,
                          }
                        }
                        return {
                          ...current,
                          showMetaValidation: true,
                        }
                      })
                    }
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
            ) : importState.step === 'upload' ? (
              <>
                <div data-testid="historical-import-modal-body" className="min-h-0 overflow-y-auto">
                  <div className="space-y-6 px-6 py-6">
                    <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-muted/10 p-4 text-sm sm:grid-cols-3">
                      <div>
                        <p className="text-xs font-semibold text-muted-foreground">TYPE</p>
                        <p className="font-medium text-foreground">
                          {importState.educationLevel
                            ? formatEducationLevel(importState.educationLevel)
                            : '-'}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-muted-foreground">ACADEMIC YEAR</p>
                        <p className="font-medium text-foreground">
                          {importState.academicYearLabel || '-'}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-muted-foreground">SCOPE</p>
                        <p className="font-medium text-foreground">
                          {formatScopeLevelLabel(importState.scopeLevel)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-muted-foreground">TERM</p>
                        <p className="font-medium text-foreground">
                          {formatArchiveTermLabel({
                            scopeLevel: importState.scopeLevel,
                            semesterLabel: requiresSemester(importState.scopeLevel)
                              ? importState.semesterLabel
                              : null,
                            assessmentPeriodLabel: requiresAssessmentPeriod(importState.scopeLevel)
                              ? importState.assessmentPeriodLabel
                              : null,
                          })}
                        </p>
                      </div>
                      <div className="sm:col-span-3">
                        <p className="text-xs font-semibold text-muted-foreground">
                          EVALUATION FORM
                        </p>
                        <p className="font-medium text-foreground">
                          {selectedTemplateBinding
                            ? formatTemplateLabel(selectedTemplateBinding)
                            : '-'}
                        </p>
                      </div>
                    </div>

                    {!importState.file ? (
                      <div
                        role="button"
                        tabIndex={0}
                        aria-label="Upload historical evaluation file"
                        onClick={() =>
                          (
                            document.getElementById(
                              'historical-import-file',
                            ) as HTMLInputElement | null
                          )?.click()
                        }
                        onKeyDown={handleDropzoneKeyDown}
                        onDragOver={(event) => {
                          event.preventDefault()
                          setIsDragging(true)
                        }}
                        onDragLeave={() => setIsDragging(false)}
                        onDrop={handleDrop}
                        className={cn(
                          'rounded-xl border border-dashed px-6 py-14 text-center transition-colors',
                          isDragging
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
                                {importState.file.name}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {formatBytes(importState.file.size)} · READY TO ANALYZE
                              </p>
                            </div>
                          </div>
                          <Button size="sm" variant="ghost" onClick={() => selectFile(null)}>
                            Replace
                          </Button>
                        </div>
                      </div>
                    )}

                    {importState.error ? (
                      <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                        {importState.error}
                      </div>
                    ) : null}

                    <div className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-3">
                        <div className="grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground">
                          <Download className="size-5" />
                        </div>
                        <div>
                          <p className="font-medium text-foreground">Need a template?</p>
                          <p className="text-sm text-muted-foreground">
                            Download the canonical import template for the selected evaluation form.
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        className="text-primary"
                        onClick={() => downloadTemplateMutation.mutate()}
                        disabled={selectedTemplate == null || downloadTemplateMutation.isPending}
                      >
                        Download Template
                        <Download className="ml-2 size-4" />
                      </Button>
                    </div>
                  </div>
                </div>

                <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                  <Button variant="outline" onClick={closeImportDialog}>
                    Cancel
                  </Button>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      onClick={() =>
                        setImportState((current) => ({
                          ...current,
                          step: 'meta',
                        }))
                      }
                    >
                      <ChevronLeft className="mr-2 size-4" />
                      Back
                    </Button>
                    <Button
                      onClick={() => analyzeImportMutation.mutate()}
                      disabled={importState.file == null || analyzeImportMutation.isPending}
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
                    <div className="rounded-xl border border-border bg-muted/10 p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-medium text-foreground">Validation summary</p>
                          <p className="text-sm text-muted-foreground">
                            Review template-driven section checks, rating-count validation, and
                            open-ended response slot alignment before importing.
                          </p>
                        </div>
                        <span
                          className={cn(
                            'inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold',
                            analysis?.errorCount
                              ? 'bg-destructive/10 text-destructive'
                              : analysis?.warningCount
                                ? 'bg-orange-500/10 text-orange-700 dark:text-orange-300'
                                : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
                          )}
                        >
                          {analysis?.errorCount
                            ? 'Validation errors'
                            : analysis?.warningCount
                              ? 'Warnings detected'
                              : 'Ready to import'}
                        </span>
                      </div>

                      <div className="mt-5 grid gap-3 sm:grid-cols-4">
                        <div className="rounded-lg border border-border bg-background px-4 py-3">
                          <p className="text-xs font-semibold text-muted-foreground">
                            ROWS DETECTED
                          </p>
                          <p className="mt-1 text-lg font-semibold text-foreground">
                            {analysis?.rowsDetected ?? 0}
                          </p>
                        </div>
                        <div className="rounded-lg border border-border bg-background px-4 py-3">
                          <p className="text-xs font-semibold text-muted-foreground">VALID ROWS</p>
                          <p className="mt-1 text-lg font-semibold text-foreground">
                            {analysis?.validRows ?? 0}
                          </p>
                        </div>
                        <div className="rounded-lg border border-border bg-background px-4 py-3">
                          <p className="text-xs font-semibold text-muted-foreground">WARNINGS</p>
                          <p className="mt-1 text-lg font-semibold text-foreground">
                            {analysis?.warningCount ?? 0}
                          </p>
                        </div>
                        <div className="rounded-lg border border-border bg-background px-4 py-3">
                          <p className="text-xs font-semibold text-muted-foreground">ERRORS</p>
                          <p className="mt-1 text-lg font-semibold text-foreground">
                            {analysis?.errorCount ?? 0}
                          </p>
                        </div>
                      </div>
                    </div>

                    {analysis?.globalErrors.length ? (
                      <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
                        {analysis.globalErrors.map((message) => (
                          <p key={message}>{message}</p>
                        ))}
                      </div>
                    ) : null}

                    {analysis?.duplicateCandidates.length ? (
                      <div className="rounded-xl border border-border bg-background p-4">
                        <p className="font-medium text-foreground">Potential duplicate rows</p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          These rows match an earlier row in the same file by student, offering, and
                          registration timestamp.
                        </p>
                        <div className="mt-4 space-y-2 text-sm">
                          {analysis.duplicateCandidates.map((candidate) => (
                            <div
                              key={candidate.rowNumber}
                              className="rounded-lg border border-border bg-muted/10 px-4 py-3"
                            >
                              <p className="font-medium text-foreground">
                                Row {candidate.rowNumber}
                              </p>
                              <p className="text-muted-foreground">
                                Matches earlier row(s): {candidate.matchingRowNumbers.join(', ')}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    <div className="rounded-xl border border-border bg-background p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-medium text-foreground">Row feedback</p>
                          <p className="mt-1 text-sm text-muted-foreground">
                            Each message below comes from the selected evaluation form template and
                            the matched current-system records.
                          </p>
                        </div>
                      </div>

                      {issueRows.length === 0 ? (
                        <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
                          No row-level issues were detected. This file is ready to import.
                        </div>
                      ) : (
                        <div className="mt-4 space-y-3">
                          {issueRows.map((row) => (
                            <div
                              key={row.rowNumber}
                              className="rounded-lg border border-border bg-muted/10 px-4 py-3"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <p className="font-medium text-foreground">Row {row.rowNumber}</p>
                                <span
                                  className={cn(
                                    'rounded-md px-2 py-1 text-xs font-semibold',
                                    row.status === 'error'
                                      ? 'bg-destructive/10 text-destructive'
                                      : 'bg-orange-500/10 text-orange-700 dark:text-orange-300',
                                  )}
                                >
                                  {row.status === 'error' ? 'Error' : 'Warning'}
                                </span>
                              </div>
                              <div className="mt-3 space-y-2 text-sm text-muted-foreground">
                                {row.messages.map((message) => (
                                  <p key={`${row.rowNumber}-${message}`}>{message}</p>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                  <Button variant="outline" onClick={closeImportDialog}>
                    Cancel
                  </Button>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      onClick={() =>
                        setImportState((current) => ({
                          ...current,
                          step: 'upload',
                        }))
                      }
                    >
                      <ChevronLeft className="mr-2 size-4" />
                      Back
                    </Button>
                    <Button
                      onClick={() => applyImportMutation.mutate()}
                      disabled={
                        analysis == null || importHasBlockingErrors || applyImportMutation.isPending
                      }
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
