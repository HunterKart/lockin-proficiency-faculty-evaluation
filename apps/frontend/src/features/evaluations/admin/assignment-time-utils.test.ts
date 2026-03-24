import { describe, expect, it } from 'vitest'

import {
  formatTimeFor12HourDisplay,
  formatTimeInputLabel,
  getTimePickerParts,
  normalizeTimeInputValue,
  parseTimeInputValue,
  toCanonicalTimeFrom12HourParts,
} from './assignment-time-utils'

describe('assignment time utils', () => {
  it('parses both 24-hour and 12-hour time values', () => {
    expect(parseTimeInputValue('23:59')).toEqual({ hour: 23, minute: 59 })
    expect(parseTimeInputValue('9:05 AM')).toEqual({ hour: 9, minute: 5 })
    expect(parseTimeInputValue('9:05am')).toEqual({ hour: 9, minute: 5 })
    expect(parseTimeInputValue('12:15 p.m.')).toEqual({ hour: 12, minute: 15 })
    expect(parseTimeInputValue('12:00 AM')).toEqual({ hour: 0, minute: 0 })
  })

  it('normalizes accepted input to canonical 24-hour values', () => {
    expect(normalizeTimeInputValue('9:05 AM')).toBe('09:05')
    expect(normalizeTimeInputValue('12:15 PM')).toBe('12:15')
    expect(normalizeTimeInputValue('23:59')).toBe('23:59')
    expect(normalizeTimeInputValue('bad input')).toBe('bad input')
  })

  it('formats canonical values back into 12-hour display strings', () => {
    expect(formatTimeFor12HourDisplay('00:00')).toBe('12:00 AM')
    expect(formatTimeFor12HourDisplay('06:00')).toBe('6:00 AM')
    expect(formatTimeFor12HourDisplay('12:15')).toBe('12:15 PM')
    expect(formatTimeFor12HourDisplay('23:59')).toBe('11:59 PM')
    expect(formatTimeInputLabel('23:59')).toBe('11:59 PM PST')
  })

  it('builds picker parts and canonical values consistently', () => {
    expect(getTimePickerParts('23:59')).toEqual({
      hour: '11',
      minute: '59',
      period: 'PM',
    })
    expect(getTimePickerParts('invalid', '06:00')).toEqual({
      hour: '6',
      minute: '00',
      period: 'AM',
    })
    expect(toCanonicalTimeFrom12HourParts('12', '00', 'AM')).toBe('00:00')
    expect(toCanonicalTimeFrom12HourParts('12', '15', 'PM')).toBe('12:15')
    expect(toCanonicalTimeFrom12HourParts('11', '59', 'PM')).toBe('23:59')
  })
})
