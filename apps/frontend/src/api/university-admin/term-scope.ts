export type UniversitySetupScopeTermOption = {
  schoolTermId: number
  academicTermLabel: string
}

export type UniversitySetupTermScopeMeta = {
  hasAnyRecords: boolean
  currentScopeHasRecords: boolean
  latestTermWithData: UniversitySetupScopeTermOption | null
  recommendedDefaultTermFilter: string
}
