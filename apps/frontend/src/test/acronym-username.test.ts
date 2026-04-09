import { describe, expect, it } from 'vitest'

import { generateUsernameSuggestion } from '@/lib/strings/acronym'

describe('generateUsernameSuggestion', () => {
  it('does not duplicate acronym when University/School ID is empty', () => {
    expect(generateUsernameSuggestion('UCLM', '')).toBe('uclm')
  })

  it('derives acronym-school format when University/School ID is present', () => {
    expect(generateUsernameSuggestion('UCLM', '23210792')).toBe('uclm-23210792')
  })

  it('pads short numeric University/School IDs without repeating the same digit', () => {
    expect(generateUsernameSuggestion('UCLM', '2')).toBe('uclm-200')
  })

  it('drops underscores and hyphens from University/School IDs when deriving usernames', () => {
    expect(generateUsernameSuggestion('UCLM', '2024_AB-12')).toBe('uclm-2024ab12')
  })
})
