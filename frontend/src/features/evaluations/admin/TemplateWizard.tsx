import { isAxiosError } from 'axios'
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import { ChevronDown, FileText, HelpCircle, Info, Loader2, X } from 'lucide-react'

import type {
  IntendedEvaluator,
  LikertScale,
  TemplateCriterionInput,
  TemplateDetail,
  TemplateExampleDownloadResult,
  TemplateExportFormat,
  TemplateImportMetadataResponse,
  TemplateImportPreview,
  TemplateImportPreviewResponse,
  TemplateQuestionInput,
  TemplateUpsertPayload,
} from '@/api/evaluations/templates'
import { Dropzone } from '@/components/form/Dropzone'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { EvaluationLikertQuestion, EvaluationOpenQuestion } from '@/features/evaluations/components'
import { triggerBlobDownload } from '@/features/evaluations/admin/download-utils'
import { logger } from '@/lib/logger'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'

const MIN_CRITERIA = 1
const MAX_CRITERIA = 10
const WEIGHT_TOLERANCE = 0.01
const MIN_LIKERT_QUESTIONS = 3
const MAX_LIKERT_QUESTIONS = 20
const MAX_OPEN_ENDED = 3
const EXAMPLE_LIKERT_SCALE: LikertScale = '5_point'
const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024
const OPEN_ENDED_WARNING_PATTERN = /(open[- ]ended|comments?|remarks?|suggestions?)/i
const EXAMPLE_FORMATS: Array<{ value: TemplateExportFormat; label: string }> = [
  { value: 'xlsx', label: 'Download XLSX sample' },
  { value: 'csv', label: 'Download CSV sample' },
  { value: 'docx', label: 'Download DOCX sample' },
  { value: 'pdf', label: 'Download PDF sample' },
]

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let idx = 0
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024
    idx += 1
  }
  const precision = idx === 0 ? 0 : 1
  return `${value.toFixed(precision)} ${units[idx]}`
}

type DraftCriterion = {
  key: string
  id?: number
  title: string
  description: string
  weight: number
}

type DraftQuestion = {
  key: string
  id?: number
  criterionKey: string | null
  type: 'likert' | 'open_ended'
  prompt: string
  placeholder: string
  isRequired: boolean
}

type CriterionRemovalTarget = {
  key: string
  title: string
  questionCount: number
}

type WizardSnapshotInput = {
  name: string
  intendedEvaluator: 'student' | 'department_head' | 'shared'
  likertScale: '4_point' | '5_point' | '7_point'
  criteria: DraftCriterion[]
  questions: DraftQuestion[]
}

type TemplateImportPreviewParams = {
  file: File
  intended_evaluator: IntendedEvaluator
  likert_scale: LikertScale
  column_mapping?: Record<string, string>
  template_name?: string | null
}

type WarningSeverity = 'info' | 'medium' | 'high'

type ImportWarningEntry = {
  message: string
  severity: WarningSeverity
}

type WarningListProps = {
  warnings: ImportWarningEntry[]
  itemKeyPrefix?: string
  listId?: string
  className?: string
  labelClassName?: string
  messageClassName?: string
  ariaLive?: 'off' | 'polite' | 'assertive'
}

type ImportErrorState = {
  message: string
  showModal: boolean
}

const CANONICAL_MAPPING_FIELDS: { key: string; label: string }[] = [
  { key: 'criterion_label', label: 'Criterion label' },
  { key: 'weight_pct', label: 'Weight %' },
  { key: 'question_text', label: 'Question prompt' },
  { key: 'type', label: 'Question type' },
  { key: 'is_required', label: 'Required flag' },
  { key: 'placeholder', label: 'Placeholder' },
]

type WizardIntent = 'activate' | 'save_draft'

type ApiErrorResponse = {
  error?: {
    code?: string
    message?: string
  }
}

const CRITERIA_ERROR_PATTERNS = [
  /criteria must/i,
  /criterion weight/i,
  /weights must total/i,
  /order_index/i,
]

const QUESTION_ERROR_PATTERNS = [
  /question prompt/i,
  /likert questions/i,
  /open-ended questions/i,
  /question order_index/i,
  /invalid criterion reference/i,
]

function isCriteriaValidationMessage(message: string) {
  return CRITERIA_ERROR_PATTERNS.some((pattern) => pattern.test(message))
}

function isQuestionValidationMessage(message: string) {
  return QUESTION_ERROR_PATTERNS.some((pattern) => pattern.test(message))
}

function createDefaultCriteria(): DraftCriterion[] {
  return [
    { key: 'criterion-1', title: 'Instruction Clarity', description: '', weight: 34 },
    { key: 'criterion-2', title: 'Engagement', description: '', weight: 33 },
    { key: 'criterion-3', title: 'Support', description: '', weight: 33 },
  ]
}

function createCriterionDraft(index: number): DraftCriterion {
  return {
    key: `criterion-${Date.now()}-${index}`,
    title: '',
    description: '',
    weight: 0,
  }
}

function createDefaultQuestions(criteria: DraftCriterion[]): DraftQuestion[] {
  const questions: DraftQuestion[] = []
  for (const criterion of criteria) {
    for (let idx = 0; idx < 3; idx += 1) {
      questions.push({
        key: `${criterion.key}-q-${idx}`,
        criterionKey: criterion.key,
        type: 'likert',
        prompt: `${criterion.title} question ${idx + 1}`,
        placeholder: '',
        isRequired: true,
      })
    }
  }
  questions.push({
    key: 'open-1',
    criterionKey: null,
    type: 'open_ended',
    prompt: 'What helped or hindered your learning the most?',
    placeholder: 'Share a specific example to help faculty improve.',
    isRequired: false,
  })
  return questions
}

const WARNING_SEVERITY_RULES: Array<{ severity: WarningSeverity; pattern: RegExp }> = [
  { severity: 'high', pattern: /does not match the current system-generated export format/i },
  { severity: 'high', pattern: /no readable text was found/i },
  { severity: 'high', pattern: /no headings or questions were detected/i },
  { severity: 'high', pattern: /no section titles were found/i },
  { severity: 'high', pattern: /weights? from the source sum to more than 100%/i },
  { severity: 'high', pattern: /grouped under "general"/i },
  { severity: 'medium', pattern: /export_format_version/i },
  { severity: 'medium', pattern: /best-effort heuristics/i },
  { severity: 'medium', pattern: /general criterion/i },
  { severity: 'medium', pattern: /auto-created to group orphaned questions/i },
]

function classifyWarningSeverity(message: string): WarningSeverity {
  for (const rule of WARNING_SEVERITY_RULES) {
    if (rule.pattern.test(message)) {
      return rule.severity
    }
  }
  return 'info'
}

function mapWarningEntries(messages: string[] | undefined): ImportWarningEntry[] {
  if (!messages || messages.length === 0) {
    return []
  }
  const entries = messages.map((message) => ({
    message,
    severity: classifyWarningSeverity(message),
  }))
  return sortWarningEntries(entries)
}

function warningSeverityLabel(severity: WarningSeverity): string {
  if (severity === 'high') {
    return 'High'
  }
  if (severity === 'medium') {
    return 'Warning'
  }
  return 'Info'
}

function warningSeverityClass(severity: WarningSeverity): string {
  if (severity === 'high') {
    return 'text-destructive'
  }
  if (severity === 'medium') {
    return 'text-amber-900'
  }
  return 'text-muted-foreground'
}

function ImportWarningList({
  warnings,
  itemKeyPrefix = 'warning',
  listId,
  className,
  labelClassName,
  messageClassName,
  ariaLive,
}: WarningListProps) {
  if (warnings.length === 0) {
    return null
  }
  return (
    <ul id={listId} aria-live={ariaLive} className={cn('mt-2 space-y-2', className)}>
      {warnings.map((warning) => (
        <li
          key={`${itemKeyPrefix}-${warning.severity}-${warning.message}`}
          className="flex items-start gap-3"
        >
          <span
            className={cn(
              'w-16 shrink-0 text-left text-[11px] font-semibold uppercase tracking-wide',
              warningSeverityClass(warning.severity),
              labelClassName,
            )}
          >
            {warningSeverityLabel(warning.severity)}
          </span>
          <span className={cn('min-w-0 flex-1 text-sm text-foreground', messageClassName)}>
            {warning.message}
          </span>
        </li>
      ))}
    </ul>
  )
}

function sortWarningEntries(entries: ImportWarningEntry[]): ImportWarningEntry[] {
  if (entries.length === 0) {
    return entries
  }
  const buckets: Record<WarningSeverity, ImportWarningEntry[]> = {
    high: [],
    medium: [],
    info: [],
  }
  entries.forEach((entry) => {
    buckets[entry.severity].push(entry)
  })
  return [...buckets.high, ...buckets.medium, ...buckets.info]
}

function createLikertQuestionDraft(criterionKey: string, seed: string | number): DraftQuestion {
  return {
    key: `${criterionKey}-draft-${seed}`,
    criterionKey,
    type: 'likert',
    prompt: '',
    placeholder: '',
    isRequired: true,
  }
}

function mapDetailToDraftCriteria(detail: TemplateDetail): DraftCriterion[] {
  return detail.criteria.map((criterion) => ({
    key: `criterion-${criterion.id}`,
    id: criterion.id,
    title: criterion.title,
    description: criterion.description ?? '',
    weight: criterion.weight_pct,
  }))
}

function mapDetailToDraftQuestions(detail: TemplateDetail): DraftQuestion[] {
  return detail.questions.map((question) => ({
    key: `question-${question.id}`,
    id: question.id,
    criterionKey: question.criterion_id ? `criterion-${question.criterion_id}` : null,
    type: question.type,
    prompt: question.prompt,
    placeholder: question.placeholder ?? '',
    isRequired: question.is_required,
  }))
}

export type TemplateWizardProps = {
  mode?: 'create' | 'edit' | 'import'
  initialTemplate?: TemplateDetail | null
  isSubmitting?: boolean
  isImporting?: boolean
  onSubmit: (
    payload: TemplateUpsertPayload,
  ) => Promise<TemplateDetail | void> | TemplateDetail | void
  onImportPreview?: (params: TemplateImportPreviewParams) => Promise<TemplateImportPreviewResponse>
  onImportMetadata?: (params: { file: File }) => Promise<TemplateImportMetadataResponse>
  onDownloadExample?: (
    format?: TemplateExportFormat,
  ) => Promise<TemplateExampleDownloadResult | void | undefined>
  onFetchExamplePreview?: () => Promise<TemplateImportPreview | void | undefined>
  isDownloadingExample?: boolean
  isFetchingExamplePreview?: boolean
  onCancel: () => void
}

