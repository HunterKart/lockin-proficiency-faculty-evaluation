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
  AlertTriangle,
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

import { TemplateImportAnalyzeError, checkTemplateName } from '@/api/evaluations/templates'
import type {
  AssignmentRole,
  EvaluationTemplateUsage,
  EvaluationTemplateUsagePeriod,
} from '@/api/evaluations/periods'
import type {
  IntendedEvaluator,
  LikertScale,
  TemplateDetail,
  TemplateExampleDownloadResult,
  TemplateExportFormat,
  TemplateImportMetadataResponse,
  TemplateImportProgressEvent,
  TemplateImportPreviewResponse,
  TemplateUpsertPayload,
} from '@/api/evaluations/templates'
import { UnsavedChangesDialog } from '@/components/common/UnsavedChangesDialog'
import { Dropzone } from '@/components/form/Dropzone'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Progress } from '@/components/ui/progress'
import { SelectField } from '@/components/ui/select-field'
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
import { getLikertScaleOptions } from '@/features/evaluations/components/likert-options'
import { triggerBlobDownload } from '@/features/evaluations/admin/download-utils'
import { useNavigationGuard } from '@/hooks/use-navigation-guard'
import { logger } from '@/lib/logger'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { questionPromptClass } from '@/features/evaluations/components/question-prompt'
import {
  templateLikertOptionsClass,
  templateLikertRowClass,
  templateLikertRowSpacerClass,
} from '@/features/evaluations/components/template-preview-layout'

const MIN_CRITERIA = 2
const MAX_CRITERIA = 10
const WEIGHT_TOLERANCE = 0.01
const MIN_CRITERION_WEIGHT_WARNING = 5
const MIN_LIKERT_QUESTIONS = 2
const MAX_LIKERT_QUESTIONS = 25
const MAX_OPEN_ENDED = 5
const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024
const DEFAULT_CRITERION_TITLE_PLACEHOLDER = 'Enter criterion title here'
const DEFAULT_LIKERT_PROMPT_PLACEHOLDER = 'Enter evaluation question here'
const DEFAULT_OPEN_ENDED_PROMPT_PLACEHOLDER = 'Enter open-ended question here'
const WARNING_SEVERITY_ORDER: Record<WarningSeverity, number> = {
  high: 0,
  medium: 1,
  info: 2,
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes)) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const TEMPLATE_NAME_SUFFIX_PATTERN = /\s*\((\d+)\)\s*$/

function buildAutoRenameBase(name: string): { baseName: string; nextIndex: number } {
  const trimmed = name.trim()
  const match = trimmed.match(TEMPLATE_NAME_SUFFIX_PATTERN)
  if (!match) {
    return { baseName: trimmed, nextIndex: 2 }
  }
  const baseName = trimmed.replace(TEMPLATE_NAME_SUFFIX_PATTERN, '').trim()
  const nextIndex = Number(match[1] ?? 1) + 1
  return { baseName, nextIndex: Number.isFinite(nextIndex) ? nextIndex : 2 }
}

function buildAutoRenameCandidate(baseName: string, index: number): string {
  return `${baseName} (${index})`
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
  onProgress?: (event: TemplateImportProgressEvent) => void
  signal?: AbortSignal
}

type WarningSeverity = 'info' | 'medium' | 'high'

type ImportWarningEntry = {
  message: string
  severity: WarningSeverity
}

type ImportWarningSummary = {
  key: string
  severity: WarningSeverity
  title: string
  summary: string
  action?: string
  count: number
  examples?: string[]
}

type ImportWarningRule = {
  key: string
  severity: WarningSeverity
  title: string
  summary: string
  action?: string
  patterns: RegExp[]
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

type SubmitContext = 'activate' | 'save_draft_exit' | 'save_draft_leave'

type SubmitOptions = {
  context?: SubmitContext
  nameOverride?: string
  suppressNameConflict?: boolean
  questionOverride?: DraftQuestion[]
  skipBlankPromptCheck?: boolean
  assignmentCascade?: TemplateUpsertPayload['assignment_cascade']
}

type BlankPromptDialogState = {
  context: SubmitContext
  intent: WizardIntent
  nameOverride?: string
  suppressNameConflict?: boolean
  total: number
  likert: number
  openEnded: number
}

type NameConflictState =
  | {
      context: 'submit'
      intent: WizardIntent
      baseName: string
      nextIndex: number
    }
  | {
      context: 'step1'
      baseName: string
      nextIndex: number
    }

type ApiErrorResponse = {
  error?: {
    code?: string
    message?: string
  }
}

type SubmitResult = {
  success: boolean
  detail?: TemplateDetail | void
  blockedByBlankPrompts?: boolean
  nameConflict?: boolean
  handledError?: boolean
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
    { key: 'criterion-1', title: 'Criterion 1', description: '', weight: 50 },
    { key: 'criterion-2', title: 'Criterion 2', description: '', weight: 50 },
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
    for (let idx = 0; idx < 2; idx += 1) {
      questions.push({
        key: `${criterion.key}-q-${idx}`,
        criterionKey: criterion.key,
        type: 'likert',
        prompt: '',
        placeholder: DEFAULT_LIKERT_PROMPT_PLACEHOLDER,
        isRequired: true,
      })
    }
  }
  questions.push({
    key: 'open-1',
    criterionKey: null,
    type: 'open_ended',
    prompt: '',
    placeholder: DEFAULT_OPEN_ENDED_PROMPT_PLACEHOLDER,
    isRequired: false,
  })
  return questions
}

function summarizeBlankQuestionPrompts(questions: DraftQuestion[]) {
  let likert = 0
  let openEnded = 0
  questions.forEach((question) => {
    if (question.prompt.trim()) {
      return
    }
    if (question.type === 'likert') {
      likert += 1
      return
    }
    openEnded += 1
  })
  return {
    total: likert + openEnded,
    likert,
    openEnded,
  }
}

const WARNING_SEVERITY_RULES: Array<{ severity: WarningSeverity; pattern: RegExp }> = [
  { severity: 'high', pattern: /does not match the current system-generated export format/i },
  { severity: 'high', pattern: /no readable text was found/i },
  { severity: 'high', pattern: /no headings or questions were detected/i },
  { severity: 'high', pattern: /no section titles were found/i },
  { severity: 'high', pattern: /no csv header row was detected/i },
  { severity: 'high', pattern: /no data rows were found/i },
  { severity: 'high', pattern: /weights? from the source sum to more than 100%/i },
  { severity: 'medium', pattern: /export_format_version/i },
  { severity: 'medium', pattern: /best-effort heuristics/i },
  { severity: 'medium', pattern: /grouped under "general"/i },
  { severity: 'medium', pattern: /general criterion/i },
  { severity: 'medium', pattern: /orphaned questions/i },
  { severity: 'medium', pattern: /weights were missing/i },
  { severity: 'medium', pattern: /weights? totaled/i },
  { severity: 'medium', pattern: /normalized to 100%/i },
  { severity: 'medium', pattern: /split 100% evenly/i },
  { severity: 'medium', pattern: /assigned weight/i },
]

const IMPORT_WARNING_RULES: ImportWarningRule[] = [
  {
    key: 'format_mismatch',
    severity: 'high',
    title: 'Export format mismatch',
    summary: 'This file does not match the latest Proficiency export layout.',
    action: 'Re-export from Proficiency or review each section.',
    patterns: [/does not match the current system-generated export format/i],
  },
  {
    key: 'missing_export_marker',
    severity: 'medium',
    title: 'Source not confirmed',
    summary: 'We could not confirm this file came from Proficiency.',
    action: 'Review the structure before saving.',
    patterns: [/export_format_version/i, /best-effort heuristics/i],
  },
  {
    key: 'no_text',
    severity: 'high',
    title: 'No readable text detected',
    summary: 'We could not read any text from this file.',
    action: 'Try another file or re-export.',
    patterns: [/no readable text was found/i],
  },
  {
    key: 'no_headings',
    severity: 'high',
    title: 'Missing section headings',
    summary: 'Headings were missing, so questions were grouped together.',
    action: 'Add headings or review the “General” section.',
    patterns: [/no headings or questions were detected/i, /no section titles were found/i],
  },
  {
    key: 'general_grouping',
    severity: 'medium',
    title: 'Questions grouped under “General”',
    summary: 'Some questions did not map to a section.',
    action: 'Move them to the correct criterion.',
    patterns: [/grouped under "general"/i, /general criterion/i, /orphaned questions/i],
  },
  {
    key: 'weights_over',
    severity: 'high',
    title: 'Weights exceed 100%',
    summary: 'Imported weights add up to more than 100%.',
    action: 'Adjust weights to total 100%.',
    patterns: [/weights? from the source sum to more than 100%/i],
  },
  {
    key: 'weights_adjusted',
    severity: 'medium',
    title: 'Weights adjusted',
    summary: 'We normalized or split weights to reach 100%.',
    action: 'Review the criterion weights.',
    patterns: [
      /weights were missing/i,
      /weights? totaled/i,
      /normalized to 100%/i,
      /split 100% evenly/i,
      /assigned weight/i,
      /remaining budget/i,
    ],
  },
  {
    key: 'missing_headers',
    severity: 'high',
    title: 'Column headers missing',
    summary: 'We could not detect column titles in the file.',
    action: 'Add headers (Criterion, Weight, Question, Type).',
    patterns: [/no csv header row was detected/i],
  },
  {
    key: 'missing_rows',
    severity: 'high',
    title: 'No question rows found',
    summary: 'The file has headers but no questions.',
    action: 'Add question rows and try again.',
    patterns: [/no data rows were found/i],
  },
  {
    key: 'question_types',
    severity: 'info',
    title: 'Question types gathered',
    summary: 'Some question types were gathered automatically.',
    action: 'Review rating and open-ended questions.',
    patterns: [/question_type/i, /unknown question type/i, /auto-healed/i],
  },
  {
    key: 'inferred_headings',
    severity: 'info',
    title: 'Section titles gathered',
    summary: 'Some section titles were detected from formatting.',
    action: 'Review section titles in the Criteria step.',
    patterns: [/heading "[^"]+" was inferred from formatting/i],
  },
  {
    key: 'skipped_rows',
    severity: 'info',
    title: 'Blank rows skipped',
    summary: 'Rows without question text were skipped.',
    action: 'Fill in missing prompts.',
    patterns: [/skipped one or more rows without a question prompt/i],
  },
  {
    key: 'metadata',
    severity: 'info',
    title: 'Metadata needs confirmation',
    summary: 'Some metadata could not be read.',
    action: 'Confirm the template details.',
    patterns: [/unable to interpret intended evaluator/i, /unable to interpret likert scale/i],
  },
  {
    key: 'open_ended',
    severity: 'info',
    title: 'Open-ended prompts to review',
    summary: 'Some open-ended prompts may need edits.',
    action: 'Review the Open-ended Questions step.',
    patterns: [/(open[- ]ended|comments?|remarks?|suggestions?)/i],
  },
]

