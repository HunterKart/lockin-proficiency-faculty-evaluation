import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, LayoutDashboard, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { Textarea } from '@/components/ui/textarea'
import { AutosaveStatus } from '@/features/evaluations/components/AutosaveStatus'
import { EvaluationIntegrityWarningDialog } from '@/features/evaluations/components/EvaluationIntegrityWarningDialog'
import { OpenEndedCharacterCounter } from '@/features/evaluations/components/OpenEndedCharacterCounter'
import { EvaluationReviewSummaryBar } from '@/features/evaluations/components/EvaluationReviewSummaryBar'
import {
  FACULTY_EVALUATION_SECTIONS,
  LIKERT_SCALE_OPTIONS,
  REQUIRED_OPEN_ENDED_QUESTION,
  flattenFacultyEvaluationCriteria,
} from '@/features/evaluations/components/faculty-evaluation-content'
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

const MIN_REQUIRED_OPEN_ENDED_CHARACTERS = 30
const MAX_OPEN_ENDED_CHARACTERS = 2000

type OpenEndedValidationIssue = 'required' | 'minimum_characters' | 'maximum_characters'

function getRequiredOpenEndedValidationIssue(value: string): OpenEndedValidationIssue | null {
  if (value.trim().length === 0) {
    return 'required'
  }

  if (value.length < MIN_REQUIRED_OPEN_ENDED_CHARACTERS) {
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

export default function DepartmentHeadEvaluateFacultyForm({
  facultyName,
  edpCode,
  department,
  onBack,
  onSubmit,
  onPendingChangesChange,
}: EvaluateFacultyFormProps) {
  const flattenedCriteria = useMemo(
    () => flattenFacultyEvaluationCriteria(FACULTY_EVALUATION_SECTIONS),
    [],
  )
  const criteriaBySection = useMemo(() => {
    const map = new Map<string, typeof flattenedCriteria>()

    flattenedCriteria.forEach((criterion) => {
      const existing = map.get(criterion.sectionId) ?? []
      map.set(criterion.sectionId, [...existing, criterion])
    })

    return map
  }, [flattenedCriteria])

  const [likertAnswers, setLikertAnswers] = useState<Record<string, number>>({})
  const [openResponse, setOpenResponse] = useState('')
  const [step, setStep] = useState<1 | 2>(1)
  const [showSuccessModal, setShowSuccessModal] = useState(false)
  const [showIntegrityWarningModal, setShowIntegrityWarningModal] = useState(false)
  const [showWarningBanner, setShowWarningBanner] = useState(false)
  const [hasAttemptedRatingsNext, setHasAttemptedRatingsNext] = useState(false)
  const [integrityIssues, setIntegrityIssues] = useState<EvaluationIntegrityIssue[]>([])
  const [openEndedError, setOpenEndedError] = useState<OpenEndedValidationIssue | null>(null)
  const [isOpenEndedTouched, setIsOpenEndedTouched] = useState(false)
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
  const openEndedTextareaRef = useRef<HTMLTextAreaElement | null>(null)
  const criterionCardRefs = useRef<Record<string, HTMLDivElement | null>>({})

  const { phase, lastSavedAt, errorReason, markDirty, retrySave, flushSave } = useAutosaveStatus({
    debounceMs: 850,
    saveDelayMs: 650,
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
    if (showSuccessModal && countdown > 0) {
      const timer = setTimeout(() => setCountdown((prev) => prev - 1), 1000)
      return () => clearTimeout(timer)
    }
    if (showSuccessModal && countdown === 0) {
      onSubmit()
    }
    return undefined
  }, [countdown, onSubmit, showSuccessModal])

  const requiredQuestionCount = flattenedCriteria.length
  const answeredRequiredCount = flattenedCriteria.reduce((total, criterion) => {
    return typeof likertAnswers[criterion.id] === 'number' ? total + 1 : total
  }, 0)
  const requiredOpenEndedQuestionCount = 1
  const answeredRequiredOpenEndedCount =
    getRequiredOpenEndedValidationIssue(openResponse) === null ? 1 : 0
  const totalRequiredQuestionCount = requiredQuestionCount + requiredOpenEndedQuestionCount
  const totalAnsweredRequiredCount = answeredRequiredCount + answeredRequiredOpenEndedCount
  const progress =
    totalRequiredQuestionCount > 0
      ? Math.min(100, Math.round((totalAnsweredRequiredCount / totalRequiredQuestionCount) * 100))
      : 100

  const profileFieldCount = 1 + (edpCode ? 1 : 0) + (department ? 1 : 0)
  const profileGridColumnsClass =
    profileFieldCount >= 3
      ? 'sm:grid-cols-3'
      : profileFieldCount === 2
        ? 'sm:grid-cols-2'
        : 'sm:grid-cols-1'

  const activeReviewIssues = integrityIssues.filter((issue) =>
    reviewIssueCodes.includes(issue.code),
  )
  const hasIdenticalRatingsReview = reviewIssueCodes.includes('identical_ratings')
  const hasRatingCommentMismatchReview = reviewIssueCodes.includes('rating_comment_mismatch')

  const missingRequiredCriterionIds = flattenedCriteria
    .filter((criterion) => typeof likertAnswers[criterion.id] !== 'number')
    .map((criterion) => criterion.id)

  const collectCurrentIntegrityIssues = useCallback(() => {
    const ratings = flattenedCriteria
      .map((criterion) => likertAnswers[criterion.id])
      .filter((value): value is number => typeof value === 'number')
    const sectionRatings = FACULTY_EVALUATION_SECTIONS.map((section) =>
      (criteriaBySection.get(section.id) ?? [])
        .map((criterion) => likertAnswers[criterion.id])
        .filter((value): value is number => typeof value === 'number'),
    )

    return detectEvaluationIntegrityIssues({
      startedAtMs: evaluationStartedAtRef.current ?? Date.now(),
      submittedAtMs: Date.now(),
      ratings,
      sectionRatings,
      comments: [openResponse],
      ratingQuestionCount: requiredQuestionCount,
      openQuestionCount: 1,
    })
  }, [criteriaBySection, flattenedCriteria, likertAnswers, openResponse, requiredQuestionCount])

  function markEvaluationStarted() {
    if (evaluationStartedAtRef.current !== null) {
      return
    }

    evaluationStartedAtRef.current = Date.now()
  }

  const getUndismissedIntegrityIssues = useCallback(() => {
    const dismissedCodes = new Set(acknowledgedIssueCodes)
    return collectCurrentIntegrityIssues().filter((issue) => !dismissedCodes.has(issue.code))
  }, [acknowledgedIssueCodes, collectCurrentIntegrityIssues])

  const validateRequiredOpenEndedQuestion = useCallback(() => {
    const validationIssue = getRequiredOpenEndedValidationIssue(openResponse)
    setOpenEndedError(validationIssue)

    return {
      isValid: validationIssue === null,
    }
  }, [openResponse])

  const focusOpenEndedField = useCallback(() => {
    const textarea = openEndedTextareaRef.current
    if (!textarea) {
      return
    }

    textarea.scrollIntoView({ behavior: 'smooth', block: 'center' })
    requestAnimationFrame(() => textarea.focus())
  }, [])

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

  function handleLikertSelect(criterionId: string, value: number) {
    if (likertAnswers[criterionId] === value) {
      return
    }

    markEvaluationStarted()
    setLikertAnswers((prev) => ({ ...prev, [criterionId]: value }))
    markDirty()
  }

  function handleOpenResponseChange(value: string) {
    if (openResponse === value) {
      return
    }

    markEvaluationStarted()
    setOpenResponse(value)
    markDirty()

    setOpenEndedError((previousError) => {
      const validationIssue = getRequiredOpenEndedValidationIssue(value)
      return validationIssue === previousError ? previousError : validationIssue
    })
  }

  function handleOpenResponseBlur() {
    setIsOpenEndedTouched(true)
    setOpenEndedError(getRequiredOpenEndedValidationIssue(openResponse))
  }

  async function submitEvaluation() {
    const didSave = await flushSave()
    if (!didSave) {
      return
    }

    setShowWarningBanner(false)
    setShowIntegrityWarningModal(false)
    setHasAttemptedRatingsNext(false)
    setOpenEndedError(null)
    setIsOpenEndedTouched(false)
    setHasAttemptedOpenEndedSubmit(false)
    setAcknowledgedIssueCodes([])
    setReviewIssueCodes([])
    setIntegrityIssues([])
    setIsSubmitted(true)
    setShowSuccessModal(true)
  }

  function handleNextStep() {
    setHasAttemptedRatingsNext(true)

    if (missingRequiredCriterionIds.length > 0) {
      const firstMissingCriterionId = missingRequiredCriterionIds[0]
      const firstMissingCard = criterionCardRefs.current[firstMissingCriterionId]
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

    const validationResult = validateRequiredOpenEndedQuestion()
    if (!validationResult.isValid) {
      focusOpenEndedField()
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

  const shouldShowOpenEndedBlockingError =
    Boolean(openEndedError) &&
    (openEndedError === 'maximum_characters' || hasAttemptedOpenEndedSubmit || isOpenEndedTouched)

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
        <div className="w-full max-w-[300px]">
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

      {step === 1 ? (
        <div ref={ratingsSectionRef} className="scroll-mt-28 space-y-3">
          {hasAttemptedRatingsNext && missingRequiredCriterionIds.length > 0 ? (
            <div className="px-1">
              <p className="text-xs font-medium text-destructive">
                Complete all required rating criteria before proceeding.
              </p>
            </div>
          ) : null}

          <div className="space-y-5">
            {FACULTY_EVALUATION_SECTIONS.map((section, sectionIndex) => {
              const sectionCriteria = criteriaBySection.get(section.id) ?? []
              const sectionRatings = sectionCriteria
                .map((criterion) => likertAnswers[criterion.id])
                .filter((value): value is number => typeof value === 'number')
              const hasSectionIdenticalRatings =
                sectionRatings.length > 1 && new Set(sectionRatings).size === 1
              const shouldHighlightSectionReview =
                hasIdenticalRatingsReview && hasSectionIdenticalRatings
              const romanNumerals = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']
              const sectionNumber = romanNumerals[sectionIndex] ?? String(sectionIndex + 1)

              return (
                <section
                  key={section.id}
                  className={cn(
                    'overflow-hidden rounded-xl border border-border/60 bg-background',
                    shouldHighlightSectionReview && 'border-amber-300/80 bg-amber-50/20',
                  )}
                  aria-label={section.title}
                >
                  <div className="flex flex-col gap-3 border-b border-border/50 bg-muted/10 px-4 py-3 sm:grid sm:grid-cols-[minmax(0,1fr)_3rem_auto] sm:items-end sm:gap-0">
                    <h3 className="text-sm font-semibold text-foreground">
                      {sectionNumber}. {section.title.toUpperCase()} ({section.weight}%)
                    </h3>
                    <div aria-hidden="true" className="hidden sm:block" />
                    <div className="hidden self-start sm:block sm:justify-self-end">
                      <div className="grid gap-3 [grid-template-columns:repeat(5,minmax(64px,64px))]">
                        {LIKERT_SCALE_OPTIONS.map((option) => (
                          <span
                            key={`${section.id}-label-${option.value}`}
                            className="w-16 text-center text-[10px] font-bold uppercase leading-tight tracking-wide text-primary/85"
                          >
                            {option.label}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="divide-y">
                    {sectionCriteria.map((criterion, criterionIndex) => {
                      const isCriterionMissing = typeof likertAnswers[criterion.id] !== 'number'
                      const shouldShowCriterionError = hasAttemptedRatingsNext && isCriterionMissing

                      return (
                        <div
                          key={criterion.id}
                          ref={(element) => {
                            criterionCardRefs.current[criterion.id] = element
                          }}
                          className={cn(
                            'flex flex-col gap-4 px-4 py-4 sm:grid sm:grid-cols-[minmax(0,1fr)_3rem_auto] sm:items-start sm:gap-0',
                            shouldShowCriterionError && 'bg-destructive/5',
                          )}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm leading-relaxed text-foreground sm:pr-4">
                              {criterionIndex + 1}. {criterion.text}{' '}
                              <span className="font-medium text-destructive">*</span>
                            </p>
                            {shouldShowCriterionError ? (
                              <p className="mt-1 text-xs font-medium text-destructive">
                                Required rating
                              </p>
                            ) : null}
                          </div>

                          <div aria-hidden="true" className="hidden sm:block" />

                          <div className="self-start sm:justify-self-end">
                            <div className="grid gap-3 [grid-template-columns:repeat(5,minmax(64px,64px))]">
                              {LIKERT_SCALE_OPTIONS.map((option) => {
                                const inputId = `${criterion.id}-${option.value}`
                                const isSelected = likertAnswers[criterion.id] === option.value

                                return (
                                  <label
                                    key={inputId}
                                    htmlFor={inputId}
                                    className="flex h-10 w-16 cursor-pointer items-center justify-center"
                                    title={`${option.value} - ${option.label}`}
                                  >
                                    <input
                                      id={inputId}
                                      type="radio"
                                      name={`criterion-${criterion.id}`}
                                      value={option.value}
                                      checked={isSelected}
                                      onChange={() => handleLikertSelect(criterion.id, option.value)}
                                      aria-label={`${option.value} - ${option.label} for ${criterion.text}`}
                                      className="sr-only"
                                    />
                                    <span
                                      className={cn(
                                        'flex h-10 w-10 items-center justify-center rounded-full border text-sm font-semibold transition-colors',
                                        isSelected
                                          ? 'border-primary bg-primary text-primary-foreground'
                                          : 'border-border text-muted-foreground hover:border-primary/60 hover:text-foreground',
                                      )}
                                      aria-hidden="true"
                                    >
                                      {option.value}
                                    </span>
                                  </label>
                                )
                              })}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </section>
              )
            })}
          </div>
        </div>
      ) : (
        <div
          ref={commentsSectionRef}
          className={cn(
            'scroll-mt-28 overflow-hidden rounded-xl border border-border/60 bg-background shadow-sm',
            hasRatingCommentMismatchReview && 'border-amber-300/90 bg-amber-50/30',
          )}
        >
          <div className="border-b border-border/50 bg-muted/20 px-4 py-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">
              Open-Ended Questions
            </h2>
            {hasRatingCommentMismatchReview ? (
              <p className="mt-1 text-xs font-medium text-amber-800">
                This response may not align with the selected ratings.
              </p>
            ) : null}
          </div>

          <div className="space-y-3 p-4">
            <div className="flex items-start justify-between gap-3">
              <label htmlFor="general-comments" className="text-sm font-medium text-foreground">
                {REQUIRED_OPEN_ENDED_QUESTION}{' '}
                <span className="font-semibold text-destructive">*</span>
              </label>
              <span className="inline-flex items-center rounded-md border border-destructive/40 bg-destructive/5 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-destructive">
                Required
              </span>
            </div>
            <Textarea
              id="general-comments"
              ref={openEndedTextareaRef}
              value={openResponse}
              onChange={(event) => handleOpenResponseChange(event.target.value)}
              onBlur={handleOpenResponseBlur}
              placeholder="Share your overall feedback about the teacher."
              aria-invalid={shouldShowOpenEndedBlockingError ? true : undefined}
              aria-describedby={
                shouldShowOpenEndedBlockingError
                  ? 'general-comments-status general-comments-error'
                  : 'general-comments-status'
              }
              className={cn(
                'min-h-[120px] w-full resize-none rounded-lg shadow-sm transition-colors duration-200 placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-primary',
                shouldShowOpenEndedBlockingError &&
                  'border-destructive focus-visible:ring-destructive',
                !shouldShowOpenEndedBlockingError &&
                  hasRatingCommentMismatchReview &&
                  'border-amber-300/80 bg-amber-50/20 focus-visible:ring-amber-500/70',
              )}
            />
            <OpenEndedCharacterCounter
              value={openResponse}
              minCharacters={MIN_REQUIRED_OPEN_ENDED_CHARACTERS}
              maxCharacters={MAX_OPEN_ENDED_CHARACTERS}
              statusId="general-comments-status"
              errorId="general-comments-error"
              showBlockingError={shouldShowOpenEndedBlockingError}
            />
          </div>
        </div>
      )}

      <div className="space-y-2">
        <div className="sticky bottom-4 z-20 rounded-xl border border-border/60 bg-background/90 px-4 py-3 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-background/75">
          <div className="grid gap-3 sm:grid-cols-[auto_1fr_auto] sm:items-center">
            <div className="sm:justify-self-start">
              <Button
                variant="ghost"
                onClick={handleBack}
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
                className="w-full min-w-[120px] cursor-pointer font-semibold disabled:cursor-not-allowed sm:w-auto"
              >
                {step === 1 ? 'Next' : 'Submit'}
              </Button>
            </div>
          </div>
        </div>
      </div>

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
