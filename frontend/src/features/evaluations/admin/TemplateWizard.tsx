import { useEffect, useMemo, useState } from 'react'

import type { TemplateDetail, TemplateUpsertPayload } from '@/api/evaluations/templates'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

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

function createDefaultCriteria(): DraftCriterion[] {
  return [
    { key: 'criterion-1', title: 'Instruction Clarity', description: '', weight: 34 },
    { key: 'criterion-2', title: 'Engagement', description: '', weight: 33 },
    { key: 'criterion-3', title: 'Support', description: '', weight: 33 },
  ]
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

type TemplateWizardProps = {
  open: boolean
  mode?: 'create' | 'edit'
  initialTemplate?: TemplateDetail | null
  isSubmitting?: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (payload: TemplateUpsertPayload) => Promise<void> | void
}

export function TemplateWizard({
  open,
  mode = 'create',
  initialTemplate,
  isSubmitting = false,
  onOpenChange,
  onSubmit,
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
    if (open && initialTemplate) {
      setName(initialTemplate.name)
      setIntendedEvaluator(initialTemplate.intended_evaluator)
      setLikertScale(initialTemplate.likert_scale)
      setCriteria(mapDetailToDraftCriteria(initialTemplate))
      setQuestions(mapDetailToDraftQuestions(initialTemplate))
      setStepIndex(0)
    }
    if (!open && mode === 'create') {
      setStepIndex(0)
      setName('')
      setIntendedEvaluator('student')
      setLikertScale('5_point')
      const defaults = createDefaultCriteria()
      setCriteria(defaults)
      setQuestions(createDefaultQuestions(defaults))
      setFormError(null)
    }
  }, [open, initialTemplate, mode])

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

  function buildPayload(): TemplateUpsertPayload {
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
    }
  }

  async function handleSubmit() {
    try {
      setFormError(null)
      const payload = buildPayload()
      await onSubmit(payload)
      onOpenChange(false)
    } catch (error) {
      setFormError('Something went wrong while saving the template. Please try again.')
    }
  }

  const currentStep = STEPS[stepIndex]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {mode === 'create' ? 'Create evaluation template' : 'Edit template'}
          </DialogTitle>
          <p className="text-sm text-muted-foreground">
            Step {stepIndex + 1} of {STEPS.length}: {currentStep}
          </p>
        </DialogHeader>
        {formError ? (
          <div className="rounded-md border border-destructive bg-destructive/10 p-3 text-sm text-destructive">
            {formError}
          </div>
        ) : null}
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
            {criteria.map((criterion, index) => (
              <div key={criterion.key} className="rounded-lg border p-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label htmlFor={`${criterion.key}-title`}>Criterion {index + 1}</Label>
                    <Input
                      id={`${criterion.key}-title`}
                      value={criterion.title}
                      onChange={(event) => updateCriterion(index, { title: event.target.value })}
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
            ))}
          </section>
        )}
        {stepIndex === 2 && (
          <section className="space-y-6">
            {criteria.map((criterion) => {
              const criterionQuestions = questions.filter(
                (question) => question.criterionKey === criterion.key && question.type === 'likert',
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
                        {criterionQuestions.length > 3 && (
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
                {questions.filter((question) => question.type === 'likert').length} rating questions
                · {questions.filter((question) => question.type === 'open_ended').length} open
                prompts
              </p>
            </div>
          </section>
        )}
        <DialogFooter className="mt-6">
          {stepIndex > 0 ? (
            <Button variant="ghost" onClick={goToPreviousStep} type="button">
              Back
            </Button>
          ) : (
            <span />
          )}
          {stepIndex < STEPS.length - 1 ? (
            <Button onClick={goToNextStep} type="button" disabled={!name.trim()}>
              Next
            </Button>
          ) : (
            <Button type="button" onClick={handleSubmit} disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : mode === 'create' ? 'Save template' : 'Update template'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
