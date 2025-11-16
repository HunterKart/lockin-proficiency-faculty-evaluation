import { useId } from 'react'

import type { LikertScale } from '@/api/evaluations/templates'
import { cn } from '@/lib/utils'

import { getLikertScaleOptions } from './likert-options'

type EvaluationLikertQuestionProps = {
  prompt: string
  likertScale: LikertScale
  required?: boolean
  value?: number | null
  onValueChange?: (value: number) => void
  disabled?: boolean
  readOnly?: boolean
}

export function EvaluationLikertQuestion({
  prompt,
  likertScale,
  required = true,
  value = null,
  onValueChange,
  disabled = false,
  readOnly = false,
}: EvaluationLikertQuestionProps) {
  const groupName = useId()
  const options = getLikertScaleOptions(likertScale)
  const isReadOnly = disabled || readOnly
  const questionLabel = prompt?.trim() || 'Likert question'

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-4">
        <p className="font-medium text-sm text-foreground">{questionLabel}</p>
        <span
          className={cn(
            'text-xs font-semibold uppercase tracking-wide',
            required ? 'text-destructive' : 'text-muted-foreground',
          )}
        >
          {required ? 'Required' : 'Optional'}
        </span>
      </div>
      <div
        role="radiogroup"
        aria-label={questionLabel}
        className="grid gap-2 sm:gap-3"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              'group flex cursor-pointer flex-col items-center rounded-md border border-border/60 px-2 py-3 text-center text-xs transition hover:border-primary',
              isReadOnly && 'cursor-not-allowed opacity-70 hover:border-border/60',
            )}
          >
            <input
              type="radio"
              className="sr-only"
              name={groupName}
              value={option.value}
              checked={value === option.value}
              onChange={(event) => {
                if (isReadOnly) return
                const nextValue = Number(event.target.value)
                onValueChange?.(nextValue)
              }}
              disabled={isReadOnly}
            />
            <span
              className={cn(
                'flex h-9 w-9 items-center justify-center rounded-full border-2 text-sm font-semibold transition',
                value === option.value
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border text-foreground',
              )}
              aria-hidden="true"
            >
              {option.value}
            </span>
            <span className="mt-2 text-xs text-muted-foreground">{option.label}</span>
          </label>
        ))}
      </div>
    </div>
  )
}
