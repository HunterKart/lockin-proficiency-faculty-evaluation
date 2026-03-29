import { cn } from '@/lib/utils'

type OpenEndedCharacterCounterProps = {
  value: string
  minCharacters: number
  maxCharacters: number
  statusId: string
  errorId: string
  showBlockingError: boolean
}

const INDICATOR_RADIUS = 9
const INDICATOR_SIZE = 24
const INDICATOR_CIRCUMFERENCE = 2 * Math.PI * INDICATOR_RADIUS

export function OpenEndedCharacterCounter({
  value,
  minCharacters,
  maxCharacters,
  statusId,
  errorId,
  showBlockingError,
}: OpenEndedCharacterCounterProps) {
  const characterCount = value.length
  const isBelowMinimum = characterCount < minCharacters
  const isOverMaximum = characterCount > maxCharacters
  const remainingToMinimum = Math.max(minCharacters - characterCount, 0)
  const exceededBy = Math.max(characterCount - maxCharacters, 0)

  const counterText = isOverMaximum
    ? `-${exceededBy}`
    : isBelowMinimum
      ? `${remainingToMinimum} more characters required`
      : `${characterCount} characters`

  const progressRatio = isOverMaximum
    ? 1
    : isBelowMinimum
      ? Math.max(0, Math.min(1, characterCount / minCharacters))
      : 1
  const strokeDashoffset = INDICATOR_CIRCUMFERENCE * (1 - progressRatio)

  const statusToneClassName = isOverMaximum
    ? 'text-destructive'
    : isBelowMinimum
      ? 'text-destructive'
      : 'text-emerald-700 dark:text-emerald-400'
  const indicatorToneClassName = isOverMaximum
    ? 'stroke-destructive'
    : isBelowMinimum
      ? 'stroke-destructive'
      : 'stroke-emerald-600 dark:stroke-emerald-400'

  const errorText = isOverMaximum
    ? `Maximum ${maxCharacters} characters exceeded`
    : `Minimum ${minCharacters} characters required`
  const shouldShowError = showBlockingError && (isBelowMinimum || isOverMaximum)

  return (
    <div className="flex items-center gap-3">
      {shouldShowError ? (
        <p id={errorId} className="text-xs font-medium text-destructive">
          {errorText}
        </p>
      ) : (
        <span aria-hidden="true" className="text-xs">
          &nbsp;
        </span>
      )}
      <div className="ml-auto flex items-center gap-2">
        <svg
          aria-hidden="true"
          width={INDICATOR_SIZE}
          height={INDICATOR_SIZE}
          viewBox={`0 0 ${INDICATOR_SIZE} ${INDICATOR_SIZE}`}
          className="shrink-0"
        >
          <circle
            cx={INDICATOR_SIZE / 2}
            cy={INDICATOR_SIZE / 2}
            r={INDICATOR_RADIUS}
            className="stroke-border/60"
            fill="none"
            strokeWidth={2}
          />
          <circle
            cx={INDICATOR_SIZE / 2}
            cy={INDICATOR_SIZE / 2}
            r={INDICATOR_RADIUS}
            fill="none"
            strokeWidth={2}
            strokeLinecap="round"
            strokeDasharray={INDICATOR_CIRCUMFERENCE}
            strokeDashoffset={strokeDashoffset}
            transform={`rotate(-90 ${INDICATOR_SIZE / 2} ${INDICATOR_SIZE / 2})`}
            className={cn(
              'transition-[stroke-dashoffset,stroke] duration-300 ease-out motion-reduce:transition-none',
              indicatorToneClassName,
            )}
          />
        </svg>
        <p
          id={statusId}
          className={cn(
            'text-xs font-medium transition-colors duration-200 motion-reduce:transition-none',
            statusToneClassName,
          )}
          aria-live="polite"
        >
          {counterText}
        </p>
      </div>
    </div>
  )
}
