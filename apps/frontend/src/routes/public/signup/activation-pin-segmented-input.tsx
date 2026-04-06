import type { ChangeEvent, ClipboardEvent, JSX, KeyboardEvent } from 'react'
import { useMemo, useRef } from 'react'

import { cn } from '@/lib/utils'

type ActivationPinSegmentedInputProps = {
  idPrefix: string
  value: string
  onValueChange: (value: string) => void
  disabled?: boolean
  ariaLabelPrefix: string
  testIdPrefix?: string
}

const PIN_LENGTH = 6

function toDigits(value: string): string[] {
  const normalized = value.replace(/\D/g, '').slice(0, PIN_LENGTH)
  return Array.from({ length: PIN_LENGTH }, (_, index) => normalized[index] ?? '')
}

function toCanonicalValue(digits: string[]): string {
  let lastFilledIndex = digits.length - 1
  while (lastFilledIndex >= 0 && digits[lastFilledIndex] === '') {
    lastFilledIndex -= 1
  }
  if (lastFilledIndex < 0) {
    return ''
  }
  return digits.slice(0, lastFilledIndex + 1).join('')
}

export default function ActivationPinSegmentedInput({
  idPrefix,
  value,
  onValueChange,
  disabled = false,
  ariaLabelPrefix,
  testIdPrefix,
}: ActivationPinSegmentedInputProps): JSX.Element {
  const digits = useMemo(() => toDigits(value), [value])
  const inputRefs = useRef<Array<HTMLInputElement | null>>([])

  const focusInput = (index: number) => {
    const target = inputRefs.current[index]
    if (!target) return
    target.focus()
    target.select()
  }

  const applyDigitPatch = (index: number, patch: string) => {
    const nextDigits = [...digits]
    const normalizedPatch = patch.replace(/\D/g, '')
    if (normalizedPatch.length === 0) {
      nextDigits[index] = ''
      onValueChange(toCanonicalValue(nextDigits))
      return
    }

    normalizedPatch
      .slice(0, PIN_LENGTH - index)
      .split('')
      .forEach((digit, offset) => {
        nextDigits[index + offset] = digit
      })
    onValueChange(toCanonicalValue(nextDigits))
  }

  const handleDigitChange = (index: number) => (event: ChangeEvent<HTMLInputElement>) => {
    const normalizedPatch = event.target.value.replace(/\D/g, '')
    applyDigitPatch(index, event.target.value)

    if (normalizedPatch.length === 0) {
      return
    }

    const nextFocusIndex = index + normalizedPatch.length
    if (nextFocusIndex < PIN_LENGTH) {
      focusInput(nextFocusIndex)
    }
  }

  const handleDigitPaste = (index: number) => (event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault()
    const pasted = event.clipboardData.getData('text')
    const normalizedPatch = pasted.replace(/\D/g, '')
    applyDigitPatch(index, pasted)

    if (normalizedPatch.length === 0) {
      return
    }

    const nextFocusIndex = index + normalizedPatch.length
    focusInput(Math.min(nextFocusIndex, PIN_LENGTH - 1))
  }

  const handleDigitKeyDown = (index: number) => (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault()
      focusInput(index - 1)
      return
    }

    if (event.key === 'ArrowRight' && index < PIN_LENGTH - 1) {
      event.preventDefault()
      focusInput(index + 1)
      return
    }

    if (event.key === 'Backspace' && digits[index] === '' && index > 0) {
      event.preventDefault()
      const previousIndex = index - 1
      const nextDigits = [...digits]
      nextDigits[previousIndex] = ''
      onValueChange(toCanonicalValue(nextDigits))
      focusInput(previousIndex)
    }
  }

  return (
    <div
      role="group"
      aria-label={`${ariaLabelPrefix} segmented input`}
      className="grid w-fit max-w-full grid-cols-6 gap-1.5"
    >
      {digits.map((digit, index) => (
        <input
          key={`${idPrefix}-${index + 1}`}
          ref={(node) => {
            inputRefs.current[index] = node
          }}
          id={`${idPrefix}-${index + 1}`}
          data-testid={testIdPrefix ? `${testIdPrefix}-${index + 1}` : undefined}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          maxLength={1}
          value={digit}
          onChange={handleDigitChange(index)}
          onPaste={handleDigitPaste(index)}
          onKeyDown={handleDigitKeyDown(index)}
          disabled={disabled}
          aria-label={`${ariaLabelPrefix} digit ${index + 1} of ${PIN_LENGTH}`}
          className={cn(
            'h-10 w-10 rounded-md border border-input bg-background text-center text-base font-medium text-foreground shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 sm:h-11 sm:w-11',
          )}
        />
      ))}
    </div>
  )
}
