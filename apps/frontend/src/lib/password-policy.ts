export type PasswordValidationResult = {
  lengthOk: boolean
  letterOk: boolean
  numberOk: boolean
  symbolOk: boolean
  isValid: boolean
}

export function validatePassword(password: string): PasswordValidationResult {
  const lengthOk = password.length >= 8 && password.length <= 25
  const letterOk = /[A-Za-z]/.test(password)
  const numberOk = /\d/.test(password)
  const symbolOk = /[^A-Za-z0-9]/.test(password)
  const isValid = lengthOk && letterOk && numberOk && symbolOk
  return { lengthOk, letterOk, numberOk, symbolOk, isValid }
}

export type PasswordRequirement = {
  id: 'length' | 'letter' | 'number' | 'symbol'
  label: string
  met: boolean
}

export function requirementsList(password: string): PasswordRequirement[] {
  const { lengthOk, letterOk, numberOk, symbolOk } = validatePassword(password)
  return [
    { id: 'length', label: '8 to 25 characters', met: lengthOk },
    { id: 'letter', label: 'At least one letter', met: letterOk },
    { id: 'number', label: 'At least one number', met: numberOk },
    { id: 'symbol', label: 'At least one symbol', met: symbolOk },
  ]
}
