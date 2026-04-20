import { useId } from 'react'

import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

export type SelectFieldOption = {
  value: string
  label: string
  disabled?: boolean
  disabledReason?: string
}

type SelectFieldProps = {
  id?: string
  label?: string
  value: string
  options: SelectFieldOption[]
  onValueChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
  ariaInvalid?: boolean
  className?: string
  containerClassName?: string
  labelClassName?: string
  triggerClassName?: string
  contentClassName?: string
}

function SelectField({
  id,
  label,
  value,
  options,
  onValueChange,
  placeholder,
  disabled,
  ariaInvalid,
  className,
  containerClassName,
  labelClassName,
  triggerClassName,
  contentClassName,
}: SelectFieldProps) {
  const generatedId = useId()
  const resolvedId = id ?? generatedId
  const labelId = `${resolvedId}-label`
  const resolvedPlaceholder = placeholder ?? 'Select an option'

  return (
    <div className={cn('space-y-1.5', className, containerClassName)}>
      {label ? (
        <Label
          id={labelId}
          htmlFor={resolvedId}
          className={cn('text-sm font-medium', labelClassName)}
        >
          {label}
        </Label>
      ) : null}
      <Select value={value} onValueChange={onValueChange} disabled={disabled}>
        <SelectTrigger
          id={resolvedId}
          disabled={disabled}
          aria-disabled={disabled ? true : undefined}
          data-disabled={disabled ? '' : undefined}
          aria-invalid={ariaInvalid ? true : undefined}
          aria-labelledby={label ? labelId : undefined}
          aria-label={label ? undefined : resolvedPlaceholder}
          className={cn(
            'w-full',
            disabled && 'pointer-events-none cursor-not-allowed opacity-50',
            triggerClassName,
          )}
        >
          <SelectValue placeholder={resolvedPlaceholder} />
        </SelectTrigger>
        <SelectContent
          position="popper"
          className={cn('w-[var(--radix-select-trigger-width)]', contentClassName)}
        >
          <SelectGroup>
            {options.map((option) => {
              const selectItem = (
                <SelectItem
                  key={option.value}
                  value={option.value}
                  disabled={option.disabled}
                  textValue={option.label}
                >
                  {option.label}
                </SelectItem>
              )

              if (option.disabled && option.disabledReason) {
                return (
                  <Tooltip key={option.value}>
                    <TooltipTrigger asChild>{selectItem}</TooltipTrigger>
                    <TooltipContent side="top" sideOffset={6}>
                      {option.disabledReason}
                    </TooltipContent>
                  </Tooltip>
                )
              }

              return selectItem
            })}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  )
}

export { SelectField }
