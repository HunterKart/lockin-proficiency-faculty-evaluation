import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'

export type SelectFieldOption = {
  value: string
  label: string
  disabled?: boolean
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
          className={cn(
            'h-11 w-full justify-between bg-background text-left text-sm shadow-sm',
            triggerClassName,
          )}
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent
          position="popper"
          className={cn('w-[var(--radix-select-trigger-width)]', contentClassName)}
        >
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

export { SelectField }
