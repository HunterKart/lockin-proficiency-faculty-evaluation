import { z } from 'zod'

const CHANGE_EMAIL_SCHEMA = z.string().trim().email()

export function shouldShowChangeEmailTurnstile(
  currentEmail: string,
  nextEmailInput: string,
): boolean {
  if (!CHANGE_EMAIL_SCHEMA.safeParse(nextEmailInput).success) {
    return false
  }

  const normalizedCurrent = currentEmail.trim().toLowerCase()
  const normalizedNext = nextEmailInput.trim().toLowerCase()
  return normalizedNext.length > 0 && normalizedNext !== normalizedCurrent
}
