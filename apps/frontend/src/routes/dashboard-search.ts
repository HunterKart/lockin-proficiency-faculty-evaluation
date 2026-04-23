import { REPORT_CENTER_ENTRY_SEARCH_KEYS } from '@/features/evaluations/shared/report-center-prefill'

const AI_SUGGESTIONS_DEFAULT_PAGE_SIZE = '5'
const AI_SUGGESTIONS_SEARCH_KEYS = [
  'aiSuggestionsMode',
  'aiSuggestionId',
  'aiSuggestionsPage',
  'aiSuggestionsPageSize',
  'aiSuggestionsStatus',
  'aiSuggestionsScope',
] as const

export type DashboardSearch = Record<string, unknown> & {
  view?: string
  notice?: string
  importSessionId?: string
  registrationMode?: 'generate'
  manageSchoolYears?: 'open'
  templateMode?: 'create' | 'edit' | 'import'
  templateId?: string
  templateStatus?: 'all' | 'draft' | 'active' | 'assigned' | 'archived'
  templateSearch?: string
  assignmentStatus?: 'all' | 'scheduled' | 'active' | 'ended' | 'archived'
  assignmentRole?: 'all' | 'student' | 'department_head'
  assignmentSchoolYearId?: string
  assignmentTemplateId?: string
  assignmentSearch?: string
  assignmentPage?: string
  assignmentPageSize?: string
  analysisRunSearch?: string
  analysisRunSchoolYear?: string
  analysisRunSemester?: string
  analysisRunAssessmentPeriod?: 'midterm' | 'final'
  analysisRunStatus?: 'pending' | 'in_progress' | 'completed' | 'completed_partial' | 'failed'
  analysisRunPage?: string
  analysisRunPageSize?: string
  schoolYearStatus?: 'active' | 'inactive' | 'all'
  schoolYearSearch?: string
  schoolYearPage?: string
  schoolYearPageSize?: string
  aiSuggestionsMode?: 'list' | 'generate' | 'detail'
  aiSuggestionId?: string
  aiSuggestionsPage?: string
  aiSuggestionsPageSize?: string
  aiSuggestionsStatus?: 'all' | 'active' | 'archived'
  aiSuggestionsScope?: 'all' | 'self' | 'faculty'
}

const parsePositiveIntegerSearch = (value: unknown): string | undefined => {
  const parsed =
    typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN
  if (!Number.isInteger(parsed) || parsed < 1) {
    return undefined
  }
  return String(parsed)
}

export const searchToObject = (search: unknown): Record<string, unknown> => {
  if (!search) return {}
  if (typeof search === 'string') {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
    return Object.fromEntries(params.entries())
  }
  if (search instanceof URLSearchParams) {
    return Object.fromEntries(search.entries())
  }
  if (typeof search === 'object') {
    return search as Record<string, unknown>
  }
  return {}
}

