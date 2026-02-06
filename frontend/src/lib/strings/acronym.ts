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
const USERNAME_MAX_LENGTH = 25

export function generateUsernameSuggestion(acronym: string, schoolId: string): string {
  const base = `${(acronym || '').toLowerCase()}-${(schoolId || '').toLowerCase()}`
  const normalized = base
    .replace(/\s+/g, '-')
    .replace(USERNAME_ALLOWED, '')
    .replace(/-{2,}/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^-+/, '')
    .replace(/-+$/, '')
    .replace(/^\.+/, '')
    .replace(/\.+$/, '')

  return normalized.slice(0, USERNAME_MAX_LENGTH)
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
