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

import {
  CheckCircle2,
  ChevronDown,
  FileText,
  HelpCircle,
  Info,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react'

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
import { UnsavedChangesDialog } from '@/components/common/UnsavedChangesDialog'
import { Dropzone } from '@/components/form/Dropzone'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Progress } from '@/components/ui/progress'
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
import { getLikertScaleOptions } from '@/features/evaluations/components/likert-options'
import { triggerBlobDownload } from '@/features/evaluations/admin/download-utils'
import { useNavigationGuard } from '@/hooks/use-navigation-guard'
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

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes)) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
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
  column_mapping: Record<string, string>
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
          ? ['Upload', 'Criteria', 'Likert Questions', 'Open-Ended Questions', 'Review']
          : ['Details', 'Criteria', 'Questions', 'Review'],
      [isImportMode],
    )
    const [stepIndex, setStepIndex] = useState(0)

    const [step1Status, setStep1Status] = useState<
      'idle' | 'fileSelected' | 'analyzing' | 'analyzed' | 'confirmed' | 'error'
    >('idle')
    const [analysisProgress, setAnalysisProgress] = useState(0)
    const analysisIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
    const metadataRequestIdRef = useRef(0)
    const [confirmedMetadata, setConfirmedMetadata] = useState<{
      name: string
      intendedEvaluator: IntendedEvaluator
      likertScale: LikertScale
    } | null>(null)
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
    const [importWarnings, setImportWarnings] = useState<ImportWarningEntry[]>([])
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
    const allowNavigationRef = useRef(false)
    const baselineSnapshotRef = useRef<string>('')
    const [examplePreview, setExamplePreview] = useState<TemplateImportPreview | null>(null)
    const [exampleDialogOpen, setExampleDialogOpen] = useState(false)
    const [examplePreviewError, setExamplePreviewError] = useState<string | null>(null)
    const [examplePreviewFormat, setExamplePreviewFormat] = useState<'tabular' | 'docx' | 'pdf'>(
      'tabular',
    )
    const [guidelinesOpen, setGuidelinesOpen] = useState(false)
    const [startingPointOpen, setStartingPointOpen] = useState(false)
    const importErrorId = useId()
    const importWarningListId = useId()
    const reviewWarningListId = useId()
    const hasGeneralGroupingWarning = useMemo(
      () =>
        importWarnings.some((warning) => {
          const normalized = warning.message.toLowerCase()
          return normalized.includes('general') || normalized.includes('heading')
        }),
      [importWarnings],
    )
    const hasOpenEndedWarning = useMemo(
      () => importWarnings.some((warning) => OPEN_ENDED_WARNING_PATTERN.test(warning.message)),
      [importWarnings],
    )
    const shouldShowReviewWarningBlock =
      isImportMode &&
      (importWarnings.length > 0 || hasOpenEndedWarning || hasGeneralGroupingWarning)
    const reviewWarningAriaDescribedBy = importWarnings.length > 0 ? reviewWarningListId : undefined
    const shouldBlockNavigation = useCallback(() => !allowNavigationRef.current, [])
    const navigationGuard = useNavigationGuard({
      isDirty: hasUnsavedChanges,
      shouldBlockFn: shouldBlockNavigation,
    })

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
      setAcknowledgeWarnings(false)
      setConfirmedMetadata(null)
      setAnalysisProgress(0)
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
        setHasGeneratedPreview(false)
        setAcknowledgeWarnings(false)
        setInlineImportError(null)
        setStep1Status('idle')
        setAnalysisProgress(0)
        setConfirmedMetadata(null)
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

    const handleImportFileSelection = useCallback(
      (files: File[]) => {
        if (!files.length) return
        const [file] = files
        const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
        if (!['csv', 'xlsx', 'docx', 'pdf'].includes(extension)) {
          setImportFile(null)
          setImportFileExtension(null)
          setInlineImportError('Unsupported file type. Upload XLSX, CSV, DOCX, or PDF files.')
          setStep1Status('idle')
          return
        }
        if (file.size > MAX_IMPORT_FILE_BYTES) {
          setImportFile(null)
          setImportFileExtension(null)
          setInlineImportError('File too large. Maximum allowed size is 5 MB.')
          setStep1Status('idle')
          return
        }
        setImportFile(file)
        setImportFileExtension(extension)
        setInlineImportError(null)
        setStep1Status('fileSelected')
        setAnalysisProgress(0)
        setConfirmedMetadata(null)
        markPreviewStale()

        if (onImportMetadata) {
          const requestId = metadataRequestIdRef.current + 1
          metadataRequestIdRef.current = requestId
          void (async () => {
            try {
              const response = await onImportMetadata({ file })
              if (metadataRequestIdRef.current !== requestId) return

              const metadata = response.data
              if (metadata.suggested_name) {
                setName(metadata.suggested_name)
              }
              if (metadata.detected_intended_evaluator) {
                setIntendedEvaluator(metadata.detected_intended_evaluator)
              }
              if (metadata.detected_likert_scale) {
                setLikertScale(metadata.detected_likert_scale)
              }
            } catch (error) {
              logger.error({ error, context: 'TemplateWizard:importMetadata' })
            }
          })()
        }
      },
      [markPreviewStale, onImportMetadata, setInlineImportError],
    )

    const handleRemoveImportFile = useCallback(() => {
      metadataRequestIdRef.current += 1
      setImportFile(null)
      setImportFileExtension(null)
      setInlineImportError(null)
      setStep1Status('idle')
      setAnalysisProgress(0)
      setConfirmedMetadata(null)
      markPreviewStale()
    }, [markPreviewStale, setInlineImportError])

    const openEndedQuestions = useMemo(
      () => questions.filter((question) => question.type === 'open_ended'),
      [questions],
    )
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
    const hasDraftName = name.trim().length > 0
    const hasImportFile = Boolean(importFile)
    const canSaveDraft =
      hasDraftName && hasUnsavedChanges && (!isImportMode || (isImportMode && hasImportFile))
    const isDraftActionDisabled = isSubmitting || isImporting || isSavingDraftToExit

    useEffect(() => {
      if (!baselineSnapshotRef.current) {
        baselineSnapshotRef.current = currentSnapshot
        return
      }
      setHasUnsavedChanges(currentSnapshot !== baselineSnapshotRef.current)
    }, [currentSnapshot])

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

    const isStep1Analyzing = isImportMode && step1Status === 'analyzing'
    const isStep1Editable =
      isImportMode && (step1Status === 'analyzed' || step1Status === 'confirmed')
    const isStep1Confirmed = isImportMode && step1Status === 'confirmed'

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
      const analysisMinimumMs = import.meta.env.MODE === 'test' ? 0 : 3000
      const analysisStartedAt = Date.now()
      setInlineImportError(null)
      setFormError(null)
      setServerCriteriaErrors([])
      setServerQuestionErrors([])
      setActivationBlockers([])
      setStep1Status('analyzing')
      setIsPreviewing(true)
      setAnalysisProgress(8)
      if (analysisIntervalRef.current) {
        clearInterval(analysisIntervalRef.current)
      }
      analysisIntervalRef.current = setInterval(() => {
        setAnalysisProgress((prev) => {
          if (prev >= 92) return prev
          return Math.min(92, prev + Math.max(1, Math.round((92 - prev) / 10)))
        })
      }, 180)
      try {
        const nextName = name.trim() || null
        const response = await onImportPreview({
          file: importFile,
          intended_evaluator: intendedEvaluator,
          likert_scale: likertScale,
          column_mapping: {},
          template_name: nextName,
        })
        const preview = response.data
        const { mappedCriteria, mappedQuestions } = mapPreviewToDrafts(preview)
        const resolvedName = preview.suggested_name ?? name.trim()
        const nextIntendedEvaluator = preview.detected_intended_evaluator ?? intendedEvaluator
        const nextLikertScale = preview.detected_likert_scale ?? likertScale
        setIntendedEvaluator(nextIntendedEvaluator)
        setLikertScale(nextLikertScale)
        setName(resolvedName)
        setCriteria(mappedCriteria)
        setQuestions(mappedQuestions)
        const warningEntries = mapWarningEntries(preview.warnings)
        setImportWarnings(warningEntries)
        setHasGeneratedPreview(true)
        setAcknowledgeWarnings(false)
        setStepIndex(0)
        setConfirmedMetadata(null)

        const elapsedMs = Date.now() - analysisStartedAt
        const remainingMs = Math.max(0, analysisMinimumMs - elapsedMs)
        if (remainingMs > 0) {
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, remainingMs)
          })
        }

        setAnalysisProgress(100)
        setStep1Status('analyzed')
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
            setStep1Status('error')
            return
          }
        }
        showFatalImportError('Failed to generate a preview. Please check the file and try again.')
        setStep1Status('error')
      } finally {
        setIsPreviewing(false)
        if (analysisIntervalRef.current) {
          clearInterval(analysisIntervalRef.current)
          analysisIntervalRef.current = null
        }
      }
    }

    function handleConfirmChanges() {
      setConfirmedMetadata({ name, intendedEvaluator, likertScale })
      setStep1Status('confirmed')
    }

    useEffect(() => {
      if (!isImportMode) return
      if (step1Status !== 'confirmed') return
      if (!confirmedMetadata) return

      const isDirty =
        confirmedMetadata.name !== name ||
        confirmedMetadata.intendedEvaluator !== intendedEvaluator ||
        confirmedMetadata.likertScale !== likertScale
      if (isDirty) {
        setStep1Status('analyzed')
      }
    }, [confirmedMetadata, intendedEvaluator, isImportMode, likertScale, name, step1Status])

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
      ? hasGeneratedPreview && step1Status === 'confirmed'
      : canProceedFromDetails
    const canProceedFromCriteria = criteriaStepErrors.length === 0
    const hasDanglingLikertRefs = questions.some(
      (question) =>
        question.type === 'likert' &&
        Boolean(question.criterionKey) &&
        !criteria.some((criterion) => criterion.key === question.criterionKey),
    )
    const likertStepErrors: string[] = []
    const openEndedStepErrors: string[] = []
    const likertPromptErrors = new Set<string>()
    const openEndedPromptErrors = new Set<string>()
    if (hasDanglingLikertRefs) {
      likertStepErrors.push('All rating questions must reference an existing criterion.')
    }
    criteria.forEach((criterion) => {
      const count = likertQuestionsByCriterion.get(criterion.key)?.length ?? 0
      if (count < MIN_LIKERT_QUESTIONS) {
        likertStepErrors.push(
          `${criterion.title || 'Untitled criterion'} requires at least ${MIN_LIKERT_QUESTIONS} rating questions.`,
        )
      }
    })
    if (openEndedQuestions.length > MAX_OPEN_ENDED) {
      openEndedStepErrors.push('Only three open-ended questions are allowed.')
    }
    questions.forEach((question) => {
      if (!question.prompt.trim()) {
        if (question.type === 'likert') {
          likertPromptErrors.add(question.key)
        } else {
          openEndedPromptErrors.add(question.key)
        }
      }
    })
    if (likertPromptErrors.size > 0) {
      likertStepErrors.push('Every question needs a prompt before continuing.')
    }
    if (openEndedPromptErrors.size > 0) {
      openEndedStepErrors.push('Every question needs a prompt before continuing.')
    }

    const combinedLikertErrors = [...serverQuestionErrors, ...likertStepErrors]
    const combinedOpenEndedErrors = [...serverQuestionErrors, ...openEndedStepErrors]
    const canProceedFromLikert = likertStepErrors.length === 0 && likertPromptErrors.size === 0
    const canProceedFromOpenEnded =
      openEndedStepErrors.length === 0 && openEndedPromptErrors.size === 0
    const combinedQuestionErrors = isImportMode
      ? combinedLikertErrors
      : [...serverQuestionErrors, ...likertStepErrors, ...openEndedStepErrors]
    const canProceedFromQuestions = isImportMode
      ? canProceedFromLikert
      : canProceedFromLikert && canProceedFromOpenEnded
    const openEndedLimitReached = openEndedQuestions.length >= MAX_OPEN_ENDED
    const likertScaleOptions = getLikertScaleOptions(likertScale)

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
          setStepIndex(reviewStepIndex)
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
          setStepIndex(reviewStepIndex)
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
              setStepIndex(criteriaStepIndex)
            } else if (isQuestionValidationMessage(message)) {
              setServerQuestionErrors([message])
              setStepIndex(
                /open[- ]ended/i.test(message) && openEndedStepIndex != null
                  ? openEndedStepIndex
                  : likertStepIndex,
              )
            }
            return false
          }
        }
        setFormError('Something went wrong while saving the template. Please try again.')
        return false
      }
    }

    const allowNavigationOnce = useCallback((action: () => void) => {
      allowNavigationRef.current = true
      try {
        action()
      } finally {
        window.setTimeout(() => {
          allowNavigationRef.current = false
        }, 0)
      }
    }, [])

    const handleContinueEditing = useCallback(() => {
      if (navigationGuard.isBlocked) {
        navigationGuard.reset?.()
      }
      setUnsavedPromptOpen(false)
    }, [navigationGuard])

    const handleUnsavedPromptOpenChange = useCallback(
      (open: boolean) => {
        if (open) {
          setUnsavedPromptOpen(true)
          return
        }
        handleContinueEditing()
      },
      [handleContinueEditing],
    )

    const handleAttemptExit = useCallback(() => {
      if (hasUnsavedChanges) {
        setUnsavedPromptOpen(true)
        return
      }
      onCancel()
    }, [hasUnsavedChanges, onCancel])

    async function handleSaveDraftAndExit() {
      if (!canSaveDraft || isDraftActionDisabled) return
      setIsSavingDraftToExit(true)
      try {
        const success = await handleSubmit('save_draft')
        if (success) {
          setUnsavedPromptOpen(false)
          allowNavigationOnce(onCancel)
        }
      } finally {
        setIsSavingDraftToExit(false)
      }
    }

    async function handleSaveDraftAndLeave() {
      if (!canSaveDraft || isDraftActionDisabled) return
      setIsSavingDraftToExit(true)
      try {
        if (navigationGuard.isBlocked) {
          setUnsavedPromptOpen(true)
          await navigationGuard.proceedAfterSave(async () => {
            const success = await handleSubmit('save_draft')
            if (!success) {
              throw new Error('save_draft_failed')
            }
          })
          setUnsavedPromptOpen(false)
          return
        }
        const success = await handleSubmit('save_draft')
        if (success) {
          setUnsavedPromptOpen(false)
          onCancel()
        }
      } catch {
        setUnsavedPromptOpen(true)
      } finally {
        setIsSavingDraftToExit(false)
      }
    }

    function handleLeaveWithoutSaving() {
      if (navigationGuard.isBlocked) {
        navigationGuard.proceed?.()
        setUnsavedPromptOpen(false)
        return
      }
      setUnsavedPromptOpen(false)
      allowNavigationOnce(onCancel)
    }

    useImperativeHandle(
      forwardedRef,
      () => ({
        requestExit: handleAttemptExit,
      }),
      [handleAttemptExit],
    )

    const criteriaStepIndex = 1
    const likertStepIndex = 2
    const openEndedStepIndex = isImportMode ? 3 : null
    const reviewStepIndex = isImportMode ? 4 : 3

    const currentStep = steps[stepIndex]
    const showPromptErrors = stepIndex === likertStepIndex || stepIndex === openEndedStepIndex
    const totalStepsLabel = steps.length
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border bg-card p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-sm uppercase tracking-wide text-muted-foreground">
                Step {stepIndex + 1} of {totalStepsLabel}
              </p>
              <h2 className="text-2xl font-semibold">
                {mode === 'import' && stepIndex === 0
                  ? 'Upload Template'
                  : mode === 'import' && stepIndex === 1
                    ? 'Modify Criteria'
                    : mode === 'import' && stepIndex === 2
                      ? 'Modify Likert Questions'
                      : mode === 'import' && stepIndex === 3
                        ? 'Modify Open-Ended Questions'
                        : mode === 'import' && stepIndex === reviewStepIndex
                          ? 'Preview of Evaluation Form'
                          : mode === 'create'
                            ? 'Create evaluation template'
                            : mode === 'import'
                              ? 'Import Evaluation Template'
                              : 'Edit template'}
                {mode === 'import' &&
                (stepIndex === 0 ||
                  stepIndex === 1 ||
                  stepIndex === 2 ||
                  stepIndex === 3 ||
                  stepIndex === reviewStepIndex) ? null : (
                  <> — {currentStep}</>
                )}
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
              <section className="relative space-y-3 pb-8">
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
                            disabled={isImporting || isPreviewing || isStep1Analyzing}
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
                    {isStep1Analyzing ? (
                      <div className="mt-10 mx-auto w-full max-w-sm space-y-2">
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                          <span>Analyzing…</span>
                          <span>{analysisProgress}%</span>
                        </div>
                        <Progress value={analysisProgress} />
                      </div>
                    ) : null}
                    <div className="mt-10 flex flex-col items-center gap-2 text-center">
                      <Button
                        type="button"
                        onClick={handleGeneratePreview}
                        className="w-full max-w-sm justify-center"
                        disabled={
                          isPreviewing ||
                          isImporting ||
                          !importFile ||
                          step1Status === 'idle' ||
                          step1Status === 'analyzing' ||
                          step1Status === 'analyzed' ||
                          step1Status === 'confirmed'
                        }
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
                      <p className="text-xs text-muted-foreground">
                        {step1Status === 'confirmed'
                          ? 'Changes confirmed — proceed to the next step.'
                          : step1Status === 'analyzed'
                            ? 'Review the detected fields, adjust if needed, then confirm changes.'
                            : step1Status === 'fileSelected'
                              ? 'Analyze the file to populate the verification fields.'
                              : 'Analyze the file to detect template info and warnings.'}
                      </p>
                    </div>

                    <Popover open={startingPointOpen} onOpenChange={setStartingPointOpen}>
                      <div className="mt-3 flex justify-center">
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
                      </div>
                      <PopoverContent
                        align="center"
                        sideOffset={10}
                        className="w-[min(420px,calc(100vw-2rem))] rounded-2xl p-4"
                        aria-label="Download Sample File"
                      >
                        <div className="relative space-y-4">
                          <button
                            type="button"
                            aria-label="Close"
                            className="absolute right-0 top-0 inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                            onClick={() => setStartingPointOpen(false)}
                          >
                            <X className="h-4 w-4" aria-hidden />
                          </button>
                          <div className="space-y-1 text-center">
                            <p className="text-sm font-semibold text-foreground">
                              Download Sample File
                            </p>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              className="h-14 justify-start gap-3"
                              disabled={!onDownloadExample || isDownloadingExample}
                              onClick={() => void handleDownloadExampleFile('xlsx')}
                              aria-label="Download XLSX sample"
                            >
                              <span className="flex h-9 w-9 items-center justify-center rounded-md bg-emerald-500/15 text-emerald-700">
                                <FileText className="h-4 w-4" aria-hidden />
                              </span>
                              <span className="text-left leading-tight">
                                <span className="block text-xs font-semibold">XLSX</span>
                                <span className="block text-[10px] text-muted-foreground">
                                  Excel format
                                </span>
                              </span>
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              className="h-14 justify-start gap-3"
                              disabled={!onDownloadExample || isDownloadingExample}
                              onClick={() => void handleDownloadExampleFile('csv')}
                              aria-label="Download CSV sample"
                            >
                              <span className="flex h-9 w-9 items-center justify-center rounded-md bg-sky-500/15 text-sky-700">
                                <FileText className="h-4 w-4" aria-hidden />
                              </span>
                              <span className="text-left leading-tight">
                                <span className="block text-xs font-semibold">CSV</span>
                                <span className="block text-[10px] text-muted-foreground">
                                  Comma-separated
                                </span>
                              </span>
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              className="h-14 justify-start gap-3"
                              disabled={!onDownloadExample || isDownloadingExample}
                              onClick={() => void handleDownloadExampleFile('docx')}
                              aria-label="Download DOCX sample"
                            >
                              <span className="flex h-9 w-9 items-center justify-center rounded-md bg-indigo-500/15 text-indigo-700">
                                <FileText className="h-4 w-4" aria-hidden />
                              </span>
                              <span className="text-left leading-tight">
                                <span className="block text-xs font-semibold">DOCX</span>
                                <span className="block text-[10px] text-muted-foreground">
                                  Word format
                                </span>
                              </span>
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              className="h-14 justify-start gap-3"
                              disabled={!onDownloadExample || isDownloadingExample}
                              onClick={() => void handleDownloadExampleFile('pdf')}
                              aria-label="Download PDF sample"
                            >
                              <span className="flex h-9 w-9 items-center justify-center rounded-md bg-rose-500/15 text-rose-700">
                                <FileText className="h-4 w-4" aria-hidden />
                              </span>
                              <span className="text-left leading-tight">
                                <span className="block text-xs font-semibold">PDF</span>
                                <span className="block text-[10px] text-muted-foreground">
                                  Fixed layout
                                </span>
                              </span>
                            </Button>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            className="w-full text-xs font-semibold uppercase tracking-wide text-primary"
                            onClick={() => {
                              setStartingPointOpen(false)
                              void handleOpenExampleDialog()
                            }}
                          >
                            View example layout
                          </Button>
                        </div>
                      </PopoverContent>
                    </Popover>

                    {isStep1Editable ? (
                      <div className="rounded-lg bg-muted/10 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <h3 className="text-xl font-bold">Verify & Adjust</h3>
                          {step1Status === 'confirmed' ? (
                            <span className="text-xs font-medium text-emerald-700">
                              Saved Changes
                            </span>
                          ) : step1Status === 'analyzed' ? (
                            <span className="text-xs font-medium text-emerald-700">
                              Analysis complete
                            </span>
                          ) : null}
                        </div>

                        {isStep1Editable ? (
                          <div className="mt-4 space-y-4">
                            <div className="grid gap-4 sm:grid-cols-2">
                              <div className="sm:col-span-2">
                                <Label htmlFor="verify-template-name">Template Name</Label>
                                <Input
                                  id="verify-template-name"
                                  value={name}
                                  onChange={(event) => setName(event.target.value)}
                                  className="mt-2"
                                />
                              </div>
                              <div>
                                <Label htmlFor="verify-intended-evaluator">
                                  Intended Evaluator
                                </Label>
                                <select
                                  id="verify-intended-evaluator"
                                  className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                  value={intendedEvaluator}
                                  onChange={(event) =>
                                    setIntendedEvaluator(
                                      event.target.value as typeof intendedEvaluator,
                                    )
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
                                  className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                  value={likertScale}
                                  onChange={(event) =>
                                    setLikertScale(event.target.value as typeof likertScale)
                                  }
                                >
                                  <option value="4_point">4</option>
                                  <option value="5_point">5</option>
                                  <option value="7_point">7</option>
                                </select>
                              </div>
                            </div>

                            <div className="flex flex-col items-center justify-center gap-3 text-center">
                              <Button
                                type="button"
                                onClick={handleConfirmChanges}
                                disabled={isStep1Confirmed || isPreviewing || isImporting}
                              >
                                {isStep1Confirmed ? 'Saved Changes' : 'Confirm Changes'}
                              </Button>
                            </div>

                            {(step1Status === 'analyzed' || step1Status === 'confirmed') &&
                            importWarnings.length > 0 ? (
                              <div
                                role="status"
                                aria-live="polite"
                                id={importWarningListId}
                                className="space-y-2 rounded-md bg-amber-50 p-3 text-sm text-amber-900"
                              >
                                <p className="font-medium">Import warnings</p>
                                <p className="text-xs text-amber-900/80">
                                  Review these warnings in the next steps as needed. You can
                                  continue after confirming your changes.
                                </p>
                                <ImportWarningList
                                  warnings={importWarnings}
                                  itemKeyPrefix="metadata-warning"
                                />
                              </div>
                            ) : null}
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

            {stepIndex === criteriaStepIndex && (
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
                    Add Criterion
                  </Button>
                </div>
                {criteriaCount >= MAX_CRITERIA ? (
                  <p className="text-xs text-muted-foreground">
                    Maximum of {MAX_CRITERIA} criteria reached.
                  </p>
                ) : null}
                <div className="space-y-4">
                  {criteria.map((criterion, index) => (
                    <div
                      key={criterion.key}
                      className="rounded-lg border border-border/70 bg-muted/20 p-4"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1 space-y-4">
                          <div className="grid gap-4 md:grid-cols-[1fr_180px]">
                            <div>
                              <Label htmlFor={`${criterion.key}-title`}>
                                Criterion {index + 1}
                              </Label>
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

                          <div>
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
                            size="icon"
                            className="h-9 w-9 text-muted-foreground hover:text-destructive"
                            onClick={() => promptCriterionRemoval(criterion.key)}
                            aria-label="Remove"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden />
                            <span className="sr-only">Remove</span>
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-3 border-t pt-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      {weightTotalValid && combinedCriteriaErrors.length === 0 ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden />
                      ) : (
                        <Info className="h-4 w-4 text-muted-foreground" aria-hidden />
                      )}
                      <span className="text-sm font-medium text-foreground">Total weight</span>
                    </div>
                    <span
                      className={cn(
                        'text-sm font-semibold',
                        weightTotalValid && combinedCriteriaErrors.length === 0
                          ? 'text-emerald-700'
                          : 'text-foreground',
                      )}
                    >
                      {totalWeight.toFixed(2)}%
                    </span>
                  </div>
                  <Progress
                    value={Math.min(100, Math.max(0, totalWeight))}
                    className={cn(
                      weightTotalValid && combinedCriteriaErrors.length === 0
                        ? 'bg-emerald-100 **:data-[slot=progress-indicator]:bg-emerald-600'
                        : 'bg-muted',
                    )}
                  />
                  {combinedCriteriaErrors.length > 0 ? (
                    <ul className="list-disc space-y-1 pl-5 text-sm text-destructive">
                      {combinedCriteriaErrors.map((error) => (
                        <li key={error}>{error}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Looks good. You can proceed once weights total 100%.
                    </p>
                  )}
                </div>
              </section>
            )}

            {stepIndex === likertStepIndex && (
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
                <div className="space-y-4">
                  {criteria.map((criterion) => {
                    const criterionQuestions = likertQuestionsByCriterion.get(criterion.key) ?? []
                    const likertLimitReached = criterionQuestions.length >= MAX_LIKERT_QUESTIONS
                    return (
                      <div
                        key={criterion.key}
                        className="rounded-lg border border-border/70 bg-muted/20 p-3"
                      >
                        <div className="flex flex-col gap-2 border-b border-border/60 pb-2 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <h4 className="text-xl font-bold leading-tight">{criterion.title}</h4>
                            <p className="text-xs leading-snug text-muted-foreground">
                              Provide at least {MIN_LIKERT_QUESTIONS} rating questions for this
                              criterion.
                            </p>
                          </div>
                          <div className="flex flex-col items-start gap-1 sm:items-end">
                            <Button
                              variant="ghost"
                              size="sm"
                              type="button"
                              onClick={() => addLikertQuestion(criterion.key)}
                              disabled={likertLimitReached}
                            >
                              <Plus className="mr-2 h-4 w-4" aria-hidden />
                              Add Questions
                            </Button>
                            {likertLimitReached ? (
                              <p className="text-xs text-muted-foreground">
                                Maximum of {MAX_LIKERT_QUESTIONS} questions reached.
                              </p>
                            ) : null}
                          </div>
                        </div>

                        <div className="mt-2 divide-y">
                          {criterionQuestions.map((question, index) => {
                            const promptHasError =
                              showPromptErrors && likertPromptErrors.has(question.key)
                            return (
                              <div key={question.key} className="py-2">
                                <div className="flex items-start justify-between gap-3">
                                  <Label htmlFor={`${question.key}-prompt`} className="text-xs">
                                    Likert question {index + 1}
                                  </Label>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-9 w-9 text-muted-foreground hover:text-destructive"
                                    onClick={() => removeQuestion(question.key)}
                                    aria-label="Remove question"
                                  >
                                    <Trash2 className="h-4 w-4" aria-hidden />
                                    <span className="sr-only">Remove question</span>
                                  </Button>
                                </div>
                                <Textarea
                                  id={`${question.key}-prompt`}
                                  value={question.prompt}
                                  onChange={(event) =>
                                    updateQuestion(
                                      questions.findIndex((item) => item.key === question.key),
                                      { prompt: event.target.value },
                                    )
                                  }
                                  className="mt-1"
                                  placeholder="Describe the behaviour you want evaluators to rate"
                                  aria-invalid={promptHasError}
                                />
                                {promptHasError ? (
                                  <p className="mt-1 text-xs text-destructive">
                                    Question prompt is required.
                                  </p>
                                ) : null}
                                <div className="mt-1 flex items-center gap-2">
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
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>

                {!isImportMode ? (
                  <div className="space-y-3 border-t pt-4">
                    <div className="overflow-hidden rounded-lg border border-border/70 bg-muted/20">
                      <div className="flex flex-col gap-3 border-b border-border/60 bg-muted/30 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <h4 className="text-sm font-semibold">Open-ended questions</h4>
                          <p className="text-xs text-muted-foreground">
                            Optional follow-up prompts
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={addOpenEndedQuestion}
                          disabled={openEndedLimitReached}
                        >
                          <Plus className="mr-2 h-4 w-4" aria-hidden />
                          Add Questions
                        </Button>
                      </div>
                      {openEndedLimitReached ? (
                        <p className="border-b border-border/60 px-4 py-2 text-xs text-muted-foreground">
                          Maximum of {MAX_OPEN_ENDED} open-ended questions reached.
                        </p>
                      ) : null}
                      {openEndedQuestions.map((question, index) => {
                        const promptHasError =
                          showPromptErrors && openEndedPromptErrors.has(question.key)
                        return (
                          <div
                            key={question.key}
                            className={cn('p-4', index === 0 ? '' : 'border-t border-border/60')}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <Label htmlFor={`${question.key}-prompt`} className="text-xs">
                                Open question {index + 1}
                              </Label>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-9 w-9 text-muted-foreground hover:text-destructive"
                                onClick={() => removeQuestion(question.key)}
                                aria-label="Remove question"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden />
                                <span className="sr-only">Remove question</span>
                              </Button>
                            </div>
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
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ) : null}
              </section>
            )}

            {openEndedStepIndex != null && stepIndex === openEndedStepIndex && (
              <section className="space-y-6">
                {combinedOpenEndedErrors.length > 0 ? (
                  <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                    <p className="font-medium">Complete the missing question requirements:</p>
                    <ul className="mt-2 list-disc space-y-1 pl-5">
                      {combinedOpenEndedErrors.map((error) => (
                        <li key={error}>{error}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Open-ended questions are optional. Add up to {MAX_OPEN_ENDED} prompts.
                  </p>
                )}

                <section className="space-y-4">
                  <div className="overflow-hidden rounded-lg border border-border/70 bg-muted/20">
                    <div className="flex flex-col gap-3 border-b border-border/60 bg-muted/30 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <h3 className="text-base font-semibold">Open-ended questions</h3>
                        <p className="text-xs text-muted-foreground">Optional follow-up prompts</p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={addOpenEndedQuestion}
                        disabled={openEndedLimitReached}
                      >
                        <Plus className="mr-2 h-4 w-4" aria-hidden />
                        Add Questions
                      </Button>
                    </div>

                    {openEndedLimitReached ? (
                      <p className="border-b border-border/60 px-4 py-2 text-xs text-muted-foreground">
                        Maximum of {MAX_OPEN_ENDED} open-ended questions reached.
                      </p>
                    ) : null}

                    {openEndedQuestions.map((question, index) => {
                      const promptHasError =
                        showPromptErrors && openEndedPromptErrors.has(question.key)
                      return (
                        <div
                          key={question.key}
                          className={cn('p-4', index === 0 ? '' : 'border-t border-border/60')}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <Label
                              htmlFor={`${question.key}-prompt`}
                              className="text-xs font-medium"
                            >
                              Open question {index + 1}
                            </Label>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-9 w-9 text-muted-foreground hover:text-destructive"
                              onClick={() => removeQuestion(question.key)}
                              aria-label="Remove question"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden />
                              <span className="sr-only">Remove question</span>
                            </Button>
                          </div>
                          <Input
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
                        </div>
                      )
                    })}
                  </div>
                </section>
              </section>
            )}

            {stepIndex === reviewStepIndex && (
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
                <section className="space-y-3">
                  <div className="overflow-hidden rounded-xl border border-border/60 bg-muted/20">
                    <div className="flex items-center gap-2 border-b border-border/50 bg-muted/30 px-4 py-2">
                      <Info className="h-4 w-4 text-muted-foreground" aria-hidden />
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Template summary
                      </h3>
                    </div>
                    <dl className="grid gap-4 px-4 py-4 sm:grid-cols-3">
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Template name
                        </dt>
                        <dd className="mt-1 text-sm text-foreground">
                          {name || 'Untitled template'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Intended evaluator
                        </dt>
                        <dd className="mt-1 text-sm capitalize text-foreground">
                          {intendedEvaluator.replace('_', ' ')}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Likert scale
                        </dt>
                        <dd className="mt-1 text-sm text-foreground">
                          {likertScale.replace('_', '-')}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </section>

                <div className="space-y-6">
                  {criteria.map((criterion, criterionIndex) => {
                    const criterionQuestions = likertQuestionsByCriterion.get(criterion.key) ?? []
                    const criterionTitle = criterion.title || 'Untitled criterion'
                    const romanNumerals = [
                      'I',
                      'II',
                      'III',
                      'IV',
                      'V',
                      'VI',
                      'VII',
                      'VIII',
                      'IX',
                      'X',
                    ]
                    const romanIndex = romanNumerals[criterionIndex] ?? String(criterionIndex + 1)

                    return (
                      <section
                        key={criterion.key}
                        className="overflow-hidden rounded-xl border border-border/60 bg-background"
                        aria-label={criterionTitle}
                      >
                        <div className="border-b border-border/50 bg-muted/10 px-4 py-3">
                          <h3 className="text-sm font-semibold text-foreground">
                            <span>{romanIndex}. </span>
                            <span className="uppercase">{criterionTitle}</span>
                            <span> ({criterion.weight}%)</span>
                          </h3>
                          {criterion.description ? (
                            <p className="mt-1 text-xs text-muted-foreground">
                              {criterion.description}
                            </p>
                          ) : null}
                        </div>

                        <div className="divide-y">
                          {criterionQuestions.length > 0 ? (
                            criterionQuestions.map((question) => {
                              const prompt = question.prompt?.trim() || 'Likert question'
                              return (
                                <div
                                  key={question.key}
                                  className="flex flex-col gap-4 px-4 py-4 sm:flex-row sm:items-center"
                                >
                                  <div className="min-w-0 flex-1">
                                    <p className="text-sm text-foreground">
                                      {prompt}
                                      {question.isRequired ? (
                                        <span className="text-destructive">*</span>
                                      ) : null}
                                    </p>
                                  </div>

                                  <div
                                    className="grid gap-4"
                                    style={{
                                      gridTemplateColumns: `repeat(${likertScaleOptions.length}, minmax(0, 1fr))`,
                                    }}
                                    aria-hidden="true"
                                  >
                                    {likertScaleOptions.map((option) => (
                                      <div
                                        key={option.value}
                                        className="flex min-w-[64px] flex-col items-center text-center"
                                      >
                                        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-border text-sm font-semibold text-muted-foreground">
                                          {option.value}
                                        </div>
                                        <p className="mt-1 text-[10px] leading-tight text-muted-foreground">
                                          {option.label}
                                        </p>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )
                            })
                          ) : (
                            <div className="px-4 py-4">
                              <p className="text-xs text-muted-foreground">
                                No questions added for this criterion yet.
                              </p>
                            </div>
                          )}
                        </div>
                      </section>
                    )
                  })}
                </div>

                <section className="space-y-4">
                  <section className="overflow-hidden rounded-xl border border-border/60 bg-background">
                    <div className="flex items-center justify-between border-b border-border/50 bg-muted/10 px-4 py-3">
                      <h3 className="text-base font-semibold uppercase tracking-wide text-foreground">
                        Open-Ended Questions
                      </h3>
                      <span className="text-xs text-muted-foreground">
                        1–{MAX_OPEN_ENDED} Questions
                      </span>
                    </div>

                    <div className="divide-y">
                      {openEndedQuestions.length > 0 ? (
                        openEndedQuestions.map((question) => (
                          <div key={question.key} className="px-4 py-4">
                            <div className="flex items-start justify-between gap-4">
                              <p className="text-sm text-foreground">
                                {question.prompt?.trim() || 'Open-ended question'}
                                {question.isRequired ? (
                                  <span className="text-destructive">*</span>
                                ) : null}
                              </p>
                              {!question.isRequired ? (
                                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                  Optional
                                </span>
                              ) : null}
                            </div>
                            <Textarea
                              value=""
                              readOnly
                              disabled
                              aria-label={question.prompt?.trim() || 'Open-ended question'}
                              placeholder="Feel free to share your thoughts or experiences."
                              className="mt-3 min-h-[120px] rounded-lg border border-border bg-background placeholder:text-muted-foreground disabled:bg-background disabled:opacity-100"
                            />
                          </div>
                        ))
                      ) : (
                        <div className="px-4 py-4">
                          <p className="text-xs text-muted-foreground">
                            No open-ended prompts yet.
                          </p>
                        </div>
                      )}
                    </div>
                  </section>
                </section>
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

          <div
            className={cn(
              'flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center',
              stepIndex === 0 ? 'mt-6' : 'mt-8',
              stepIndex === 0 ? 'sm:justify-between' : 'sm:justify-end',
            )}
          >
            {stepIndex === 0 ? (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" type="button" onClick={handleAttemptExit}>
                  Cancel
                </Button>
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {canSaveDraft ? (
                <Button
                  variant="outline"
                  type="button"
                  onClick={handleSaveDraftAndExit}
                  disabled={isDraftActionDisabled}
                >
                  {isSavingDraftToExit ? 'Saving draft…' : 'Save as draft and exit'}
                </Button>
              ) : null}
              {stepIndex > 0 ? (
                <Button variant="outline" onClick={goToPreviousStep} type="button">
                  Back
                </Button>
              ) : null}
              {stepIndex < steps.length - 1 ? (
                <Button
                  onClick={goToNextStep}
                  type="button"
                  disabled={
                    stepIndex === 0
                      ? !canProceedFromFirstStep || isPreviewing || isImporting
                      : stepIndex === criteriaStepIndex
                        ? !canProceedFromCriteria
                        : stepIndex === likertStepIndex
                          ? !canProceedFromQuestions
                          : openEndedStepIndex != null && stepIndex === openEndedStepIndex
                            ? !canProceedFromOpenEnded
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
                A quick checklist to help your template parse cleanly. You can still adjust
                everything in Steps 2–4 after analysis.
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
                    Prefer <span className="font-medium">XLSX</span> or{' '}
                    <span className="font-medium">DOCX</span> for round-trip edits. These preserve
                    sections and question types better than other formats.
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
                    <span>Supported formats include XLSX, CSV, DOCX, and PDF (up to 5MB).</span>
                  </li>
                  <li className="flex gap-3">
                    <Info className="mt-0.5 h-4 w-4 text-muted-foreground" aria-hidden />
                    <span>
                      Use clear headings and consistent wording to help the importer distinguish
                      criteria and questions.
                    </span>
                  </li>
                  <li className="flex gap-3">
                    <Info className="mt-0.5 h-4 w-4 text-muted-foreground" aria-hidden />
                    <span>
                      Keep each criterion title as a heading so prompts stay grouped correctly.
                    </span>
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
          <DialogContent className="w-[96vw] max-w-[1400px]">
            <DialogHeader>
              <DialogTitle>Example Template Layout</DialogTitle>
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
                      <div className="rounded-md border">
                        <Table className="table-fixed">
                          <TableHeader>
                            <TableRow>
                              <TableHead className="w-[14%]">Criterion code</TableHead>
                              <TableHead className="w-[16%]">Criterion label</TableHead>
                              <TableHead className="w-[8%]">Weight %</TableHead>
                              <TableHead className="w-[26%]">Question prompt</TableHead>
                              <TableHead className="w-[10%]">Type</TableHead>
                              <TableHead className="w-[8%]">Required</TableHead>
                              <TableHead className="w-[12%]">Placeholder</TableHead>
                              <TableHead className="w-[6%] text-right">Order index</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {exampleTableRows.map((row) => (
                              <TableRow key={`${row.question_text}-${row.order_index}`}>
                                <TableCell className="wrap-break-word text-muted-foreground">
                                  {row.criterion_code}
                                </TableCell>
                                <TableCell className="wrap-break-word">
                                  {row.criterion_label}
                                </TableCell>
                                <TableCell>{row.weight_pct ?? '—'}</TableCell>
                                <TableCell className="wrap-break-word">
                                  {row.question_text}
                                </TableCell>
                                <TableCell className="wrap-break-word capitalize">
                                  {row.type.replace('_', ' ')}
                                </TableCell>
                                <TableCell>{row.is_required ? 'Yes' : 'No'}</TableCell>
                                <TableCell className="wrap-break-word text-muted-foreground">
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
        <UnsavedChangesDialog
          open={unsavedPromptOpen || navigationGuard.isBlocked}
          onOpenChange={handleUnsavedPromptOpenChange}
          title="Leave the template builder?"
          description="You have unsaved changes. Save them as a draft or leave without saving to discard your edits. Your progress will be preserved only if you save a draft."
          details="Changes made in the Details, Criteria, and Questions steps will be lost if you continue without saving. Saving as a draft lets you return later and finish configuring this template."
          continueLabel="Continue editing"
          saveLabel="Save as draft and leave"
          savingLabel="Saving draft…"
          leaveLabel="Leave without saving"
          onContinue={handleContinueEditing}
          onSaveAndLeave={canSaveDraft ? handleSaveDraftAndLeave : undefined}
          onLeave={handleLeaveWithoutSaving}
          isSaving={isSavingDraftToExit || isSubmitting}
          isSaveDisabled={isDraftActionDisabled}
        />
      </div>
    )
  },
)

TemplateWizard.displayName = 'TemplateWizard'
