import type { InputHTMLAttributes } from 'react'
import { forwardRef } from 'react'

import { cn } from '@/lib/utils'

export type CheckboxProps = InputHTMLAttributes<HTMLInputElement>

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>((props, ref) => {
  const { className, ...rest } = props

  return (
    <input
      ref={ref}
      type="checkbox"
      className={cn(
        'h-[18px] w-[18px] cursor-pointer rounded-sm border-gray-300 text-[#8b8be1] accent-[#8b8be1] focus:ring-[#8b8be1] focus-visible:outline-none focus-visible:ring-2',
        className,
      )}
      {...rest}
    />
  )
})

Checkbox.displayName = 'Checkbox'
