import { discardPendingManualSignup } from '@/api/manual-signup'
import { logger } from '@/lib/logger'

import { resetManualSignupDraft } from './draft'

export async function discardManualSignupProgress(): Promise<void> {
  resetManualSignupDraft()
  try {
    await discardPendingManualSignup()
  } catch (error) {
    logger.warn('manual_signup.discard_failed', error)
  }
}
