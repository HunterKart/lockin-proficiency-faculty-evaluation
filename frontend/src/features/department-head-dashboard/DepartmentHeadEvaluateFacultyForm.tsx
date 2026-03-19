import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, LayoutDashboard, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { Textarea } from '@/components/ui/textarea'
import { AutosaveStatus } from '@/features/evaluations/components/AutosaveStatus'
import { EvaluationIntegrityWarningDialog } from '@/features/evaluations/components/EvaluationIntegrityWarningDialog'
import { EvaluationReviewSummaryBar } from '@/features/evaluations/components/EvaluationReviewSummaryBar'
import {
  detectEvaluationIntegrityIssues,
  getPrimaryIntegrityTarget,
  type EvaluationIntegrityIssue,
  type EvaluationIntegrityIssueCode,
  type EvaluationIntegrityTarget,
} from '@/features/evaluations/components/evaluation-integrity'
import { useAutosaveStatus } from '@/features/evaluations/components/useAutosaveStatus'
import { cn } from '@/lib/utils'

type EvaluateFacultyFormProps = {
  facultyName: string
  edpCode?: string
  department?: string
  onBack: () => void
  onSubmit: () => void
  onPendingChangesChange?: (hasPendingChanges: boolean) => void
}

const LIKERT_QUESTIONS = [
  'Provides students opportunities to engage in active learning (i.e peer review, interactive simulations, web research, problem/project-based learning and multimedia presentations) Entertains questions and gives appropriate responses.',
  'Utilizes appropriate online and offline applications and/or multimedia resources to enhance the teaching-learning process.',
  'Encourages mutual respect among students.',
]

const OPEN_ENDED_QUESTIONS = [
  'What teaching practices worked best for you?',
  'What teaching practices worked best for you?',
]
const REQUIRED_OPEN_ENDED_INDEX = 0
const MIN_REQUIRED_OPEN_ENDED_WORDS = 10
type OpenEndedValidationIssue = 'required' | 'minimum_words'

function countWords(value: string): number {
  const trimmedValue = value.trim()
  if (trimmedValue.length === 0) {
    return 0
  }

  return trimmedValue.split(/\s+/).length
}

function haveSameIssueCodes(
  left: EvaluationIntegrityIssue[],
  right: EvaluationIntegrityIssue[],
): boolean {
  return (
    left.length === right.length && left.every((issue, index) => issue.code === right[index]?.code)
  )
}

