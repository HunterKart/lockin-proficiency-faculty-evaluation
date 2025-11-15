import { useEffect, useMemo, useState } from 'react'

import type { TemplateDetail, TemplateUpsertPayload } from '@/api/evaluations/templates'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

const MIN_CRITERIA = 1
const MAX_CRITERIA = 10
const WEIGHT_TOLERANCE = 0.01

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

const STEPS = ['Details', 'Criteria', 'Questions', 'Review'] as const
type WizardIntent = 'activate' | 'save_draft'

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
  mode?: 'create' | 'edit'
  initialTemplate?: TemplateDetail | null
  isSubmitting?: boolean
  onSubmit: (payload: TemplateUpsertPayload) => Promise<void> | void
  onCancel: () => void
}

export function TemplateWizard({
  mode = 'create',
  initialTemplate,
  isSubmitting = false,
  onSubmit,
  onCancel,
}: TemplateWizardProps) {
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
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    if (initialTemplate) {
      setName(initialTemplate.name)
      setIntendedEvaluator(initialTemplate.intended_evaluator)
      setLikertScale(initialTemplate.likert_scale)
      setCriteria(mapDetailToDraftCriteria(initialTemplate))
      setQuestions(mapDetailToDraftQuestions(initialTemplate))
      setStepIndex(0)
      setFormError(null)
      return
    }

    if (mode === 'create') {
      setName('')
      setIntendedEvaluator('student')
      setLikertScale('5_point')
      const defaults = createDefaultCriteria()
      setCriteria(defaults)
      setQuestions(createDefaultQuestions(defaults))
      setStepIndex(0)
      setFormError(null)
    }
  }, [initialTemplate, mode])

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

  function removeCriterion(criterionKey: string) {
    if (criteria.length <= MIN_CRITERIA) return
    const linkedQuestions = questions.filter(
      (question) => question.criterionKey === criterionKey && question.type === 'likert',
    )
    const hasEditedPrompts = linkedQuestions.some((question) => question.prompt.trim().length > 0)
    if (hasEditedPrompts && typeof window !== 'undefined') {
      const confirmed = window.confirm(
        `Removing this criterion will delete ${linkedQuestions.length} question(s). Continue?`,
      )
      if (!confirmed) {
        return
      }
    }
    setCriteria((prev) => prev.filter((criterion) => criterion.key !== criterionKey))
    setQuestions((prev) => prev.filter((question) => question.criterionKey !== criterionKey))
  }

  function updateQuestion(index: number, updates: Partial<DraftQuestion>) {
    setQuestions((prev) => {
      const next = [...prev]
      next[index] = { ...next[index], ...updates }
      return next
    })
  }

  function addLikertQuestion(criterionKey: string) {
    setQuestions((prev) => [
      ...prev,
      {
        key: `${criterionKey}-extra-${prev.length}`,
        criterionKey,
        type: 'likert',
        prompt: 'New question',
        placeholder: '',
        isRequired: true,
      },
    ])
  }

  function addOpenEndedQuestion() {
    setQuestions((prev) => [
      ...prev,
      {
        key: `open-${prev.length}`,
        criterionKey: null,
        type: 'open_ended',
        prompt: 'Additional feedback',
        placeholder: 'Share specifics to help faculty improve.',
        isRequired: false,
      },
    ])
  }

  function removeQuestion(questionKey: string) {
    setQuestions((prev) => prev.filter((question) => question.key !== questionKey))
  }

  function goToNextStep() {
    setStepIndex((prev) => Math.min(prev + 1, STEPS.length - 1))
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

  const canProceedFromDetails = Boolean(name.trim())
  const canProceedFromCriteria = criteriaStepErrors.length === 0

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
      const payload = buildPayload(intent)
      await onSubmit(payload)
    } catch {
      setFormError('Something went wrong while saving the template. Please try again.')
    }
  }

  const currentStep = STEPS[stepIndex]
  const showCriteriaDraftAction = stepIndex === 1
  const showQuestionsDraftAction = stepIndex === 2
  const canSaveDraftOnCriteria =
    criteria.length >= MIN_CRITERIA && criteria.every((criterion) => criterion.title.trim())
  const canSaveDraftOnQuestions = criteria.length >= MIN_CRITERIA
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
              Step {stepIndex + 1} of {STEPS.length}
            </p>
            <h2 className="text-2xl font-semibold">
              {mode === 'create' ? 'Create evaluation template' : 'Edit template'} — {currentStep}
            </h2>
            <p className="text-sm text-muted-foreground">
              Complete each section and use Preview to confirm before saving.
            </p>
          </div>
        </div>

        {formError ? (
          <div className="mt-4 rounded-md border border-destructive bg-destructive/10 p-3 text-sm text-destructive">
            {formError}
          </div>
        ) : null}

        <div className="mt-6 space-y-6">
          {stepIndex === 0 && (
            <section className="space-y-4">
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
                    onChange={(event) => setLikertScale(event.target.value as typeof likertScale)}
                  >
                    <option value="4_point">4-point</option>
                    <option value="5_point">5-point</option>
                    <option value="7_point">7-point</option>
                  </select>
                </div>
              </div>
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
                        onClick={() => removeCriterion(criterion.key)}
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
                {criteriaStepErrors.length > 0 ? (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-destructive">
                    {criteriaStepErrors.map((error) => (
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
              {criteria.map((criterion) => {
                const criterionQuestions = questions.filter(
                  (question) =>
                    question.criterionKey === criterion.key && question.type === 'likert',
                )
                return (
                  <div key={criterion.key} className="rounded-lg border p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-sm font-medium">{criterion.title}</h4>
                        <p className="text-xs text-muted-foreground">
                          Provide at least three rating questions per criterion.
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        type="button"
                        onClick={() => addLikertQuestion(criterion.key)}
                      >
                        Add question
                      </Button>
                    </div>
                    <div className="mt-4 space-y-3">
                      {criterionQuestions.map((question, index) => (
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
                          />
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
                      ))}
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
                    disabled={
                      questions.filter((question) => question.type === 'open_ended').length >= 3
                    }
                  >
                    Add open question
                  </Button>
                </div>
                <div className="mt-4 space-y-3">
                  {questions
                    .filter((question) => question.type === 'open_ended')
                    .map((question, index) => (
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
                        />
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
                    ))}
                </div>
              </div>
            </section>
          )}

          {stepIndex === 3 && (
            <section className="space-y-4 text-sm">
              <div className="rounded-lg border p-4">
                <h4 className="text-base font-semibold">Template summary</h4>
                <dl className="mt-4 grid gap-2 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs uppercase text-muted-foreground">Name</dt>
                    <dd>{name || 'Untitled template'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase text-muted-foreground">Intended evaluator</dt>
                    <dd className="capitalize">{intendedEvaluator.replace('_', ' ')}</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase text-muted-foreground">Likert scale</dt>
                    <dd>{likertScale.replace('_', '-')}</dd>
                  </div>
                </dl>
              </div>
              <div className="rounded-lg border p-4">
                <h4 className="text-base font-semibold">Criteria & weights</h4>
                <ul className="mt-3 space-y-2">
                  {criteria.map((criterion) => (
                    <li key={criterion.key} className="flex items-center justify-between text-sm">
                      <span>{criterion.title}</span>
                      <span className="text-muted-foreground">{criterion.weight}%</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border p-4">
                <h4 className="text-base font-semibold">Questions</h4>
                <p className="mt-1 text-xs text-muted-foreground">
                  {questions.filter((question) => question.type === 'likert').length} rating
                  questions ·{' '}
                  {questions.filter((question) => question.type === 'open_ended').length} open
                  prompts
                </p>
              </div>
            </section>
          )}
        </div>

        <div className="mt-8 flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" type="button" onClick={onCancel}>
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
                disabled={!canSaveDraft || isSubmitting}
                onClick={() => handleSubmit('save_draft')}
              >
                Save as draft
              </Button>
            ) : null}
            {stepIndex < STEPS.length - 1 ? (
              <Button
                onClick={goToNextStep}
                type="button"
                disabled={
                  stepIndex === 0
                    ? !canProceedFromDetails
                    : stepIndex === 1
                      ? !canProceedFromCriteria
                      : false
                }
              >
                Next
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => handleSubmit('activate')}
                disabled={isSubmitting}
              >
                {isSubmitting ? 'Saving…' : mode === 'create' ? 'Save template' : 'Update template'}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