export const validateDashboardSearch = (search: Record<string, unknown>): DashboardSearch => {
  const next: DashboardSearch = {}
  const view = typeof search.view === 'string' && search.view.length > 0 ? search.view : undefined
  const notice =
    typeof search.notice === 'string' && search.notice.length > 0 ? search.notice : undefined
  const importSessionId = parsePositiveIntegerSearch(search.importSessionId)
  const registrationMode = search.registrationMode === 'generate' ? 'generate' : undefined
  const manageSchoolYears = search.manageSchoolYears === 'open' ? 'open' : undefined
  const templateMode =
    search.templateMode === 'create' ||
    search.templateMode === 'edit' ||
    search.templateMode === 'import'
      ? search.templateMode
      : undefined
  const templateId = parsePositiveIntegerSearch(search.templateId)
  const templateStatus =
    search.templateStatus === 'all' ||
    search.templateStatus === 'draft' ||
    search.templateStatus === 'active' ||
    search.templateStatus === 'assigned' ||
    search.templateStatus === 'archived'
      ? search.templateStatus
      : undefined
  const templateSearch =
    typeof search.templateSearch === 'string' && search.templateSearch.trim().length > 0
      ? search.templateSearch.trim()
      : undefined
  const assignmentStatus =
    search.assignmentStatus === 'all' ||
    search.assignmentStatus === 'scheduled' ||
    search.assignmentStatus === 'active' ||
    search.assignmentStatus === 'ended' ||
    search.assignmentStatus === 'archived'
      ? search.assignmentStatus
      : undefined
  const assignmentRole =
    search.assignmentRole === 'all' ||
    search.assignmentRole === 'student' ||
    search.assignmentRole === 'department_head'
      ? search.assignmentRole
      : undefined
  const assignmentSchoolYearId = parsePositiveIntegerSearch(search.assignmentSchoolYearId)
  const assignmentTemplateId = parsePositiveIntegerSearch(search.assignmentTemplateId)
  const assignmentPage = parsePositiveIntegerSearch(search.assignmentPage)
  const assignmentPageSize = parsePositiveIntegerSearch(search.assignmentPageSize)
  const analysisRunPage = parsePositiveIntegerSearch(search.analysisRunPage)
  const analysisRunPageSize = parsePositiveIntegerSearch(search.analysisRunPageSize)
  const aiSuggestionId = parsePositiveIntegerSearch(search.aiSuggestionId)
  const aiSuggestionsPage = parsePositiveIntegerSearch(search.aiSuggestionsPage)
  const aiSuggestionsPageSize = parsePositiveIntegerSearch(search.aiSuggestionsPageSize)
  const schoolYearStatus =
    search.schoolYearStatus === 'all' ||
    search.schoolYearStatus === 'active' ||
    search.schoolYearStatus === 'inactive'
      ? search.schoolYearStatus
      : undefined
  const schoolYearPage = parsePositiveIntegerSearch(search.schoolYearPage)
  const schoolYearPageSize = parsePositiveIntegerSearch(search.schoolYearPageSize)
  const assignmentSearch =
    typeof search.assignmentSearch === 'string' && search.assignmentSearch.trim().length > 0
      ? search.assignmentSearch.trim()
      : undefined
  const analysisRunSearch =
    typeof search.analysisRunSearch === 'string' && search.analysisRunSearch.trim().length > 0
      ? search.analysisRunSearch.trim()
      : undefined
  const analysisRunSchoolYear =
    typeof search.analysisRunSchoolYear === 'string' &&
    search.analysisRunSchoolYear.trim().length > 0
      ? search.analysisRunSchoolYear.trim()
      : undefined
  const analysisRunSemester =
    typeof search.analysisRunSemester === 'string' && search.analysisRunSemester.trim().length > 0
      ? search.analysisRunSemester.trim()
      : undefined
  const analysisRunAssessmentPeriod =
    search.analysisRunAssessmentPeriod === 'midterm' ||
    search.analysisRunAssessmentPeriod === 'final'
      ? search.analysisRunAssessmentPeriod
      : undefined
  const analysisRunStatus =
    search.analysisRunStatus === 'pending' ||
    search.analysisRunStatus === 'in_progress' ||
    search.analysisRunStatus === 'completed' ||
    search.analysisRunStatus === 'completed_partial' ||
    search.analysisRunStatus === 'failed'
      ? search.analysisRunStatus
      : undefined
  const schoolYearSearch =
    typeof search.schoolYearSearch === 'string' && search.schoolYearSearch.trim().length > 0
      ? search.schoolYearSearch.trim()
      : undefined
  const aiSuggestionsMode =
    search.aiSuggestionsMode === 'list' ||
    search.aiSuggestionsMode === 'generate' ||
    search.aiSuggestionsMode === 'detail'
      ? search.aiSuggestionsMode
      : undefined
  const aiSuggestionsStatus =
    search.aiSuggestionsStatus === 'all' ||
    search.aiSuggestionsStatus === 'active' ||
    search.aiSuggestionsStatus === 'archived'
      ? search.aiSuggestionsStatus
      : undefined
  const aiSuggestionsScope =
    search.aiSuggestionsScope === 'all' ||
    search.aiSuggestionsScope === 'self' ||
    search.aiSuggestionsScope === 'faculty'
      ? search.aiSuggestionsScope
      : undefined

  if (view) next.view = view
  if (notice) next.notice = notice
  if (importSessionId) next.importSessionId = importSessionId
  if (registrationMode) next.registrationMode = registrationMode
  if (manageSchoolYears) next.manageSchoolYears = manageSchoolYears
  if (templateMode) next.templateMode = templateMode
  if (templateId) next.templateId = templateId
  if (templateStatus) next.templateStatus = templateStatus
  if (templateSearch) next.templateSearch = templateSearch
  if (assignmentStatus) next.assignmentStatus = assignmentStatus
  if (assignmentRole) next.assignmentRole = assignmentRole
  if (assignmentSchoolYearId) next.assignmentSchoolYearId = assignmentSchoolYearId
  if (assignmentTemplateId) next.assignmentTemplateId = assignmentTemplateId
  if (assignmentSearch) next.assignmentSearch = assignmentSearch
  if (assignmentPage) next.assignmentPage = assignmentPage
  if (assignmentPageSize) next.assignmentPageSize = assignmentPageSize
  if (analysisRunSearch) next.analysisRunSearch = analysisRunSearch
  if (analysisRunSchoolYear) next.analysisRunSchoolYear = analysisRunSchoolYear
  if (analysisRunSemester) next.analysisRunSemester = analysisRunSemester
  if (analysisRunAssessmentPeriod) {
    next.analysisRunAssessmentPeriod = analysisRunAssessmentPeriod
  }
  if (analysisRunStatus) next.analysisRunStatus = analysisRunStatus
  if (analysisRunPage) next.analysisRunPage = analysisRunPage
  if (analysisRunPageSize) next.analysisRunPageSize = analysisRunPageSize
  if (schoolYearStatus) next.schoolYearStatus = schoolYearStatus
  if (schoolYearSearch) next.schoolYearSearch = schoolYearSearch
  if (schoolYearPage) next.schoolYearPage = schoolYearPage
  if (schoolYearPageSize) next.schoolYearPageSize = schoolYearPageSize
  if (aiSuggestionsMode) next.aiSuggestionsMode = aiSuggestionsMode
  if (aiSuggestionId) next.aiSuggestionId = aiSuggestionId
  if (aiSuggestionsPage) next.aiSuggestionsPage = aiSuggestionsPage
  if (aiSuggestionsPageSize) next.aiSuggestionsPageSize = aiSuggestionsPageSize
  if (aiSuggestionsStatus) next.aiSuggestionsStatus = aiSuggestionsStatus
  if (aiSuggestionsScope) next.aiSuggestionsScope = aiSuggestionsScope

  REPORT_CENTER_ENTRY_SEARCH_KEYS.forEach((key) => {
    const value = search[key]
    if (typeof value === 'string' && value.trim().length > 0) {
      next[key] = value.trim()
    }
  })

  return next
}

