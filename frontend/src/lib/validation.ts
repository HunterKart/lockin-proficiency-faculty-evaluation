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
