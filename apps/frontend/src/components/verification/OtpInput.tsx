import type { ChangeEvent, ClipboardEvent, JSX, KeyboardEvent } from 'react'
import { useMemo, useRef } from 'react'

import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

type OtpInputProps = {
  value: string
  onChange: (value: string) => void
  length?: number
  disabled?: boolean
  className?: string
}

function sanitizeDigits(value: string): string {
  return value.replace(/[^0-9]/g, '')
}

export function OtpInput({
  value,
  onChange,
  length = 6,
  disabled,
  className,
}: OtpInputProps): JSX.Element {
  const inputsRef = useRef<Array<HTMLInputElement | null>>([])

  const digits = useMemo(() => {
    const normalized = sanitizeDigits(value).slice(0, length)
    const parts = Array.from({ length }, (_, idx) => normalized[idx] ?? '')
    return parts
  }, [length, value])

  const focusIndex = (index: number) => {
    const el = inputsRef.current[index]
    if (el) {
      el.focus()
      el.select()
    }
  }

  const setDigitAt = (index: number, digit: string) => {
    const next = [...digits]
    next[index] = digit
    onChange(next.join(''))
  }

  const handleChange = (index: number) => (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value
    const cleaned = sanitizeDigits(raw)

    if (cleaned.length === 0) {
      setDigitAt(index, '')
      return
    }

    if (cleaned.length === 1) {
      setDigitAt(index, cleaned)
      if (index < length - 1) {
        focusIndex(index + 1)
      }
      return
    }

    const chunk = cleaned.slice(0, length)
    const next = Array.from({ length }, (_, idx) => chunk[idx] ?? '')
    onChange(next.join(''))
    const lastFilled = Math.min(length - 1, chunk.length - 1)
    focusIndex(Math.max(0, lastFilled))
  }

  const handleKeyDown = (index: number) => (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace') {
      if (digits[index]) {
        setDigitAt(index, '')
        event.preventDefault()
        return
      }
      if (index > 0) {
        focusIndex(index - 1)
        event.preventDefault()
      }
      return
    }

    if (event.key === 'ArrowLeft') {
      if (index > 0) {
        focusIndex(index - 1)
        event.preventDefault()
      }
      return
    }

    if (event.key === 'ArrowRight') {
      if (index < length - 1) {
        focusIndex(index + 1)
        event.preventDefault()
      }
      return
    }

    if (event.key === ' ') {
      event.preventDefault()
    }
  }

  const handlePaste = (index: number) => (event: ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData('text')
    const cleaned = sanitizeDigits(text)
    if (!cleaned) return

    event.preventDefault()

    const chunk = cleaned.slice(0, length)
    const next = Array.from({ length }, (_, idx) => chunk[idx] ?? '')
    onChange(next.join(''))

    const lastFilled = Math.min(length - 1, chunk.length - 1)
    focusIndex(Math.max(index, lastFilled))
  }

  return (
    <div className={cn('flex items-center justify-center gap-2', className)}>
      {digits.map((digit, idx) => (
        <Input
          key={idx}
          ref={(el) => {
            inputsRef.current[idx] = el
          }}
          value={digit}
          onChange={handleChange(idx)}
          onKeyDown={handleKeyDown(idx)}
          onPaste={handlePaste(idx)}
          disabled={disabled}
          inputMode="numeric"
          pattern="[0-9]*"
          placeholder="0"
          maxLength={1}
          aria-label={`Digit ${idx + 1} of ${length}`}
          className="h-11 w-11 rounded-md text-center text-base font-semibold placeholder:text-muted-foreground/60"
        />
      ))}
    </div>
  )
}
