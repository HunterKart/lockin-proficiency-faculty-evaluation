import type { InputHTMLAttributes } from 'react'
import { forwardRef, useEffect, useState } from 'react'

import { Eye, EyeOff } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  sensitive?: boolean
}

function hasInputValue(value: InputHTMLAttributes<HTMLInputElement>['value']): boolean {
  if (typeof value === 'string') return value.length > 0
  if (typeof value === 'number') return String(value).length > 0
  if (Array.isArray(value)) return value.some((entry) => String(entry).length > 0)
  return false
}

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>((props, ref) => {
  const { className, defaultValue, onChange, sensitive = true, value, ...rest } = props
  const [revealed, setRevealed] = useState(false)
  const [hasValue, setHasValue] = useState(
    () => hasInputValue(value) || hasInputValue(defaultValue),
  )

  useEffect(() => {
    if (value === undefined) return
    const nextHasValue = hasInputValue(value)
    setHasValue(nextHasValue)
    if (!nextHasValue) {
      setRevealed(false)
    }
  }, [value])

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextHasValue = event.target.value.length > 0
    setHasValue(nextHasValue)
    if (!nextHasValue) {
      setRevealed(false)
    }
    onChange?.(event)
  }

  return (
    <div className="relative">
      <Input
        ref={ref}
        {...rest}
        defaultValue={defaultValue}
        value={value}
        type={revealed ? 'text' : 'password'}
        sensitive={sensitive}
        data-password-toggle-input="true"
        className={cn('pr-12', className)}
        onChange={handleChange}
      />
      {hasValue ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute right-1 top-1/2 size-9 -translate-y-1/2 rounded-md text-muted-foreground hover:bg-transparent hover:text-foreground"
          aria-label={revealed ? 'Hide password' : 'Show password'}
          aria-pressed={revealed}
          onClick={() => setRevealed((current) => !current)}
        >
          {revealed ? (
            <EyeOff className="size-4" aria-hidden="true" />
          ) : (
            <Eye className="size-4" aria-hidden="true" />
          )}
        </Button>
      ) : null}
    </div>
  )
})

PasswordInput.displayName = 'PasswordInput'
