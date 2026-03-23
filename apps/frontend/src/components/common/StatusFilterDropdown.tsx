import { ChevronDown } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

export type StatusFilterOption<T extends string> = {
  value: T
  label: string
}

type StatusFilterDropdownProps<T extends string> = {
  value: T
  options: StatusFilterOption<T>[]
  allValue: T
  onValueChange: (value: T) => void
  triggerPlaceholder?: string
  allOptionLabel?: string
  triggerClassName?: string
  contentClassName?: string
  align?: 'start' | 'center' | 'end'
  sideOffset?: number
  ariaLabel?: string
  disabled?: boolean
  matchTriggerWidth?: boolean
}

export function StatusFilterDropdown<T extends string>({
  value,
  options,
  allValue,
  onValueChange,
  triggerPlaceholder = 'Filter by Status',
  allOptionLabel = 'All statuses',
  triggerClassName,
  contentClassName,
  align = 'end',
  sideOffset = 8,
  ariaLabel = 'Filter by Status',
  disabled = false,
  matchTriggerWidth = false,
}: StatusFilterDropdownProps<T>) {
  const selectedLabel =
    options.find((option) => option.value === value)?.label ?? triggerPlaceholder
  const triggerText = value === allValue ? triggerPlaceholder : selectedLabel
  const hasAllOption = options.some((option) => option.value === allValue)
  const nonAllOptions = options.filter((option) => option.value !== allValue)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          className={cn(
            'h-11 min-w-0 justify-between gap-2 bg-background px-4 text-sm font-normal shadow-sm',
            triggerClassName,
          )}
          aria-label={ariaLabel}
          disabled={disabled}
        >
          <span className="min-w-0 flex-1 truncate text-left" title={triggerText}>
            {triggerText}
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        sideOffset={sideOffset}
        className={cn(
          matchTriggerWidth ? 'w-[var(--radix-dropdown-menu-trigger-width)]' : undefined,
          contentClassName,
        )}
      >
        {hasAllOption ? (
          <DropdownMenuItem onClick={() => onValueChange(allValue)}>
            {allOptionLabel}
          </DropdownMenuItem>
        ) : null}
        {hasAllOption && nonAllOptions.length > 0 ? <DropdownMenuSeparator /> : null}
        {nonAllOptions.map((option) => (
          <DropdownMenuItem key={option.value} onClick={() => onValueChange(option.value)}>
            {option.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
