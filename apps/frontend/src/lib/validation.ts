import { z } from 'zod'

type RequiredTextFieldOptions = {
  fieldLabel: string
  minLength?: number
  maxLength?: number
  requiredMessage?: string
  minMessage?: string
  maxMessage?: string
}

type OptionalTextFieldOptions = {
  fieldLabel: string
  maxLength?: number
}

type PersonNameValidationOptions = {
  maxLength?: number
}

export const PERSON_NAME_PATTERN = /^\p{L}+(?: \p{L}+)*$/u
export const SCHOOL_ID_PATTERN = /^[A-Za-z0-9_-]+$/
export const SCHOOL_ID_MESSAGE =
  'University/School ID may contain letters, numbers, underscores, and hyphens only.'

export function normalizeInlineWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

export function normalizePersonName(value: string): string {
  return normalizeInlineWhitespace(value)
}

export function isValidPersonName(
  value: string,
  options: PersonNameValidationOptions = {},
): boolean {
  const { maxLength = 50 } = options
  const normalized = normalizePersonName(value)
  if (normalized.length === 0 || normalized.length > maxLength) {
    return false
  }
  return PERSON_NAME_PATTERN.test(normalized)
}

export function isValidSchoolId(value: string): boolean {
  const normalized = value.trim()
  return normalized.length > 0 && SCHOOL_ID_PATTERN.test(normalized)
}

export function requiredTextField(options: RequiredTextFieldOptions): z.ZodString {
  const {
    fieldLabel,
    minLength = 1,
    maxLength,
    requiredMessage = `${fieldLabel} is required.`,
    minMessage,
    maxMessage,
  } = options

  let schema = z.string().trim().min(1, { message: requiredMessage })

  if (minLength > 1) {
    schema = schema.min(minLength, {
      message: minMessage ?? `${fieldLabel} must be at least ${minLength} characters.`,
    })
  }

  if (typeof maxLength === 'number') {
    schema = schema.max(maxLength, {
      message: maxMessage ?? `${fieldLabel} must be ${maxLength} characters or fewer.`,
    })
  }

  return schema
}

export function optionalTextField(options: OptionalTextFieldOptions): z.ZodOptional<z.ZodString> {
  const { fieldLabel, maxLength } = options
  let schema = z.string().trim()

  if (typeof maxLength === 'number') {
    schema = schema.max(maxLength, {
      message: `${fieldLabel} must be ${maxLength} characters or fewer.`,
    })
  }

  return schema.optional()
}
