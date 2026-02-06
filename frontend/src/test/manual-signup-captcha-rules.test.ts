import { describe, expect, it } from 'vitest'

import { shouldShowChangeEmailTurnstile } from '@/lib/manual-signup/captcha-rules'

describe('manual signup captcha rules', () => {
  it('does not show CAPTCHA for partial or invalid email input', () => {
    expect(shouldShowChangeEmailTurnstile('account@gmail.com', 'a')).toBe(false)
    expect(shouldShowChangeEmailTurnstile('account@gmail.com', 'new-email')).toBe(false)
    expect(shouldShowChangeEmailTurnstile('account@gmail.com', 'new@email')).toBe(false)
  })

  it('shows CAPTCHA only for a valid email different from current email', () => {
    expect(shouldShowChangeEmailTurnstile('account@gmail.com', 'new@gmail.com')).toBe(true)
    expect(shouldShowChangeEmailTurnstile('account@gmail.com', ' NEW@GMAIL.COM ')).toBe(true)
  })

  it('does not show CAPTCHA when input matches current email', () => {
    expect(shouldShowChangeEmailTurnstile('account@gmail.com', 'account@gmail.com')).toBe(false)
    expect(shouldShowChangeEmailTurnstile('account@gmail.com', ' ACCOUNT@GMAIL.COM ')).toBe(false)
  })
})
