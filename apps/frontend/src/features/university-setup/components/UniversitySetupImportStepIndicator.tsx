import type { JSX } from 'react'

import { Check } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type UniversitySetupImportStep = {
  key: string
  label: string
}

type UniversitySetupImportStepIndicatorProps = {
  steps: UniversitySetupImportStep[]
  currentStep: string
  onStepChange: (step: string) => void
  canNavigateToStep: (step: string) => boolean
  ariaLabel: string
}

export function UniversitySetupImportStepIndicator({
  steps,
  currentStep,
  onStepChange,
  canNavigateToStep,
  ariaLabel,
}: UniversitySetupImportStepIndicatorProps): JSX.Element {
  const currentIndex = steps.findIndex((step) => step.key === currentStep)

  return (
    <nav aria-label={ariaLabel} className="border-b border-border px-6 py-4">
      <ol className={cn('grid gap-2', steps.length > 2 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
        {steps.map((step, index) => {
          const isCurrent = step.key === currentStep
          const isComplete = currentIndex >= 0 && index < currentIndex
          const canJump = canNavigateToStep(step.key)

          return (
            <Button
              key={step.key}
              type="button"
              variant="ghost"
              onClick={() => onStepChange(step.key)}
              disabled={!canJump}
              aria-current={isCurrent ? 'step' : undefined}
              aria-label={`Go to ${step.label} step`}
              className={cn(
                'h-auto justify-start gap-3 rounded-lg border px-3 py-3 text-left text-sm',
                isCurrent
                  ? 'border-primary/40 bg-primary/5 text-foreground'
                  : isComplete
                    ? 'border-border bg-muted/20 text-foreground'
                    : 'border-border/80 bg-background text-muted-foreground',
              )}
            >
              <span
                className={cn(
                  'flex size-7 shrink-0 items-center justify-center rounded-md border text-xs font-semibold',
                  isCurrent
                    ? 'border-primary/40 bg-primary text-primary-foreground'
                    : isComplete
                      ? 'border-border bg-background'
                      : 'border-border bg-muted/30',
                )}
              >
                {isComplete ? <Check className="size-4" /> : index + 1}
              </span>
              <span className="font-medium">{step.label}</span>
            </Button>
          )
        })}
      </ol>
    </nav>
  )
}
