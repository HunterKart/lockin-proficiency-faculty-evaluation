export type ParsedTimeValue = {
  hour: number
  minute: number
}

export type TimePickerPeriod = 'AM' | 'PM'

const TWENTY_FOUR_HOUR_TIME_PATTERN = /^(\d{1,2}):(\d{2})$/
const TWELVE_HOUR_TIME_PATTERN = /^(\d{1,2}):(\d{2})\s*([AaPp])(?:\.?\s*[Mm]\.?)$/

function padTimeSegment(value: number): string {
  return String(value).padStart(2, '0')
}

function to12HourParts(parsed: ParsedTimeValue): {
  hour: string
  minute: string
  period: TimePickerPeriod
} {
  return {
    hour: String(parsed.hour % 12 || 12),
    minute: padTimeSegment(parsed.minute),
    period: parsed.hour >= 12 ? 'PM' : 'AM',
  }
}

export function parseTimeInputValue(value: string): ParsedTimeValue | null {
  const trimmed = value.trim()
  if (!trimmed) {
    return null
  }

  const twentyFourHourMatch = trimmed.match(TWENTY_FOUR_HOUR_TIME_PATTERN)
  if (twentyFourHourMatch) {
    const hour = Number(twentyFourHourMatch[1])
    const minute = Number(twentyFourHourMatch[2])
    if (
      Number.isNaN(hour) ||
      Number.isNaN(minute) ||
      hour < 0 ||
      hour > 23 ||
      minute < 0 ||
      minute > 59
    ) {
      return null
    }
    return { hour, minute }
  }

  const twelveHourMatch = trimmed.match(TWELVE_HOUR_TIME_PATTERN)
  if (!twelveHourMatch) {
    return null
  }

  const hour12 = Number(twelveHourMatch[1])
  const minute = Number(twelveHourMatch[2])
  const period = twelveHourMatch[3]?.toUpperCase()
  if (
    Number.isNaN(hour12) ||
    Number.isNaN(minute) ||
    hour12 < 1 ||
    hour12 > 12 ||
    minute < 0 ||
    minute > 59 ||
    (period !== 'A' && period !== 'P')
  ) {
    return null
  }

  const hour = (hour12 % 12) + (period === 'P' ? 12 : 0)
  return { hour, minute }
}

export function normalizeTimeInputValue(value: string): string {
  const parsed = parseTimeInputValue(value)
  if (!parsed) {
    return value.trim()
  }
  return `${padTimeSegment(parsed.hour)}:${padTimeSegment(parsed.minute)}`
}

export function formatTimeFor12HourDisplay(value: string): string {
  const parsed = parseTimeInputValue(value)
  if (!parsed) {
    return value.trim()
  }
  const { hour, minute, period } = to12HourParts(parsed)
  return `${hour}:${minute} ${period}`
}

export function formatTimeInputLabel(value: string): string {
  const displayValue = formatTimeFor12HourDisplay(value)
  return displayValue ? `${displayValue} PST` : displayValue
}

export function getTimePickerParts(
  value: string,
  fallback = '00:00',
): {
  hour: string
  minute: string
  period: TimePickerPeriod
} {
  const parsed = parseTimeInputValue(value) ??
    parseTimeInputValue(fallback) ?? { hour: 0, minute: 0 }
  return to12HourParts(parsed)
}

export function toCanonicalTimeFrom12HourParts(
  hourValue: string,
  minuteValue: string,
  period: TimePickerPeriod,
): string {
  const hour12 = Number(hourValue)
  const minute = Number(minuteValue)
  if (
    Number.isNaN(hour12) ||
    Number.isNaN(minute) ||
    hour12 < 1 ||
    hour12 > 12 ||
    minute < 0 ||
    minute > 59
  ) {
    return ''
  }

  const hour = (hour12 % 12) + (period === 'PM' ? 12 : 0)
  return `${padTimeSegment(hour)}:${padTimeSegment(minute)}`
}
