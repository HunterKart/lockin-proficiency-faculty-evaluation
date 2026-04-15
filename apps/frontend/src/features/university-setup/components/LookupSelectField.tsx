import type { JSX } from 'react'
import { useMemo, useState } from 'react'

import { Check, ChevronDown, Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

export type LookupSelectOption = {
  value: string
  label: string
}

type LookupSelectFieldProps = {
  id: string
  value: string
  options: LookupSelectOption[]
  selectedOption?: LookupSelectOption | null
  placeholder: string
  searchPlaceholder: string
  emptyMessage: string
  disabled?: boolean
  loading?: boolean
  ariaInvalid?: boolean
  onValueChange: (value: string) => void
  searchValue: string
  onSearchValueChange: (value: string) => void
}

export function LookupSelectField({
  id,
  value,
  options,
  selectedOption,
  placeholder,
  searchPlaceholder,
  emptyMessage,
  disabled,
  loading,
  ariaInvalid,
  onValueChange,
  searchValue,
  onSearchValueChange,
}: LookupSelectFieldProps): JSX.Element {
  const [open, setOpen] = useState(false)
  const mergedOptions = useMemo(() => {
    if (!selectedOption || options.some((option) => option.value === selectedOption.value)) {
      return options
    }
    return [selectedOption, ...options]
  }, [options, selectedOption])
  const activeOption =
    mergedOptions.find((option) => option.value === value) ?? selectedOption ?? null

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        if (!nextOpen) {
          onSearchValueChange('')
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={ariaInvalid}
          disabled={disabled}
          className={cn(
            'h-11 w-full justify-between rounded-xl bg-background px-4 text-left text-sm font-normal shadow-none',
            !activeOption && 'text-muted-foreground',
          )}
        >
          <span className="truncate">{activeOption?.label ?? placeholder}</span>
          {loading ? (
            <Loader2 className="ml-3 size-4 shrink-0 animate-spin text-muted-foreground" />
          ) : (
            <ChevronDown className="ml-3 size-4 shrink-0 text-muted-foreground" />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-0">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder={searchPlaceholder}
            value={searchValue}
            onValueChange={onSearchValueChange}
            autoFocus
          />
          <CommandList className="max-h-64">
            <CommandEmpty>{loading ? 'Loading options…' : emptyMessage}</CommandEmpty>
            <CommandGroup>
              {mergedOptions.map((option) => (
                <CommandItem
                  key={option.value}
                  value={option.value}
                  onSelect={() => {
                    onValueChange(option.value)
                    setOpen(false)
                    onSearchValueChange('')
                  }}
                  className="gap-3 px-3 py-3"
                >
                  <Check
                    className={cn(
                      'size-4 shrink-0 text-primary transition-opacity',
                      option.value === value ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                  <span className="min-w-0 truncate">{option.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
