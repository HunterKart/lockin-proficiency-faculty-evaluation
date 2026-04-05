import type { ParsedApiError } from '@/lib/api-error'
import { parseApiError } from '@/lib/api-error'
import { requirementsList, validatePassword } from '@/lib/password-policy'

export type ActivationFormState = {
  password: string
  passwordConfirmation: string
  pin: string
  pinConfirmation: string
}

export type ActivationFieldErrors = Partial<Record<keyof ActivationFormState, string>>

export function getActivationPasswordRequirements(password: string) {
  return requirementsList(password)
}

export function getActivationFieldErrors(form: ActivationFormState): ActivationFieldErrors {
  const fieldErrors: ActivationFieldErrors = {}

  if (form.password.length > 0 && !validatePassword(form.password).isValid) {
    const firstFailedRequirement = requirementsList(form.password).find(
      (requirement) => !requirement.met,
    )
    fieldErrors.password = firstFailedRequirement?.label
      ? `Password requirement not met: ${firstFailedRequirement.label}.`
      : 'Password must meet all requirements.'
  }

  if (form.passwordConfirmation.length > 0 && form.password !== form.passwordConfirmation) {
    fieldErrors.passwordConfirmation = 'Passwords do not match.'
  }

  if (form.pin.length > 0 && !/^\d{6}$/.test(form.pin)) {
    fieldErrors.pin = 'PIN must be exactly 6 digits.'
  }

  if (form.pinConfirmation.length > 0 && form.pin !== form.pinConfirmation) {
    fieldErrors.pinConfirmation = 'PINs do not match.'
  }

  return fieldErrors
}

export function isActivationFormComplete(form: ActivationFormState): boolean {
  return (
    form.password.trim().length > 0 &&
    form.passwordConfirmation.trim().length > 0 &&
    form.pin.length > 0 &&
    form.pinConfirmation.length > 0
  )
}

export function isActivationFormSubmittable(form: ActivationFormState): boolean {
  return isActivationFormComplete(form) && Object.keys(getActivationFieldErrors(form)).length === 0
}

export function mapActivationApiError(error: unknown): {
  fieldErrors: ActivationFieldErrors
  formError: string | null
  parsed: ParsedApiError
} {
  const parsed = parseApiError(error)
  const fieldErrors: ActivationFieldErrors = {}

  switch (parsed.code) {
    case 'PASSWORD_INVALID':
      fieldErrors.password = parsed.message ?? 'Password must meet all requirements.'
      break
    case 'PASSWORD_CONFIRMATION_MISMATCH':
      fieldErrors.passwordConfirmation = parsed.message ?? 'Passwords do not match.'
      break
    case 'PIN_INVALID':
      fieldErrors.pin = parsed.message ?? 'PIN must be exactly 6 digits.'
      break
    case 'PIN_CONFIRMATION_MISMATCH':
      fieldErrors.pinConfirmation = parsed.message ?? 'PINs do not match.'
      break
    default:
      break
  }

  const hasFieldErrors = Object.keys(fieldErrors).length > 0
  return {
    fieldErrors,
    formError: hasFieldErrors ? null : (parsed.message ?? 'Unable to complete account setup.'),
    parsed,
  }
}