export const normalizeDashboardSearchForView = (
  search: DashboardSearch,
  view: string,
): DashboardSearch => {
  const cleaned: DashboardSearch = { view }
  if (search.notice) cleaned.notice = search.notice

  if (view === 'registration_management' && search.registrationMode) {
    cleaned.registrationMode = search.registrationMode
  }
  if (view === 'evaluation_form') {
    if (search.templateMode) cleaned.templateMode = search.templateMode
    if (search.templateId) cleaned.templateId = search.templateId
    if (search.templateStatus) cleaned.templateStatus = search.templateStatus
    if (search.templateSearch) cleaned.templateSearch = search.templateSearch
  }
  if (view === 'evaluation_assignment') {
    if (search.manageSchoolYears) cleaned.manageSchoolYears = search.manageSchoolYears
    if (search.assignmentStatus) cleaned.assignmentStatus = search.assignmentStatus
    if (search.assignmentRole) cleaned.assignmentRole = search.assignmentRole
    if (search.assignmentSchoolYearId) {
      cleaned.assignmentSchoolYearId = search.assignmentSchoolYearId
    }
    if (search.assignmentTemplateId) cleaned.assignmentTemplateId = search.assignmentTemplateId
    if (search.assignmentSearch) cleaned.assignmentSearch = search.assignmentSearch
    if (search.assignmentPage && search.assignmentPage !== '1') {
      cleaned.assignmentPage = search.assignmentPage
    }
    if (search.assignmentPageSize && search.assignmentPageSize !== '10') {
      cleaned.assignmentPageSize = search.assignmentPageSize
    }
    if (search.schoolYearStatus && search.schoolYearStatus !== 'active') {
      cleaned.schoolYearStatus = search.schoolYearStatus
    }
    if (search.schoolYearSearch) cleaned.schoolYearSearch = search.schoolYearSearch
    if (search.schoolYearPage && search.schoolYearPage !== '1') {
      cleaned.schoolYearPage = search.schoolYearPage
    }
    if (search.schoolYearPageSize && search.schoolYearPageSize !== '10') {
      cleaned.schoolYearPageSize = search.schoolYearPageSize
    }
  }
  if (view === 'analysis_runs') {
    if (search.analysisRunSearch) cleaned.analysisRunSearch = search.analysisRunSearch
    if (search.analysisRunSchoolYear) cleaned.analysisRunSchoolYear = search.analysisRunSchoolYear
    if (search.analysisRunSemester) cleaned.analysisRunSemester = search.analysisRunSemester
    if (search.analysisRunAssessmentPeriod) {
      cleaned.analysisRunAssessmentPeriod = search.analysisRunAssessmentPeriod
    }
    if (search.analysisRunStatus) cleaned.analysisRunStatus = search.analysisRunStatus
    if (search.analysisRunPage && search.analysisRunPage !== '1') {
      cleaned.analysisRunPage = search.analysisRunPage
    }
    if (search.analysisRunPageSize && search.analysisRunPageSize !== '10') {
      cleaned.analysisRunPageSize = search.analysisRunPageSize
    }
  }
  if (view === 'reports_center') {
    REPORT_CENTER_ENTRY_SEARCH_KEYS.forEach((key) => {
      const value = search[key]
      if (typeof value === 'string' && value.length > 0) {
        cleaned[key] = value
      }
    })
  }
  if (view === 'ai_suggestions') {
    if (search.aiSuggestionsMode && search.aiSuggestionsMode !== 'list') {
      cleaned.aiSuggestionsMode = search.aiSuggestionsMode
    }
    if (search.aiSuggestionId) cleaned.aiSuggestionId = search.aiSuggestionId
    if (search.aiSuggestionsPage && search.aiSuggestionsPage !== '1') {
      cleaned.aiSuggestionsPage = search.aiSuggestionsPage
    }
    if (
      search.aiSuggestionsPageSize &&
      search.aiSuggestionsPageSize !== AI_SUGGESTIONS_DEFAULT_PAGE_SIZE
    ) {
      cleaned.aiSuggestionsPageSize = search.aiSuggestionsPageSize
    }
    if (search.aiSuggestionsStatus && search.aiSuggestionsStatus !== 'all') {
      cleaned.aiSuggestionsStatus = search.aiSuggestionsStatus
    }
    if (search.aiSuggestionsScope && search.aiSuggestionsScope !== 'all') {
      cleaned.aiSuggestionsScope = search.aiSuggestionsScope
    }
  }
  if (view.startsWith('university_setup') && search.importSessionId) {
    cleaned.importSessionId = search.importSessionId
  }

  return cleaned
}

