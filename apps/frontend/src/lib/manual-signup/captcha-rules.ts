import { z } from 'zod'

const CHANGE_EMAIL_SCHEMA = z.string().trim().email()
export const CHANGE_EMAIL_PASSWORD_MIN_LENGTH = 8

export function isSameChangeEmail(currentEmail: string, nextEmailInput: string): boolean {
  if (!CHANGE_EMAIL_SCHEMA.safeParse(nextEmailInput).success) {
    return false
  }

  const normalizedCurrent = currentEmail.trim().toLowerCase()
  const normalizedNext = nextEmailInput.trim().toLowerCase()
  return normalizedNext.length > 0 && normalizedNext === normalizedCurrent
}

export function shouldShowChangeEmailTurnstile(
  currentEmail: string,
  nextEmailInput: string,
  currentPasswordInput: string,
): boolean {
  if (!CHANGE_EMAIL_SCHEMA.safeParse(nextEmailInput).success) {
    return false
  }

  const normalizedCurrent = currentEmail.trim().toLowerCase()
  const normalizedNext = nextEmailInput.trim().toLowerCase()
  if (normalizedNext.length === 0 || normalizedNext === normalizedCurrent) {
    return false
  }

  return currentPasswordInput.trim().length >= CHANGE_EMAIL_PASSWORD_MIN_LENGTH
}