export type TemplateWizardHandle = {
  requestExit: () => void
}

function serializeWizardState(input: WizardSnapshotInput): string {
  return JSON.stringify({
    name: input.name.trim(),
    intendedEvaluator: input.intendedEvaluator,
    likertScale: input.likertScale,
    criteria: input.criteria.map((criterion) => ({
      key: criterion.key,
      id: typeof criterion.id === 'number' ? criterion.id : null,
      title: criterion.title.trim(),
      description: criterion.description.trim(),
      weight: Number(criterion.weight) || 0,
      order_index: criterion.key,
    })),
    questions: input.questions.map((question, index) => ({
      key: question.key,
      id: typeof question.id === 'number' ? question.id : null,
      criterionKey: question.criterionKey,
      type: question.type,
      prompt: question.prompt.trim(),
      placeholder: question.placeholder.trim(),
      isRequired: question.isRequired,
      order_index: index,
    })),
  })
}

export const TemplateWizard = forwardRef<TemplateWizardHandle, TemplateWizardProps>(
  function TemplateWizard(
    {
      mode = 'create',
      initialTemplate,
      isSubmitting = false,
      isImporting = false,
      onSubmit,
      onImportPreview,
      onImportMetadata,
      onDownloadExample,
      onFetchExamplePreview,
      isDownloadingExample = false,
      isFetchingExamplePreview = false,
      onCancel,
    },
    forwardedRef,
  ) {
    const isImportMode = mode === 'import'
    const steps = useMemo(
      () =>
        isImportMode
          ? ['Upload', 'Criteria', 'Questions', 'Review']
          : ['Details', 'Criteria', 'Questions', 'Review'],
      [isImportMode],
    )
    const [stepIndex, setStepIndex] = useState(0)
    const [name, setName] = useState('')
    const [intendedEvaluator, setIntendedEvaluator] = useState<
      'student' | 'department_head' | 'shared'
    >('student')
    const [likertScale, setLikertScale] = useState<'4_point' | '5_point' | '7_point'>('5_point')
    const [criteria, setCriteria] = useState<DraftCriterion[]>(createDefaultCriteria)
    const [questions, setQuestions] = useState<DraftQuestion[]>(() =>
      createDefaultQuestions(createDefaultCriteria()),
    )
    const [importFile, setImportFile] = useState<File | null>(null)
    const [importFileExtension, setImportFileExtension] = useState<string | null>(null)
    const [columnMapping, setColumnMapping] = useState<Record<string, string>>({})
    const [importWarnings, setImportWarnings] = useState<ImportWarningEntry[]>([])
    const [structuralWarnings, setStructuralWarnings] = useState<string[]>([])
    const [warningDialogOpen, setWarningDialogOpen] = useState(false)
    const [hasPendingWarningGate, setHasPendingWarningGate] = useState(false)
    const [hasGeneratedPreview, setHasGeneratedPreview] = useState(false)
    const [acknowledgeWarnings, setAcknowledgeWarnings] = useState(false)
    const [importError, setImportError] = useState<ImportErrorState | null>(null)
    const [isPreviewing, setIsPreviewing] = useState(false)
    const [formError, setFormError] = useState<string | null>(null)
    const [criterionRemovalTarget, setCriterionRemovalTarget] =
      useState<CriterionRemovalTarget | null>(null)
    const [serverCriteriaErrors, setServerCriteriaErrors] = useState<string[]>([])
    const [serverQuestionErrors, setServerQuestionErrors] = useState<string[]>([])
    const [activationBlockers, setActivationBlockers] = useState<string[]>([])
    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)
    const [unsavedPromptOpen, setUnsavedPromptOpen] = useState(false)
    const [isSavingDraftToExit, setIsSavingDraftToExit] = useState(false)
    const baselineSnapshotRef = useRef<string>('')
    const [metadataStatus, setMetadataStatus] = useState<'idle' | 'loading' | 'success' | 'error'>(
      'idle',
    )
    const [metadataMessage, setMetadataMessage] = useState<string | null>(null)
    const [examplePreview, setExamplePreview] = useState<TemplateImportPreview | null>(null)
    const [exampleDialogOpen, setExampleDialogOpen] = useState(false)
    const [examplePreviewError, setExamplePreviewError] = useState<string | null>(null)
    const [examplePreviewFormat, setExamplePreviewFormat] = useState<'tabular' | 'docx' | 'pdf'>(
      'tabular',
    )
    const [guidelinesOpen, setGuidelinesOpen] = useState(false)
    const [startingPointOpen, setStartingPointOpen] = useState(false)
    const [verifyAdjustVisible, setVerifyAdjustVisible] = useState(false)
    const [columnMappingOpen, setColumnMappingOpen] = useState(false)
    const importErrorId = useId()
    const importWarningListId = useId()
    const reviewWarningListId = useId()
    const hasGeneralGroupingWarning = useMemo(
      () =>
        structuralWarnings.some((warning) => {
          const normalized = warning.toLowerCase()
          return normalized.includes('general') || normalized.includes('heading')
        }),
      [structuralWarnings],
    )
    const hasOpenEndedWarning = useMemo(
      () => importWarnings.some((warning) => OPEN_ENDED_WARNING_PATTERN.test(warning.message)),
      [importWarnings],
    )
    const shouldShowReviewWarningBlock =
      isImportMode &&
      (importWarnings.length > 0 || hasOpenEndedWarning || hasGeneralGroupingWarning)
    const reviewWarningAriaDescribedBy = importWarnings.length > 0 ? reviewWarningListId : undefined

    const setInlineImportError = useCallback((message: string | null) => {
      if (!message) {
        setImportError(null)
        return
      }
      setImportError({ message, showModal: false })
    }, [])

    const showFatalImportError = useCallback((message: string) => {
      setImportError({ message, showModal: true })
    }, [])

    const dismissImportErrorModal = useCallback(() => {
      setImportError((prev) => (prev ? { ...prev, showModal: false } : prev))
    }, [])

    const markPreviewStale = useCallback(() => {
      setHasGeneratedPreview(false)
      setImportWarnings([])
      setStructuralWarnings([])
      setWarningDialogOpen(false)
      setHasPendingWarningGate(false)
      setAcknowledgeWarnings(false)
    }, [])

    useEffect(() => {
      if (initialTemplate) {
        setName(initialTemplate.name)
        setIntendedEvaluator(initialTemplate.intended_evaluator)
        setLikertScale(initialTemplate.likert_scale)
        const detailCriteria = mapDetailToDraftCriteria(initialTemplate)
        const detailQuestions = mapDetailToDraftQuestions(initialTemplate)
        setCriteria(detailCriteria)
        setQuestions(detailQuestions)
        setStepIndex(0)
        setFormError(null)
        baselineSnapshotRef.current = serializeWizardState({
          name: initialTemplate.name,
          intendedEvaluator: initialTemplate.intended_evaluator,
          likertScale: initialTemplate.likert_scale,
          criteria: detailCriteria,
          questions: detailQuestions,
        })
        setHasUnsavedChanges(false)
        return
      }

      if (mode === 'import') {
        setName('')
        setIntendedEvaluator('student')
        setLikertScale('5_point')
        setCriteria([])
        setQuestions([])
        setStepIndex(0)
        setFormError(null)
        setImportWarnings([])
        setImportFile(null)
        setColumnMapping({})
        setHasGeneratedPreview(false)
        setAcknowledgeWarnings(false)
        setVerifyAdjustVisible(false)
        setInlineImportError(null)
        baselineSnapshotRef.current = serializeWizardState({
          name: '',
          intendedEvaluator: 'student',
          likertScale: '5_point',
          criteria: [],
          questions: [],
        })
        setHasUnsavedChanges(false)
        return
      }

      if (mode === 'create') {
        setName('')
        setIntendedEvaluator('student')
        setLikertScale('5_point')
        const defaults = createDefaultCriteria()
        const defaultQuestions = createDefaultQuestions(defaults)
        setCriteria(defaults)
        setQuestions(defaultQuestions)
        setStepIndex(0)
        setFormError(null)
        baselineSnapshotRef.current = serializeWizardState({
          name: '',
          intendedEvaluator: 'student',
          likertScale: '5_point',
          criteria: defaults,
          questions: defaultQuestions,
        })
        setHasUnsavedChanges(false)
      }
    }, [initialTemplate, mode, setInlineImportError])

    const criterionIdMap = useMemo(() => {
      const map = new Map<string, number>()
      criteria.forEach((criterion, index) => {
        if (typeof criterion.id === 'number') {
          map.set(criterion.key, criterion.id)
        } else {
          map.set(criterion.key, -(index + 1))
        }
      })
      return map
    }, [criteria])

    const likertQuestionsByCriterion = useMemo(() => {
      const map = new Map<string, DraftQuestion[]>()
      criteria.forEach((criterion) => {
        map.set(criterion.key, [])
      })
      questions.forEach((question) => {
        if (question.type === 'likert' && question.criterionKey) {
          const bucket = map.get(question.criterionKey)
          if (bucket) {
            bucket.push(question)
          }
        }
      })
      return map
    }, [criteria, questions])

    const exampleLikertGroups = useMemo(() => {
      if (!examplePreview) return []
      const generalCriterion: TemplateCriterionInput = {
        id: -9999,
        title: 'General',
        description: null,
        weight_pct: 0,
        order_index: 9999,
      }
      const map = new Map<
        number | null,
        { criterion: TemplateCriterionInput; questions: TemplateQuestionInput[] }
      >()
      for (const criterion of [...examplePreview.criteria].sort(
        (a, b) => a.order_index - b.order_index,
      )) {
        const key = typeof criterion.id === 'number' ? criterion.id : criterion.order_index
        map.set(key, { criterion, questions: [] })
      }
      map.set(null, { criterion: generalCriterion, questions: [] })
      examplePreview.questions
        .filter((question) => question.type === 'likert')
        .forEach((question) => {
          const key = typeof question.criterion_id === 'number' ? question.criterion_id : null
          const group = map.get(key)
          if (group) {
            group.questions.push(question)
          } else {
            map.get(null)?.questions.push(question)
          }
        })
      return Array.from(map.values()).filter((group) => group.questions.length > 0)
    }, [examplePreview])

    const exampleOpenQuestions = useMemo(
      () => (examplePreview?.questions ?? []).filter((question) => question.type === 'open_ended'),
      [examplePreview],
    )

    const exampleTableRows = useMemo(() => {
      if (!examplePreview) return []
      const criteriaById = new Map<number | null, TemplateCriterionInput>()
      examplePreview.criteria.forEach((criterion) => {
        if (typeof criterion.id === 'number') {
          criteriaById.set(criterion.id, criterion)
        }
      })
      return examplePreview.questions.map((question, index) => {
        const criterion =
          question.criterion_id != null ? (criteriaById.get(question.criterion_id) ?? null) : null
        const label = criterion?.title ?? 'General'
        return {
          criterion_code: label,
          criterion_label: label,
          weight_pct: criterion?.weight_pct ?? null,
          question_text: question.prompt,
          type: question.type,
          is_required: question.is_required,
          placeholder: question.placeholder ?? '',
          order_index: question.order_index ?? index,
        }
      })
    }, [examplePreview])

    const exampleDocSections = useMemo(() => {
      if (!examplePreview) return []
      return exampleLikertGroups.map((group) => ({
        title: group.criterion.title || 'General',
        description: group.criterion.description,
        weight: group.criterion.weight_pct,
        questions: group.questions,
      }))
    }, [exampleLikertGroups, examplePreview])

    const handleDownloadExampleFile = useCallback(
      async (format: TemplateExportFormat) => {
        if (!onDownloadExample) {
          toast.error('Sample download is unavailable right now. Please try again later.')
          return
        }
        try {
          const result = await onDownloadExample(format)
          if (!result) {
            throw new Error('No file returned from example download.')
          }
          triggerBlobDownload(result.blob, result.filename)
          toast.success(`Downloaded ${format.toUpperCase()} example.`)
        } catch (error) {
          toast.error(
            'Unable to download the example file. Please try again or choose a different format.',
          )
          logger.error('downloadTemplateExample failed', error)
        }
      },
      [onDownloadExample],
    )

    const handleOpenExampleDialog = useCallback(async () => {
      setExampleDialogOpen(true)
      if (examplePreview) {
        setExamplePreviewError(null)
        return
      }
      if (!onFetchExamplePreview) {
        setExamplePreviewError('Example preview is unavailable. Download the sample file instead.')
        return
      }
      setExamplePreviewError(null)
      try {
        const preview = await onFetchExamplePreview()
        if (preview) {
          setExamplePreview(preview)
        }
      } catch (error) {
        setExamplePreviewError(
          'Unable to load the example layout. Download the sample file instead.',
        )
        logger.error({ error, context: 'TemplateWizard:viewExample' })
      }
    }, [examplePreview, onFetchExamplePreview])

    const handleImportFileSelection = useCallback(
      (files: File[]) => {
        if (!files.length) return
        const [file] = files
        const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
        if (!['csv', 'xlsx', 'docx', 'pdf'].includes(extension)) {
          setImportFile(null)
          setImportFileExtension(null)
          setInlineImportError('Unsupported file type. Upload XLSX, CSV, DOCX, or PDF files.')
          return
        }
        if (file.size > MAX_IMPORT_FILE_BYTES) {
          setImportFile(null)
          setImportFileExtension(null)
          setInlineImportError('File too large. Maximum allowed size is 5 MB.')
          return
        }
        setImportFile(file)
        setImportFileExtension(extension)
        setInlineImportError(null)
        setVerifyAdjustVisible(false)
        setColumnMappingOpen(false)
        markPreviewStale()
      },
      [markPreviewStale, setInlineImportError],
    )

    const handleRemoveImportFile = useCallback(() => {
      setImportFile(null)
      setImportFileExtension(null)
      setInlineImportError(null)
      setVerifyAdjustVisible(false)
      setColumnMappingOpen(false)
      markPreviewStale()
      setMetadataStatus('idle')
      setMetadataMessage(null)
    }, [markPreviewStale, setInlineImportError])

    useEffect(() => {
      if (!isImportMode || !importFile || !onImportMetadata) {
        setMetadataStatus('idle')
        setMetadataMessage(null)
        if (!importFile) {
          setImportFileExtension(null)
        }
        return
      }
      let isCancelled = false
      setMetadataStatus('loading')
      setMetadataMessage('Reading metadata from the uploaded file…')
      onImportMetadata({ file: importFile })
        .then((response) => {
          if (isCancelled || !response) {
            return
          }
          const { data } = response
          if (data.suggested_name) {
            setName(data.suggested_name)
          }
          if (data.detected_intended_evaluator) {
            setIntendedEvaluator(data.detected_intended_evaluator)
          }
          if (data.detected_likert_scale) {
            setLikertScale(data.detected_likert_scale)
          }
          setMetadataStatus('success')
          const warningText = data.warnings.length ? ` (${data.warnings.join(' ')})` : ''
          setMetadataMessage(
            `Template details were filled from file metadata. Generate a preview to parse criteria and questions.${warningText}`,
          )
        })
        .catch((error) => {
          if (isCancelled) {
            return
          }
          logger.error({ error, context: 'TemplateWizard:metadata' })
          setMetadataStatus('error')
          setMetadataMessage(
            'Unable to read metadata automatically. Update the fields manually before generating a preview.',
          )
        })
      return () => {
        isCancelled = true
      }
    }, [importFile, isImportMode, onImportMetadata])

    const openEndedQuestions = useMemo(
      () => questions.filter((question) => question.type === 'open_ended'),
      [questions],
    )
    const isPdfImport = importFileExtension === 'pdf'
    const isDocxImport = importFileExtension === 'docx'
    const isDocLikeImport = Boolean(importFile) && (isDocxImport || isPdfImport)
    const currentSnapshot = useMemo(
      () =>
        serializeWizardState({
          name,
          intendedEvaluator,
          likertScale,
          criteria,
          questions,
        }),
      [criteria, intendedEvaluator, likertScale, name, questions],
    )

    useEffect(() => {
      if (!baselineSnapshotRef.current) {
        baselineSnapshotRef.current = currentSnapshot
        return
      }
      setHasUnsavedChanges(currentSnapshot !== baselineSnapshotRef.current)
    }, [currentSnapshot])

    useEffect(() => {
      if (typeof window === 'undefined') {
        return
      }
      const handleBeforeUnload = (event: BeforeUnloadEvent) => {
        if (hasUnsavedChanges) {
          event.preventDefault()
          event.returnValue = ''
        }
      }
      window.addEventListener('beforeunload', handleBeforeUnload)
      return () => window.removeEventListener('beforeunload', handleBeforeUnload)
    }, [hasUnsavedChanges])

    useEffect(() => {
      if (!exampleDialogOpen) {
        setExamplePreviewFormat('tabular')
      }
    }, [exampleDialogOpen])

    useEffect(() => {
      setServerCriteriaErrors([])
    }, [criteria])

    useEffect(() => {
      setServerQuestionErrors([])
      setActivationBlockers([])
    }, [questions])

    function updateCriterion(index: number, updates: Partial<DraftCriterion>) {
      setCriteria((prev) => {
        const next = [...prev]
        next[index] = { ...next[index], ...updates }
        return next
      })
    }

    function addCriterion() {
      if (criteria.length >= MAX_CRITERIA) return
      const newCriterion = createCriterionDraft(criteria.length + 1)
      setCriteria((prev) => [...prev, newCriterion])
      setQuestions((prev) => [
        ...prev,
        createLikertQuestionDraft(newCriterion.key, `${Date.now()}-1`),
        createLikertQuestionDraft(newCriterion.key, `${Date.now()}-2`),
        createLikertQuestionDraft(newCriterion.key, `${Date.now()}-3`),
      ])
    }

    function promptCriterionRemoval(criterionKey: string) {
      if (criteria.length <= MIN_CRITERIA) return
      const likertCount = likertQuestionsByCriterion.get(criterionKey)?.length ?? 0
      const criterionIndex = criteria.findIndex((criterion) => criterion.key === criterionKey)
      const criterionTitle =
        criterionIndex >= 0
          ? criteria[criterionIndex].title.trim() || `Criterion ${criterionIndex + 1}`
          : 'this criterion'
      setCriterionRemovalTarget({
        key: criterionKey,
        title: criterionTitle,
        questionCount: likertCount,
      })
    }

    function confirmCriterionRemoval() {
      if (!criterionRemovalTarget) return
      const key = criterionRemovalTarget.key
      setCriteria((prev) => prev.filter((criterion) => criterion.key !== key))
      setQuestions((prev) => prev.filter((question) => question.criterionKey !== key))
      setCriterionRemovalTarget(null)
    }

    function updateQuestion(index: number, updates: Partial<DraftQuestion>) {
      setQuestions((prev) => {
        const next = [...prev]
        next[index] = { ...next[index], ...updates }
        return next
      })
    }

    function addLikertQuestion(criterionKey: string) {
      const likertCount = questions.filter(
        (question) => question.type === 'likert' && question.criterionKey === criterionKey,
      ).length
      if (likertCount >= MAX_LIKERT_QUESTIONS) {
        return
      }
      setQuestions((prev) => [
        ...prev,
        {
          key: `${criterionKey}-extra-${prev.length}`,
          criterionKey,
          type: 'likert',
          prompt: '',
          placeholder: '',
          isRequired: true,
        },
      ])
    }

    function addOpenEndedQuestion() {
      const openCount = questions.filter((question) => question.type === 'open_ended').length
      if (openCount >= MAX_OPEN_ENDED) {
        return
      }
      setQuestions((prev) => [
        ...prev,
        {
          key: `open-${prev.length}`,
          criterionKey: null,
          type: 'open_ended',
          prompt: '',
          placeholder: 'Share specifics to help faculty improve.',
          isRequired: false,
        },
      ])
    }

    function removeQuestion(questionKey: string) {
      setQuestions((prev) => prev.filter((question) => question.key !== questionKey))
    }

    const fileExtension = useMemo(() => {
      if (!importFile?.name) return ''
      const parts = importFile.name.split('.')
      return parts[parts.length - 1]?.toLowerCase() ?? ''
    }, [importFile])

    const showColumnMapping = isImportMode && ['csv', 'xlsx', 'xls'].includes(fileExtension)

    function buildColumnMappingPayload() {
      const entries = Object.entries(columnMapping)
        .map(([canonical, header]) => [header.trim(), canonical] as const)
        .filter(([header]) => Boolean(header))
      return Object.fromEntries(entries)
    }

    function mapPreviewToDrafts(preview: TemplateImportPreviewResponse['data']) {
      const mappedCriteria = preview.criteria.map((criterion, index) => {
        const keySuffix =
          typeof criterion.id === 'number' ? criterion.id : `${criterion.order_index}-${index}`
        return {
          key: `import-criterion-${keySuffix}`,
          id: criterion.id ?? undefined,
          title: criterion.title,
          description: criterion.description ?? '',
          weight: criterion.weight_pct,
        }
      })
      const criterionKeyById = new Map<number, string>()
      mappedCriteria.forEach((criterion) => {
        if (typeof criterion.id === 'number') {
          criterionKeyById.set(criterion.id, criterion.key)
        }
      })
      const mappedQuestions = preview.questions.map((question, index) => ({
        key: `import-question-${question.id ?? index}`,
        id: question.id ?? undefined,
        criterionKey:
          question.criterion_id != null
            ? (criterionKeyById.get(question.criterion_id) ?? null)
            : null,
        type: question.type,
        prompt: question.prompt,
        placeholder: question.placeholder ?? '',
        isRequired: question.is_required,
      }))
      return { mappedCriteria, mappedQuestions }
    }

    async function handleGeneratePreview() {
      if (!onImportPreview) {
        setInlineImportError('Import preview is unavailable right now.')
        return
      }
      if (!importFile) {
        setInlineImportError('Choose a file to import before generating a preview.')
        return
      }
      setInlineImportError(null)
      setFormError(null)
      setServerCriteriaErrors([])
      setServerQuestionErrors([])
      setActivationBlockers([])
      setIsPreviewing(true)
      try {
        const mappingPayload = showColumnMapping ? buildColumnMappingPayload() : {}
        const nextName = name.trim() || null
        const response = await onImportPreview({
          file: importFile,
          intended_evaluator: intendedEvaluator,
          likert_scale: likertScale,
          column_mapping: mappingPayload,
          template_name: nextName,
        })
        const preview = response.data
        const { mappedCriteria, mappedQuestions } = mapPreviewToDrafts(preview)
        const resolvedName = preview.suggested_name ?? name.trim()
        const nextIntendedEvaluator = preview.detected_intended_evaluator ?? intendedEvaluator
        const nextLikertScale = preview.detected_likert_scale ?? likertScale
        const structuralWarningsFromPreview = preview.structural_warnings ?? []
        const hasStructuralWarnings = structuralWarningsFromPreview.length > 0
        setIntendedEvaluator(nextIntendedEvaluator)
        setLikertScale(nextLikertScale)
        setName(resolvedName)
        setCriteria(mappedCriteria)
        setQuestions(mappedQuestions)
        const warningEntries = mapWarningEntries(preview.warnings)
        setImportWarnings(warningEntries)
        setStructuralWarnings(structuralWarningsFromPreview)
        setHasGeneratedPreview(true)
        setHasPendingWarningGate(hasStructuralWarnings)
        setWarningDialogOpen(hasStructuralWarnings)
        setAcknowledgeWarnings(false)
        setStepIndex(0)
        setVerifyAdjustVisible(false)
        setColumnMappingOpen(false)
        baselineSnapshotRef.current = serializeWizardState({
          name: resolvedName,
          intendedEvaluator: nextIntendedEvaluator,
          likertScale: nextLikertScale,
          criteria: mappedCriteria,
          questions: mappedQuestions,
        })
        setHasUnsavedChanges(false)
      } catch (error) {
        if (isAxiosError<ApiErrorResponse>(error)) {
          const apiError = error.response?.data?.error
          if (apiError?.message) {
            showFatalImportError(apiError.message)
            return
          }
        }
        showFatalImportError('Failed to generate a preview. Please check the file and try again.')
      } finally {
        setIsPreviewing(false)
      }
    }

    function handleWarningDialogContinue() {
      setWarningDialogOpen(false)
      setHasPendingWarningGate(false)
    }

    function goToNextStep() {
      setStepIndex((prev) => Math.min(prev + 1, steps.length - 1))
    }

    function goToPreviousStep() {
      setStepIndex((prev) => Math.max(prev - 1, 0))
    }

    const totalWeight = criteria.reduce((sum, criterion) => sum + Number(criterion.weight || 0), 0)
    const hasInvalidWeights = criteria.some(
      (criterion) => !Number.isFinite(criterion.weight) || criterion.weight <= 0,
    )
    const hasMissingTitles = criteria.some((criterion) => !criterion.title.trim())
    const criteriaCount = criteria.length
    const weightTotalValid = Math.abs(totalWeight - 100) <= WEIGHT_TOLERANCE
    const criteriaStepErrors: string[] = []

    if (criteriaCount < MIN_CRITERIA) {
      criteriaStepErrors.push(`At least ${MIN_CRITERIA} criterion is required.`)
    }
    if (criteriaCount > MAX_CRITERIA) {
      criteriaStepErrors.push(`A maximum of ${MAX_CRITERIA} criteria is allowed.`)
    }
    if (hasMissingTitles) {
      criteriaStepErrors.push('All criteria must have a title.')
    }
    if (hasInvalidWeights) {
      criteriaStepErrors.push('Each criterion needs a positive weight percentage.')
    }
    if (!weightTotalValid) {
      criteriaStepErrors.push('Weights must total 100%.')
    }
    const combinedCriteriaErrors = [...serverCriteriaErrors, ...criteriaStepErrors]

    const canProceedFromDetails = Boolean(name.trim())
    const canProceedFromFirstStep = isImportMode
      ? hasGeneratedPreview && verifyAdjustVisible
      : canProceedFromDetails
    const canProceedFromCriteria = criteriaStepErrors.length === 0
    const hasDanglingLikertRefs = questions.some(
      (question) =>
        question.type === 'likert' &&
        Boolean(question.criterionKey) &&
        !criteria.some((criterion) => criterion.key === question.criterionKey),
    )
    const questionStepErrors: string[] = []
    const questionPromptErrors = new Set<string>()
    if (hasDanglingLikertRefs) {
      questionStepErrors.push('All rating questions must reference an existing criterion.')
    }
    criteria.forEach((criterion) => {
      const count = likertQuestionsByCriterion.get(criterion.key)?.length ?? 0
      if (count < MIN_LIKERT_QUESTIONS) {
        questionStepErrors.push(
          `${criterion.title || 'Untitled criterion'} requires at least ${MIN_LIKERT_QUESTIONS} rating questions.`,
        )
      }
    })
    if (openEndedQuestions.length > MAX_OPEN_ENDED) {
      questionStepErrors.push('Only three open-ended questions are allowed.')
    }
    questions.forEach((question) => {
      if (!question.prompt.trim()) {
        questionPromptErrors.add(question.key)
      }
    })
    if (questionPromptErrors.size > 0) {
      questionStepErrors.push('Every question needs a prompt before continuing.')
    }
    const combinedQuestionErrors = [...serverQuestionErrors, ...questionStepErrors]
    const canProceedFromQuestions =
      questionStepErrors.length === 0 && questionPromptErrors.size === 0
    const openEndedLimitReached = openEndedQuestions.length >= MAX_OPEN_ENDED

    function buildPayload(intent: WizardIntent): TemplateUpsertPayload {
      const criteriaPayload = criteria.map((criterion, index) => ({
        id: typeof criterion.id === 'number' ? criterion.id : null,
        title: criterion.title.trim(),
        description: criterion.description.trim() || null,
        weight_pct: Number(criterion.weight),
        order_index: index,
      }))
      const questionsPayload = questions.map((question, index) => ({
        id: typeof question.id === 'number' ? question.id : null,
        criterion_id: question.criterionKey
          ? (criterionIdMap.get(question.criterionKey) ?? null)
          : null,
        type: question.type,
        prompt: question.prompt.trim(),
        placeholder: question.placeholder.trim() || null,
        is_required: question.isRequired,
        order_index: index,
      }))
      return {
        name: name.trim(),
        intended_evaluator: intendedEvaluator,
        likert_scale: likertScale,
        criteria: criteriaPayload,
        questions: questionsPayload,
        version: initialTemplate?.version,
        intent,
      }
    }

    async function handleSubmit(intent: WizardIntent = 'activate') {
      try {
        setFormError(null)
        setServerCriteriaErrors([])
        setServerQuestionErrors([])
        if (intent !== 'activate') {
          setActivationBlockers([])
        }
        if (intent === 'activate' && shouldShowReviewWarningBlock && !acknowledgeWarnings) {
          setFormError('Review and acknowledge the import warnings before activating.')
          setStepIndex(3)
          return false
        }
        const payload = buildPayload(intent)
        const snapshotAtSubmit = currentSnapshot
        const result = await onSubmit(payload)
        baselineSnapshotRef.current = snapshotAtSubmit
        setHasUnsavedChanges(false)
        if (
          intent === 'activate' &&
          result &&
          'status' in result &&
          result.status !== 'active' &&
          Array.isArray(result.activation_blockers) &&
          result.activation_blockers.length > 0
        ) {
          setActivationBlockers(result.activation_blockers)
          setFormError('Template saved as Draft. Resolve the blockers below before activating.')
          setStepIndex(3)
        } else if (intent === 'activate') {
          setActivationBlockers([])
        }
        return true
      } catch (error) {
        if (isAxiosError<ApiErrorResponse>(error)) {
          const apiError = error.response?.data?.error
          if (apiError?.code === 'TEMPLATE_VALIDATION_ERROR') {
            const message = apiError.message || 'Template validation failed.'
            setFormError(message)
            if (isCriteriaValidationMessage(message)) {
              setServerCriteriaErrors([message])
              setStepIndex(1)
            } else if (isQuestionValidationMessage(message)) {
              setServerQuestionErrors([message])
              setStepIndex(2)
            }
            return false
          }
        }
        setFormError('Something went wrong while saving the template. Please try again.')
        return false
      }
    }

    const handleAttemptExit = useCallback(() => {
      if (hasUnsavedChanges) {
        setUnsavedPromptOpen(true)
        return
      }
      onCancel()
    }, [hasUnsavedChanges, onCancel])

    async function handleSaveDraftAndExit() {
      setIsSavingDraftToExit(true)
      const success = await handleSubmit('save_draft')
      setIsSavingDraftToExit(false)
      if (success) {
        setUnsavedPromptOpen(false)
        onCancel()
      }
    }

    function handleLeaveWithoutSaving() {
      setUnsavedPromptOpen(false)
      onCancel()
    }

    useImperativeHandle(
      forwardedRef,
      () => ({
        requestExit: handleAttemptExit,
      }),
      [handleAttemptExit],
    )

    const currentStep = steps[stepIndex]
    const showPromptErrors = stepIndex === 2
    const showCriteriaDraftAction = stepIndex === 1
    const showQuestionsDraftAction = stepIndex === 2
    const canSaveDraftOnCriteria =
      criteria.length >= MIN_CRITERIA && criteria.every((criterion) => criterion.title.trim())
    const canSaveDraftOnQuestions = criteria.length >= MIN_CRITERIA && !hasDanglingLikertRefs
    const isSaveDraftVisible = showCriteriaDraftAction || showQuestionsDraftAction
    const canSaveDraft = showCriteriaDraftAction
      ? canSaveDraftOnCriteria
      : showQuestionsDraftAction
        ? canSaveDraftOnQuestions
        : false

    return (
      <div className="space-y-6">
        <div className="rounded-2xl border bg-card p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-sm uppercase tracking-wide text-muted-foreground">
                Step {stepIndex + 1} of {steps.length}
              </p>
              <h2 className="text-2xl font-semibold">
                {mode === 'create'
                  ? 'Create evaluation template'
                  : mode === 'import'
                    ? 'Import evaluation template'
                    : 'Edit template'}{' '}
                — {currentStep}
              </h2>
              <p className="text-sm text-muted-foreground">
                {isImportMode
                  ? 'Upload a file to generate a preview, then adjust criteria and questions before saving.'
                  : 'Complete each section and use Preview to confirm before saving.'}
              </p>
            </div>
          </div>

          {formError ? (
            <div
              role="alert"
              aria-live="assertive"
              className="mt-4 rounded-md border border-destructive bg-destructive/10 p-3 text-sm text-destructive"
            >
              {formError}
            </div>
          ) : null}

          <div className="mt-6 space-y-6">
            {stepIndex === 0 && (
              <section className="relative space-y-4 pb-16">
                {isImportMode ? (
                  <>
                    <div className="space-y-2">
                      {!importFile ? (
                        <Dropzone
                          id="template-upload"
                          accept=".xlsx,.csv,.docx,.pdf"
                          multiple={false}
                          disabled={isImporting || isPreviewing}
                          onFiles={handleImportFileSelection}
                          label="Upload a form file"
                          description="XLSX/CSV/DOCX/PDF up to 5 MB."
                          headline="Drag your template file here or click to browse"
                          formatsHint="XLSX, CSV, DOCX, PDF (up to 5MB)"
                        />
                      ) : (
                        <div
                          role="group"
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-muted/30 px-4 py-3"
                          aria-label="Selected file"
                        >
                          <p className="sr-only">Selected file</p>
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
                              <FileText className="h-5 w-5" aria-hidden />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-foreground">
                                {importFile.name}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {formatFileSize(importFile.size)}
                                {importFileExtension
                                  ? ` · ${importFileExtension.toUpperCase()}`
                                  : ''}
                              </p>
                            </div>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-9 w-9 shrink-0"
                            onClick={handleRemoveImportFile}
                            aria-label="Remove selected file"
                            disabled={isImporting || isPreviewing}
                          >
                            <X className="h-4 w-4" aria-hidden />
                          </Button>
                        </div>
                      )}
                      {importError ? (
                        <p
                          id={importErrorId}
                          role="alert"
                          className="text-xs text-destructive"
                          aria-live="assertive"
                        >
                          {importError.message}
                        </p>
                      ) : null}
                    </div>
                    {showColumnMapping && !hasGeneratedPreview && !isPreviewing && !isImporting ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setColumnMappingOpen((prev) => !prev)}
                        >
                          Column mapping (optional)
                        </Button>
                        <p className="text-xs text-muted-foreground">
                          Map headers from your CSV/XLSX to the expected fields.
                        </p>
                      </div>
                    ) : null}

                    {showColumnMapping && columnMappingOpen && !hasGeneratedPreview ? (
                      <div className="rounded-lg border p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-semibold">Column mapping (optional)</h3>
                            <p className="text-xs text-muted-foreground">
                              Map headers from your CSV/XLSX to the expected fields so parsing
                              succeeds.
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              markPreviewStale()
                              setColumnMapping({})
                            }}
                          >
                            Reset
                          </Button>
                        </div>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          {CANONICAL_MAPPING_FIELDS.map((field) => (
                            <div key={field.key} className="space-y-1">
                              <Label htmlFor={`mapping-${field.key}`} className="text-xs">
                                {field.label} header
                              </Label>
                              <Input
                                id={`mapping-${field.key}`}
                                value={columnMapping[field.key] ?? ''}
                                onChange={(event) => {
                                  markPreviewStale()
                                  setColumnMapping((prev) => ({
                                    ...prev,
                                    [field.key]: event.target.value,
                                  }))
                                }}
                                placeholder="Exact header in your file"
                                className="mt-1"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-3">
                      <Button
                        type="button"
                        onClick={handleGeneratePreview}
                        disabled={isPreviewing || isImporting || !importFile}
                      >
                        {isPreviewing || isImporting ? (
                          <span className="inline-flex items-center gap-2">
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                            Analyzing…
                          </span>
                        ) : (
                          'Analyze File'
                        )}
                      </Button>
                      <p className="text-sm text-muted-foreground">
                        {hasGeneratedPreview
                          ? verifyAdjustVisible
                            ? 'Analysis ready — proceed to the next step.'
                            : 'Analysis complete — verify detected fields before continuing.'
                          : 'Analyze the file to detect template info and warnings.'}
                      </p>
                    </div>

                    <Popover open={startingPointOpen} onOpenChange={setStartingPointOpen}>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
                        >
                          Looking for a starting point?
                          <ChevronDown
                            className={cn(
                              'h-4 w-4 transition-transform motion-reduce:transition-none',
                              startingPointOpen ? 'rotate-180' : 'rotate-0',
                            )}
                            aria-hidden
                          />
                        </button>
                      </PopoverTrigger>
                      <PopoverContent
                        align="start"
                        sideOffset={10}
                        className="w-[min(720px,calc(100vw-2rem))] rounded-2xl p-5"
                        aria-label="Get Started with a Template"
                      >
                        <div className="space-y-4">
                          <div className="space-y-1 text-center">
                            <p className="text-base font-semibold text-foreground">
                              Get Started with a Template
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Choose an option below to ensure your evaluation data is parsed correctly by the
                              system.
                            </p>
                          </div>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div className="rounded-xl border border-border/70 bg-muted/10 p-4">
                              <p className="text-sm font-semibold text-foreground">Download Sample File</p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                A pre-formatted document with the correct metadata structure for instant parsing.
                              </p>
                              <div className="mt-4">
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      className="w-full justify-center"
                                      disabled={!onDownloadExample || isDownloadingExample}
                                    >
                                      {isDownloadingExample ? 'Downloading…' : 'Download file'}
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="start">
                                    {EXAMPLE_FORMATS.map((format) => (
                                      <DropdownMenuItem
                                        key={format.value}
                                        onSelect={(event) => {
                                          event.preventDefault()
                                          void handleDownloadExampleFile(format.value)
                                        }}
                                      >
                                        {format.label}
                                      </DropdownMenuItem>
                                    ))}
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </div>
                            </div>
                            <div className="rounded-xl border border-border/70 bg-muted/10 p-4">
                              <p className="text-sm font-semibold text-foreground">View Example Layout</p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                Review how the downloadable sample is structured before uploading.
                              </p>
                              <div className="mt-4">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="w-full justify-center"
                                  onClick={() => {
                                    setStartingPointOpen(false)
                                    void handleOpenExampleDialog()
                                  }}
                                  disabled={isFetchingExamplePreview && !examplePreview}
                                >
                                  {isFetchingExamplePreview && !examplePreview
                                    ? 'Loading example…'
                                    : 'View example layout'}
                                </Button>
                              </div>
                            </div>
                          </div>
                        </div>
                      </PopoverContent>
                    </Popover>

                    {hasGeneratedPreview && !isPreviewing && !isImporting ? (
                      <div className="rounded-lg border p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <h3 className="text-sm font-semibold">
                            {verifyAdjustVisible ? 'Verify & Adjust' : 'Verification Area'}
                          </h3>
                          <span className="text-xs font-medium text-emerald-700">Analysis Complete</span>
                        </div>
                        <div className="mt-4 grid gap-4 sm:grid-cols-2">
                          <div className="sm:col-span-2">
                            <Label htmlFor="verify-template-name">Template Name</Label>
                            <Input
                              id="verify-template-name"
                              value={name}
                              onChange={(event) => setName(event.target.value)}
                              disabled={!verifyAdjustVisible}
                              className="mt-2"
                            />
                          </div>
                          <div>
                            <Label htmlFor="verify-intended-evaluator">Intended Evaluator</Label>
                            <select
                              id="verify-intended-evaluator"
                              className={cn(
                                'mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-sm',
                                !verifyAdjustVisible ? 'opacity-70' : null,
                              )}
                              value={intendedEvaluator}
                              disabled={!verifyAdjustVisible}
                              onChange={(event) =>
                                setIntendedEvaluator(event.target.value as typeof intendedEvaluator)
                              }
                            >
                              <option value="student">Students</option>
                              <option value="department_head">Department Heads</option>
                              <option value="shared">Shared</option>
                            </select>
                          </div>
                          <div>
                            <Label htmlFor="verify-likert-scale">Likert Scale</Label>
                            <select
                              id="verify-likert-scale"
                              className={cn(
                                'mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-sm',
                                !verifyAdjustVisible ? 'opacity-70' : null,
                              )}
                              value={likertScale}
                              disabled={!verifyAdjustVisible}
                              onChange={(event) => setLikertScale(event.target.value as typeof likertScale)}
                            >
                              <option value="4_point">4</option>
                              <option value="5_point">5</option>
                              <option value="7_point">7</option>
                            </select>
                          </div>
                        </div>

                        {!verifyAdjustVisible ? (
                          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                            <p className="text-xs text-muted-foreground">
                              Verify detected information, then unlock editing to proceed.
                            </p>
                            <Button type="button" onClick={() => setVerifyAdjustVisible(true)}>
                              Verify &amp; Adjust
                            </Button>
                          </div>
                        ) : null}

                        {verifyAdjustVisible && importWarnings.length > 0 ? (
                          <div
                            role="status"
                            aria-live="polite"
                            id={importWarningListId}
                            className="mt-4 space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
                          >
                            <p className="font-medium">Import Warning &amp; Mapping</p>
                            <p className="text-xs text-amber-900/80">
                              You can continue despite these warnings. Review them in the next steps as needed.
                            </p>
                            <ImportWarningList warnings={importWarnings} itemKeyPrefix="metadata-warning" />
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="absolute bottom-4 right-4 z-20 h-11 w-11 rounded-full border-border/70 bg-background/90 shadow-md backdrop-blur hover:bg-background"
                      onClick={() => {
                        setStartingPointOpen(false)
                        setGuidelinesOpen(true)
                      }}
                      aria-label="Importing Guidelines & Tips"
                    >
                      <HelpCircle className="h-5 w-5 text-primary" aria-hidden />
                    </Button>
                  </>
                ) : (
                  <>
                    <div>
                      <Label htmlFor="template-name">Template name</Label>
                      <Input
                        id="template-name"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder="e.g., Student Faculty Evaluation"
                        className="mt-2"
                      />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <Label htmlFor="intended-evaluator">Intended evaluator</Label>
                        <select
                          id="intended-evaluator"
                          className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                          value={intendedEvaluator}
                          onChange={(event) =>
                            setIntendedEvaluator(event.target.value as typeof intendedEvaluator)
                          }
                        >
                          <option value="student">Students</option>
                          <option value="department_head">Department Heads</option>
                          <option value="shared">Shared</option>
                        </select>
                      </div>
                      <div>
                        <Label htmlFor="likert-scale">Likert scale</Label>
                        <select
                          id="likert-scale"
                          className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                          value={likertScale}
                          onChange={(event) =>
                            setLikertScale(event.target.value as typeof likertScale)
                          }
                        >
                          <option value="4_point">4-point</option>
                          <option value="5_point">5-point</option>
                          <option value="7_point">7-point</option>
                        </select>
                      </div>
                    </div>
                  </>
                )}
              </section>
            )}

            {stepIndex === 1 && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold">Criteria ({criteriaCount})</h3>
                    <p className="text-sm text-muted-foreground">
                      Define between {MIN_CRITERIA} and {MAX_CRITERIA} criteria. Weights must total
                      100%.
                    </p>
                  </div>
                  <Button
                    type="button"
                    onClick={addCriterion}
                    disabled={criteriaCount >= MAX_CRITERIA}
                  >
                    Add criterion
                  </Button>
                </div>
                {criteriaCount >= MAX_CRITERIA ? (
                  <p className="text-xs text-muted-foreground">
                    Maximum of {MAX_CRITERIA} criteria reached.
                  </p>
                ) : null}
                {criteria.map((criterion, index) => (
                  <div key={criterion.key} className="rounded-lg border p-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1">
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div>
                            <Label htmlFor={`${criterion.key}-title`}>Criterion {index + 1}</Label>
                            <Input
                              id={`${criterion.key}-title`}
                              value={criterion.title}
                              onChange={(event) =>
                                updateCriterion(index, { title: event.target.value })
                              }
                              className="mt-2"
                            />
                          </div>
                          <div>
                            <Label htmlFor={`${criterion.key}-weight`}>Weight %</Label>
                            <Input
                              id={`${criterion.key}-weight`}
                              type="number"
                              min={0}
                              max={100}
                              value={criterion.weight}
                              onChange={(event) =>
                                updateCriterion(index, { weight: Number(event.target.value) })
                              }
                              className="mt-2"
                            />
                          </div>
                        </div>
                        <div className="mt-4">
                          <Label htmlFor={`${criterion.key}-description`}>Description</Label>
                          <Textarea
                            id={`${criterion.key}-description`}
                            value={criterion.description}
                            onChange={(event) =>
                              updateCriterion(index, { description: event.target.value })
                            }
                            className="mt-2"
                            placeholder="Add context or examples evaluators should consider"
                          />
                        </div>
                      </div>
                      {criteriaCount > MIN_CRITERIA ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => promptCriterionRemoval(criterion.key)}
                        >
                          Remove
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
                <div className="rounded-lg border border-dashed p-4 text-sm">
                  <div className="flex items-center justify-between font-medium">
                    <span>Total weight</span>
                    <span>{totalWeight.toFixed(2)}%</span>
                  </div>
                  {combinedCriteriaErrors.length > 0 ? (
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-destructive">
                      {combinedCriteriaErrors.map((error) => (
                        <li key={error}>{error}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Looks good. You can proceed once weights total 100%.
                    </p>
                  )}
                </div>
              </section>
            )}

            {stepIndex === 2 && (
              <section className="space-y-6">
                {combinedQuestionErrors.length > 0 ? (
                  <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                    <p className="font-medium">Complete the missing question requirements:</p>
                    <ul className="mt-2 list-disc space-y-1 pl-5">
                      {combinedQuestionErrors.map((error) => (
                        <li key={error}>{error}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Provide at least three rating questions per criterion (maximum of{' '}
                    {MAX_LIKERT_QUESTIONS} each). Templates may also include up to {MAX_OPEN_ENDED}{' '}
                    open-ended prompts.
                  </p>
                )}
                {criteria.map((criterion) => {
                  const criterionQuestions = likertQuestionsByCriterion.get(criterion.key) ?? []
                  const likertLimitReached = criterionQuestions.length >= MAX_LIKERT_QUESTIONS
                  return (
                    <div key={criterion.key} className="rounded-lg border p-4">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <h4 className="text-sm font-medium">{criterion.title}</h4>
                          <p className="text-xs text-muted-foreground">
                            Provide at least {MIN_LIKERT_QUESTIONS} rating questions for this
                            criterion.
                          </p>
                        </div>
                        <div className="flex flex-col items-end">
                          <Button
                            variant="ghost"
                            size="sm"
                            type="button"
                            onClick={() => addLikertQuestion(criterion.key)}
                            disabled={likertLimitReached}
                          >
                            Add question
                          </Button>
                          {likertLimitReached ? (
                            <p className="mt-1 text-xs text-muted-foreground">
                              Maximum of {MAX_LIKERT_QUESTIONS} questions reached.
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <div className="mt-4 space-y-3">
                        {criterionQuestions.map((question, index) => {
                          const promptHasError =
                            showPromptErrors && questionPromptErrors.has(question.key)
                          return (
                            <div key={question.key} className="rounded-md border p-3">
                              <Label htmlFor={`${question.key}-prompt`} className="text-xs">
                                Likert question {index + 1}
                              </Label>
                              <Textarea
                                id={`${question.key}-prompt`}
                                value={question.prompt}
                                onChange={(event) =>
                                  updateQuestion(
                                    questions.findIndex((item) => item.key === question.key),
                                    { prompt: event.target.value },
                                  )
                                }
                                className="mt-2"
                                placeholder="Describe the behaviour you want evaluators to rate"
                                aria-invalid={promptHasError}
                              />
                              {promptHasError ? (
                                <p className="mt-1 text-xs text-destructive">
                                  Question prompt is required.
                                </p>
                              ) : null}
                              <div className="mt-2 flex items-center gap-2">
                                <Switch
                                  id={`${question.key}-required`}
                                  checked={question.isRequired}
                                  onCheckedChange={(checked) =>
                                    updateQuestion(
                                      questions.findIndex((item) => item.key === question.key),
                                      { isRequired: checked },
                                    )
                                  }
                                />
                                <Label htmlFor={`${question.key}-required`} className="text-xs">
                                  Required
                                </Label>
                              </div>
                              {criterionQuestions.length > 0 && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="mt-2 text-xs text-destructive"
                                  onClick={() => removeQuestion(question.key)}
                                >
                                  Remove question
                                </Button>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
                <div className="rounded-lg border p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-sm font-medium">Open-ended questions</h4>
                      <p className="text-xs text-muted-foreground">Optional follow-up prompts</p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={addOpenEndedQuestion}
                      disabled={openEndedLimitReached}
                    >
                      Add open question
                    </Button>
                  </div>
                  {openEndedLimitReached ? (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Maximum of {MAX_OPEN_ENDED} open-ended questions reached.
                    </p>
                  ) : null}
                  <div className="mt-4 space-y-3">
                    {openEndedQuestions.map((question, index) => {
                      const promptHasError =
                        showPromptErrors && questionPromptErrors.has(question.key)
                      return (
                        <div key={question.key} className="rounded-md border p-3">
                          <Label htmlFor={`${question.key}-prompt`} className="text-xs">
                            Open question {index + 1}
                          </Label>
                          <Textarea
                            id={`${question.key}-prompt`}
                            value={question.prompt}
                            onChange={(event) =>
                              updateQuestion(
                                questions.findIndex((item) => item.key === question.key),
                                { prompt: event.target.value },
                              )
                            }
                            className="mt-2"
                            placeholder="Invite qualitative feedback"
                            aria-invalid={promptHasError}
                          />
                          {promptHasError ? (
                            <p className="mt-1 text-xs text-destructive">
                              Question prompt is required.
                            </p>
                          ) : null}
                          <div className="mt-2 flex items-center gap-2">
                            <Checkbox
                              id={`${question.key}-required`}
                              checked={question.isRequired}
                              onChange={(event) =>
                                updateQuestion(
                                  questions.findIndex((item) => item.key === question.key),
                                  { isRequired: event.target.checked },
                                )
                              }
                            />
                            <Label htmlFor={`${question.key}-required`} className="text-xs">
                              Required
                            </Label>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="mt-2 text-xs text-destructive"
                            onClick={() => removeQuestion(question.key)}
                          >
                            Remove question
                          </Button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </section>
            )}

            {stepIndex === 3 && (
              <section className="space-y-6 text-sm">
                {activationBlockers.length > 0 ? (
                  <div
                    role="status"
                    aria-live="assertive"
                    className="rounded-md border border-amber-200 bg-amber-50 p-4 text-amber-900"
                  >
                    <p className="font-medium">
                      Template saved as Draft. Resolve these items to activate:
                    </p>
                    <ul className="mt-2 list-disc space-y-1 pl-5">
                      {activationBlockers.map((blocker) => (
                        <li key={blocker}>{blocker}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div className="rounded-lg border p-4">
                  <h4 className="text-base font-semibold">Template summary</h4>
                  <dl className="mt-4 grid gap-2 sm:grid-cols-2">
                    <div>
                      <dt className="text-xs uppercase text-muted-foreground">Name</dt>
                      <dd>{name || 'Untitled template'}</dd>
                    </div>
                    <div>
                      <dt className="text-xs uppercase text-muted-foreground">
                        Intended evaluator
                      </dt>
                      <dd className="capitalize">{intendedEvaluator.replace('_', ' ')}</dd>
                    </div>
                    <div>
                      <dt className="text-xs uppercase text-muted-foreground">Likert scale</dt>
                      <dd>{likertScale.replace('_', '-')}</dd>
                    </div>
                  </dl>
                </div>
                <div className="space-y-4">
                  {criteria.map((criterion) => {
                    const criterionQuestions = likertQuestionsByCriterion.get(criterion.key) ?? []
                    return (
                      <div key={criterion.key} className="rounded-lg border p-4">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <h4 className="text-base font-semibold">
                              {criterion.title || 'Untitled criterion'}
                            </h4>
                            {criterion.description ? (
                              <p className="text-xs text-muted-foreground">
                                {criterion.description}
                              </p>
                            ) : null}
                          </div>
                          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                            Weight: {criterion.weight}%
                          </span>
                        </div>
                        <div className="mt-4 space-y-4">
                          {criterionQuestions.length > 0 ? (
                            criterionQuestions.map((question) => (
                              <EvaluationLikertQuestion
                                key={question.key}
                                prompt={question.prompt}
                                required={question.isRequired}
                                likertScale={likertScale}
                                readOnly
                              />
                            ))
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              No questions added for this criterion yet.
                            </p>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
                <div className="rounded-lg border p-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-base font-semibold">Open-ended questions</h4>
                    <span className="text-xs text-muted-foreground">
                      {openEndedQuestions.length} of {MAX_OPEN_ENDED}
                    </span>
                  </div>
                  <div className="mt-4 space-y-4">
                    {openEndedQuestions.length > 0 ? (
                      openEndedQuestions.map((question) => (
                        <EvaluationOpenQuestion
                          key={question.key}
                          prompt={question.prompt}
                          placeholder={question.placeholder}
                          required={question.isRequired}
                          readOnly
                        />
                      ))
                    ) : (
                      <p className="text-xs text-muted-foreground">No open-ended prompts yet.</p>
                    )}
                  </div>
                </div>
                {shouldShowReviewWarningBlock ? (
                  <div
                    role="group"
                    aria-labelledby="import-warnings-heading"
                    aria-describedby={reviewWarningAriaDescribedBy}
                    className="space-y-3 rounded-md border border-amber-200 bg-amber-50 p-4 text-amber-900"
                  >
                    <div>
                      <p id="import-warnings-heading" className="font-medium">
                        Import warnings
                      </p>
                      {importWarnings.length > 0 ? (
                        <ImportWarningList
                          warnings={importWarnings}
                          itemKeyPrefix="review-warning"
                          listId={reviewWarningAriaDescribedBy}
                          ariaLive="polite"
                        />
                      ) : null}
                      {hasOpenEndedWarning ? (
                        <p
                          className="mt-2 text-xs font-medium text-amber-900"
                          data-testid="open-ended-warning-helper"
                        >
                          Some warnings mention open-ended prompts. Review the "Open-ended
                          questions" section above to adjust those responses before continuing.
                        </p>
                      ) : null}
                      {hasGeneralGroupingWarning ? (
                        <p
                          className="mt-2 text-xs font-medium text-amber-900"
                          data-testid="general-warning-helper-review"
                        >
                          Structural warnings mention questions grouped under "General". Review that
                          section in the criteria step before activating the template.
                        </p>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="acknowledge-warnings"
                        checked={acknowledgeWarnings}
                        onChange={(event) => setAcknowledgeWarnings(event.target.checked)}
                        aria-describedby={reviewWarningAriaDescribedBy}
                      />
                      <Label
                        htmlFor="acknowledge-warnings"
                        className="text-xs font-medium text-amber-900"
                      >
                        I have reviewed these warnings and accept the imported structure.
                      </Label>
                    </div>
                  </div>
                ) : null}
              </section>
            )}
          </div>

          <div className="mt-8 flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" type="button" onClick={handleAttemptExit}>
                Cancel
              </Button>
              {stepIndex > 0 ? (
                <Button variant="outline" onClick={goToPreviousStep} type="button">
                  Back
                </Button>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {isSaveDraftVisible ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!canSaveDraft || isSubmitting || isImporting || isSavingDraftToExit}
                  onClick={() => handleSubmit('save_draft')}
                >
                  Save as draft
                </Button>
              ) : null}
              {stepIndex < steps.length - 1 ? (
                <Button
                  onClick={goToNextStep}
                  type="button"
                  disabled={
                    stepIndex === 0
                      ? !canProceedFromFirstStep || isPreviewing || isImporting
                      : stepIndex === 1
                        ? !canProceedFromCriteria
                        : stepIndex === 2
                          ? !canProceedFromQuestions
                          : false
                  }
                >
                  Next
                </Button>
              ) : (
                <Button
                  type="button"
                  onClick={() => handleSubmit('activate')}
                  disabled={
                    isSubmitting ||
                    isImporting ||
                    isSavingDraftToExit ||
                    (shouldShowReviewWarningBlock && !acknowledgeWarnings)
                  }
                >
                  {isSubmitting
                    ? 'Saving…'
                    : mode === 'create'
                      ? 'Save template'
                      : mode === 'import'
                        ? 'Import template'
                        : 'Update template'}
                </Button>
              )}
            </div>
          </div>
        </div>

        <Dialog open={guidelinesOpen} onOpenChange={setGuidelinesOpen}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader className="space-y-2">
              <DialogTitle>Importing Guidelines & Tips</DialogTitle>
              <DialogDescription>
                A quick checklist to help your template parse cleanly. You can still adjust everything in Steps 2–4
                after analysis.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-5 text-sm">
              <section className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Format Guidance
                </p>
                <div className="rounded-lg border border-border/70 bg-muted/30 p-3">
                  <p className="text-sm font-semibold text-foreground">Recommended</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Prefer <span className="font-medium">XLSX</span> or <span className="font-medium">DOCX</span> for
                    round-trip edits. These preserve sections and question types better than other formats.
                  </p>
                </div>
              </section>

              <section className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  DOCX / PDF Parsing Tips
                </p>
                <ul className="space-y-2 text-sm text-muted-foreground">
                  <li className="flex gap-3">
                    <Info className="mt-0.5 h-4 w-4 text-muted-foreground" aria-hidden />
                    <span>Column mapping is only available for CSV/XLSX uploads.</span>
                  </li>
                  <li className="flex gap-3">
                    <Info className="mt-0.5 h-4 w-4 text-muted-foreground" aria-hidden />
                    <span>DOCX imports rely on headings and indentation to detect criteria and prompts.</span>
                  </li>
                  <li className="flex gap-3">
                    <Info className="mt-0.5 h-4 w-4 text-muted-foreground" aria-hidden />
                    <span>Keep each criterion title as a heading so prompts stay grouped correctly.</span>
                  </li>
                  <li className="flex gap-3">
                    <Info className="mt-0.5 h-4 w-4 text-muted-foreground" aria-hidden />
                    <span>
                      Ambiguous prompts may be shifted into the “General” section with a warning.
                    </span>
                  </li>
                </ul>
              </section>
            </div>

            <DialogFooter>
              <Button type="button" onClick={() => setGuidelinesOpen(false)}>
                Got it
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog
          open={Boolean(criterionRemovalTarget)}
          onOpenChange={(open) => {
            if (!open) {
              setCriterionRemovalTarget(null)
            }
          }}
        >
          <DialogContent showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>Delete criterion</DialogTitle>
              <DialogDescription>
                {criterionRemovalTarget ? (
                  <>
                    Removing{' '}
                    <span className="font-semibold text-foreground">
                      {criterionRemovalTarget.title}
                    </span>{' '}
                    will delete{' '}
                    <span className="font-semibold text-foreground">
                      {criterionRemovalTarget.questionCount} rating question
                      {criterionRemovalTarget.questionCount === 1 ? '' : 's'}
                    </span>
                    . This action cannot be undone.
                  </>
                ) : null}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCriterionRemovalTarget(null)}
              >
                Cancel
              </Button>
              <Button type="button" variant="destructive" onClick={confirmCriterionRemoval}>
                Delete criterion
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog open={exampleDialogOpen} onOpenChange={setExampleDialogOpen}>
          <DialogContent className="w-[90vw] max-w-[90vw]">
            <DialogHeader>
              <DialogTitle>Example template layout</DialogTitle>
              <DialogDescription>
                Review how the downloadable sample is structured for each format before uploading,
                then preview how it appears to evaluators.
              </DialogDescription>
            </DialogHeader>
            {isFetchingExamplePreview && !examplePreview ? (
              <p className="text-sm text-muted-foreground">Loading example layout…</p>
            ) : examplePreviewError ? (
              <p className="text-sm text-destructive">{examplePreviewError}</p>
            ) : examplePreview ? (
              <div className="max-h-[75vh] space-y-6 overflow-y-auto pr-2">
                <div className="space-y-4">
                  <Tabs
                    value={examplePreviewFormat}
                    onValueChange={(value) =>
                      setExamplePreviewFormat(value as 'tabular' | 'docx' | 'pdf')
                    }
                  >
                    <TabsList className="grid w-full grid-cols-3">
                      <TabsTrigger value="tabular">CSV/XLSX</TabsTrigger>
                      <TabsTrigger value="docx">DOCX</TabsTrigger>
                      <TabsTrigger value="pdf">PDF</TabsTrigger>
                    </TabsList>
                    <TabsContent value="tabular" className="space-y-3 pt-4">
                      <p className="text-sm text-muted-foreground">
                        Match these canonical columns in your CSV or XLSX file. Orders and headers
                        mirror the importer/exporter schema.
                      </p>
                      <div className="overflow-x-auto rounded-md border">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead className="min-w-[140px]">Criterion code</TableHead>
                              <TableHead className="min-w-[160px]">Criterion label</TableHead>
                              <TableHead className="w-24">Weight %</TableHead>
                              <TableHead className="min-w-[220px]">Question prompt</TableHead>
                              <TableHead className="w-32">Type</TableHead>
                              <TableHead className="w-24">Required</TableHead>
                              <TableHead className="min-w-[180px]">Placeholder</TableHead>
                              <TableHead className="w-28 text-right">Order index</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {exampleTableRows.map((row) => (
                              <TableRow key={`${row.question_text}-${row.order_index}`}>
                                <TableCell className="text-muted-foreground">
                                  {row.criterion_code}
                                </TableCell>
                                <TableCell>{row.criterion_label}</TableCell>
                                <TableCell>{row.weight_pct ?? '—'}</TableCell>
                                <TableCell>{row.question_text}</TableCell>
                                <TableCell className="capitalize">
                                  {row.type.replace('_', ' ')}
                                </TableCell>
                                <TableCell>{row.is_required ? 'Yes' : 'No'}</TableCell>
                                <TableCell className="text-muted-foreground">
                                  {row.placeholder || '—'}
                                </TableCell>
                                <TableCell className="text-right">{row.order_index}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        `criterion_label` is the primary display column; `criterion_code` is
                        available for short identifiers or integrations.
                      </p>
                    </TabsContent>
                    <TabsContent value="docx" className="space-y-4 pt-4">
                      <p className="text-sm text-muted-foreground">
                        DOCX exports render headings for each criterion with bullet lists for
                        questions. Use this as a structural preview; styling follows your word
                        processor.
                      </p>
                      <div className="space-y-4 rounded-md border bg-muted/30 p-4">
                        <h4 className="text-base font-semibold text-foreground">
                          {examplePreview.suggested_name || 'Evaluation Template'}
                        </h4>
                        {exampleDocSections.map((section) => (
                          <div key={section.title} className="space-y-2">
                            <p className="text-sm font-semibold">
                              {section.title}{' '}
                              {section.weight ? (
                                <span className="font-normal text-muted-foreground">
                                  ({section.weight}%)
                                </span>
                              ) : null}
                            </p>
                            {section.description ? (
                              <p className="text-xs text-muted-foreground">{section.description}</p>
                            ) : null}
                            <ul className="list-disc space-y-1 pl-4 text-sm">
                              {section.questions.map((question) => (
                                <li key={question.id}>
                                  {question.prompt}{' '}
                                  {question.is_required ? (
                                    <span className="text-xs text-muted-foreground">
                                      (Required)
                                    </span>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                        {exampleOpenQuestions.length > 0 ? (
                          <div className="space-y-2">
                            <p className="text-sm font-semibold">Open-ended questions</p>
                            <ul className="list-disc space-y-1 pl-4 text-sm">
                              {exampleOpenQuestions.map((question) => (
                                <li key={question.id}>
                                  {question.prompt}{' '}
                                  {question.is_required ? (
                                    <span className="text-xs text-muted-foreground">
                                      (Required)
                                    </span>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                        <p className="text-xs text-muted-foreground">
                          Actual formatting depends on the viewer (Word, Pages, etc.) but structure
                          remains consistent.
                        </p>
                      </div>
                    </TabsContent>
                    <TabsContent value="pdf" className="space-y-4 pt-4">
                      <p className="text-sm text-muted-foreground">
                        PDFs mirror the same headings and bullet lists rendered via the backend PDF
                        generator. This preview illustrates hierarchy before sharing the download.
                      </p>
                      <div className="space-y-3 rounded-md border bg-muted/30 p-4 text-sm">
                        <p className="font-semibold">
                          {examplePreview.suggested_name || 'Evaluation Template'}
                        </p>
                        {exampleDocSections.flatMap((section) => (
                          <div key={`pdf-${section.title}`} className="space-y-1">
                            <p className="font-medium">{section.title}</p>
                            <ul className="list-disc space-y-1 pl-4">
                              {section.questions.map((question) => (
                                <li key={`pdf-${section.title}-${question.id}`}>
                                  {question.prompt}{' '}
                                  {question.is_required ? (
                                    <span className="text-xs text-muted-foreground">
                                      (Required)
                                    </span>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                        {exampleOpenQuestions.length > 0 ? (
                          <div className="space-y-1">
                            <p className="font-medium">Open-ended questions</p>
                            <ul className="list-disc space-y-1 pl-4">
                              {exampleOpenQuestions.map((question) => (
                                <li key={`pdf-open-${question.id}`}>
                                  {question.prompt}{' '}
                                  {question.is_required ? (
                                    <span className="text-xs text-muted-foreground">
                                      (Required)
                                    </span>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </div>
                    </TabsContent>
                  </Tabs>
                </div>
                <div className="space-y-4 border-t pt-4">
                  <div>
                    <p className="text-sm font-semibold text-foreground">Evaluator preview</p>
                    <p className="text-xs text-muted-foreground">
                      Preview how the sample renders inside the evaluator experience, independent of
                      the file format.
                    </p>
                  </div>
                  <div className="space-y-6">
                    {exampleLikertGroups.map((group) => (
                      <div
                        key={group.criterion.id ?? group.criterion.order_index}
                        className="space-y-3"
                      >
                        <div>
                          <p className="text-sm font-semibold text-foreground">
                            {group.criterion.title}
                          </p>
                          {group.criterion.description ? (
                            <p className="text-xs text-muted-foreground">
                              {group.criterion.description}
                            </p>
                          ) : null}
                        </div>
                        <div className="space-y-4">
                          {group.questions.map((question) => (
                            <EvaluationLikertQuestion
                              key={question.id}
                              prompt={question.prompt}
                              likertScale={EXAMPLE_LIKERT_SCALE}
                              required={question.is_required}
                              readOnly
                            />
                          ))}
                        </div>
                      </div>
                    ))}
                    {exampleOpenQuestions.length > 0 ? (
                      <div className="space-y-4">
                        <p className="text-sm font-semibold text-foreground">
                          Open-ended questions
                        </p>
                        {exampleOpenQuestions.map((question) => (
                          <EvaluationOpenQuestion
                            key={question.id}
                            prompt={question.prompt}
                            placeholder={question.placeholder}
                            required={question.is_required}
                            readOnly
                          />
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Download the sample file to review the recommended format.
              </p>
            )}
          </DialogContent>
        </Dialog>
        <Dialog
          open={warningDialogOpen}
          onOpenChange={(open) => {
            if (!open) {
              setWarningDialogOpen(false)
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Import warnings detected</DialogTitle>
              <DialogDescription>
                Structural issues or best-effort parsing warnings need review before continuing. Fix
                them in your file or continue to inspect the parsed preview.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <p className="text-sm font-semibold text-foreground">Structural warnings</p>
                <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                  {structuralWarnings.map((warning) => (
                    <li key={`structural-${warning}`}>{warning}</li>
                  ))}
                </ul>
                {hasGeneralGroupingWarning ? (
                  <p
                    className="mt-2 text-xs font-medium text-amber-900"
                    data-testid="general-warning-helper-modal"
                  >
                    Some sections could not be matched to a heading, so their questions were grouped
                    under "General". Rename headings or adjust the preview before continuing.
                  </p>
                ) : null}
              </div>
              {importWarnings.length > 0 ? (
                <div className="rounded-md border border-border/70 bg-muted/40 p-3">
                  <p className="text-sm font-semibold text-foreground">Other notes</p>
                  <ImportWarningList
                    warnings={importWarnings}
                    itemKeyPrefix="modal-warning"
                    messageClassName="text-xs text-muted-foreground"
                  />
                </div>
              ) : null}
              <div className="space-y-1 text-xs text-muted-foreground">
                {isPdfImport ? (
                  <p>
                    PDF imports are best-effort. If the structure looks off, re-export or edit using
                    XLSX/DOCX for a cleaner round-trip.
                  </p>
                ) : null}
                <p>
                  Choose Continue to inspect the parsed preview, or Cancel to adjust your file and
                  run the import again.
                </p>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setWarningDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="button" onClick={handleWarningDialogContinue}>
                Continue to preview
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog
          open={Boolean(importError?.showModal)}
          onOpenChange={(open) => {
            if (!open) {
              dismissImportErrorModal()
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Unable to generate preview</DialogTitle>
              <DialogDescription>
                We couldn’t read this file. Review the error below, adjust the document, and try
                again.
              </DialogDescription>
            </DialogHeader>
            {importError?.message ? (
              <p className="rounded-md border border-border/60 bg-muted/50 p-3 text-sm text-foreground">
                {importError.message}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" onClick={dismissImportErrorModal}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog open={unsavedPromptOpen} onOpenChange={setUnsavedPromptOpen}>
          <DialogContent showCloseButton={false} className="sm:max-w-xl">
            <DialogHeader className="space-y-3 text-left">
              <DialogTitle className="text-2xl">Leave the template builder?</DialogTitle>
              <DialogDescription>
                You have unsaved changes. Save them as a draft or leave without saving to discard
                your edits. Your progress will be preserved only if you save a draft.
              </DialogDescription>
            </DialogHeader>
            <div className="rounded-lg border bg-muted/40 p-4 text-sm text-muted-foreground">
              Changes made in the Details, Criteria, and Questions steps will be lost if you
              continue without saving. Saving as a draft lets you return later and finish
              configuring this template.
            </div>
            <DialogFooter className="flex flex-col gap-3 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                onClick={() => setUnsavedPromptOpen(false)}
              >
                Continue editing
              </Button>
              <Button
                type="button"
                variant="default"
                className="w-full sm:w-auto"
                onClick={handleSaveDraftAndExit}
                disabled={isSavingDraftToExit || isSubmitting}
              >
                {isSavingDraftToExit || isSubmitting ? 'Saving draft…' : 'Save as draft and leave'}
              </Button>
              <Button
                type="button"
                variant="destructive"
                className="w-full sm:w-auto"
                onClick={handleLeaveWithoutSaving}
              >
                Leave without saving
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    )
  },
)

TemplateWizard.displayName = 'TemplateWizard'
