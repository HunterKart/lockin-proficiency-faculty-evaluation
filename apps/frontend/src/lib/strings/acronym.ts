const STOP_WORDS = new Set(
  ['a', 'an', 'and', 'at', 'for', 'in', 'of', 'the', 'to', 'with'].map((word) =>
    word.toLowerCase(),
  ),
)

const ACRONYM_MIN_LENGTH = 2

export function generateUniversityAcronym(name: string): string {
  const normalized = (name || '').replace(/\s+/g, ' ').trim()
  if (!normalized) return ''

  const parts = normalized.split(' ')
  const letters = parts
    .filter((part) => part.length > 0)
    .filter((part) => !STOP_WORDS.has(part.toLowerCase()))
    .map((part) => part[0] ?? '')

  const acronym = letters.join('').toUpperCase()
  if (acronym.length >= ACRONYM_MIN_LENGTH) {
    return acronym
  }

  const fallback = parts
    .map((part) => part[0] ?? '')
    .join('')
    .toUpperCase()
  return fallback.slice(0, 6)
}

const USERNAME_ALLOWED = /[^a-z0-9.-]/g
const USERNAME_TOKEN_ALLOWED = /[^a-z0-9]+/g
const USERNAME_PATTERN = /^(?![.-])[a-z0-9.-]{8,25}(?<![.-])$/
const NUMERIC_TOKEN_PATTERN = /^[0-9]+$/
const USERNAME_MIN_LENGTH = 8
const USERNAME_MAX_LENGTH = 25

function sanitizeUsernameToken(value: string): string {
  return (value || '').toLowerCase().replace(USERNAME_TOKEN_ALLOWED, '')
}

function sanitizeUsernameValue(value: string): string {
  return (value || '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(USERNAME_ALLOWED, '')
    .replace(/-{2,}/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[.-]+|[.-]+$/g, '')
}

function buildUsernamePaddingSeed(acronymToken: string, schoolToken: string): string {
  // Avoid repeating short numeric school IDs (e.g. "2" -> "...222").
  if (schoolToken && NUMERIC_TOKEN_PATTERN.test(schoolToken)) {
    return '0'
  }
  return acronymToken || 'user'
}

export function generateUsernameSuggestion(acronym: string, schoolId: string): string {
  const rawAcronymToken = sanitizeUsernameToken(acronym)
  const acronymToken = rawAcronymToken || 'user'
  let schoolToken = sanitizeUsernameToken(schoolId)

  // Keep the initial preview stable before the user enters a school ID.
  if (!schoolToken) {
    return rawAcronymToken.slice(0, USERNAME_MAX_LENGTH)
  }

  let candidate = sanitizeUsernameValue(`${acronymToken}-${schoolToken}`)

  if (candidate.length > USERNAME_MAX_LENGTH) {
    const maxSchoolLength = Math.max(1, USERNAME_MAX_LENGTH - acronymToken.length - 1)
    if (schoolToken.length > maxSchoolLength) {
      if (maxSchoolLength >= 6) {
        const prefixLength = maxSchoolLength - 3
        schoolToken = `${schoolToken.slice(0, prefixLength)}${schoolToken.slice(-3)}`
      } else {
        schoolToken = schoolToken.slice(0, maxSchoolLength)
      }
    }
    candidate = sanitizeUsernameValue(`${acronymToken}-${schoolToken}`)
    candidate = candidate.slice(0, USERNAME_MAX_LENGTH).replace(/[.-]+$/g, '')
  }

  if (candidate.length < USERNAME_MIN_LENGTH) {
    const seed = buildUsernamePaddingSeed(acronymToken, schoolToken)
    let index = 0
    while (candidate.length < USERNAME_MIN_LENGTH) {
      candidate += seed[index % seed.length]
      index += 1
    }
  }

  candidate = candidate.slice(0, USERNAME_MAX_LENGTH).replace(/[.-]+$/g, '')
  if (candidate.length < USERNAME_MIN_LENGTH) {
    candidate = candidate.padEnd(USERNAME_MIN_LENGTH, '0')
  }

  if (!USERNAME_PATTERN.test(candidate)) {
    return 'user0000'
  }

  return candidate
}

export function sanitizeUsernameInput(value: string): string {
  return value
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(USERNAME_ALLOWED, '')
    .replace(/-{2,}/g, '-')
    .replace(/\.{2,}/g, '.')
    .slice(0, USERNAME_MAX_LENGTH)
}

export { STOP_WORDS as UNIVERSITY_ACRONYM_STOP_WORDS }
