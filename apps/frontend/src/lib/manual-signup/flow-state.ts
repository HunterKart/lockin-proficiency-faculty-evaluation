import type { ManualSignupDraft } from '@/lib/manual-signup/draft'

export type ManualSignupDraftGuardNotice = 'missing_progress' | 'expired_ticket'
export type ManualSignupStepRequirement = 'step1' | 'step2'

function toTimestamp(value: string | undefined): number | null {
  if (!value) return null
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? null : parsed
}

export function isManualSignupTicketExpired(
  ticketExpiresAt: string | undefined,
  nowMs = Date.now(),
): boolean {
  const expiresAt = toTimestamp(ticketExpiresAt)
  if (expiresAt === null) {
    return false
  }
  return expiresAt <= nowMs
}

export function getManualSignupDraftGuardNotice(
  draft: ManualSignupDraft,
  requirement: ManualSignupStepRequirement,
  nowMs = Date.now(),
): ManualSignupDraftGuardNotice | null {
  const step1 = draft.step1
  if (!step1?.ticket) {
    return 'missing_progress'
  }
  if (isManualSignupTicketExpired(step1.ticketExpiresAt, nowMs)) {
    return 'expired_ticket'
  }
  if (requirement === 'step2' && !draft.step2) {
    return 'missing_progress'
  }
  return null
}
