import type { ComponentProps } from 'react'

import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

type EvaluationOpenQuestionProps = {
  prompt: string
  required?: boolean
  placeholder?: string | null
  value?: string
  onChange?: ComponentProps<typeof Textarea>['onChange']
  disabled?: boolean
  readOnly?: boolean
}

export function EvaluationOpenQuestion({
  prompt,
  required = false,
  placeholder,
  value,
  onChange,
  disabled = false,
  readOnly = false,
}: EvaluationOpenQuestionProps) {
  const label = prompt?.trim() || 'Open-ended question'
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-4">
        <p className="font-medium text-sm text-foreground">{label}</p>
        <span
          className={cn(
            'text-xs font-semibold uppercase tracking-wide',
            required ? 'text-destructive' : 'text-muted-foreground',
          )}
        >
          {required ? 'Required' : 'Optional'}
        </span>
      </div>
      <Textarea
        value={value ?? ''}
        readOnly={readOnly}
        disabled={disabled || readOnly}
        onChange={onChange}
        placeholder={placeholder ?? 'Enter response'}
        className="min-h-[120px]"
      />
    </div>
  )
}
