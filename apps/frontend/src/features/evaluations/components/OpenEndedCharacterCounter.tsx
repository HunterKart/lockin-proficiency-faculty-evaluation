import { cn } from '@/lib/utils'

type OpenEndedCharacterCounterProps = {
  value: string
  minCharacters: number
  maxCharacters: number
  statusId: string
  errorId: string
  showBlockingError: boolean
  inlineInField?: boolean
}

const INDICATOR_RADIUS = 11
const INDICATOR_SIZE = 28
const INDICATOR_CIRCUMFERENCE = 2 * Math.PI * INDICATOR_RADIUS

export function OpenEndedCharacterCounter({
  value,
  minCharacters,
  maxCharacters,
  statusId,
  errorId,
  showBlockingError,
  inlineInField = false,
}: OpenEndedCharacterCounterProps) {
  const characterCount = value.length
  const isBelowMinimum = characterCount < minCharacters
  const isOverMaximum = characterCount > maxCharacters
  const remainingToMinimum = Math.max(minCharacters - characterCount, 0)
  const exceededBy = Math.max(characterCount - maxCharacters, 0)

  const statusText = isOverMaximum
    ? `-${exceededBy}`
    : isBelowMinimum
      ? `${remainingToMinimum} more characters required`
      : `${characterCount} characters`
  const circleNumber = isOverMaximum
    ? `-${exceededBy}`
    : isBelowMinimum
      ? String(remainingToMinimum)
      : String(characterCount)
  const circleNumberLength = circleNumber.length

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

  const counterNode = (
    <div
      className={cn(
        'inline-flex items-center',
        inlineInField &&
          'pointer-events-none absolute right-3.5 bottom-3.5',
      )}
    >
      <div className="relative h-7 w-7 shrink-0">
        <svg
          aria-hidden="true"
          width={INDICATOR_SIZE}
          height={INDICATOR_SIZE}
          viewBox={`0 0 ${INDICATOR_SIZE} ${INDICATOR_SIZE}`}
          className="h-7 w-7"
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
        <span
          aria-hidden="true"
          className={cn(
            'absolute inset-0 flex items-center justify-center font-semibold tabular-nums',
            circleNumberLength >= 4
              ? 'text-[7px] tracking-[-0.01em]'
              : circleNumberLength === 3
                ? 'text-[8px] tracking-[-0.01em]'
                : 'text-[9px]',
            statusToneClassName,
          )}
        >
          {circleNumber}
        </span>
      </div>
      <span id={statusId} className="sr-only" aria-live="polite">
        {statusText}
      </span>
    </div>
  )

  if (inlineInField) {
    return (
      <>
        {counterNode}
        {shouldShowError ? (
          <p id={errorId} className="text-xs font-medium text-destructive">
            {errorText}
          </p>
        ) : null}
      </>
    )
  }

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
      <div className="ml-auto">{counterNode}</div>
    </div>
  )
}
