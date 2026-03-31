import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import { memo, useCallback, type ChangeEventHandler, type JSX } from 'react'

import { cn } from '@/lib/utils'

export type EvaluationLikertOption = {
  value: number
  label: string
}

type EvaluationLikertScaleHeaderProps = {
  options: readonly EvaluationLikertOption[]
}

type InteractiveChoiceGridProps = {
  mode: 'interactive'
  options: readonly EvaluationLikertOption[]
  criterionId: string
  name: string
  questionText: string
  selectedValue?: number
  onValueChange: (criterionId: string, value: number) => void
}

type ReadOnlyChoiceGridProps = {
  mode: 'readonly'
  options: readonly EvaluationLikertOption[]
  questionText: string
  selectedValue?: number
}

function getGridTemplateColumns(options: readonly EvaluationLikertOption[]) {
  return `repeat(${options.length}, minmax(64px, 64px))`
}

const evaluatorTooltipContentClass =
  'z-50 w-fit origin-(--radix-tooltip-content-transform-origin) rounded-md border border-border/70 bg-background/96 px-2.5 py-1 text-[11px] font-medium leading-none text-muted-foreground shadow-sm backdrop-blur-sm animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[side=bottom]:slide-in-from-top-1 data-[side=left]:slide-in-from-right-1 data-[side=right]:slide-in-from-left-1 data-[side=top]:slide-in-from-bottom-1 supports-[backdrop-filter]:bg-background/92'

type LikertTooltipProps = {
  label: string
  children: JSX.Element
}

function LikertTooltip({ label, children }: LikertTooltipProps): JSX.Element {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side="top"
          sideOffset={6}
          collisionPadding={8}
          className={evaluatorTooltipContentClass}
        >
          {label}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  )
}

export function EvaluationLikertScaleHeader({
  options,
}: EvaluationLikertScaleHeaderProps): JSX.Element {
  return (
    <div className="hidden self-start sm:block sm:justify-self-end">
      <div className="grid gap-3" style={{ gridTemplateColumns: getGridTemplateColumns(options) }}>
        {options.map((option) => (
          <span
            key={option.value}
            className="w-16 text-center text-[10px] font-medium leading-tight text-muted-foreground"
          >
            {option.label}
          </span>
        ))}
      </div>
    </div>
  )
}

export const EvaluationLikertChoiceGrid = memo(function EvaluationLikertChoiceGrid(
  props: InteractiveChoiceGridProps | ReadOnlyChoiceGridProps,
): JSX.Element {
  const { options, questionText, selectedValue } = props
  const interactiveCriterionId = props.mode === 'interactive' ? props.criterionId : undefined
  const interactiveValueChange = props.mode === 'interactive' ? props.onValueChange : undefined

  const handleInteractiveChange = useCallback<ChangeEventHandler<HTMLInputElement>>(
    (event) => {
      if (!interactiveCriterionId || !interactiveValueChange) {
        return
      }

      interactiveValueChange(interactiveCriterionId, Number(event.target.value))
    },
    [interactiveCriterionId, interactiveValueChange],
  )

  return (
    <div className="self-start sm:justify-self-end">
      <div className="grid gap-3" style={{ gridTemplateColumns: getGridTemplateColumns(options) }}>
        {options.map((option) => {
          const tooltipLabel = `${option.value} - ${option.label}`
          const isSelected = selectedValue === option.value

          if (props.mode === 'interactive') {
            const inputId = `${props.name}-${option.value}`

            return (
              <LikertTooltip key={inputId} label={tooltipLabel}>
                <label
                  htmlFor={inputId}
                  className="flex h-10 w-16 cursor-pointer items-center justify-center"
                >
                  <input
                    id={inputId}
                    type="radio"
                    name={props.name}
                    value={option.value}
                    checked={isSelected}
                    onChange={handleInteractiveChange}
                    aria-label={`${tooltipLabel} for ${questionText}`}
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
              </LikertTooltip>
            )
          }

          return (
            <LikertTooltip key={`${questionText}-${option.value}`} label={tooltipLabel}>
              <div
                tabIndex={0}
                aria-label={`${tooltipLabel} for ${questionText}`}
                className="ring-offset-background focus-visible:ring-ring flex h-10 w-16 items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
              >
                <span
                  className={cn(
                    'flex h-10 w-10 items-center justify-center rounded-full border text-sm font-semibold transition-colors',
                    isSelected
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border text-muted-foreground/60',
                  )}
                  aria-hidden="true"
                >
                  {option.value}
                </span>
              </div>
            </LikertTooltip>
          )
        })}
      </div>
    </div>
  )
})

EvaluationLikertChoiceGrid.displayName = 'EvaluationLikertChoiceGrid'
