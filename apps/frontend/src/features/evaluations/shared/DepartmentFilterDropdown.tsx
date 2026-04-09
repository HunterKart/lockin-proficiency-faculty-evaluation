import { useState, type JSX } from 'react'
import { Check, ChevronDown, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

export type DepartmentFilterOption = {
  value: string
  label: string
  departmentHead: string
  code?: string
  disabled?: boolean
  disabledReason?: string | null
}

type DepartmentFilterDropdownProps = {
  id: string
  label: string
  value: string | null
  options: DepartmentFilterOption[]
  onValueChange: (value: string | null) => void
  placeholder?: string
  searchPlaceholder?: string
  emptyMessage?: string
  clearSelectionLabel?: string
  allowClear?: boolean
  disabled?: boolean
  containerClassName?: string
  labelClassName?: string
  triggerClassName?: string
  popoverContentClassName?: string
  showDepartmentHead?: boolean
}

function DepartmentFilterDropdown({
  id,
  label,
  value,
  options,
  onValueChange,
  placeholder = 'Select Department',
  searchPlaceholder = 'Search department or head...',
  emptyMessage = 'No department found.',
  clearSelectionLabel = 'Clear selection',
  allowClear = true,
  disabled,
  containerClassName,
  labelClassName,
  triggerClassName,
  popoverContentClassName,
  showDepartmentHead = true,
}: DepartmentFilterDropdownProps): JSX.Element {
  const [open, setOpen] = useState(false)
  const labelId = `${id}-label`
  const valueId = `${id}-value`
  const listboxId = `${id}-listbox`
  const selectedOption = options.find((option) => option.value === value) ?? null
  const sortedOptions = [...options].sort((left, right) => left.label.localeCompare(right.label))

  return (
    <div className={cn('space-y-1.5', containerClassName)}>
      <Label id={labelId} htmlFor={id} className={cn('text-sm font-medium', labelClassName)}>
        {label}
      </Label>
      <Popover open={disabled ? false : open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            size="md"
            role="combobox"
            aria-expanded={open}
            aria-controls={listboxId}
            aria-haspopup="listbox"
            aria-labelledby={`${labelId} ${valueId}`}
            disabled={disabled}
            className={cn(
              'h-11 w-full justify-between rounded-xl bg-background/95 px-4 text-left text-sm font-medium shadow-none',
              triggerClassName,
            )}
          >
            <span
              id={valueId}
              className={cn(
                'truncate',
                selectedOption ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              {selectedOption ? selectedOption.label : placeholder}
            </span>
            <ChevronDown className="ml-3 size-4 shrink-0 text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className={cn('w-[var(--radix-popover-trigger-width)] p-0', popoverContentClassName)}
        >
          <Command>
            <CommandInput placeholder={searchPlaceholder} autoFocus />
            <CommandList id={listboxId} role="listbox" aria-label={label}>
              <CommandEmpty>{emptyMessage}</CommandEmpty>
              {allowClear && selectedOption ? (
                <>
                  <CommandGroup>
                    <CommandItem
                      role="option"
                      aria-label={clearSelectionLabel}
                      onSelect={() => {
                        onValueChange(null)
                        setOpen(false)
                      }}
                      className="gap-3 px-3 py-3 text-muted-foreground"
                    >
                      <X className="size-4" />
                      <span>{clearSelectionLabel}</span>
                    </CommandItem>
                  </CommandGroup>
                  <CommandSeparator />
                </>
              ) : null}
              <CommandGroup>
                {sortedOptions.map((option) => {
                  const isSelected = option.value === value
                  const optionSearchValue = showDepartmentHead
                    ? `${option.label} ${option.departmentHead} ${option.code ?? ''}`
                    : `${option.label} ${option.code ?? ''}`
                  const optionAriaLabel = showDepartmentHead
                    ? `${option.label} — ${option.departmentHead}`
                    : option.label

                  return (
                      <CommandItem
                      key={option.value}
                      value={optionSearchValue}
                      role="option"
                      aria-label={optionAriaLabel}
                      aria-disabled={option.disabled ? true : undefined}
                      aria-selected={isSelected}
                      disabled={option.disabled}
                      onSelect={() => {
                        if (option.disabled) {
                          return
                        }
                        onValueChange(option.value)
                        setOpen(false)
                      }}
                      className={cn(
                        'items-start gap-3 px-3 py-3',
                        option.disabled && 'cursor-not-allowed opacity-60',
                      )}
                    >
                      <Check
                        className={cn(
                          'mt-0.5 size-4 shrink-0 text-primary transition-opacity',
                          isSelected ? 'opacity-100' : 'opacity-0',
                        )}
                      />
                      <div className={cn('min-w-0', showDepartmentHead ? 'space-y-1' : '')}>
                        <p className="truncate text-sm font-medium leading-6 text-foreground">
                          {option.label}
                        </p>
                        {showDepartmentHead ? (
                          <p className="truncate text-xs font-medium leading-5 text-muted-foreground">
                            {option.departmentHead}
                          </p>
                        ) : null}
                        {option.disabledReason ? (
                          <p className="text-xs leading-5 text-muted-foreground">
                            {option.disabledReason}
                          </p>
                        ) : null}
                      </div>
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  )
}

export { DepartmentFilterDropdown }
