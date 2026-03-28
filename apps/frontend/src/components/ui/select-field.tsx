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
  id: string
  label?: string
  value: string
  options: SelectFieldOption[]
  onValueChange: (value: string) => void
  placeholder: string
  disabled?: boolean
  ariaInvalid?: boolean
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
  containerClassName,
  labelClassName,
  triggerClassName,
  contentClassName,
}: SelectFieldProps) {
  return (
    <div className={cn('space-y-1.5', containerClassName)}>
      {label ? (
        <Label htmlFor={id} className={cn('text-sm font-medium', labelClassName)}>
          {label}
        </Label>
      ) : null}
      <Select value={value} onValueChange={onValueChange} disabled={disabled}>
        <SelectTrigger
          id={id}
          aria-invalid={ariaInvalid ? true : undefined}
          className={cn('w-full', triggerClassName)}
        >
          <SelectValue placeholder={placeholder} />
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
