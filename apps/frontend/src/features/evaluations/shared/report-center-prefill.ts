export type ReportCenterPrefill = {
  reportType: 'summary'
  scope: 'university' | 'department' | 'self'
  academicYear: string
  semester: string
  period: string
  evaluationSource: 'combined' | 'students' | 'department_head'
  subject?: string
  departmentId?: string
  departmentName?: string
  facultyId?: string
  facultyName?: string
  origin: 'evaluation_result' | 'faculty_directory'
}

type ReportCenterSearchInput = string | URLSearchParams | Record<string, unknown>

export const REPORT_CENTER_ENTRY_SEARCH_KEYS = [
  'report_context_token',
  'report_prefill',
  'report_type',
  'report_scope',
  'report_academic_year',
  'report_semester',
  'report_period',
  'report_source',
  'report_subject',
  'report_department_id',
  'report_department_name',
  'report_faculty_id',
  'report_faculty_name',
  'report_origin',
] as const

const VALID_SEMESTER_VALUES = new Set([
  'all-semester',
  'first-semester',
  'second-semester',
  'summer',
])
const VALID_PERIOD_VALUES = new Set(['all-period', 'midterm', 'final'])

export function toReportCenterAcademicYear(academicYear: string): string {
  return academicYear
    .trim()
    .replace(/^a\.?\s*y\.?\s*/i, '')
    .replace(/\s*-\s*/g, '-')
}

export function toReportCenterSemester(semester: string): string {
  const normalized = semester.trim().toLowerCase()

  if (normalized === 'all semester' || normalized === 'all') {
    return 'all-semester'
  }
  if (normalized === '1st semester' || normalized === 'first semester') {
    return 'first-semester'
  }
  if (normalized === '2nd semester' || normalized === 'second semester') {
    return 'second-semester'
  }
  if (normalized === 'summer') {
    return 'summer'
  }

  return ''
}

export function toReportCenterPeriod(period: string): string {
  const normalized = period.trim().toLowerCase()

  if (normalized === 'all period' || normalized === 'all') {
    return 'all-period'
  }
  if (normalized === 'midterm') {
    return 'midterm'
  }
  if (normalized === 'final') {
    return 'final'
  }

  return 'all-period'
}

export function toReportCenterEvaluationSource(
  source: 'combined' | 'students' | 'dept_head' | 'department_head',
): 'combined' | 'students' | 'department_head' {
  return source === 'dept_head' ? 'department_head' : source
}

export function toReportCenterSubject(subjectValue: string): string {
  if (!subjectValue) {
    return ''
  }
  if (subjectValue.trim().toLowerCase() === 'overall') {
    return ''
  }
  return subjectValue.trim()
}

function setOptionalParam(params: URLSearchParams, key: string, value: string | undefined): void {
  if (value && value.trim().length > 0) {
    params.set(key, value.trim())
  }
}

function toSearchParams(search: ReportCenterSearchInput): URLSearchParams {
  if (typeof search === 'string') {
    return new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
  }

  if (search instanceof URLSearchParams) {
    return new URLSearchParams(search)
  }

  const params = new URLSearchParams()
  Object.entries(search).forEach(([key, value]) => {
    if (typeof value === 'string' && value.length > 0) {
      params.set(key, value)
    }
  })
  return params
}

export function redirectToReportCenter(prefill: ReportCenterPrefill): void {
  if (typeof window === 'undefined') {
    return
  }

  const currentUrl = new URL(window.location.href)
  const params = new URLSearchParams()

  params.set('view', 'reports_center')
  params.set('report_prefill', '1')
  params.set('report_type', prefill.reportType)
  params.set('report_scope', prefill.scope)
  params.set('report_academic_year', prefill.academicYear)
  params.set('report_semester', prefill.semester)
  params.set('report_period', prefill.period)
  params.set('report_source', prefill.evaluationSource)
  params.set('report_origin', prefill.origin)

  setOptionalParam(params, 'report_subject', prefill.subject)
  setOptionalParam(params, 'report_department_id', prefill.departmentId)
  setOptionalParam(params, 'report_department_name', prefill.departmentName)
  setOptionalParam(params, 'report_faculty_id', prefill.facultyId)
  setOptionalParam(params, 'report_faculty_name', prefill.facultyName)

  const query = params.toString()
  const nextUrl = `${currentUrl.pathname}?${query}${currentUrl.hash}`

  window.history.pushState(window.history.state, '', nextUrl)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

export function parseReportCenterPrefill(
  search: ReportCenterSearchInput,
): ReportCenterPrefill | null {
  const params = toSearchParams(search)
  if (params.get('report_prefill') !== '1') {
    return null
  }
  if (params.get('report_type') !== 'summary') {
    return null
  }

  const scope = params.get('report_scope')
  if (scope !== 'university' && scope !== 'department' && scope !== 'self') {
    return null
  }

  const evaluationSource = params.get('report_source')
  if (
    evaluationSource !== 'combined' &&
    evaluationSource !== 'students' &&
    evaluationSource !== 'department_head'
  ) {
    return null
  }

  const origin = params.get('report_origin')
  if (origin !== 'evaluation_result' && origin !== 'faculty_directory') {
    return null
  }

  const academicYear = params.get('report_academic_year') ?? ''
  if (!academicYear) {
    return null
  }
  const semester = params.get('report_semester') ?? ''
  const period = params.get('report_period') ?? ''

  return {
    reportType: 'summary',
    scope,
    academicYear,
    semester: VALID_SEMESTER_VALUES.has(semester) ? semester : '',
    period: VALID_PERIOD_VALUES.has(period) ? period : '',
    evaluationSource,
    subject: params.get('report_subject') ?? undefined,
    departmentId: params.get('report_department_id') ?? undefined,
    departmentName: params.get('report_department_name') ?? undefined,
    facultyId: params.get('report_faculty_id') ?? undefined,
    facultyName: params.get('report_faculty_name') ?? undefined,
    origin,
  }
}