export default function DepartmentHeadEvaluateFacultyForm({
  facultyName,
  edpCode,
  department,
  onBack,
  onSubmit,
  onPendingChangesChange,
}: EvaluateFacultyFormProps) {
  const [likertAnswers, setLikertAnswers] = useState<Record<number, number>>({})
  const [openResponses, setOpenResponses] = useState<string[]>(() =>
    OPEN_ENDED_QUESTIONS.map(() => ''),
  )
  const [step, setStep] = useState(1)
  const [showSuccessModal, setShowSuccessModal] = useState(false)
  const [showIntegrityWarningModal, setShowIntegrityWarningModal] = useState(false)
  const [showWarningBanner, setShowWarningBanner] = useState(false)
  const [hasEditedSinceOpen, setHasEditedSinceOpen] = useState(false)
  const [integrityIssues, setIntegrityIssues] = useState<EvaluationIntegrityIssue[]>([])
  const [openEndedErrors, setOpenEndedErrors] = useState<Record<number, OpenEndedValidationIssue>>(
    {},
  )
  const [openEndedTouched, setOpenEndedTouched] = useState<Record<number, boolean>>({})
  const [hasAttemptedOpenEndedSubmit, setHasAttemptedOpenEndedSubmit] = useState(false)
  const [acknowledgedIssueCodes, setAcknowledgedIssueCodes] = useState<
    EvaluationIntegrityIssueCode[]
  >([])
  const [reviewIssueCodes, setReviewIssueCodes] = useState<EvaluationIntegrityIssueCode[]>([])
  const [isSubmitted, setIsSubmitted] = useState(false)
  const [countdown, setCountdown] = useState(3)
  const evaluationStartedAtRef = useRef(Date.now())
  const headerRef = useRef<HTMLDivElement | null>(null)
  const ratingsSectionRef = useRef<HTMLDivElement | null>(null)
  const commentsSectionRef = useRef<HTMLDivElement | null>(null)
  const pendingScrollTargetRef = useRef<EvaluationIntegrityTarget | null>(null)
  const openEndedTextareaRefs = useRef<Array<HTMLTextAreaElement | null>>([])

  const { phase, lastSavedAt, errorReason, markDirty, retrySave, flushSave } = useAutosaveStatus({
    debounceMs: 850,
    saveDelayMs: 650,
  })
  const hasPendingChanges = !isSubmitted && hasEditedSinceOpen

  useEffect(() => {
    onPendingChangesChange?.(hasPendingChanges)
  }, [hasPendingChanges, onPendingChangesChange])

  useEffect(() => {
    return () => {
      onPendingChangesChange?.(false)
    }
  }, [onPendingChangesChange])

  useEffect(() => {
    if (showSuccessModal && countdown > 0) {
      const timer = setTimeout(() => setCountdown((prev) => prev - 1), 1000)
      return () => clearTimeout(timer)
    }
    if (showSuccessModal && countdown === 0) {
      onSubmit()
    }
    return undefined
  }, [countdown, onSubmit, showSuccessModal])

  const requiredQuestionCount = LIKERT_QUESTIONS.length
  const answeredRequiredCount = Object.keys(likertAnswers).length
  const optionalQuestionCount = OPEN_ENDED_QUESTIONS.length
  const requiredOpenEndedQuestionCount =
    REQUIRED_OPEN_ENDED_INDEX >= 0 && REQUIRED_OPEN_ENDED_INDEX < OPEN_ENDED_QUESTIONS.length
      ? 1
      : 0
  const answeredRequiredOpenEndedCount =
    requiredOpenEndedQuestionCount > 0 &&
    countWords(openResponses[REQUIRED_OPEN_ENDED_INDEX] ?? '') >= MIN_REQUIRED_OPEN_ENDED_WORDS
      ? 1
      : 0
  const totalRequiredQuestionCount = requiredQuestionCount + requiredOpenEndedQuestionCount
  const totalAnsweredRequiredCount = answeredRequiredCount + answeredRequiredOpenEndedCount
  const progress =
    totalRequiredQuestionCount > 0
      ? Math.min(100, Math.round((totalAnsweredRequiredCount / totalRequiredQuestionCount) * 100))
      : 100
  const isRequiredComplete = answeredRequiredCount === requiredQuestionCount
  const profileFieldCount = 1 + (edpCode ? 1 : 0) + (department ? 1 : 0)
  const profileGridColumnsClass =
    profileFieldCount >= 3
      ? 'sm:grid-cols-3'
      : profileFieldCount === 2
        ? 'sm:grid-cols-2'
        : 'sm:grid-cols-1'
  const hasAcknowledgedWarnings = acknowledgedIssueCodes.length > 0

  const activeReviewIssues = integrityIssues.filter((issue) =>
    reviewIssueCodes.includes(issue.code),
  )
  const hasFastCompletionReview = reviewIssueCodes.includes('fast_completion')
  const hasIdenticalRatingsReview = reviewIssueCodes.includes('identical_ratings')
  const hasRatingCommentMismatchReview = reviewIssueCodes.includes('rating_comment_mismatch')

  const collectCurrentIntegrityIssues = useCallback(() => {
    const ratings = LIKERT_QUESTIONS.map((_, index) => likertAnswers[index]).filter(
      (value): value is number => typeof value === 'number',
    )
    return detectEvaluationIntegrityIssues({
      startedAtMs: evaluationStartedAtRef.current,
      submittedAtMs: Date.now(),
      ratings,
      comments: openResponses,
      ratingQuestionCount: requiredQuestionCount,
      openQuestionCount: optionalQuestionCount,
    })
  }, [likertAnswers, openResponses, optionalQuestionCount, requiredQuestionCount])

  const getUndismissedIntegrityIssues = useCallback(() => {
    const dismissedCodes = new Set(acknowledgedIssueCodes)
    return collectCurrentIntegrityIssues().filter((issue) => !dismissedCodes.has(issue.code))
  }, [acknowledgedIssueCodes, collectCurrentIntegrityIssues])

  const getOpenEndedValidationIssue = useCallback((questionIndex: number, value: string) => {
    if (questionIndex !== REQUIRED_OPEN_ENDED_INDEX) {
      return null
    }

    const trimmedValue = value.trim()
    if (trimmedValue.length === 0) {
      return 'required'
    }

    if (countWords(trimmedValue) < MIN_REQUIRED_OPEN_ENDED_WORDS) {
      return 'minimum_words'
    }

    return null
  }, [])

  const focusOpenEndedField = useCallback((questionIndex: number) => {
    const textarea = openEndedTextareaRefs.current[questionIndex]
    if (!textarea) {
      return
    }

    textarea.scrollIntoView({ behavior: 'smooth', block: 'center' })
    requestAnimationFrame(() => textarea.focus())
  }, [])

  const validateRequiredOpenEndedQuestions = useCallback(() => {
    const errors: Record<number, OpenEndedValidationIssue> = {}
    let firstInvalidIndex: number | null = null

    OPEN_ENDED_QUESTIONS.forEach((_, index) => {
      const validationIssue = getOpenEndedValidationIssue(index, openResponses[index] ?? '')
      if (!validationIssue) {
        return
      }

      errors[index] = validationIssue
      if (firstInvalidIndex === null) {
        firstInvalidIndex = index
      }
    })

    setOpenEndedErrors(errors)
    return {
      firstInvalidIndex,
      isValid: firstInvalidIndex === null,
    }
  }, [getOpenEndedValidationIssue, openResponses])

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

    const currentIssuesByCode = new Set(currentIssues.map((issue) => issue.code))
    const remainingCodes = reviewIssueCodes.filter((code) => currentIssuesByCode.has(code))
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

  function handleLikertSelect(questionIndex: number, value: number) {
    if (likertAnswers[questionIndex] === value) {
      return
    }

    setLikertAnswers((prev) => ({ ...prev, [questionIndex]: value }))
    setHasEditedSinceOpen(true)
    onPendingChangesChange?.(true)
    markDirty()
  }

  function handleOpenResponseChange(questionIndex: number, value: string) {
    if (openResponses[questionIndex] === value) {
      return
    }

    setOpenResponses((prev) => {
      const next = [...prev]
      next[questionIndex] = value
      return next
    })
    setHasEditedSinceOpen(true)
    onPendingChangesChange?.(true)
    markDirty()

    const validationIssue = getOpenEndedValidationIssue(questionIndex, value)
    setOpenEndedErrors((prev) => {
      if (validationIssue === prev[questionIndex]) {
        return prev
      }

      const next = { ...prev }
      if (validationIssue) {
        next[questionIndex] = validationIssue
      } else {
        delete next[questionIndex]
      }
      return next
    })
  }

  function handleOpenResponseBlur(questionIndex: number) {
    setOpenEndedTouched((prev) => {
      if (prev[questionIndex]) {
        return prev
      }

      return { ...prev, [questionIndex]: true }
    })

    const validationIssue = getOpenEndedValidationIssue(
      questionIndex,
      openResponses[questionIndex] ?? '',
    )
    setOpenEndedErrors((prev) => {
      if (validationIssue === prev[questionIndex]) {
        return prev
      }

      const next = { ...prev }
      if (validationIssue) {
        next[questionIndex] = validationIssue
      } else {
        delete next[questionIndex]
      }
      return next
    })
  }

  async function submitEvaluation() {
    const didSave = await flushSave()
    if (!didSave) {
      return
    }

    setShowWarningBanner(false)
    setShowIntegrityWarningModal(false)
    setHasEditedSinceOpen(false)
    setOpenEndedErrors({})
    setOpenEndedTouched({})
    setHasAttemptedOpenEndedSubmit(false)
    setAcknowledgedIssueCodes([])
    setReviewIssueCodes([])
    setIntegrityIssues([])
    setIsSubmitted(true)
    onPendingChangesChange?.(false)
    setShowSuccessModal(true)
  }

  async function handlePrimaryAction() {
    if (step === 1) {
      setStep(2)
      return
    }

    setHasAttemptedOpenEndedSubmit(true)
    const validationResult = validateRequiredOpenEndedQuestions()
    if (!validationResult.isValid) {
      if (validationResult.firstInvalidIndex !== null) {
        focusOpenEndedField(validationResult.firstInvalidIndex)
      }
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

  function handleReviewAnswers() {
    if (integrityIssues.length === 0) {
      return
    }

    setShowIntegrityWarningModal(false)
    setShowWarningBanner(true)
    const issueCodes = integrityIssues.map((issue) => issue.code)
    setReviewIssueCodes(issueCodes)
  }

  async function handleSubmitAnyway() {
    await submitEvaluation()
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

    if (!showWarningBanner) {
      setReviewIssueCodes([])
      setIntegrityIssues([])
      return
    }

    setShowWarningBanner(false)
    setReviewIssueCodes([])
    setIntegrityIssues([])
  }

  return (
    <div className="space-y-6">
      <div
        ref={headerRef}
        className="flex scroll-mt-28 flex-col gap-4 border-b pb-4 pt-2 sm:flex-row sm:items-center sm:justify-between"
      >
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Faculty Evaluation</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Evaluate your faculty&apos;s performance for the current term.
          </p>
        </div>
        <div className="w-full max-w-[220px]">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold">
            <span className="tracking-wide text-primary">Progress</span>
            <span className="text-muted-foreground">{progress}%</span>
          </div>
          <Progress value={progress} className="h-1.5 transition-all duration-300" />
        </div>
      </div>

      <Card className="border-blue-200/60 bg-blue-50/50 py-0 shadow-none dark:border-blue-900/40 dark:bg-blue-900/20">
        <CardContent className="p-4">
          <div className="mb-3 flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-blue-600 opacity-80 dark:text-blue-400">
              Evaluation For
            </span>
          </div>
          <div
            className={cn(
              'grid grid-cols-1 gap-4 border-t border-blue-200/50 pt-3 dark:border-blue-900/50',
              profileGridColumnsClass,
            )}
          >
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Teacher Name
              </div>
              <div className="mt-1 text-sm font-semibold text-foreground">{facultyName}</div>
            </div>
            {edpCode ? (
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Faculty ID / EDP
                </div>
                <div className="mt-1 text-sm font-semibold text-foreground">{edpCode}</div>
              </div>
            ) : null}
            {department ? (
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Department
                </div>
                <div className="mt-1 text-sm font-semibold text-foreground">{department}</div>
              </div>
            ) : null}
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

      {step === 1 && (
        <div
          ref={ratingsSectionRef}
          className={cn(
            'scroll-mt-28 overflow-hidden rounded-xl border border-border/60 bg-background shadow-sm',
            (hasIdenticalRatingsReview || hasFastCompletionReview) &&
              'border-amber-300/90 bg-amber-50/30',
          )}
        >
          <div className="flex items-center justify-between border-b border-border/50 bg-muted/20 px-4 py-3">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold tracking-tight text-foreground">
                I. Instruction Clarity (40%)
              </h3>
              {hasIdenticalRatingsReview ? (
                <p className="inline-flex items-center gap-2 text-xs font-medium text-amber-800">
                  <span className="rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide">
                    Needs Review
                  </span>
                  All questions in this section were given the same rating.
                </p>
              ) : null}
              {hasFastCompletionReview && !hasIdenticalRatingsReview ? (
                <p className="text-xs font-medium text-amber-800">
                  This section was flagged for review before submission.
                </p>
              ) : null}
            </div>
            <div className="grid w-[320px] shrink-0 grid-cols-5 place-items-center text-center text-[10px] font-medium leading-tight text-muted-foreground">
              <span>
                Strongly
                <br />
                Disagree
              </span>
              <span>Disagree</span>
              <span>Neutral</span>
              <span>Agree</span>
              <span>
                Strongly
                <br />
                Agree
              </span>
            </div>
          </div>

          <div className="divide-y divide-border/40">
            {LIKERT_QUESTIONS.map((question, index) => (
              <div key={question} className="flex items-center px-4 py-3 lg:py-4">
                <div className="flex-1 pr-6">
                  <p className="text-justify text-sm leading-relaxed text-foreground">
                    {question} <span className="font-medium text-destructive">*</span>
                  </p>
                </div>

                <div className="grid w-[320px] shrink-0 grid-cols-5 place-items-center">
                  {[1, 2, 3, 4, 5].map((value) => {
                    const isSelected = likertAnswers[index] === value
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => handleLikertSelect(index, value)}
                        className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border text-xs font-semibold transition-all hover:scale-105
                        ${
                          isSelected
                            ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                            : 'border-border text-muted-foreground hover:border-primary/60 hover:text-foreground'
                        }`}
                      >
                        {value}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {step === 2 && (
        <div
          ref={commentsSectionRef}
          className={cn(
            'scroll-mt-28 overflow-hidden rounded-xl border border-border/60 bg-background shadow-sm',
            (hasRatingCommentMismatchReview || hasFastCompletionReview) &&
              'border-amber-300/90 bg-amber-50/30',
          )}
        >
          <div className="flex items-center justify-between border-b border-border/50 bg-muted/20 px-4 py-3">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">
                Open-Ended Questions
              </h3>
              {hasRatingCommentMismatchReview ? (
                <p className="inline-flex items-center gap-2 text-xs font-medium text-amber-800">
                  <span className="rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide">
                    Needs Review
                  </span>
                  This comment may not match the selected numerical ratings.
                </p>
              ) : null}
              {hasFastCompletionReview && !hasRatingCommentMismatchReview ? (
                <p className="text-xs font-medium text-amber-800">
                  This section was flagged for review before submission.
                </p>
              ) : null}
            </div>
            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
              1-3 Questions
            </span>
          </div>
          <div className="divide-y divide-border/30">
            {OPEN_ENDED_QUESTIONS.map((question, index) => {
              const isRequiredQuestion = index === REQUIRED_OPEN_ENDED_INDEX
              const wordCount = countWords(openResponses[index] ?? '')
              const validationIssue = openEndedErrors[index]
              const isValid = isRequiredQuestion && wordCount >= MIN_REQUIRED_OPEN_ENDED_WORDS
              const shouldShowRequiredError =
                isRequiredQuestion &&
                validationIssue === 'required' &&
                (hasAttemptedOpenEndedSubmit || openEndedTouched[index])
              const shouldShowMinimumWordsSubmitError =
                isRequiredQuestion &&
                validationIssue === 'minimum_words' &&
                hasAttemptedOpenEndedSubmit
              const statusText = isRequiredQuestion
                ? isValid
                  ? `${MIN_REQUIRED_OPEN_ENDED_WORDS}/${MIN_REQUIRED_OPEN_ENDED_WORDS} words ✓`
                  : wordCount === 0
                    ? `Required — Minimum ${MIN_REQUIRED_OPEN_ENDED_WORDS} words`
                    : `${wordCount}/${MIN_REQUIRED_OPEN_ENDED_WORDS} words — Minimum ${MIN_REQUIRED_OPEN_ENDED_WORDS} required`
                : null
              const statusClassName = isValid
                ? 'text-emerald-700 dark:text-emerald-400'
                : shouldShowRequiredError || shouldShowMinimumWordsSubmitError
                  ? 'text-destructive'
                  : 'text-muted-foreground'
              const statusId = `open-ended-status-${index}`

              return (
                <div key={`${question}-${index}`} className="space-y-3 px-4 py-4">
                  <div className="flex items-start justify-between gap-4">
                    <label className="text-sm font-medium text-foreground">
                      {question}
                      {isRequiredQuestion ? (
                        <span className="font-semibold text-destructive"> *</span>
                      ) : null}
                    </label>
                    <span
                      className={cn(
                        'mt-0.5 shrink-0 text-[10px] font-bold uppercase tracking-wider',
                        isRequiredQuestion ? 'text-destructive' : 'text-muted-foreground',
                      )}
                    >
                      {isRequiredQuestion ? 'Required' : 'Optional'}
                    </span>
                  </div>
                  <Textarea
                    ref={(element) => {
                      openEndedTextareaRefs.current[index] = element
                    }}
                    value={openResponses[index]}
                    onChange={(event) => handleOpenResponseChange(index, event.target.value)}
                    onBlur={() => handleOpenResponseBlur(index)}
                    placeholder="Feel free to share your thoughts or experiences."
                    aria-invalid={validationIssue ? true : undefined}
                    aria-describedby={isRequiredQuestion ? statusId : undefined}
                    className={cn(
                      'min-h-[90px] w-full resize-none rounded-lg shadow-sm transition-colors duration-200 placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-primary',
                      shouldShowRequiredError &&
                        'border-destructive focus-visible:ring-destructive',
                      !shouldShowRequiredError &&
                        isRequiredQuestion &&
                        validationIssue === 'minimum_words' &&
                        'border-amber-300/80 focus-visible:ring-amber-500/70',
                    )}
                  />
                  {statusText ? (
                    <p
                      id={statusId}
                      className={cn(
                        'text-xs font-medium transition-colors duration-200',
                        statusClassName,
                      )}
                    >
                      {statusText}
                    </p>
                  ) : null}
                  {hasRatingCommentMismatchReview ? (
                    <p className="text-xs font-medium text-amber-800">
                      This response was flagged for review before submission.
                    </p>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
      )}

      <div className="space-y-2">
        {hasAcknowledgedWarnings && !showWarningBanner ? (
          <p className="text-center text-xs font-medium text-amber-800/90">
            Warnings acknowledged - you may proceed to submit.
          </p>
        ) : null}

        <div className="sticky bottom-4 z-20 rounded-xl border border-border/60 bg-background/90 px-4 py-3 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-background/75">
          <div className="grid gap-3 sm:grid-cols-[auto_1fr_auto] sm:items-center">
            <div className="sm:justify-self-start">
              <Button
                variant="ghost"
                onClick={() => {
                  if (step === 2) {
                    setStep(1)
                    return
                  }
                  onBack()
                }}
                className="w-full cursor-pointer text-muted-foreground hover:text-foreground sm:w-auto"
              >
                Back
              </Button>
            </div>

            <div className="flex justify-center sm:justify-self-center">
              <div className="space-y-1 text-center">
                <AutosaveStatus
                  phase={phase}
                  lastSavedAt={lastSavedAt}
                  errorReason={errorReason}
                  onRetry={() => {
                    void retrySave()
                  }}
                />
              </div>
            </div>

            <div className="sm:justify-self-end">
              <Button
                onClick={() => {
                  void handlePrimaryAction()
                }}
                disabled={step === 1 && !isRequiredComplete}
                className="w-full min-w-[120px] cursor-pointer font-semibold disabled:cursor-not-allowed sm:w-auto"
              >
                {step === 1 ? 'Next' : 'Submit'}
              </Button>
            </div>
          </div>
        </div>
      </div>

      <EvaluationIntegrityWarningDialog
        open={showIntegrityWarningModal}
        issues={integrityIssues}
        onOpenChange={setShowIntegrityWarningModal}
        onReview={handleReviewAnswers}
        onSubmitAnyway={() => {
          void handleSubmitAnyway()
        }}
      />

      <Dialog
        open={showSuccessModal}
        onOpenChange={(open) => {
          if (!open) {
            setShowSuccessModal(false)
            onSubmit()
          }
        }}
      >
        <DialogContent
          className="flex flex-col items-center justify-center gap-0 rounded-2xl p-6 text-center shadow-2xl sm:max-w-[440px] sm:p-7"
          onInteractOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => event.preventDefault()}
        >
          <div className="absolute right-4 top-4 flex w-full justify-end">
            <button
              type="button"
              onClick={() => {
                setShowSuccessModal(false)
                onSubmit()
              }}
              className="cursor-pointer rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-muted"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="mb-4 mt-2 mx-auto flex h-14 w-14 animate-in zoom-in-75 items-center justify-center rounded-full bg-blue-600 shadow-md duration-300 ease-out fill-mode-both">
            <Check className="h-7 w-7 text-white" strokeWidth={3} />
          </div>
          <DialogTitle className="mb-3 text-[19px] font-semibold tracking-tight text-foreground">
            Evaluation Submitted Successfully
          </DialogTitle>
          <DialogDescription className="mx-auto mb-6 max-w-[330px] text-center text-[14.5px] leading-relaxed text-muted-foreground">
            Your feedback for <span className="font-medium text-foreground">{facultyName}</span> has
            been recorded. Thank you for helping us improve our academic standards.
          </DialogDescription>
          <div className="flex w-full justify-center">
            <Button
              onClick={() => {
                setShowSuccessModal(false)
                onSubmit()
              }}
              className="flex w-full cursor-pointer items-center justify-center gap-2 bg-[#2849be] text-white transition-all hover:bg-[#1f3ba0] active:scale-[0.98] sm:w-[240px]"
            >
              <LayoutDashboard className="h-4 w-4" />
              <span>Go to Dashboard ({countdown}s)</span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
