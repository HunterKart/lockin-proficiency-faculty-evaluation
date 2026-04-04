import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, LayoutDashboard } from 'lucide-react'
import { toast } from 'sonner'

import type {
  EvaluationDraftResponseInput,
  EvaluationDraftState,
  EvaluationDraftUpsertRequest,
  EvaluationExecutionRole,
  EvaluationQuestionSnapshot,
  EvaluationSubmitRequest,
  EvaluationTemplateSnapshot,
} from '@/api/evaluations/execution'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { Textarea } from '@/components/ui/textarea'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AutosaveStatus } from '@/features/evaluations/components/AutosaveStatus'
import {
  clearDraftShadow,
  loadDraftShadow,
  saveDraftShadow,
} from '@/features/evaluations/components/draft-shadow'
import { EvaluationIntegrityWarningDialog } from '@/features/evaluations/components/EvaluationIntegrityWarningDialog'
import {
  EvaluationLikertChoiceGrid,
  EvaluationLikertScaleHeader,
} from '@/features/evaluations/components/EvaluationLikertMatrix'
import { EvaluationReviewSummaryBar } from '@/features/evaluations/components/EvaluationReviewSummaryBar'
import { OpenEndedCharacterCounter } from '@/features/evaluations/components/OpenEndedCharacterCounter'
import {
  detectEvaluationIntegrityIssues,
  getPrimaryIntegrityTarget,
  type EvaluationIntegrityIssue,
  type EvaluationIntegrityIssueCode,
  type EvaluationIntegrityTarget,
} from '@/features/evaluations/components/evaluation-integrity'
import { formatEvaluationExecutionError } from '@/features/evaluations/components/execution-error'
import { getLikertScaleOptions } from '@/features/evaluations/components/likert-options'
import { useAutosaveStatus } from '@/features/evaluations/components/useAutosaveStatus'
import { cn } from '@/lib/utils'

export type FacultyEvaluationProfileField = {
  label: string
  value: string
}

type FacultyEvaluationFormProps = {
  evaluationId: number
  evaluatorRole: EvaluationExecutionRole
  facultyName: string
  profileFields: FacultyEvaluationProfileField[]
  template: EvaluationTemplateSnapshot
  initialDraft?: EvaluationDraftState | null
  canSubmit?: boolean
  onBack: () => void
  onSubmitSuccess: () => void
  onSaveDraft: (payload: EvaluationDraftUpsertRequest) => Promise<EvaluationDraftState>
  onSubmitEvaluation: (payload: EvaluationSubmitRequest) => Promise<void>
  onPendingChangesChange?: (hasPendingChanges: boolean) => void
}

type OpenEndedValidationIssue = 'required' | 'minimum_characters' | 'maximum_characters'

type LikertQuestionGroup = {
  key: string
  title: string
  questions: EvaluationQuestionSnapshot[]
}

const MIN_REQUIRED_OPEN_ENDED_CHARACTERS = 30
const MAX_OPEN_ENDED_CHARACTERS = 2000

function getOpenEndedValidationIssue(
  question: EvaluationQuestionSnapshot,
  value: string,
): OpenEndedValidationIssue | null {
  if (!question.is_required && value.trim().length === 0) {
    return null
  }

  if (question.is_required && value.trim().length === 0) {
    return 'required'
  }

  if (question.is_required && value.length < MIN_REQUIRED_OPEN_ENDED_CHARACTERS) {
    return 'minimum_characters'
  }

  if (value.length > MAX_OPEN_ENDED_CHARACTERS) {
    return 'maximum_characters'
  }

  return null
}

function haveSameIssueCodes(
  left: EvaluationIntegrityIssue[],
  right: EvaluationIntegrityIssue[],
): boolean {
  return (
    left.length === right.length && left.every((issue, index) => issue.code === right[index]?.code)
  )
}

function buildLikertGroups(template: EvaluationTemplateSnapshot): LikertQuestionGroup[] {
  const groups = new Map<string, LikertQuestionGroup>()

  const likertQuestions = [...template.questions]
    .filter((question) => question.type === 'likert')
    .sort((left, right) => left.order_index - right.order_index)

  likertQuestions.forEach((question, index) => {
    const key =
      question.criterion_id != null
        ? `criterion-${question.criterion_id}`
        : `group-${question.id}-${index + 1}`
    const existing = groups.get(key)
    if (existing) {
      existing.questions.push(question)
      return
    }

    groups.set(key, {
      key,
      title: question.criterion_title?.trim() || `Criterion ${groups.size + 1}`,
      questions: [question],
    })
  })

  return Array.from(groups.values())
}

