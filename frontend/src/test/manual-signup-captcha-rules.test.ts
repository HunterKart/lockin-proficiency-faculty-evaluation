import { describe, expect, it } from 'vitest'

import {
  CHANGE_EMAIL_PASSWORD_MIN_LENGTH,
  shouldShowChangeEmailTurnstile,
} from '@/lib/manual-signup/captcha-rules'

describe('manual signup captcha rules', () => {
  it('does not show CAPTCHA for partial or invalid email input', () => {
    expect(shouldShowChangeEmailTurnstile('account@gmail.com', 'a', 'Passw0rd!@')).toBe(false)
    expect(shouldShowChangeEmailTurnstile('account@gmail.com', 'new-email', 'Passw0rd!@')).toBe(
      false,
    )
    expect(shouldShowChangeEmailTurnstile('account@gmail.com', 'new@email', 'Passw0rd!@')).toBe(
      false,
    )
  })

  it('shows CAPTCHA only for a valid email different from current email and a strong enough password input', () => {
    expect(
      shouldShowChangeEmailTurnstile(
        'account@gmail.com',
        'new@gmail.com',
        'x'.repeat(CHANGE_EMAIL_PASSWORD_MIN_LENGTH),
      ),
    ).toBe(true)
    expect(
      shouldShowChangeEmailTurnstile(
        'account@gmail.com',
        ' NEW@GMAIL.COM ',
        'x'.repeat(CHANGE_EMAIL_PASSWORD_MIN_LENGTH),
      ),
    ).toBe(true)
  })

  it('does not show CAPTCHA when input matches current email', () => {
    expect(
      shouldShowChangeEmailTurnstile('account@gmail.com', 'account@gmail.com', 'Passw0rd!@'),
    ).toBe(false)
    expect(
      shouldShowChangeEmailTurnstile('account@gmail.com', ' ACCOUNT@GMAIL.COM ', 'Passw0rd!@'),
    ).toBe(false)
  })

  it('does not show CAPTCHA when password input is shorter than minimum length', () => {
    expect(shouldShowChangeEmailTurnstile('account@gmail.com', 'new@gmail.com', 'short')).toBe(
      false,
    )
  })
})