function classifyWarningSeverity(message: string): WarningSeverity {
  for (const rule of WARNING_SEVERITY_RULES) {
    if (rule.pattern.test(message)) {
      return rule.severity
    }
  }
  return 'info'
}

function mapWarningEntries(
  messages: string[] | undefined,
  structuralWarnings?: string[] | undefined,
): ImportWarningEntry[] {
  const combined = [...(messages ?? []), ...(structuralWarnings ?? [])]
  if (combined.length === 0) {
    return []
  }
  const unique = Array.from(new Set(combined))
  const entries = unique.map((message) => ({
    message,
    severity: classifyWarningSeverity(message),
  }))
  return sortWarningEntries(entries)
}

function summarizeImportWarnings(entries: ImportWarningEntry[]): ImportWarningSummary[] {
  if (entries.length === 0) {
    return []
  }
  const grouped = new Map<string, ImportWarningSummary>()
  entries.forEach((entry) => {
    const rule = IMPORT_WARNING_RULES.find((item) =>
      item.patterns.some((pattern) => pattern.test(entry.message)),
    )
    const key = rule?.key ?? 'other'
    const severity = rule?.severity ?? entry.severity
    const existing = grouped.get(key)
    const example = extractWarningExample(key, entry.message)
    if (!existing) {
      grouped.set(key, {
        key,
        severity,
        title: rule?.title ?? 'Other items to review',
        summary: rule?.summary ?? 'We found other items worth checking.',
        action: rule?.action,
        count: 1,
        examples: example ? [example] : [],
      })
      return
    }
    existing.count += 1
    if (WARNING_SEVERITY_ORDER[severity] < WARNING_SEVERITY_ORDER[existing.severity]) {
      existing.severity = severity
    }
    if (example && !existing.examples?.includes(example) && (existing.examples?.length ?? 0) < 5) {
      existing.examples = [...(existing.examples ?? []), example]
    }
  })
  return Array.from(grouped.values()).sort(
    (a, b) => WARNING_SEVERITY_ORDER[a.severity] - WARNING_SEVERITY_ORDER[b.severity],
  )
}

function extractWarningExample(key: string, message: string): string | null {
  if (key === 'inferred_headings') {
    const match = message.match(/Heading "([^"]+)"/i)
    return match?.[1]?.trim() ?? null
  }
  if (key === 'question_types' || key === 'metadata') {
    const match = message.match(/"([^"]+)"/)
    return match?.[1]?.trim() ?? null
  }
  return null
}

function formatWarningExamples(examples: string[] | undefined): string {
  if (!examples || examples.length === 0) return ''
  if (examples.length === 1) return examples[0]
  if (examples.length === 2) return `${examples[0]} and ${examples[1]}`
  const [first, second, ...rest] = examples
  return `${first}, ${second}, and ${rest.length} more`
}

function buildWarningDetailMessage(item: ImportWarningSummary): string {
  if (item.key === 'inferred_headings') {
    const noun = item.count === 1 ? 'section title' : 'section titles'
    const verb = item.count === 1 ? 'was' : 'were'
    const examples = formatWarningExamples(item.examples)
    return [
      `${item.count} ${noun} ${verb} gathered from formatting.`,
      examples ? `Examples: ${examples}.` : '',
      'Review section titles in the Criteria step.',
    ]
      .filter(Boolean)
      .join(' ')
  }
  if (item.key === 'question_types') {
    const noun = item.count === 1 ? 'question type was' : 'question types were'
    const examples = formatWarningExamples(item.examples)
    return [
      `${item.count} ${noun} adjusted or gathered automatically.`,
      examples ? `Examples: ${examples}.` : '',
      'Review rating and open-ended question types.',
    ]
      .filter(Boolean)
      .join(' ')
  }
  if (item.key === 'metadata') {
    const noun = item.count === 1 ? 'metadata value was' : 'metadata values were'
    const examples = formatWarningExamples(item.examples)
    return [
      `${item.count} ${noun} not recognized.`,
      examples ? `Values: ${examples}.` : '',
      'Confirm the template details before saving.',
    ]
      .filter(Boolean)
      .join(' ')
  }
  const countPrefix = item.count > 1 ? `${item.count} related items found. ` : ''
  const action = item.action ? ` ${item.action}` : ''
  return `${countPrefix}${item.summary}${action}`.trim()
}

function buildWarningDetailEntries(summary: ImportWarningSummary[]): ImportWarningEntry[] {
  if (summary.length === 0) {
    return []
  }
  return summary.map((item) => ({
    severity: item.severity,
    message: buildWarningDetailMessage(item),
  }))
}

function countWarningSummaries(summary: ImportWarningSummary[]) {
  return summary.reduce(
    (acc, item) => {
      acc[item.severity] += 1
      return acc
    },
    { high: 0, medium: 0, info: 0 },
  )
}

function resolveWarningTone(summary: ImportWarningSummary[]): WarningSeverity {
  if (summary.some((item) => item.severity === 'high')) {
    return 'high'
  }
  if (summary.some((item) => item.severity === 'medium')) {
    return 'medium'
  }
  return 'info'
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
    return 'text-destructive dark:text-red-200'
  }
  if (severity === 'medium') {
    return 'text-amber-900 dark:text-amber-200'
  }
  return 'text-muted-foreground'
}

function warningPanelTone(severity: WarningSeverity) {
  if (severity === 'high') {
    return {
      container:
        'border-destructive/40 bg-destructive/10 dark:border-destructive/50 dark:bg-destructive/15',
      icon: 'text-destructive',
      iconBg: 'bg-destructive/10 dark:bg-destructive/20',
      badge: 'border-destructive/40 text-destructive dark:border-destructive/60 dark:text-red-200',
    }
  }
  if (severity === 'medium') {
    return {
      container: 'border-amber-200/70 bg-amber-50/80 dark:border-amber-500/30 dark:bg-amber-500/10',
      icon: 'text-amber-700 dark:text-amber-200',
      iconBg: 'bg-amber-100/80 dark:bg-amber-500/20',
      badge: 'border-amber-300/70 text-amber-900 dark:border-amber-400/40 dark:text-amber-200',
    }
  }
  return {
    container: 'border-border/70 bg-muted/30',
    icon: 'text-muted-foreground',
    iconBg: 'bg-muted',
    badge: 'border-border/70 text-muted-foreground',
  }
}

