import type { DepartmentSummary, RoleName, UniversitySummary } from '@/api/manual-signup'

export type ManualSignupDraftStep1 = {
  accessCode: string
  origin?: string
  ticket?: string
  ticketExpiresAt?: string
  role?: RoleName
  university?: UniversitySummary
  departments?: DepartmentSummary[]
  programsLookup?: { mode: 'byDepartment' }
}

export type ManualSignupDraftStep2 = {
  schoolId: string
  email: string
  firstName: string
  lastName: string
  username: string
  departmentId?: number
  programId?: number | null
}

export type ManualSignupDraftStep3 = {
  password: string
  confirmPassword: string
}

export type ManualSignupDraft = {
  step1?: ManualSignupDraftStep1
  step2?: ManualSignupDraftStep2
  step3?: ManualSignupDraftStep3
}

let draftState: ManualSignupDraft = {}

function cloneDraft<T>(value: T): T {
  if (typeof globalThis.structuredClone === 'function') {
    return globalThis.structuredClone(value)
  }
  return JSON.parse(JSON.stringify(value)) as T
}

export function getManualSignupDraft(): ManualSignupDraft {
  return cloneDraft(draftState)
}

export function setManualSignupDraftStep1(step: ManualSignupDraftStep1 | null): ManualSignupDraft {
  if (step) {
    draftState = { ...draftState, step1: { ...step } }
  } else {
    const rest = { ...draftState }
    delete rest.step1
    draftState = rest
  }
  return getManualSignupDraft()
}

export function setManualSignupDraftStep2(step: ManualSignupDraftStep2 | null): ManualSignupDraft {
  if (step) {
    draftState = { ...draftState, step2: { ...step } }
  } else {
    const rest = { ...draftState }
    delete rest.step2
    draftState = rest
  }
  return getManualSignupDraft()
}

export function setManualSignupDraftStep3(step: ManualSignupDraftStep3 | null): ManualSignupDraft {
  if (step) {
    draftState = { ...draftState, step3: { ...step } }
  } else {
    const rest = { ...draftState }
    delete rest.step3
    draftState = rest
  }
  return getManualSignupDraft()
}

export function resetManualSignupDraft(): void {
  draftState = {}
}