export const buildDashboardSearchForView = (
  currentSearch: Record<string, unknown>,
  view: string,
  options?: {
    preserveRegistrationMode?: boolean
  },
): DashboardSearch => {
  const validated = validateDashboardSearch(currentSearch)
  const next = normalizeDashboardSearchForView(validated, view)
  if (view === 'registration_management' && !options?.preserveRegistrationMode) {
    delete next.registrationMode
  }
  return next
}

export const pruneViewLocalSearch = (search: Record<string, unknown>) => {
  const cleaned = { ...search }
  delete cleaned.importSessionId
  delete cleaned.templateMode
  delete cleaned.templateId
  delete cleaned.templateStatus
  delete cleaned.templateSearch
  delete cleaned.registrationMode
  delete cleaned.onboardingHistory
  delete cleaned.analysisRunSearch
  delete cleaned.analysisRunSchoolYear
  delete cleaned.analysisRunSemester
  delete cleaned.analysisRunAssessmentPeriod
  delete cleaned.analysisRunStatus
  delete cleaned.analysisRunPage
  delete cleaned.analysisRunPageSize
  delete cleaned.manageSchoolYears
  delete cleaned.assignmentStatus
  delete cleaned.assignmentRole
  delete cleaned.assignmentSchoolYearId
  delete cleaned.assignmentTemplateId
  delete cleaned.assignmentSearch
  delete cleaned.assignmentPage
  delete cleaned.assignmentPageSize
  delete cleaned.schoolYearStatus
  delete cleaned.schoolYearSearch
  delete cleaned.schoolYearPage
  delete cleaned.schoolYearPageSize
  AI_SUGGESTIONS_SEARCH_KEYS.forEach((key) => {
    delete cleaned[key]
  })
  REPORT_CENTER_ENTRY_SEARCH_KEYS.forEach((key) => {
    delete cleaned[key]
  })
  return cleaned
}

export const getDashboardView = (search: unknown): string => {
  const currentSearch = validateDashboardSearch(searchToObject(search))
  return typeof currentSearch.view === 'string' && currentSearch.view.length > 0
    ? currentSearch.view
    : 'home'
}