function getDraftTimestamp(value?: string | null): number | null {
  if (!value) {
    return null
  }
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function FacultyEvaluationForm({
  evaluationId,
  evaluatorRole,
  facultyName,
  profileFields,
  template,
  initialDraft = null,
  canSubmit = true,
  onBack,
  onSubmitSuccess,
  onSaveDraft,
  onSubmitEvaluation,
  onPendingChangesChange,
}: FacultyEvaluationFormProps) {
  const likertGroups = useMemo(() => buildLikertGroups(template), [template])
  const likertQuestions = useMemo(
    () =>
      [...template.questions]
        .filter((question) => question.type === 'likert')
        .sort((left, right) => left.order_index - right.order_index),
    [template],
  )
  const openEndedQuestions = useMemo(
    () =>
      [...template.questions]
        .filter((question) => question.type === 'open_ended')
        .sort((left, right) => left.order_index - right.order_index),
    [template],
  )
  const likertScaleOptions = useMemo(() => getLikertScaleOptions(template.likert_scale), [template])

  const latestShadow = useMemo(
    () => loadDraftShadow(evaluatorRole, evaluationId),
    [evaluationId, evaluatorRole],
  )

  const hydratedDraft = useMemo(() => {
    const serverSavedAt = getDraftTimestamp(initialDraft?.draft_saved_at)
    const shadowSavedAt = getDraftTimestamp(latestShadow?.savedAt)

    if (shadowSavedAt != null && (serverSavedAt == null || shadowSavedAt > serverSavedAt)) {
      return {
        source: 'shadow' as const,
        responses: latestShadow?.responses ?? [],
        startedAt: latestShadow?.startedAt ?? null,
        savedAt: latestShadow?.savedAt ?? null,
      }
    }

    return {
      source: 'server' as const,
      responses: initialDraft?.responses ?? [],
      startedAt: initialDraft?.started_at ?? null,
      savedAt: initialDraft?.draft_saved_at ?? null,
    }
  }, [
    initialDraft?.draft_saved_at,
    initialDraft?.responses,
    initialDraft?.started_at,
    latestShadow,
  ])

  const [likertAnswers, setLikertAnswers] = useState<Record<number, number>>({})
  const [openResponses, setOpenResponses] = useState<Record<number, string>>({})
  const [step, setStep] = useState<1 | 2>(1)
  const [showSuccessModal, setShowSuccessModal] = useState(false)
  const [showIntegrityWarningModal, setShowIntegrityWarningModal] = useState(false)
  const [showWarningBanner, setShowWarningBanner] = useState(false)
  const [hasAttemptedRatingsNext, setHasAttemptedRatingsNext] = useState(false)
  const [integrityIssues, setIntegrityIssues] = useState<EvaluationIntegrityIssue[]>([])
  const [openEndedErrors, setOpenEndedErrors] = useState<
    Record<number, OpenEndedValidationIssue | null>
  >({})
  const [touchedOpenEndedIds, setTouchedOpenEndedIds] = useState<Record<number, boolean>>({})
  const [hasAttemptedOpenEndedSubmit, setHasAttemptedOpenEndedSubmit] = useState(false)
  const [acknowledgedIssueCodes, setAcknowledgedIssueCodes] = useState<
    EvaluationIntegrityIssueCode[]
  >([])
  const [reviewIssueCodes, setReviewIssueCodes] = useState<EvaluationIntegrityIssueCode[]>([])
  const [isSubmitted, setIsSubmitted] = useState(false)
  const [countdown, setCountdown] = useState(3)

  const evaluationStartedAtRef = useRef<number | null>(null)
  const headerRef = useRef<HTMLDivElement | null>(null)
  const ratingsSectionRef = useRef<HTMLDivElement | null>(null)
  const commentsSectionRef = useRef<HTMLDivElement | null>(null)
  const pendingScrollTargetRef = useRef<EvaluationIntegrityTarget | null>(null)
  const criterionCardRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const openEndedTextareaRefs = useRef<Record<number, HTMLTextAreaElement | null>>({})
  const likertAnswersRef = useRef<Record<number, number>>({})
  const openResponsesRef = useRef<Record<number, string>>({})
  const shadowSyncKeyRef = useRef<string | null>(null)
  const hydratedDraftRef = useRef(hydratedDraft)
  const openEndedQuestionsRef = useRef(openEndedQuestions)

  useEffect(() => {
    likertAnswersRef.current = likertAnswers
  }, [likertAnswers])

  useEffect(() => {
    openResponsesRef.current = openResponses
  }, [openResponses])

  useEffect(() => {
    hydratedDraftRef.current = hydratedDraft
  }, [hydratedDraft])

  useEffect(() => {
    openEndedQuestionsRef.current = openEndedQuestions
  }, [openEndedQuestions])

  useEffect(() => {
    const nextLikert: Record<number, number> = {}
    const nextOpen: Record<number, string> = {}
    const nextHydratedDraft = hydratedDraftRef.current
    const nextOpenEndedQuestions = openEndedQuestionsRef.current

    nextHydratedDraft.responses.forEach((response) => {
      if (typeof response.likert_value === 'number') {
        nextLikert[response.question_id] = response.likert_value
      }
      if (typeof response.text_value === 'string') {
        nextOpen[response.question_id] = response.text_value
      }
    })

    setLikertAnswers(nextLikert)
    setOpenResponses(nextOpen)
    setStep(1)
    setShowSuccessModal(false)
    setShowIntegrityWarningModal(false)
    setShowWarningBanner(false)
    setHasAttemptedRatingsNext(false)
    setIntegrityIssues([])
    setTouchedOpenEndedIds({})
    setHasAttemptedOpenEndedSubmit(false)
    setAcknowledgedIssueCodes([])
    setReviewIssueCodes([])
    setIsSubmitted(false)
    setCountdown(3)
    setOpenEndedErrors(
      Object.fromEntries(
        nextOpenEndedQuestions.map((question) => [
          question.id,
          getOpenEndedValidationIssue(question, nextOpen[question.id] ?? ''),
        ]),
      ),
    )

    evaluationStartedAtRef.current = nextHydratedDraft.startedAt
      ? Date.parse(nextHydratedDraft.startedAt)
      : null
    shadowSyncKeyRef.current = null
  }, [evaluationId])

  const requiredLikertIds = useMemo(
    () => likertQuestions.filter((question) => question.is_required).map((question) => question.id),
    [likertQuestions],
  )
  const requiredOpenEndedIds = useMemo(
    () =>
      openEndedQuestions.filter((question) => question.is_required).map((question) => question.id),
    [openEndedQuestions],
  )

  const answeredRequiredLikertCount = requiredLikertIds.reduce((total, questionId) => {
    return typeof likertAnswers[questionId] === 'number' ? total + 1 : total
  }, 0)

  const answeredRequiredOpenEndedCount = requiredOpenEndedIds.reduce((total, questionId) => {
    const question = openEndedQuestions.find((item) => item.id === questionId)
    if (!question) {
      return total
    }
    return getOpenEndedValidationIssue(question, openResponses[questionId] ?? '') === null
      ? total + 1
      : total
  }, 0)

  const totalRequiredQuestionCount = requiredLikertIds.length + requiredOpenEndedIds.length
  const totalAnsweredRequiredCount = answeredRequiredLikertCount + answeredRequiredOpenEndedCount
  const progress =
    totalRequiredQuestionCount > 0
      ? Math.min(100, Math.round((totalAnsweredRequiredCount / totalRequiredQuestionCount) * 100))
      : 100

  const profileGridColumnsClass =
    profileFields.length >= 3
      ? 'sm:grid-cols-3'
      : profileFields.length === 2
        ? 'sm:grid-cols-2'
        : 'sm:grid-cols-1'

  const activeReviewIssues = integrityIssues.filter((issue) =>
    reviewIssueCodes.includes(issue.code),
  )
  const hasIdenticalRatingsReview = reviewIssueCodes.includes('identical_ratings')
  const hasRatingCommentMismatchReview = reviewIssueCodes.includes('rating_comment_mismatch')
  const repetitiveRatingSectionKeys = useMemo(() => {
    const issue = integrityIssues.find((item) => item.code === 'identical_ratings')
    return new Set(issue?.sectionKeys ?? [])
  }, [integrityIssues])

  const missingRequiredLikertIds = requiredLikertIds.filter(
    (questionId) => typeof likertAnswers[questionId] !== 'number',
  )

  const buildResponseArray = useCallback(
    ({
      likertMap,
      openMap,
    }: {
      likertMap: Record<number, number>
      openMap: Record<number, string>
    }): EvaluationDraftResponseInput[] => {
      const responses: EvaluationDraftResponseInput[] = []
      template.questions
        .slice()
        .sort((left, right) => left.order_index - right.order_index)
        .forEach((question) => {
          if (question.type === 'likert') {
            const value = likertMap[question.id]
            if (typeof value === 'number') {
              responses.push({ question_id: question.id, likert_value: value })
            }
            return
          }

          const textValue = openMap[question.id] ?? ''
          if (!question.is_required && textValue.trim().length === 0) {
            return
          }

          responses.push({ question_id: question.id, text_value: textValue })
        })
      return responses
    },
    [template.questions],
  )

  const persistShadow = useCallback(
    ({
      likertMap,
      openMap,
      savedAt,
    }: {
      likertMap: Record<number, number>
      openMap: Record<number, string>
      savedAt: string
    }) => {
      const responses = buildResponseArray({ likertMap, openMap })
      if (responses.length === 0 && evaluationStartedAtRef.current == null) {
        clearDraftShadow(evaluatorRole, evaluationId)
        return
      }

      saveDraftShadow({
        role: evaluatorRole,
        evaluationId,
        responses,
        progressPct: progress,
        startedAt:
          evaluationStartedAtRef.current != null
            ? new Date(evaluationStartedAtRef.current).toISOString()
            : null,
        savedAt,
      })
    },
    [buildResponseArray, evaluationId, evaluatorRole, progress],
  )

  const saveDraftToServer = useCallback(async () => {
    const payload: EvaluationDraftUpsertRequest = {
      started_at:
        evaluationStartedAtRef.current != null
          ? new Date(evaluationStartedAtRef.current).toISOString()
          : null,
      responses: buildResponseArray({
        likertMap: likertAnswersRef.current,
        openMap: openResponsesRef.current,
      }),
      progress_pct: progress,
    }
    const draftState = await onSaveDraft(payload)
    persistShadow({
      likertMap: likertAnswersRef.current,
      openMap: openResponsesRef.current,
      savedAt: draftState.draft_saved_at,
    })
    return draftState.draft_saved_at
  }, [buildResponseArray, onSaveDraft, persistShadow, progress])

  const {
    phase,
    lastSavedAt,
    errorReason,
    errorMessage,
    isOnline,
    markDirty,
    retrySave,
    flushSave,
  } = useAutosaveStatus({
    debounceMs: 850,
    saveDelayMs: 250,
    initialLastSavedAt: getDraftTimestamp(hydratedDraft.savedAt),
    onSave: saveDraftToServer,
  })

  const hasPendingChanges = !isSubmitted && phase !== 'saved'

  useEffect(() => {
    onPendingChangesChange?.(hasPendingChanges)
  }, [hasPendingChanges, onPendingChangesChange])

  useEffect(() => {
    return () => {
      onPendingChangesChange?.(false)
    }
  }, [onPendingChangesChange])

  useEffect(() => {
    if (hydratedDraft.source !== 'shadow' || !hydratedDraft.savedAt) {
      return
    }
    const syncKey = `${evaluationId}:${hydratedDraft.savedAt}`
    if (shadowSyncKeyRef.current === syncKey) {
      return
    }
    shadowSyncKeyRef.current = syncKey
    markDirty()
  }, [evaluationId, hydratedDraft.savedAt, hydratedDraft.source, markDirty])

  useEffect(() => {
    if (!showSuccessModal || countdown <= 0) {
      return undefined
    }

    const timer = setTimeout(() => setCountdown((previous) => previous - 1), 1000)
    return () => clearTimeout(timer)
  }, [countdown, showSuccessModal])

  useEffect(() => {
    if (showSuccessModal && countdown === 0) {
      onSubmitSuccess()
    }
  }, [countdown, onSubmitSuccess, showSuccessModal])

  const collectCurrentIntegrityIssues = useCallback(() => {
    return detectEvaluationIntegrityIssues({
      startedAtMs: evaluationStartedAtRef.current ?? Date.now(),
      submittedAtMs: Date.now(),
      ratings: Object.values(likertAnswers),
      sections: likertGroups.map((group) => ({
        key: group.key,
        ratings: group.questions
          .map((question) => likertAnswers[question.id])
          .filter((value): value is number => typeof value === 'number'),
      })),
      comments: openEndedQuestions.map((question) => openResponses[question.id] ?? ''),
      ratingQuestionCount: likertQuestions.length,
      requiredOpenQuestionCount: openEndedQuestions.filter((question) => question.is_required)
        .length,
      optionalOpenQuestionCount: openEndedQuestions.filter((question) => !question.is_required)
        .length,
    })
  }, [likertAnswers, likertGroups, likertQuestions.length, openEndedQuestions, openResponses])

  const markEvaluationStarted = useCallback(() => {
    if (evaluationStartedAtRef.current !== null) {
      return
    }

    evaluationStartedAtRef.current = Date.now()
  }, [])

  const getUndismissedIntegrityIssues = useCallback(() => {
    const dismissedCodes = new Set(acknowledgedIssueCodes)
    return collectCurrentIntegrityIssues().filter((issue) => !dismissedCodes.has(issue.code))
  }, [acknowledgedIssueCodes, collectCurrentIntegrityIssues])

  const validateOpenEndedQuestions = useCallback(() => {
    const nextErrors: Record<number, OpenEndedValidationIssue | null> = {}
    let isValid = true

    openEndedQuestions.forEach((question) => {
      const nextIssue = getOpenEndedValidationIssue(question, openResponses[question.id] ?? '')
      nextErrors[question.id] = nextIssue
      if (nextIssue) {
        isValid = false
      }
    })

    setOpenEndedErrors(nextErrors)
    return { isValid }
  }, [openEndedQuestions, openResponses])

  const focusFirstInvalidOpenEndedField = useCallback(() => {
    const invalidQuestion = openEndedQuestions.find(
      (question) =>
        getOpenEndedValidationIssue(question, openResponsesRef.current[question.id] ?? '') !== null,
    )
    if (!invalidQuestion) {
      return
    }

    const textarea = openEndedTextareaRefs.current[invalidQuestion.id]
    textarea?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    requestAnimationFrame(() => textarea?.focus())
  }, [openEndedQuestions])

  const runScrollToTarget = useCallback((target: EvaluationIntegrityTarget) => {
    const targetElement =
      target === 'ratings'
        ? ratingsSectionRef.current
        : target === 'comments'
          ? commentsSectionRef.current
          : headerRef.current

    targetElement?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  const scrollToIssueTarget = useCallback(
    (target: EvaluationIntegrityTarget) => {
      if (target === 'ratings' && step !== 1) {
        pendingScrollTargetRef.current = target
        setStep(1)
        return
      }

      if (target === 'comments' && step !== 2) {
        pendingScrollTargetRef.current = target
        setStep(2)
        return
      }

      requestAnimationFrame(() => runScrollToTarget(target))
    },
    [runScrollToTarget, step],
  )

  useEffect(() => {
    const pendingTarget = pendingScrollTargetRef.current
    if (!pendingTarget) {
      return
    }

    if (
      (pendingTarget === 'ratings' && step !== 1) ||
      (pendingTarget === 'comments' && step !== 2)
    ) {
      return
    }

    pendingScrollTargetRef.current = null
    requestAnimationFrame(() => runScrollToTarget(pendingTarget))
  }, [runScrollToTarget, step])

  useEffect(() => {
    if (!showWarningBanner && reviewIssueCodes.length === 0) {
      return
    }

    const currentIssues = getUndismissedIntegrityIssues()
    if (!haveSameIssueCodes(currentIssues, integrityIssues)) {
      setIntegrityIssues(currentIssues)
    }

    const currentIssueCodes = new Set(currentIssues.map((issue) => issue.code))
    const remainingCodes = reviewIssueCodes.filter((code) => currentIssueCodes.has(code))
    if (remainingCodes.length !== reviewIssueCodes.length) {
      setReviewIssueCodes(remainingCodes)
    }

    if (currentIssues.length === 0) {
      setShowWarningBanner(false)
      if (reviewIssueCodes.length > 0) {
        setReviewIssueCodes([])
      }
    }
  }, [getUndismissedIntegrityIssues, integrityIssues, reviewIssueCodes, showWarningBanner])

  const handleLikertSelect = useCallback(
    (questionId: string, value: number) => {
      const numericQuestionId = Number(questionId)
      if (likertAnswersRef.current[numericQuestionId] === value) {
        return
      }

      markEvaluationStarted()
      const nextLikert = { ...likertAnswersRef.current, [numericQuestionId]: value }
      setLikertAnswers(nextLikert)
      persistShadow({
        likertMap: nextLikert,
        openMap: openResponsesRef.current,
        savedAt: new Date().toISOString(),
      })
      markDirty()
    },
    [markDirty, markEvaluationStarted, persistShadow],
  )

  function handleOpenResponseChange(question: EvaluationQuestionSnapshot, value: string) {
    if (openResponsesRef.current[question.id] === value) {
      return
    }

    markEvaluationStarted()
    const nextOpen = { ...openResponsesRef.current, [question.id]: value }
    setOpenResponses(nextOpen)
    persistShadow({
      likertMap: likertAnswersRef.current,
      openMap: nextOpen,
      savedAt: new Date().toISOString(),
    })
    markDirty()

    setOpenEndedErrors((previous) => {
      const nextIssue = getOpenEndedValidationIssue(question, value)
      return previous[question.id] === nextIssue
        ? previous
        : { ...previous, [question.id]: nextIssue }
    })
  }

  function handleOpenResponseBlur(question: EvaluationQuestionSnapshot) {
    setTouchedOpenEndedIds((previous) => ({ ...previous, [question.id]: true }))
    setOpenEndedErrors((previous) => ({
      ...previous,
      [question.id]: getOpenEndedValidationIssue(
        question,
        openResponsesRef.current[question.id] ?? '',
      ),
    }))
  }

  async function submitEvaluation() {
    const didSave = await flushSave()
    if (!didSave) {
      toast.error('Draft sync failed. Retry saving before submitting.')
      return
    }

    const payload: EvaluationSubmitRequest = {
      started_at:
        evaluationStartedAtRef.current != null
          ? new Date(evaluationStartedAtRef.current).toISOString()
          : null,
      responses: buildResponseArray({
        likertMap: likertAnswersRef.current,
        openMap: openResponsesRef.current,
      }),
    }

    try {
      await onSubmitEvaluation(payload)
      clearDraftShadow(evaluatorRole, evaluationId)
      setCountdown(3)
      setShowWarningBanner(false)
      setShowIntegrityWarningModal(false)
      setHasAttemptedRatingsNext(false)
      setOpenEndedErrors({})
      setTouchedOpenEndedIds({})
      setHasAttemptedOpenEndedSubmit(false)
      setAcknowledgedIssueCodes([])
      setReviewIssueCodes([])
      setIntegrityIssues([])
      setIsSubmitted(true)
      setShowSuccessModal(true)
    } catch (error) {
      toast.error(formatEvaluationExecutionError(error, 'Unable to submit evaluation right now.'))
    }
  }

  function handleNextStep() {
    setHasAttemptedRatingsNext(true)

    if (missingRequiredLikertIds.length > 0) {
      const firstMissingQuestionId = missingRequiredLikertIds[0]
      const firstMissingCard = criterionCardRefs.current[String(firstMissingQuestionId)]
      firstMissingCard?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }

    setStep(2)
    requestAnimationFrame(() => {
      commentsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  async function handleSubmitFromOpenEnded() {
    setHasAttemptedOpenEndedSubmit(true)

    const validationResult = validateOpenEndedQuestions()
    if (!validationResult.isValid) {
      focusFirstInvalidOpenEndedField()
      return
    }

    const detectedIssues = getUndismissedIntegrityIssues()
    if (detectedIssues.length > 0) {
      setIntegrityIssues(detectedIssues)
      setShowIntegrityWarningModal(true)
      setShowWarningBanner(false)
      return
    }

    await submitEvaluation()
  }

  async function handlePrimaryAction() {
    if (step === 1) {
      handleNextStep()
      return
    }

    await handleSubmitFromOpenEnded()
  }

  async function handleSubmitAnyway() {
    await submitEvaluation()
  }

  function handleReviewAnswers() {
    if (integrityIssues.length === 0) {
      return
    }

    pendingScrollTargetRef.current = 'ratings'
    setStep(1)
    setShowIntegrityWarningModal(false)
    setShowWarningBanner(true)
    setReviewIssueCodes(integrityIssues.map((issue) => issue.code))
  }

  function handleReviewQuestions() {
    if (reviewIssueCodes.length === 0) {
      return
    }

    scrollToIssueTarget(getPrimaryIntegrityTarget(integrityIssues))
  }

  function handleDismissWarning() {
    setShowIntegrityWarningModal(false)
    const issueCodes = integrityIssues.map((issue) => issue.code)
    if (issueCodes.length > 0) {
      setAcknowledgedIssueCodes((previousCodes) => {
        const nextCodes = new Set(previousCodes)
        issueCodes.forEach((code) => nextCodes.add(code))
        return Array.from(nextCodes)
      })
    }

    setShowWarningBanner(false)
    setReviewIssueCodes([])
    setIntegrityIssues([])
  }

  function handleBack() {
    if (step === 2) {
      setStep(1)
      requestAnimationFrame(() => {
        ratingsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
      return
    }

    onBack()
  }

  return (
    <div className="space-y-6">
      <div
        ref={headerRef}
        className="flex scroll-mt-28 flex-col gap-4 border-b border-border/70 pb-4 pt-2 sm:flex-row sm:items-center sm:justify-between"
      >
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Faculty Evaluation
          </h1>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Evaluate your faculty&apos;s performance for the current term.
          </p>
        </div>
        <div className="w-full max-w-[300px]">
          <div className="mb-2 flex items-center justify-between text-xs font-medium text-muted-foreground">
            <span>Progress</span>
            <span>{progress}%</span>
          </div>
          <Progress value={progress} className="h-1.5 transition-all duration-300" />
        </div>
      </div>

      <Card className="border-sky-200/60 bg-sky-50/40 py-0 shadow-none dark:border-sky-900/40 dark:bg-sky-900/20">
        <CardContent className="p-4">
          <div className="border-b border-sky-200/50 pb-3 dark:border-sky-900/50">
            <p className="text-sm font-medium text-sky-900 dark:text-sky-100">Evaluation For</p>
          </div>
          <div className={cn('grid grid-cols-1 gap-4 pt-4', profileGridColumnsClass)}>
            {profileFields.map((field) => (
              <div key={field.label}>
                <p className="text-xs font-medium text-muted-foreground">{field.label}</p>
                <p className="mt-1 text-sm font-semibold text-foreground">{field.value}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {showWarningBanner ? (
        <EvaluationReviewSummaryBar
          issues={activeReviewIssues}
          onReviewQuestions={handleReviewQuestions}
          onDismiss={handleDismissWarning}
        />
      ) : null}

      {step === 1 ? (
        <TooltipProvider>
          <div ref={ratingsSectionRef} className="scroll-mt-28 space-y-3">
            {hasAttemptedRatingsNext && missingRequiredLikertIds.length > 0 ? (
              <div className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2">
                <p className="text-sm font-medium text-destructive">
                  Complete all required rating criteria before proceeding.
                </p>
              </div>
            ) : null}

            <div className="space-y-5">
              {likertGroups.map((group, groupIndex) => {
                const shouldHighlightSectionReview =
                  hasIdenticalRatingsReview && repetitiveRatingSectionKeys.has(group.key)

                return (
                  <section
                    key={group.key}
                    className={cn(
                      'overflow-hidden rounded-xl border border-border/70 bg-card',
                      shouldHighlightSectionReview && 'border-amber-300/90 bg-amber-50/20',
                    )}
                    aria-label={group.title}
                  >
                    <div className="flex flex-col gap-3 border-b border-border/50 bg-muted/20 px-4 py-3 sm:grid sm:grid-cols-[minmax(0,1fr)_3rem_auto] sm:items-end sm:gap-0">
                      <h2 className="text-sm font-semibold text-foreground">
                        {groupIndex + 1}. {group.title}
                      </h2>
                      <div aria-hidden="true" className="hidden sm:block" />
                      <EvaluationLikertScaleHeader options={likertScaleOptions} />
                    </div>

                    <div className="divide-y divide-border/60">
                      {group.questions.map((question, questionIndex) => {
                        const isQuestionMissing =
                          question.is_required && likertAnswers[question.id] == null
                        const shouldShowQuestionError = hasAttemptedRatingsNext && isQuestionMissing

                        return (
                          <div
                            key={question.id}
                            ref={(element) => {
                              criterionCardRefs.current[String(question.id)] = element
                            }}
                            className={cn(
                              'flex flex-col gap-4 px-4 py-4 sm:grid sm:grid-cols-[minmax(0,1fr)_3rem_auto] sm:items-start sm:gap-0',
                              shouldShowQuestionError && 'bg-destructive/5',
                            )}
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-sm leading-6 text-foreground sm:pr-4">
                                {questionIndex + 1}. {question.prompt}{' '}
                                {question.is_required ? (
                                  <span className="font-medium text-destructive">*</span>
                                ) : null}
                              </p>
                            </div>

                            <div aria-hidden="true" className="hidden sm:block" />

                            <EvaluationLikertChoiceGrid
                              mode="interactive"
                              options={likertScaleOptions}
                              criterionId={String(question.id)}
                              name={`question-${question.id}`}
                              questionText={question.prompt}
                              selectedValue={likertAnswers[question.id]}
                              onValueChange={handleLikertSelect}
                            />
                          </div>
                        )
                      })}
                    </div>
                  </section>
                )
              })}
            </div>
          </div>
        </TooltipProvider>
      ) : (
        <section
          ref={commentsSectionRef}
          className={cn(
            'scroll-mt-28 overflow-hidden rounded-xl border border-border/70 bg-card shadow-sm',
            hasRatingCommentMismatchReview && 'border-amber-300/90 bg-amber-50/20',
          )}
        >
          <div className="border-b border-border/50 bg-muted/20 px-4 py-3">
            <h2 className="text-sm font-semibold text-foreground">Open-Ended Questions</h2>
            {hasRatingCommentMismatchReview ? (
              <p className="mt-1 text-xs font-medium text-amber-800">
                Double-check that your written feedback matches the scores you selected.
              </p>
            ) : null}
          </div>

          <div className="space-y-6 p-4">
            {openEndedQuestions.map((question) => {
              const openEndedError = openEndedErrors[question.id]
              const shouldShowBlockingError =
                Boolean(openEndedError) &&
                (openEndedError === 'maximum_characters' ||
                  hasAttemptedOpenEndedSubmit ||
                  touchedOpenEndedIds[question.id])

              return (
                <div key={question.id} className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <label
                      htmlFor={`open-question-${question.id}`}
                      className="text-sm font-medium text-foreground"
                    >
                      {question.prompt}{' '}
                      {question.is_required ? (
                        <span className="font-semibold text-destructive">*</span>
                      ) : null}
                    </label>
                    <span
                      className={cn(
                        'inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium',
                        question.is_required
                          ? 'border border-destructive/30 bg-destructive/5 text-destructive'
                          : 'border border-border/60 bg-muted/40 text-muted-foreground',
                      )}
                    >
                      {question.is_required ? 'Required' : 'Optional'}
                    </span>
                  </div>
                  <Textarea
                    id={`open-question-${question.id}`}
                    ref={(element) => {
                      openEndedTextareaRefs.current[question.id] = element
                    }}
                    value={openResponses[question.id] ?? ''}
                    onChange={(event) => handleOpenResponseChange(question, event.target.value)}
                    onBlur={() => handleOpenResponseBlur(question)}
                    placeholder={question.placeholder ?? 'Share your feedback.'}
                    aria-invalid={shouldShowBlockingError ? true : undefined}
                    aria-describedby={
                      shouldShowBlockingError
                        ? `open-question-status-${question.id} open-question-error-${question.id}`
                        : `open-question-status-${question.id}`
                    }
                    className={cn(
                      'min-h-[120px] w-full resize-none shadow-sm transition-colors duration-200 placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-primary',
                      shouldShowBlockingError &&
                        'border-destructive focus-visible:ring-destructive',
                      !shouldShowBlockingError &&
                        hasRatingCommentMismatchReview &&
                        'border-amber-300/80 bg-amber-50/20 focus-visible:ring-amber-500/70',
                    )}
                  />
                  <OpenEndedCharacterCounter
                    value={openResponses[question.id] ?? ''}
                    minCharacters={question.is_required ? MIN_REQUIRED_OPEN_ENDED_CHARACTERS : 0}
                    maxCharacters={MAX_OPEN_ENDED_CHARACTERS}
                    statusId={`open-question-status-${question.id}`}
                    errorId={`open-question-error-${question.id}`}
                    showBlockingError={shouldShowBlockingError}
                  />
                </div>
              )
            })}
          </div>
        </section>
      )}

      <div className="sticky bottom-4 z-20 rounded-xl border border-border/70 bg-background/95 px-4 py-3 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="grid gap-3 sm:grid-cols-[auto_1fr_auto] sm:items-center">
          <div className="sm:justify-self-start">
            <Button type="button" variant="ghost" onClick={handleBack} className="w-full sm:w-auto">
              Back
            </Button>
          </div>

          <div className="flex justify-center sm:justify-self-center">
            <AutosaveStatus
              phase={phase}
              lastSavedAt={lastSavedAt}
              errorReason={errorReason}
              errorMessage={errorMessage}
              onRetry={() => {
                void retrySave()
              }}
            />
          </div>

          <div className="sm:justify-self-end">
            <Button
              type="button"
              disabled={!canSubmit || (!isOnline && phase === 'saving')}
              onClick={() => {
                void handlePrimaryAction()
              }}
              className="w-full min-w-[120px] sm:w-auto"
            >
              {step === 1 ? 'Next' : 'Submit'}
            </Button>
          </div>
        </div>
      </div>

      <Dialog open={showSuccessModal}>
        <DialogContent
          showCloseButton={false}
          className="flex flex-col items-center justify-center gap-0 p-6 text-center shadow-xl sm:max-w-[440px] sm:p-7"
          dismissOnInteractOutside={false}
          dismissOnEscapeKeyDown={false}
        >
          <div className="mb-4 mt-1 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm">
            <Check className="h-7 w-7" strokeWidth={3} />
          </div>
          <DialogTitle className="mb-3 text-[19px] font-semibold tracking-tight text-foreground">
            Evaluation Submitted Successfully
          </DialogTitle>
          <DialogDescription className="mx-auto mb-5 max-w-[330px] text-center text-[14.5px] leading-relaxed text-muted-foreground">
            Your feedback for <span className="font-medium text-foreground">{facultyName}</span> has
            been recorded. Thank you for helping us improve our academic standards.
          </DialogDescription>
          <Button type="button" onClick={onSubmitSuccess} className="min-w-[240px] gap-2">
            <LayoutDashboard className="h-4 w-4" />
            <span>Go to Dashboard ({countdown}s)</span>
          </Button>
        </DialogContent>
      </Dialog>

      <EvaluationIntegrityWarningDialog
        open={showIntegrityWarningModal}
        issues={integrityIssues}
        onOpenChange={setShowIntegrityWarningModal}
        onReview={handleReviewAnswers}
        onSubmitAnyway={() => {
          void handleSubmitAnyway()
        }}
      />
    </div>
  )
}
