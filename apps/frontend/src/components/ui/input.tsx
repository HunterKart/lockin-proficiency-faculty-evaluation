import type { InputHTMLAttributes } from 'react'
import { forwardRef } from 'react'

import { cn } from '@/lib/utils'

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  sensitive?: boolean
}

export const Input = forwardRef<HTMLInputElement, InputProps>((props, ref) => {
  const {
    className,
    type = 'text',
    sensitive = false,
    autoComplete,
    autoCapitalize,
    autoCorrect,
    spellCheck,
    ...rest
  } = props

  const resolvedAutoComplete = autoComplete ?? (sensitive ? 'off' : undefined)
  const resolvedAutoCapitalize = sensitive ? 'none' : autoCapitalize
  const resolvedAutoCorrect = sensitive ? 'off' : autoCorrect
  const resolvedSpellCheck = sensitive ? false : spellCheck
  const autofillGuardProps =
    sensitive && autoComplete == null
      ? ({
          'data-1p-ignore': 'true',
          'data-lpignore': 'true',
          'data-form-type': 'other',
        } as const)
      : undefined

  return (
    <input
      ref={ref}
      type={type}
      className={cn(
        'flex h-11 w-full rounded-md border border-input bg-background px-4 text-sm leading-6 text-foreground shadow-sm transition placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      autoComplete={resolvedAutoComplete}
      autoCapitalize={resolvedAutoCapitalize}
      autoCorrect={resolvedAutoCorrect}
      spellCheck={resolvedSpellCheck}
      {...autofillGuardProps}
      {...rest}
    />
  )
})

Input.displayName = 'Input'
