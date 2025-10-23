import type { ButtonHTMLAttributes } from 'react'
import { useNavigate } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'

export type BackButtonProps = {
  fallbackHref?: string
  label?: string
  className?: string
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'onClick'>

const DEFAULT_FALLBACK = '/'
const DEFAULT_LABEL = 'Back'

export function BackButton({
  fallbackHref = DEFAULT_FALLBACK,
  label = DEFAULT_LABEL,
  className,
  ...buttonProps
}: BackButtonProps) {
  const navigate = useNavigate()

  const handleBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back()
      return
    }

    navigate({ to: fallbackHref })
  }

  return (
    <Button
      type="button"
      variant="ghost"
      className={className}
      onClick={handleBack}
      aria-label={label}
      {...buttonProps}
    >
      {label}
    </Button>
  )
}