function warningBadgeLabel(severity: WarningSeverity, count: number): string {
  if (severity === 'high') {
    return `${count} critical`
  }
  if (severity === 'medium') {
    return `${count} needs review`
  }
  return `${count} note${count === 1 ? '' : 's'}`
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
              'w-16 shrink-0 text-left text-xs font-medium leading-5',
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

type ImportWarningPanelProps = {
  summary: ImportWarningSummary[]
  warnings: ImportWarningEntry[]
  heading: string
  description: string
  listId?: string
  ariaLive?: 'off' | 'polite' | 'assertive'
  showAcknowledgement?: boolean
  acknowledgeWarnings?: boolean
  onAcknowledgeChange?: (checked: boolean) => void
}

function ImportWarningPanel({
  summary,
  warnings,
  heading,
  description,
  listId,
  ariaLive,
  showAcknowledgement = false,
  acknowledgeWarnings = false,
  onAcknowledgeChange,
}: ImportWarningPanelProps) {
  const [detailsOpen, setDetailsOpen] = useState(false)
  if (summary.length === 0) {
    return null
  }
  const resolvedTone = resolveWarningTone(summary)
  const tone = warningPanelTone(resolvedTone)
  const counts = countWarningSummaries(summary)
  const detailCount = warnings.length
  return (
    <div
      role="group"
      aria-labelledby={listId ? `${listId}-heading` : undefined}
      className={cn('space-y-4 rounded-xl border p-4', tone.container)}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div
            className={cn(
              'mt-0.5 flex h-9 w-9 items-center justify-center rounded-full',
              tone.iconBg,
            )}
          >
            <AlertTriangle className={cn('h-4 w-4', tone.icon)} aria-hidden />
          </div>
          <div>
            <p
              id={listId ? `${listId}-heading` : undefined}
              className="text-sm font-semibold text-foreground"
            >
              {heading}
            </p>
            <p className="text-sm leading-5 text-muted-foreground">{description}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {counts.high > 0 ? (
            <span
              className={cn(
                'rounded-full border px-2 py-0.5 text-xs font-medium leading-5',
                warningPanelTone('high').badge,
              )}
            >
              {warningBadgeLabel('high', counts.high)}
            </span>
          ) : null}
          {counts.medium > 0 ? (
            <span
              className={cn(
                'rounded-full border px-2 py-0.5 text-xs font-medium leading-5',
                warningPanelTone('medium').badge,
              )}
            >
              {warningBadgeLabel('medium', counts.medium)}
            </span>
          ) : null}
          {counts.info > 0 ? (
            <span
              className={cn(
                'rounded-full border px-2 py-0.5 text-xs font-medium leading-5',
                warningPanelTone('info').badge,
              )}
            >
              {warningBadgeLabel('info', counts.info)}
            </span>
          ) : null}
        </div>
      </div>

      <ul className="space-y-3">
        {summary.map((item) => (
          <li key={item.key} className="flex items-start gap-3">
            <span
              className={cn(
                'mt-0.5 w-16 shrink-0 text-left text-xs font-medium leading-5',
                warningSeverityClass(item.severity),
              )}
            >
              {warningSeverityLabel(item.severity)}
            </span>
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                {item.title}
                {item.count > 1 ? ` (${item.count})` : ''}
              </p>
              <p className="text-xs leading-5 text-muted-foreground">{item.summary}</p>
              {item.action ? (
                <p className="text-xs leading-5 text-muted-foreground">{item.action}</p>
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      <Collapsible open={detailsOpen} onOpenChange={setDetailsOpen}>
        <CollapsibleTrigger
          type="button"
          className={cn(
            'inline-flex items-center gap-2 text-sm font-medium transition',
            warningSeverityClass(resolvedTone),
          )}
        >
          {detailsOpen ? `Hide details (${detailCount})` : `Show details (${detailCount})`}
          <ChevronDown
            className={cn('h-3.5 w-3.5 transition-transform', detailsOpen ? 'rotate-180' : '')}
            aria-hidden
          />
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-3">
          <div className="rounded-lg border border-border/60 bg-background/60 p-3">
            <p className="text-xs font-medium leading-5 text-muted-foreground">Detailed notes</p>
            <ImportWarningList
              warnings={warnings}
              itemKeyPrefix={`${listId ?? 'warning'}-detail`}
              listId={listId}
              ariaLive={ariaLive}
              className="mt-3 space-y-2"
              messageClassName="text-sm leading-5 text-muted-foreground"
            />
          </div>
        </CollapsibleContent>
      </Collapsible>

      {showAcknowledgement ? (
        <div className="flex items-center gap-2">
          <Checkbox
            id="acknowledge-warnings"
            checked={acknowledgeWarnings}
            onChange={(event) => onAcknowledgeChange?.(event.target.checked)}
            aria-describedby={listId}
          />
          <Label htmlFor="acknowledge-warnings" className="text-sm text-foreground">
            I have reviewed these items and accept the imported structure.
          </Label>
        </div>
      ) : null}
    </div>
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
    placeholder: DEFAULT_LIKERT_PROMPT_PLACEHOLDER,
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

function formatAssessmentPeriodLabel(value: EvaluationTemplateUsagePeriod['assessment_period']) {
  return value === 'midterm' ? 'Midterm' : 'Final'
}

function formatCascadeRoleLabel(roles: AssignmentRole[]) {
  if (roles.length === 2) {
    return 'Students and Department Head'
  }
  if (roles[0] === 'department_head') {
    return 'Department Head'
  }
  return 'Students'
}

function formatCascadeWindow(startAt: string, endAt: string) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
  return `${formatter.format(new Date(startAt))} to ${formatter.format(new Date(endAt))}`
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
  onImportAnalyze?: (params: TemplateImportPreviewParams) => Promise<TemplateImportPreviewResponse>
  onImportMetadata?: (params: { file: File }) => Promise<TemplateImportMetadataResponse>
  onLoadAssignmentUsage?: (templateId: number) => Promise<EvaluationTemplateUsage>
  onDownloadExample?: (
    format?: TemplateExportFormat,
  ) => Promise<TemplateExampleDownloadResult | void | undefined>
  isDownloadingExample?: boolean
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
      onImportAnalyze,
      onImportMetadata,
      onLoadAssignmentUsage,
      onDownloadExample,
      isDownloadingExample = false,
      onCancel,
    },
    forwardedRef,
  ) {
    const isImportMode = mode === 'import'
    const steps = useMemo(
      () =>
        isImportMode
          ? ['Upload', 'Criteria', 'Likert Questions', 'Open-Ended Questions', 'Review']
          : ['Details', 'Criteria', 'Likert Questions', 'Open-Ended Questions', 'Review'],
      [isImportMode],
    )
    const [stepIndex, setStepIndex] = useState(0)

    const [step1Status, setStep1Status] = useState<
      'idle' | 'fileSelected' | 'analyzing' | 'analyzed' | 'error'
    >('idle')
    const [analysisProgress, setAnalysisProgress] = useState(0)
    const [analysisStepLabel, setAnalysisStepLabel] = useState<string | null>(null)
    const analysisAbortRef = useRef<AbortController | null>(null)
    const metadataRequestIdRef = useRef(0)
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
    const [nameError, setNameError] = useState<string | null>(null)
    const [nameCheckStatus, setNameCheckStatus] = useState<
      'idle' | 'checking' | 'available' | 'conflict' | 'error'
    >('idle')
    const [nameConflict, setNameConflict] = useState<NameConflictState | null>(null)
    const [isAutoRenaming, setIsAutoRenaming] = useState(false)
    const [criterionRemovalTarget, setCriterionRemovalTarget] =
      useState<CriterionRemovalTarget | null>(null)
    const [serverCriteriaErrors, setServerCriteriaErrors] = useState<string[]>([])
    const [serverQuestionErrors, setServerQuestionErrors] = useState<string[]>([])
    const [activationBlockers, setActivationBlockers] = useState<string[]>([])
    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)
    const [touchedPromptKeys, setTouchedPromptKeys] = useState<Set<string>>(() => new Set())
    const [unsavedPromptOpen, setUnsavedPromptOpen] = useState(false)
    const [isSavingDraftToExit, setIsSavingDraftToExit] = useState(false)
    const [blankPromptDialog, setBlankPromptDialog] = useState<BlankPromptDialogState | null>(null)
    const allowNavigationRef = useRef(false)
    const baselineSnapshotRef = useRef<string>('')
    const [guidelinesOpen, setGuidelinesOpen] = useState(false)
    const [startingPointOpen, setStartingPointOpen] = useState(false)
    const [cascadeReviewOpen, setCascadeReviewOpen] = useState(false)
    const [cascadeUsage, setCascadeUsage] = useState<EvaluationTemplateUsage | null>(null)
    const [cascadeUsageError, setCascadeUsageError] = useState<string | null>(null)
    const [isCascadeUsageLoading, setIsCascadeUsageLoading] = useState(false)
    const [selectedCascadeTargets, setSelectedCascadeTargets] = useState<Record<number, number>>({})

    const isAssignedTemplate = mode === 'edit' && initialTemplate?.status === 'assigned'
    const shouldReviewAssignedCascade = Boolean(
      isAssignedTemplate && initialTemplate?.can_edit && initialTemplate?.id,
    )
    const nameInputRef = useRef<HTMLInputElement | null>(null)
    const nameCheckRequestIdRef = useRef(0)
    const lastNameCheckedRef = useRef('')
    const importErrorId = useId()
    const importWarningListId = useId()
    const reviewWarningListId = useId()
    const nameWarningListId = useId()
    const importWarningSummary = useMemo(
      () => summarizeImportWarnings(importWarnings),
      [importWarnings],
    )
    const hasNameConflictWarning = nameCheckStatus === 'conflict'
    const nameConflictSummary = useMemo<ImportWarningSummary[]>(
      () =>
        hasNameConflictWarning
          ? [
              {
                key: 'name_conflict',
                severity: 'high',
                title: 'Template name already exists',
                summary: 'This name is already used in your templates.',
                action: 'Choose a different name to continue.',
                count: 1,
              },
            ]
          : [],
      [hasNameConflictWarning],
    )
    const reviewWarningSummary = useMemo<ImportWarningSummary[]>(() => {
      const summary: ImportWarningSummary[] = []
      if (hasNameConflictWarning) {
        summary.push(...nameConflictSummary)
      }
      if (isImportMode) {
        summary.push(...importWarningSummary)
      }
      return summary
    }, [hasNameConflictWarning, importWarningSummary, isImportMode, nameConflictSummary])
    const reviewWarningDetails = useMemo(
      () => buildWarningDetailEntries(reviewWarningSummary),
      [reviewWarningSummary],
    )
    const hasReviewWarnings = reviewWarningSummary.length > 0
    const reviewPanelHeading = isImportMode ? 'Import review' : 'Review before saving'
    const reviewPanelDescription = isImportMode
      ? 'Review these items before saving.'
      : 'Resolve these items before saving.'
    const step1ReviewDescription = isImportMode
      ? importWarningSummary.length > 0
        ? 'We grouped similar items for quick review. Fix them in the next steps if needed.'
        : 'Review this item before continuing.'
      : 'Resolve this item before continuing.'
    const hasGeneralGroupingWarning = useMemo(
      () => importWarningSummary.some((warning) => warning.key === 'general_grouping'),
      [importWarningSummary],
    )
    const hasOpenEndedWarning = useMemo(
      () => importWarningSummary.some((warning) => warning.key === 'open_ended'),
      [importWarningSummary],
    )
    const shouldRequireImportAcknowledgement = isImportMode && importWarningSummary.length > 0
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

    const updateName = useCallback((nextName: string) => {
      setName(nextName)
      setNameError(null)
      setNameConflict(null)
    }, [])

    useEffect(() => {
      const trimmedName = name.trim()
      if (!trimmedName) {
        setNameCheckStatus('idle')
        lastNameCheckedRef.current = ''
        return
      }
      const normalizedName = trimmedName.toLowerCase()
      if (normalizedName === lastNameCheckedRef.current) {
        return
      }
      const requestId = ++nameCheckRequestIdRef.current
      setNameCheckStatus('checking')
      const timer = window.setTimeout(async () => {
        try {
          const response = await checkTemplateName({
            name: trimmedName,
            excludeId: initialTemplate?.id ?? undefined,
          })
          if (nameCheckRequestIdRef.current !== requestId) return
          lastNameCheckedRef.current = normalizedName
          setNameCheckStatus(response.available ? 'available' : 'conflict')
        } catch {
          if (nameCheckRequestIdRef.current !== requestId) return
          setNameCheckStatus('error')
        }
      }, 300)
      return () => window.clearTimeout(timer)
    }, [initialTemplate?.id, name])

    const markPreviewStale = useCallback(() => {
      setHasGeneratedPreview(false)
      setImportWarnings([])
      setAcknowledgeWarnings(false)
      setAnalysisProgress(0)
      setAnalysisStepLabel(null)
    }, [])

    useEffect(() => {
      setTouchedPromptKeys(new Set())
      setBlankPromptDialog(null)
      setCascadeReviewOpen(false)
      setCascadeUsage(null)
      setCascadeUsageError(null)
      setIsCascadeUsageLoading(false)
      setSelectedCascadeTargets({})
      if (initialTemplate) {
        updateName(initialTemplate.name)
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
        updateName('')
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
        updateName('')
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
    }, [initialTemplate, mode, setInlineImportError, updateName])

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
        if (analysisAbortRef.current) {
          analysisAbortRef.current.abort()
          analysisAbortRef.current = null
        }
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
                updateName(metadata.suggested_name)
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
      [markPreviewStale, onImportMetadata, setInlineImportError, updateName],
    )

    const handleRemoveImportFile = useCallback(() => {
      metadataRequestIdRef.current += 1
      if (analysisAbortRef.current) {
        analysisAbortRef.current.abort()
        analysisAbortRef.current = null
      }
      setImportFile(null)
      setImportFileExtension(null)
      setInlineImportError(null)
      setStep1Status('idle')
      setAnalysisProgress(0)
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
      !isAssignedTemplate &&
      hasDraftName &&
      hasUnsavedChanges &&
      (!isImportMode || (isImportMode && hasImportFile && step1Status === 'analyzed'))
    const isDraftActionDisabled = isSubmitting || isImporting || isSavingDraftToExit
    const hasExitActions = stepIndex === 0 || canSaveDraft

    useEffect(() => {
      if (!baselineSnapshotRef.current) {
        baselineSnapshotRef.current = currentSnapshot
        return
      }
      const isSnapshotDirty = currentSnapshot !== baselineSnapshotRef.current
      if (isImportMode && step1Status !== 'analyzed' && !hasDraftName) {
        setHasUnsavedChanges(false)
        return
      }
      setHasUnsavedChanges(isSnapshotDirty)
    }, [currentSnapshot, hasDraftName, isImportMode, step1Status])

    useEffect(() => {
      setServerCriteriaErrors([])
    }, [criteria])

    useEffect(() => {
      setServerQuestionErrors([])
      setActivationBlockers([])
    }, [questions])

    useEffect(() => {
      setTouchedPromptKeys((prev) => {
        if (prev.size === 0) return prev
        const validKeys = new Set(questions.map((question) => question.key))
        const next = new Set(Array.from(prev).filter((key) => validKeys.has(key)))
        return next.size === prev.size ? prev : next
      })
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

    function markPromptTouched(questionKey: string) {
      setTouchedPromptKeys((prev) => {
        if (prev.has(questionKey)) return prev
        const next = new Set(prev)
        next.add(questionKey)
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
          placeholder: DEFAULT_LIKERT_PROMPT_PLACEHOLDER,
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
          placeholder: DEFAULT_OPEN_ENDED_PROMPT_PLACEHOLDER,
          isRequired: false,
        },
      ])
    }

    function removeQuestion(questionKey: string) {
      setQuestions((prev) => prev.filter((question) => question.key !== questionKey))
      setTouchedPromptKeys((prev) => {
        if (!prev.has(questionKey)) return prev
        const next = new Set(prev)
        next.delete(questionKey)
        return next
      })
    }

    const isStep1Analyzing = isImportMode && step1Status === 'analyzing'
    const isStep1Editable = isImportMode && step1Status === 'analyzed'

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
      const previewFn = onImportAnalyze ?? onImportPreview
      if (!previewFn) {
        setInlineImportError('Import preview is unavailable right now.')
        return
      }
      if (!importFile) {
        setInlineImportError('Choose a file to import before generating a preview.')
        return
      }
      if (analysisAbortRef.current) {
        analysisAbortRef.current.abort()
      }
      analysisAbortRef.current = new AbortController()
      const abortController = analysisAbortRef.current
      const analysisMinimumMs = import.meta.env.MODE === 'test' ? 0 : 900
      const analysisStartedAt = Date.now()
      setInlineImportError(null)
      setFormError(null)
      setServerCriteriaErrors([])
      setServerQuestionErrors([])
      setActivationBlockers([])
      setStep1Status('analyzing')
      setIsPreviewing(true)
      setAnalysisProgress(0)
      setAnalysisStepLabel('Preparing analysis…')
      try {
        const nextName = name.trim() || null
        const response = await previewFn({
          file: importFile,
          intended_evaluator: intendedEvaluator,
          likert_scale: likertScale,
          column_mapping: {},
          template_name: nextName,
          onProgress: (event) => {
            setAnalysisProgress((prev) => Math.max(prev, event.percent))
            if (event.message) {
              setAnalysisStepLabel(event.message)
            }
          },
          signal: abortController.signal,
        })
        const preview = response.data
        const { mappedCriteria, mappedQuestions } = mapPreviewToDrafts(preview)
        const resolvedName = preview.suggested_name ?? name.trim()
        const nextIntendedEvaluator = preview.detected_intended_evaluator ?? intendedEvaluator
        const nextLikertScale = preview.detected_likert_scale ?? likertScale
        setIntendedEvaluator(nextIntendedEvaluator)
        setLikertScale(nextLikertScale)
        updateName(resolvedName)
        setCriteria(mappedCriteria)
        setQuestions(mappedQuestions)
        const warningEntries = mapWarningEntries(preview.warnings, preview.structural_warnings)
        setImportWarnings(warningEntries)
        setHasGeneratedPreview(true)
        setAcknowledgeWarnings(false)
        setStepIndex(0)

        const elapsedMs = Date.now() - analysisStartedAt
        const remainingMs = Math.max(0, analysisMinimumMs - elapsedMs)
        if (remainingMs > 0) {
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, remainingMs)
          })
        }

        setAnalysisProgress(100)
        setAnalysisStepLabel('Analysis complete')
        setStep1Status('analyzed')
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
          return
        }
        if (error instanceof TemplateImportAnalyzeError) {
          showFatalImportError(error.message)
          setStep1Status('error')
          return
        }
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
        if (analysisAbortRef.current === abortController) {
          analysisAbortRef.current = null
        }
      }
    }

    function goToNextStep() {
      setStepIndex((prev) => Math.min(prev + 1, steps.length - 1))
    }

    function goToPreviousStep() {
      setStepIndex((prev) => Math.max(prev - 1, 0))
    }

    const openStep1NameConflictDialog = useCallback(() => {
      if (!isImportMode) return
      const conflictName = name.trim()
      if (!conflictName || nameCheckStatus !== 'conflict') return
      const { baseName, nextIndex } = buildAutoRenameBase(conflictName)
      setNameConflict({ context: 'step1', baseName, nextIndex })
    }, [isImportMode, name, nameCheckStatus])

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
      ? hasGeneratedPreview &&
        step1Status === 'analyzed' &&
        nameCheckStatus !== 'checking' &&
        nameCheckStatus !== 'conflict'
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
    const missingLikertPromptKeys = new Set<string>()
    const visibleLikertPromptErrors = new Set<string>()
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
      openEndedStepErrors.push(`Only ${MAX_OPEN_ENDED} open-ended questions are allowed.`)
    }
    questions.forEach((question) => {
      if (question.type !== 'likert') {
        return
      }
      if (!question.prompt.trim()) {
        missingLikertPromptKeys.add(question.key)
        if (touchedPromptKeys.has(question.key)) {
          visibleLikertPromptErrors.add(question.key)
        }
      }
    })
    if (missingLikertPromptKeys.size > 0 && visibleLikertPromptErrors.size > 0) {
      likertStepErrors.push('Every question needs a prompt before continuing.')
    }

    const combinedLikertErrors = [...serverQuestionErrors, ...likertStepErrors]
    const combinedOpenEndedErrors = [...serverQuestionErrors, ...openEndedStepErrors]
    const canProceedFromLikert = likertStepErrors.length === 0 && missingLikertPromptKeys.size === 0
    const canProceedFromOpenEnded = openEndedStepErrors.length === 0
    const openEndedLimitReached = openEndedQuestions.length >= MAX_OPEN_ENDED
    const likertScaleOptions = getLikertScaleOptions(likertScale)
    const nameConflictSuggestion = nameConflict
      ? buildAutoRenameCandidate(nameConflict.baseName, nameConflict.nextIndex)
      : ''
    const nameConflictPrimaryActionLabel =
      nameConflict?.context === 'step1' ? 'Use suggested name and continue' : 'Use suggested name'

    const criteriaStepIndex = 1
    const likertStepIndex = 2
    const openEndedStepIndex = 3
    const reviewStepIndex = 4

    const canNavigateToStep = useCallback(
      (targetIndex: number) => {
        if (targetIndex <= stepIndex) return true
        if (targetIndex >= 1 && !canProceedFromFirstStep) return false
        if (targetIndex >= 2 && !canProceedFromCriteria) return false
        if (targetIndex >= 3 && !canProceedFromLikert) return false
        if (targetIndex >= 4 && !canProceedFromOpenEnded) return false
        return true
      },
      [
        canProceedFromCriteria,
        canProceedFromFirstStep,
        canProceedFromLikert,
        canProceedFromOpenEnded,
        stepIndex,
      ],
    )

    const handleStepJump = useCallback(
      (targetIndex: number) => {
        if (targetIndex === stepIndex) return
        if (!canNavigateToStep(targetIndex)) return
        setStepIndex(targetIndex)
      },
      [canNavigateToStep, stepIndex],
    )

    const buildPayload = useCallback(
      (
        intent: WizardIntent,
        overrides?: {
          name?: string
          questions?: DraftQuestion[]
          assignmentCascade?: TemplateUpsertPayload['assignment_cascade']
        },
      ): TemplateUpsertPayload => {
        const sourceQuestions = overrides?.questions ?? questions
        const criteriaPayload = criteria.map((criterion, index) => ({
          id: typeof criterion.id === 'number' ? criterion.id : null,
          title: criterion.title.trim(),
          description: criterion.description.trim() || null,
          weight_pct: Number(criterion.weight),
          order_index: index,
        }))
        const questionsPayload = sourceQuestions.map((question, index) => ({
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
          name: (overrides?.name ?? name).trim(),
          intended_evaluator: intendedEvaluator,
          likert_scale: likertScale,
          criteria: criteriaPayload,
          questions: questionsPayload,
          version: initialTemplate?.version,
          intent,
          assignment_cascade: overrides?.assignmentCascade ?? null,
        }
      },
      [
        criteria,
        criterionIdMap,
        initialTemplate?.version,
        intendedEvaluator,
        likertScale,
        name,
        questions,
      ],
    )

    const handleSubmit = useCallback(
      async (intent: WizardIntent = 'activate', options?: SubmitOptions): Promise<SubmitResult> => {
        try {
          setFormError(null)
          setServerCriteriaErrors([])
          setServerQuestionErrors([])
          if (intent !== 'activate') {
            setActivationBlockers([])
          }
          const effectiveQuestions = options?.questionOverride ?? questions
          if (!options?.skipBlankPromptCheck) {
            const blankPromptSummary = summarizeBlankQuestionPrompts(effectiveQuestions)
            if (blankPromptSummary.total > 0) {
              const fallbackContext: SubmitContext =
                intent === 'activate' ? 'activate' : 'save_draft_exit'
              setBlankPromptDialog({
                context: options?.context ?? fallbackContext,
                intent,
                nameOverride: options?.nameOverride,
                suppressNameConflict: options?.suppressNameConflict,
                total: blankPromptSummary.total,
                likert: blankPromptSummary.likert,
                openEnded: blankPromptSummary.openEnded,
              })
              return { success: false, blockedByBlankPrompts: true }
            }
          }
          if (intent === 'activate' && shouldRequireImportAcknowledgement && !acknowledgeWarnings) {
            setFormError('Review and acknowledge the import items before activating.')
            setStepIndex(reviewStepIndex)
            return { success: false }
          }
          const effectiveName = (options?.nameOverride ?? name).trim()
          const payload = buildPayload(intent, {
            name: effectiveName,
            questions: effectiveQuestions,
            assignmentCascade: options?.assignmentCascade,
          })
          const snapshotAtSubmit = serializeWizardState({
            name: effectiveName,
            intendedEvaluator,
            likertScale,
            criteria,
            questions: effectiveQuestions,
          })
          const result = await onSubmit(payload)
          baselineSnapshotRef.current = snapshotAtSubmit
          setHasUnsavedChanges(false)
          setNameError(null)
          if (options?.nameOverride && options.nameOverride.trim() !== name.trim()) {
            updateName(options.nameOverride)
          }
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
          return { success: true, detail: result }
        } catch (error) {
          if (isAxiosError<ApiErrorResponse>(error)) {
            const apiError = error.response?.data?.error
            if (apiError?.code === 'TEMPLATE_NAME_CONFLICT') {
              const message =
                apiError.message ?? 'Template name already exists. Choose a different name.'
              const conflictName = (options?.nameOverride ?? name).trim()
              const { baseName, nextIndex } = buildAutoRenameBase(conflictName)
              setNameError(message)
              setNameCheckStatus('conflict')
              lastNameCheckedRef.current = conflictName.toLowerCase()
              if (!options?.suppressNameConflict) {
                setNameConflict({ context: 'submit', intent, baseName, nextIndex })
              }
              return { success: false, nameConflict: true }
            }
            if (apiError?.code === 'TEMPLATE_VALIDATION_ERROR') {
              const message = apiError.message || 'Template validation failed.'
              setFormError(message)
              if (isCriteriaValidationMessage(message)) {
                setServerCriteriaErrors([message])
                setStepIndex(criteriaStepIndex)
              } else if (isQuestionValidationMessage(message)) {
                setServerQuestionErrors([message])
                setStepIndex(/open[- ]ended/i.test(message) ? openEndedStepIndex : likertStepIndex)
              }
              return { success: false }
            }
            if (
              apiError?.code === 'TEMPLATE_LOCKED' ||
              apiError?.code === 'TEMPLATE_CASCADE_STALE_SELECTION' ||
              apiError?.code === 'TEMPLATE_CASCADE_TARGET_LOCKED'
            ) {
              setFormError(apiError.message || 'Template edits are not available right now.')
              return { success: false, handledError: true }
            }
          }
          setFormError('Something went wrong while saving the template. Please try again.')
          return { success: false }
        }
      },
      [
        acknowledgeWarnings,
        buildPayload,
        criteria,
        criteriaStepIndex,
        intendedEvaluator,
        lastNameCheckedRef,
        likertScale,
        likertStepIndex,
        name,
        onSubmit,
        openEndedStepIndex,
        questions,
        reviewStepIndex,
        shouldRequireImportAcknowledgement,
        updateName,
      ],
    )

    const handleNameConflictEdit = useCallback(() => {
      setNameConflict(null)
      setStepIndex(0)
      window.setTimeout(() => {
        nameInputRef.current?.focus()
      }, 0)
    }, [])

    const handleNameConflictAutoRename = useCallback(async () => {
      if (!nameConflict) return
      setIsAutoRenaming(true)
      try {
        let attempt = nameConflict.nextIndex
        const maxAttempts = attempt + 8
        if (nameConflict.context === 'step1') {
          setNameCheckStatus('checking')
          while (attempt <= maxAttempts) {
            const candidate = buildAutoRenameCandidate(nameConflict.baseName, attempt)
            try {
              const response = await checkTemplateName({
                name: candidate,
                excludeId: initialTemplate?.id ?? undefined,
              })
              if (!response.available) {
                attempt += 1
                continue
              }
            } catch {
              setNameCheckStatus('error')
              setFormError('Unable to verify template names right now. Try again in a moment.')
              return
            }
            lastNameCheckedRef.current = candidate.trim().toLowerCase()
            setNameCheckStatus('available')
            setNameError(null)
            updateName(candidate)
            setNameConflict(null)
            setStepIndex((prev) => Math.min(prev + 1, steps.length - 1))
            return
          }
          setNameCheckStatus('conflict')
          setNameConflict(null)
          setFormError('Unable to find a unique name. Please choose a different name.')
          return
        }

        while (attempt <= maxAttempts) {
          const candidate = buildAutoRenameCandidate(nameConflict.baseName, attempt)
          const result = await handleSubmit(nameConflict.intent, {
            nameOverride: candidate,
            suppressNameConflict: true,
            context: nameConflict.intent === 'activate' ? 'activate' : 'save_draft_exit',
          })
          if (result?.success) {
            setNameConflict(null)
            return
          }
          if (!result?.nameConflict) {
            return
          }
          attempt += 1
        }
        setNameConflict(null)
        setFormError('Unable to find a unique name. Please choose a different name.')
        setStepIndex(0)
      } finally {
        setIsAutoRenaming(false)
      }
    }, [handleSubmit, initialTemplate?.id, nameConflict, steps.length, updateName])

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

    async function handleSaveDraftAndExit(options?: SubmitOptions) {
      if (!canSaveDraft || isDraftActionDisabled) return
      setIsSavingDraftToExit(true)
      try {
        const result = await handleSubmit('save_draft', {
          context: 'save_draft_exit',
          ...options,
        })
        if (result.success) {
          toast.success('Evaluation Form Draft saved')
          setUnsavedPromptOpen(false)
          allowNavigationOnce(onCancel)
        }
      } finally {
        setIsSavingDraftToExit(false)
      }
    }

    async function handleSaveDraftAndLeave(options?: SubmitOptions) {
      if (!canSaveDraft || isDraftActionDisabled) return
      setIsSavingDraftToExit(true)
      try {
        const submitOptions: SubmitOptions = {
          context: 'save_draft_leave',
          ...options,
        }
        if (navigationGuard.isBlocked) {
          if (!submitOptions.skipBlankPromptCheck) {
            const effectiveQuestions = submitOptions.questionOverride ?? questions
            const blankPromptSummary = summarizeBlankQuestionPrompts(effectiveQuestions)
            if (blankPromptSummary.total > 0) {
              setBlankPromptDialog({
                context: 'save_draft_leave',
                intent: 'save_draft',
                nameOverride: submitOptions.nameOverride,
                suppressNameConflict: submitOptions.suppressNameConflict,
                total: blankPromptSummary.total,
                likert: blankPromptSummary.likert,
                openEnded: blankPromptSummary.openEnded,
              })
              setUnsavedPromptOpen(true)
              return
            }
          }
          setUnsavedPromptOpen(true)
          const proceeded = await navigationGuard.proceedAfterSave(async () => {
            const result = await handleSubmit('save_draft', {
              ...submitOptions,
              skipBlankPromptCheck: true,
            })
            if (!result.success) {
              throw new Error('save_draft_failed')
            }
          })
          if (proceeded) {
            toast.success('Evaluation Form Draft saved')
          }
          setUnsavedPromptOpen(false)
          return
        }
        const result = await handleSubmit('save_draft', {
          ...submitOptions,
        })
        if (result.success) {
          toast.success('Evaluation Form Draft saved')
          setUnsavedPromptOpen(false)
          allowNavigationOnce(onCancel)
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

    const eligibleCascadePeriods = useMemo(
      () => cascadeUsage?.periods.filter((period) => period.cascade_eligible) ?? [],
      [cascadeUsage],
    )
    const selectedCascadeCount = Object.keys(selectedCascadeTargets).length

    const maybeOpenAssignedCascadeReview = useCallback(async (): Promise<boolean> => {
      if (!shouldReviewAssignedCascade || !initialTemplate?.id || !onLoadAssignmentUsage) {
        return false
      }

      setCascadeReviewOpen(true)
      setCascadeUsageError(null)
      setFormError(null)
      setIsCascadeUsageLoading(true)
      try {
        const usage = await onLoadAssignmentUsage(initialTemplate.id)
        if (usage.periods.length === 0) {
          setCascadeReviewOpen(false)
          setCascadeUsage(null)
          setSelectedCascadeTargets({})
          return false
        }
        setCascadeUsage(usage)
        setSelectedCascadeTargets({})
        return true
      } catch {
        setCascadeUsage(null)
        setCascadeUsageError('Unable to load linked assignments. Please try again.')
        return true
      } finally {
        setIsCascadeUsageLoading(false)
      }
    }, [initialTemplate?.id, onLoadAssignmentUsage, shouldReviewAssignedCascade])

    async function handleActivateAndExit(options?: SubmitOptions) {
      if (isSubmitting || isImporting || isSavingDraftToExit) return
      if (!options?.assignmentCascade) {
        const reviewOpened = await maybeOpenAssignedCascadeReview()
        if (reviewOpened) {
          return false
        }
      }
      const result = await handleSubmit('activate', { context: 'activate', ...options })
      if (!result.success) {
        if (result.blockedByBlankPrompts) {
          return false
        }
        if (!result.handledError) {
          toast.error('Unable to save the template. Review the errors and try again.')
        }
        return false
      }
      const detail = result.detail
      if (detail && 'status' in detail && detail.status === 'draft') {
        toast.error('Template saved as Draft. Resolve the blockers before activating.')
        return false
      }
      const actionLabel = mode === 'create' ? 'created' : mode === 'import' ? 'imported' : 'updated'
      toast.success(`Evaluation form template ${actionLabel}.`)
      setCascadeReviewOpen(false)
      allowNavigationOnce(onCancel)
      return true
    }

    function toggleCascadeSelection(period: EvaluationTemplateUsagePeriod, checked: boolean) {
      if (!period.cascade_eligible) return
      setSelectedCascadeTargets((prev) => {
        const next = { ...prev }
        if (checked) {
          next[period.period_id] = period.period_version
        } else {
          delete next[period.period_id]
        }
        return next
      })
    }

    async function handleCascadeReviewConfirm() {
      const assignmentCascade =
        selectedCascadeCount > 0
          ? {
              mode: 'cascade_selected' as const,
              period_targets: Object.entries(selectedCascadeTargets).map(([periodId, version]) => ({
                period_id: Number(periodId),
                version,
              })),
            }
          : ({
              mode: 'keep_existing' as const,
            } satisfies NonNullable<TemplateUpsertPayload['assignment_cascade']>)

      await handleActivateAndExit({ assignmentCascade })
    }

    async function handleBlankPromptDialogRemoveAndContinue() {
      if (!blankPromptDialog) return
      const pendingAction = blankPromptDialog
      const sanitizedQuestions = questions.filter((question) => question.prompt.trim())
      setQuestions(sanitizedQuestions)
      setBlankPromptDialog(null)

      const sharedOptions: SubmitOptions = {
        nameOverride: pendingAction.nameOverride,
        suppressNameConflict: pendingAction.suppressNameConflict,
        questionOverride: sanitizedQuestions,
        skipBlankPromptCheck: true,
      }
      if (pendingAction.context === 'activate') {
        await handleActivateAndExit(sharedOptions)
        return
      }
      if (pendingAction.context === 'save_draft_leave') {
        await handleSaveDraftAndLeave(sharedOptions)
        return
      }
      await handleSaveDraftAndExit(sharedOptions)
    }

    function handleBlankPromptDialogContinueEditing() {
      setBlankPromptDialog(null)
    }

    useImperativeHandle(
      forwardedRef,
      () => ({
        requestExit: handleAttemptExit,
      }),
      [handleAttemptExit],
    )

    const currentStep = steps[stepIndex]
    const isStep1NameConflictBlocked =
      isImportMode &&
      stepIndex === 0 &&
      hasGeneratedPreview &&
      step1Status === 'analyzed' &&
      hasNameConflictWarning
    const isStep1ResolveDisabled =
      isPreviewing || isImporting || isAutoRenaming || nameCheckStatus === 'checking'
    const nextButtonLabel = isStep1NameConflictBlocked ? 'Resolve' : 'Next'
    const totalStepsLabel = steps.length
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border bg-card p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium leading-5 text-muted-foreground">
                Step {stepIndex + 1} of {totalStepsLabel}
              </p>
              <h2 className="text-3xl font-semibold tracking-tight">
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
            {isImportMode && stepIndex === 0 ? (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-10 w-10 rounded-full border-border/70 bg-background/90 shadow-sm hover:bg-background"
                  onClick={() => {
                    setStartingPointOpen(false)
                    setGuidelinesOpen(true)
                  }}
                  aria-label="Importing Guidelines & Tips"
                >
                  <HelpCircle className="h-5 w-5 text-primary" aria-hidden />
                </Button>
              </div>
            ) : null}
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

          <nav aria-label="Template steps" className="mt-4">
            <div className="flex flex-wrap gap-2">
              {steps.map((step, index) => {
                const isActive = index === stepIndex
                const canJump = canNavigateToStep(index)
                return (
                  <Button
                    key={step}
                    type="button"
                    variant="ghost"
                    size="sm"
                    className={cn(
                      'h-auto gap-2 rounded-full px-3 py-2 text-sm font-medium',
                      isActive
                        ? 'bg-primary/10 text-primary hover:bg-primary/15'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                    onClick={() => handleStepJump(index)}
                    disabled={!canJump}
                    aria-current={isActive ? 'step' : undefined}
                    aria-label={`Go to ${step} step`}
                  >
                    <span
                      className={cn(
                        'flex h-6 w-6 items-center justify-center rounded-full border text-xs font-semibold',
                        isActive
                          ? 'border-primary/30 bg-primary/15 text-primary'
                          : 'border-border/70 bg-background text-muted-foreground',
                      )}
                    >
                      {index + 1}
                    </span>
                    <span className="whitespace-nowrap">{step}</span>
                  </Button>
                )
              })}
            </div>
          </nav>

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
                              <p className="text-xs leading-5 text-muted-foreground">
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
                          className="text-sm leading-5 text-destructive"
                          aria-live="assertive"
                        >
                          {importError.message}
                        </p>
                      ) : null}
                    </div>
                    {isStep1Analyzing ? (
                      <div className="mt-10 mx-auto w-full max-w-sm space-y-2">
                        <div className="flex items-center justify-between text-sm text-muted-foreground">
                          <span>{analysisStepLabel ?? 'Analyzing…'}</span>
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
                          step1Status === 'analyzed'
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
                      <p className="text-sm leading-5 text-muted-foreground">
                        {step1Status === 'analyzed'
                          ? 'Review the detected fields, adjust if needed, then continue to the next step.'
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
                                <span className="block text-sm font-semibold">XLSX</span>
                                <span className="block text-xs leading-4 text-muted-foreground">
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
                                <span className="block text-sm font-semibold">CSV</span>
                                <span className="block text-xs leading-4 text-muted-foreground">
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
                                <span className="block text-sm font-semibold">DOCX</span>
                                <span className="block text-xs leading-4 text-muted-foreground">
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
                                <span className="block text-sm font-semibold">PDF</span>
                                <span className="block text-xs leading-4 text-muted-foreground">
                                  Fixed layout
                                </span>
                              </span>
                            </Button>
                          </div>
                        </div>
                      </PopoverContent>
                    </Popover>

                    {isStep1Editable ? (
                      <div className="rounded-lg bg-muted/10 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <h3 className="text-xl font-bold">Verify & Adjust</h3>
                          {step1Status === 'analyzed' ? (
                            <span className="text-sm font-medium text-emerald-700">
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
                                  ref={nameInputRef}
                                  value={name}
                                  onChange={(event) => updateName(event.target.value)}
                                  className={cn(
                                    'mt-2',
                                    nameError
                                      ? 'border-destructive focus-visible:ring-destructive'
                                      : '',
                                  )}
                                  aria-invalid={Boolean(nameError)}
                                />
                                {nameError ? (
                                  <p className="mt-2 text-sm leading-5 text-destructive">
                                    {nameError}
                                  </p>
                                ) : null}
                              </div>
                              <div>
                                <SelectField
                                  id="verify-intended-evaluator"
                                  label="Intended Evaluator"
                                  value={intendedEvaluator}
                                  onValueChange={(value) =>
                                    setIntendedEvaluator(value as typeof intendedEvaluator)
                                  }
                                  disabled={isAssignedTemplate}
                                  options={[
                                    { value: 'student', label: 'Students' },
                                    { value: 'department_head', label: 'Department Heads' },
                                    { value: 'shared', label: 'Shared' },
                                  ]}
                                  placeholder="Select an evaluator"
                                />
                              </div>
                              <div>
                                <SelectField
                                  id="verify-likert-scale"
                                  label="Likert Scale"
                                  value={likertScale}
                                  onValueChange={(value) =>
                                    setLikertScale(value as typeof likertScale)
                                  }
                                  options={[
                                    { value: '4_point', label: '4' },
                                    { value: '5_point', label: '5' },
                                    { value: '7_point', label: '7' },
                                  ]}
                                  placeholder="Select a scale"
                                />
                              </div>
                            </div>

                            {step1Status === 'analyzed' && hasReviewWarnings ? (
                              <ImportWarningPanel
                                summary={reviewWarningSummary}
                                warnings={reviewWarningDetails}
                                heading={reviewPanelHeading}
                                description={step1ReviewDescription}
                                listId={importWarningListId}
                                ariaLive="polite"
                              />
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                ) : (
                  <>
                    <div>
                      <Label htmlFor="template-name">Template name</Label>
                      <Input
                        id="template-name"
                        value={name}
                        ref={nameInputRef}
                        onChange={(event) => updateName(event.target.value)}
                        placeholder="e.g., Student Faculty Evaluation"
                        className={cn(
                          'mt-2',
                          nameError ? 'border-destructive focus-visible:ring-destructive' : '',
                        )}
                        aria-invalid={Boolean(nameError)}
                      />
                      {nameError ? (
                        <p className="mt-2 text-sm leading-5 text-destructive">{nameError}</p>
                      ) : null}
                    </div>
                    {hasReviewWarnings ? (
                      <ImportWarningPanel
                        summary={reviewWarningSummary}
                        warnings={reviewWarningDetails}
                        heading={reviewPanelHeading}
                        description={step1ReviewDescription}
                        listId={nameWarningListId}
                        ariaLive="polite"
                      />
                    ) : null}
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <SelectField
                          id="intended-evaluator"
                          label="Intended evaluator"
                          value={intendedEvaluator}
                          onValueChange={(value) =>
                            setIntendedEvaluator(value as typeof intendedEvaluator)
                          }
                          disabled={isAssignedTemplate}
                          options={[
                            { value: 'student', label: 'Students' },
                            { value: 'department_head', label: 'Department Heads' },
                            { value: 'shared', label: 'Shared' },
                          ]}
                          placeholder="Select an evaluator"
                        />
                        {isAssignedTemplate ? (
                          <p className="mt-2 text-sm leading-5 text-muted-foreground">
                            Audience can&apos;t be changed after this template is assigned.
                          </p>
                        ) : null}
                      </div>
                      <div>
                        <SelectField
                          id="likert-scale"
                          label="Likert scale"
                          value={likertScale}
                          onValueChange={(value) => setLikertScale(value as typeof likertScale)}
                          options={[
                            { value: '4_point', label: '4-point' },
                            { value: '5_point', label: '5-point' },
                            { value: '7_point', label: '7-point' },
                          ]}
                          placeholder="Select a scale"
                        />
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
                  <p className="text-sm leading-5 text-muted-foreground">
                    Maximum of {MAX_CRITERIA} criteria reached.
                  </p>
                ) : null}
                <div className="space-y-4">
                  {criteria.map((criterion, index) => {
                    const showLowWeightWarning =
                      Number.isFinite(criterion.weight) &&
                      criterion.weight > 0 &&
                      criterion.weight < MIN_CRITERION_WEIGHT_WARNING
                    return (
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
                                  placeholder={DEFAULT_CRITERION_TITLE_PLACEHOLDER}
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
                                {showLowWeightWarning ? (
                                  <p className="mt-2 text-sm leading-5 text-amber-700">
                                    Weights below {MIN_CRITERION_WEIGHT_WARNING}% are uncommon, but
                                    still allowed.
                                  </p>
                                ) : null}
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
                    )
                  })}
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
                    <p className="text-sm leading-5 text-muted-foreground">
                      Looks good. You can proceed once weights total 100%.
                    </p>
                  )}
                </div>
              </section>
            )}

            {stepIndex === likertStepIndex && (
              <section className="space-y-6">
                {combinedLikertErrors.length > 0 ? (
                  <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                    <p className="font-medium">Complete the missing question requirements:</p>
                    <ul className="mt-2 list-disc space-y-1 pl-5">
                      {combinedLikertErrors.map((error) => (
                        <li key={error}>{error}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Provide at least two rating questions per criterion (maximum of{' '}
                    {MAX_LIKERT_QUESTIONS} each). You’ll add optional open-ended prompts in the next
                    step.
                  </p>
                )}
                <div className="space-y-4">
                  {criteria.map((criterion) => {
                    const criterionQuestions = likertQuestionsByCriterion.get(criterion.key) ?? []
                    const likertLimitReached = criterionQuestions.length >= MAX_LIKERT_QUESTIONS
                    const criterionLabel = criterion.title.trim() || 'Untitled criterion'
                    return (
                      <div
                        key={criterion.key}
                        className="rounded-lg border border-border/70 bg-muted/20 p-3"
                      >
                        <div className="flex flex-col gap-2 border-b border-border/60 pb-2 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <h4 className="text-xl font-bold leading-tight">{criterionLabel}</h4>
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
                              <p className="text-sm leading-5 text-muted-foreground">
                                Maximum of {MAX_LIKERT_QUESTIONS} questions reached.
                              </p>
                            ) : null}
                          </div>
                        </div>

                        <div className="mt-2 divide-y">
                          {criterionQuestions.map((question, index) => {
                            const promptHasError =
                              touchedPromptKeys.has(question.key) &&
                              missingLikertPromptKeys.has(question.key)
                            return (
                              <div key={question.key} className="py-2">
                                <div className="flex items-start justify-between gap-3">
                                  <Label htmlFor={`${question.key}-prompt`} className="text-sm">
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
                                  onBlur={() => markPromptTouched(question.key)}
                                  className="mt-1"
                                  placeholder={DEFAULT_LIKERT_PROMPT_PLACEHOLDER}
                                  aria-invalid={promptHasError}
                                />
                                {promptHasError ? (
                                  <p className="mt-1 text-sm leading-5 text-destructive">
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
                                  <Label htmlFor={`${question.key}-required`} className="text-sm">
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
              </section>
            )}

            {stepIndex === openEndedStepIndex && (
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
                        <p className="text-sm leading-5 text-muted-foreground">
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
                      <p className="border-b border-border/60 px-4 py-2 text-sm leading-5 text-muted-foreground">
                        Maximum of {MAX_OPEN_ENDED} open-ended questions reached.
                      </p>
                    ) : null}

                    {openEndedQuestions.map((question, index) => {
                      return (
                        <div
                          key={question.key}
                          className={cn('p-4', index === 0 ? '' : 'border-t border-border/60')}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <Label htmlFor={`${question.key}-prompt`} className="text-sm">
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
                            placeholder={DEFAULT_OPEN_ENDED_PROMPT_PLACEHOLDER}
                          />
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
                            <Label htmlFor={`${question.key}-required`} className="text-sm">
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
                      <h3 className="text-xs font-medium leading-5 text-muted-foreground">
                        Template summary
                      </h3>
                    </div>
                    <dl className="grid gap-4 px-4 py-4 sm:grid-cols-3">
                      <div>
                        <dt className="text-xs font-medium leading-5 text-muted-foreground">
                          Template name
                        </dt>
                        <dd className="mt-1 text-sm text-foreground">
                          {name || 'Untitled template'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-medium leading-5 text-muted-foreground">
                          Intended evaluator
                        </dt>
                        <dd className="mt-1 text-sm capitalize text-foreground">
                          {intendedEvaluator.replace('_', ' ')}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-medium leading-5 text-muted-foreground">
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
                          <h3 className="text-base font-semibold tracking-tight text-foreground">
                            <span>{romanIndex}. </span>
                            <span>{criterionTitle}</span>
                            <span> ({criterion.weight}%)</span>
                          </h3>
                          {criterion.description ? (
                            <p className="mt-1 text-sm leading-5 text-muted-foreground">
                              {criterion.description}
                            </p>
                          ) : null}
                        </div>

                        <div className="divide-y">
                          {criterionQuestions.length > 0 ? (
                            criterionQuestions.map((question) => {
                              const prompt = question.prompt?.trim() || 'Likert question'
                              return (
                                <div key={question.key} className={templateLikertRowClass}>
                                  <div className="min-w-0 flex-1">
                                    <p className={cn(questionPromptClass, 'sm:pr-4')}>
                                      {prompt}
                                      {question.isRequired ? (
                                        <span className="text-destructive">*</span>
                                      ) : null}
                                    </p>
                                  </div>

                                  <div
                                    aria-hidden="true"
                                    className={templateLikertRowSpacerClass}
                                  />

                                  <div
                                    className={templateLikertOptionsClass}
                                    style={{
                                      gridTemplateColumns: `repeat(${likertScaleOptions.length}, minmax(0, 1fr))`,
                                    }}
                                    aria-hidden="true"
                                  >
                                    {likertScaleOptions.map((option) => (
                                      <div
                                        key={option.value}
                                        className="flex min-w-16 flex-col items-center text-center"
                                      >
                                        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-border text-sm font-semibold text-muted-foreground">
                                          {option.value}
                                        </div>
                                        <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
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
                              <p className="text-sm leading-5 text-muted-foreground">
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
                      <h3 className="text-base font-semibold tracking-tight text-foreground">
                        Open-Ended Questions
                      </h3>
                      <span className="text-xs leading-5 text-muted-foreground">
                        1–{MAX_OPEN_ENDED} Questions
                      </span>
                    </div>

                    <div className="divide-y">
                      {openEndedQuestions.length > 0 ? (
                        openEndedQuestions.map((question) => (
                          <div key={question.key} className="px-4 py-4">
                            <div className="flex items-start justify-between gap-4">
                              <p className={questionPromptClass}>
                                {question.prompt?.trim() || 'Open-ended question'}
                                {question.isRequired ? (
                                  <span className="text-destructive">*</span>
                                ) : null}
                              </p>
                              {!question.isRequired ? (
                                <span className="text-xs font-medium leading-5 text-muted-foreground">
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
                          <p className="text-sm leading-5 text-muted-foreground">
                            No open-ended prompts yet.
                          </p>
                        </div>
                      )}
                    </div>
                  </section>
                </section>
                {hasReviewWarnings ? (
                  <div className="space-y-3">
                    <ImportWarningPanel
                      summary={reviewWarningSummary}
                      warnings={reviewWarningDetails}
                      heading={reviewPanelHeading}
                      description={reviewPanelDescription}
                      listId={reviewWarningListId}
                      ariaLive="polite"
                      showAcknowledgement={shouldRequireImportAcknowledgement}
                      acknowledgeWarnings={acknowledgeWarnings}
                      onAcknowledgeChange={setAcknowledgeWarnings}
                    />
                    {hasOpenEndedWarning ? (
                      <p
                        className="text-sm leading-5 text-muted-foreground"
                        data-testid="open-ended-warning-helper"
                      >
                        Some items reference open-ended prompts. Review the “Open-ended questions”
                        section above.
                      </p>
                    ) : null}
                    {hasGeneralGroupingWarning ? (
                      <p
                        className="text-sm leading-5 text-muted-foreground"
                        data-testid="general-warning-helper-review"
                      >
                        Some items mention questions grouped under “General”. Review that section in
                        the criteria step.
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </section>
            )}
          </div>

          <div
            className={cn(
              'flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center',
              stepIndex === 0 ? 'mt-6' : 'mt-8',
              hasExitActions ? 'sm:justify-between' : 'sm:justify-end',
            )}
          >
            {hasExitActions ? (
              <div className="flex flex-wrap gap-2">
                {stepIndex === 0 ? (
                  <Button variant="outline" type="button" onClick={handleAttemptExit}>
                    Cancel
                  </Button>
                ) : null}
                {canSaveDraft ? (
                  <Button
                    variant="outline"
                    type="button"
                    onClick={() => {
                      void handleSaveDraftAndExit()
                    }}
                    disabled={isDraftActionDisabled}
                  >
                    {isSavingDraftToExit ? 'Saving draft…' : 'Save as draft and exit'}
                  </Button>
                ) : null}
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {stepIndex > 0 ? (
                <Button variant="outline" onClick={goToPreviousStep} type="button">
                  Back
                </Button>
              ) : null}
              {stepIndex < steps.length - 1 ? (
                <Button
                  onClick={isStep1NameConflictBlocked ? openStep1NameConflictDialog : goToNextStep}
                  type="button"
                  disabled={
                    stepIndex === 0
                      ? isStep1NameConflictBlocked
                        ? isStep1ResolveDisabled
                        : !canProceedFromFirstStep || isPreviewing || isImporting
                      : stepIndex === criteriaStepIndex
                        ? !canProceedFromCriteria
                        : stepIndex === likertStepIndex
                          ? !canProceedFromLikert
                          : stepIndex === openEndedStepIndex
                            ? !canProceedFromOpenEnded
                            : false
                  }
                >
                  {nextButtonLabel}
                </Button>
              ) : (
                <Button
                  type="button"
                  onClick={() => {
                    void handleActivateAndExit()
                  }}
                  disabled={
                    isSubmitting ||
                    isImporting ||
                    isSavingDraftToExit ||
                    (shouldRequireImportAcknowledgement && !acknowledgeWarnings)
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
                <p className="text-xs font-medium leading-5 text-muted-foreground">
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
                <p className="text-xs font-medium leading-5 text-muted-foreground">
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

        <Dialog open={cascadeReviewOpen} onOpenChange={setCascadeReviewOpen}>
          <DialogContent className="sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>Review linked assignments</DialogTitle>
              <DialogDescription>
                Choose which scheduled assignments should use the new version. The others keep their
                current version.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3">
              {isCascadeUsageLoading ? (
                <div className="rounded-lg border border-dashed border-border/80 bg-muted/20 p-4 text-sm text-muted-foreground">
                  Loading linked assignments…
                </div>
              ) : null}

              {cascadeUsageError ? (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
                  <span>{cascadeUsageError}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      void maybeOpenAssignedCascadeReview()
                    }}
                  >
                    Retry
                  </Button>
                </div>
              ) : null}

              {formError && !isCascadeUsageLoading ? (
                <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
                  {formError}
                </div>
              ) : null}

              {cascadeUsage && !isCascadeUsageLoading ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/20 px-4 py-3 text-sm">
                    <div>
                      <p className="font-medium">
                        {eligibleCascadePeriods.length} assignment
                        {eligibleCascadePeriods.length === 1 ? '' : 's'} can use the new version
                      </p>
                      <p className="text-muted-foreground">{selectedCascadeCount} selected.</p>
                    </div>
                    <p className="text-muted-foreground">
                      {cascadeUsage.active_count + cascadeUsage.scheduled_count} assignment
                      {cascadeUsage.active_count + cascadeUsage.scheduled_count === 1
                        ? ''
                        : 's'}{' '}
                      using this template
                    </p>
                  </div>

                  <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
                    {cascadeUsage.periods.map((period) => {
                      const isSelected = period.period_id in selectedCascadeTargets
                      return (
                        <label
                          key={period.period_id}
                          className={cn(
                            'block rounded-lg border px-4 py-3',
                            period.cascade_eligible
                              ? 'cursor-pointer border-border bg-background'
                              : 'border-border/70 bg-muted/20',
                          )}
                        >
                          <div className="flex items-start gap-3">
                            <Checkbox
                              checked={isSelected}
                              onChange={(event) =>
                                toggleCascadeSelection(period, event.target.checked)
                              }
                              disabled={!period.cascade_eligible}
                              aria-label={`Select assignment ${period.period_id}`}
                            />
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="font-medium text-foreground">
                                  {period.school_year_label} • {period.semester}
                                </p>
                                <span className="text-sm text-muted-foreground">
                                  {formatAssessmentPeriodLabel(period.assessment_period)} •{' '}
                                  {period.modality_label}
                                </span>
                              </div>
                              <p className="text-sm text-muted-foreground">
                                {formatCascadeWindow(period.start_at, period.end_at)}
                              </p>
                              <p className="text-sm text-muted-foreground">
                                Used by {formatCascadeRoleLabel(period.affected_roles)} • Using{' '}
                                version {period.pinned_template_version_number}
                              </p>
                              {period.cascade_eligible ? (
                                <p className="text-xs leading-5 text-muted-foreground">
                                  Select to use the new version here.
                                </p>
                              ) : (
                                <p className="text-xs leading-5 text-amber-700">
                                  {period.cascade_lock_message ??
                                    'This assignment keeps its current version.'}
                                </p>
                              )}
                            </div>
                          </div>
                        </label>
                      )
                    })}
                  </div>
                </>
              ) : null}
            </div>

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setCascadeReviewOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => {
                  void handleCascadeReviewConfirm()
                }}
                disabled={
                  isSubmitting || isImporting || isSavingDraftToExit || isCascadeUsageLoading
                }
              >
                {selectedCascadeCount > 0
                  ? 'Save with selected assignments'
                  : 'Save and keep current versions'}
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
        <Dialog
          open={Boolean(nameConflict)}
          onOpenChange={(open) => {
            if (!open) {
              setNameConflict(null)
            }
          }}
        >
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Template name already exists</DialogTitle>
              <DialogDescription>
                A template named{' '}
                <span className="font-semibold text-foreground">
                  {name.trim() || 'Untitled template'}
                </span>{' '}
                already exists. To keep names unique, you can save this as{' '}
                <span className="font-semibold text-foreground">{nameConflictSuggestion}</span>{' '}
                instead.
              </DialogDescription>
            </DialogHeader>
            <div className="rounded-lg border border-border/70 bg-muted/30 p-3 text-sm text-foreground">
              <p className="text-xs font-medium leading-5 text-muted-foreground">Suggested name</p>
              <p className="mt-1 font-semibold">{nameConflictSuggestion}</p>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={handleNameConflictEdit}>
                Edit name
              </Button>
              <Button
                type="button"
                onClick={handleNameConflictAutoRename}
                disabled={isAutoRenaming}
              >
                {isAutoRenaming ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                    Renaming…
                  </>
                ) : (
                  nameConflictPrimaryActionLabel
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog
          open={Boolean(blankPromptDialog)}
          onOpenChange={(open) => {
            if (!open) {
              handleBlankPromptDialogContinueEditing()
            }
          }}
        >
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Remove blank question entries?</DialogTitle>
              <DialogDescription>
                {blankPromptDialog ? (
                  <>
                    We found{' '}
                    <span className="font-semibold text-foreground">{blankPromptDialog.total}</span>{' '}
                    question entries without a prompt. Remove them to continue, or keep editing and
                    enter prompts.
                  </>
                ) : null}
              </DialogDescription>
            </DialogHeader>
            {blankPromptDialog ? (
              <ul className="space-y-1 rounded-lg border border-border/70 bg-muted/30 p-3 text-sm text-foreground">
                {blankPromptDialog.likert > 0 ? (
                  <li>
                    {blankPromptDialog.likert} blank rating question
                    {blankPromptDialog.likert === 1 ? '' : 's'}
                  </li>
                ) : null}
                {blankPromptDialog.openEnded > 0 ? (
                  <li>
                    {blankPromptDialog.openEnded} blank open-ended question
                    {blankPromptDialog.openEnded === 1 ? '' : 's'}
                  </li>
                ) : null}
              </ul>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={handleBlankPromptDialogContinueEditing}
              >
                Continue editing
              </Button>
              <Button type="button" onClick={handleBlankPromptDialogRemoveAndContinue}>
                Remove blank entries and continue
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <UnsavedChangesDialog
          open={unsavedPromptOpen || navigationGuard.isBlocked}
          onOpenChange={handleUnsavedPromptOpenChange}
          title="Leave the template builder?"
          description="You have unsaved changes. Save them as a draft or leave without saving to discard your edits. Your progress will be preserved only if you save a draft."
          continueLabel="Continue editing"
          saveLabel="Save as Draft"
          savingLabel="Saving draft…"
          leaveLabel="Discard Changes"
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
