import { useState, type JSX } from 'react'
import {
  BookOpen,
  Building2,
  CalendarRange,
  ChevronRight,
  Database,
  FileSpreadsheet,
  FileText,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react'

import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { Button } from '@/components/ui/button'
import { SelectField, type SelectFieldOption } from '@/components/ui/select-field'
import { Separator } from '@/components/ui/separator'
import { triggerBlobDownload } from '@/features/evaluations/admin/download-utils'
import {
  DepartmentFilterDropdown,
  type DepartmentFilterOption,
} from '@/features/evaluations/shared/DepartmentFilterDropdown'
import { UNIVERSITY_DEPARTMENT_DEFINITIONS } from '@/features/evaluations/shared/department-directory'
import {
  parseReportCenterPrefill,
  type ReportCenterPrefill,
} from '@/features/evaluations/shared/report-center-prefill'
import { cn } from '@/lib/utils'
import type { RoleName } from '@/api/auth'

type ReportType = 'summary' | 'data_export'
type ReportScope = 'university' | 'department' | 'self'
type EvaluationSource = 'students' | 'department_head' | 'combined'
type OutputFormat = 'csv' | 'xlsx'
type ReportStep = 1 | 2 | 3
type ReportCenterRole = Extract<RoleName, 'university_admin' | 'department_head' | 'faculty'>

type SegmentedOption<T extends string> = {
  value: T
  label: string
}

type ReportCardOption = {
  value: ReportType
  label: string
  description: string
  outputLabel: string
  icon: LucideIcon
}

type ExportRow = Record<string, string | number>
type SummaryQuestionTemplate = {
  prompt: string
  baseScore: number
}
type SummarySectionTemplate = {
  title: string
  questions: SummaryQuestionTemplate[]
}
type SummaryReportQuestion = {
  prompt: string
  score: number
  rating: string
}
type SummaryReportSection = {
  title: string
  questions: SummaryReportQuestion[]
  averageScore: number
  averageRating: string
}

const UNIVERSITY_NAME = 'UNIVERSITY OF CEBU LAPU-LAPU AND MANDAUE'

const REPORT_TYPE_OPTIONS: ReportCardOption[] = [
  {
    value: 'summary',
    label: 'Summary Report',
    description:
      'Formatted for leadership review. Includes structured summaries and evaluation insights in a polished document format.',
    outputLabel: 'PDF',
    icon: FileText,
  },
  {
    value: 'data_export',
    label: 'Data Export',
    description:
      'Raw structured data optimized for spreadsheet analysis or BI tools. No evaluator identity is included.',
    outputLabel: 'CSV & XLSX',
    icon: FileSpreadsheet,
  },
]

const UNIVERSITY_ADMIN_SCOPE_OPTIONS: Array<SegmentedOption<'university' | 'department'>> = [
  { value: 'university', label: 'University' },
  { value: 'department', label: 'Department' },
]

const DEPARTMENT_HEAD_SCOPE_OPTIONS: Array<SegmentedOption<'department' | 'self'>> = [
  { value: 'department', label: 'Department' },
  { value: 'self', label: 'Self' },
]

const EVALUATION_SOURCE_OPTIONS: Array<SegmentedOption<EvaluationSource>> = [
  { value: 'combined', label: 'Combined' },
  { value: 'students', label: 'Students' },
  { value: 'department_head', label: 'Dept. Head' },
]

const OUTPUT_FORMAT_OPTIONS: Array<SegmentedOption<OutputFormat>> = [
  { value: 'csv', label: 'CSV' },
  { value: 'xlsx', label: 'XLSX' },
]

const ACADEMIC_YEAR_OPTIONS: SelectFieldOption[] = [
  { value: '2025-2026', label: '2025 - 2026' },
  { value: '2024-2025', label: '2024 - 2025' },
  { value: '2023-2024', label: '2023 - 2024' },
  { value: '2022-2023', label: '2022 - 2023' },
]

const SEMESTER_OPTIONS: SelectFieldOption[] = [
  { value: 'all-semester', label: 'All Semester' },
  { value: 'first-semester', label: '1st Semester' },
  { value: 'second-semester', label: '2nd Semester' },
  { value: 'summer', label: 'Summer' },
]

const PERIOD_OPTIONS: SelectFieldOption[] = [
  { value: 'all-period', label: 'All Period' },
  { value: 'midterm', label: 'Midterm' },
  { value: 'final', label: 'Final' },
]

const SUBJECT_OPTIONS: SelectFieldOption[] = [
  { value: 'CC-PRACT40', label: 'CC-PRACT40' },
  { value: 'IT-CPSTONE40', label: 'IT-CPSTONE40' },
  { value: 'CC-TECHNO32', label: 'CC-TECHNO32' },
  { value: 'IT-INTPROG32', label: 'IT-INTPROG32' },
]

const ALL_SUBJECTS_VALUE = 'all-subjects'

const SUBJECT_FILTER_OPTIONS: SelectFieldOption[] = [
  { value: ALL_SUBJECTS_VALUE, label: 'All Subjects' },
  ...SUBJECT_OPTIONS,
]

const DEPARTMENT_OPTIONS: DepartmentFilterOption[] = UNIVERSITY_DEPARTMENT_DEFINITIONS.map(
  (department) => ({
    value: department.value,
    label: department.label,
    departmentHead: department.departmentHead,
    code: department.code,
  }),
)

const DEFAULT_ASSIGNED_DEPARTMENT =
  UNIVERSITY_DEPARTMENT_DEFINITIONS.find((department) => department.value === 'CCS') ??
  UNIVERSITY_DEPARTMENT_DEFINITIONS[0] ??
  null

const SUMMARY_REPORT_IDENTITIES = {
  faculty: {
    name: 'Dr. Alexander Y. Bucol',
    department: 'College of Computer Studies',
  },
  department_head: {
    name: 'Eduardo Perez',
    department: 'College of Computer Studies',
  },
} as const

const SUMMARY_RATING_SCALE_LEGEND = [
  { label: 'Excellence', range: '4.20 - 5.00' },
  { label: 'Very Satisfactory', range: '3.40 - 4.19' },
  { label: 'Satisfactory', range: '2.60 - 3.39' },
  { label: 'Not Bad', range: '1.80 - 2.59' },
  { label: 'Need Improvement', range: '1.00 - 1.79' },
] as const

const SUMMARY_REPORT_SECTION_TEMPLATES: SummarySectionTemplate[] = [
  {
    title: 'I. Instruction Clarity (40%)',
    questions: [
      {
        prompt:
          'Provides students opportunities to engage in active learning (i.e. peer review, interactive simulations, web research, problem/project-based learning and multimedia presentations) and responds to questions with clarity.',
        baseScore: 4.7,
      },
      {
        prompt:
          'Utilizes appropriate online and offline applications and/or multimedia resources to enhance the teaching-learning process.',
        baseScore: 4.5,
      },
      {
        prompt: 'Encourages mutual respect among students.',
        baseScore: 4.4,
      },
    ],
  },
  {
    title: 'II. Teaching and Learning Process',
    questions: [
      {
        prompt: 'Checks attendance and manages class session time efficiently.',
        baseScore: 4.88,
      },
      {
        prompt: 'Demonstrates mastery of the subject matter and answers questions confidently.',
        baseScore: 4.92,
      },
      {
        prompt: 'Uses various teaching strategies that engage students in critical thinking.',
        baseScore: 4.64,
      },
    ],
  },
  {
    title: 'III. Assessment',
    questions: [
      {
        prompt: 'Provides constructive feedback on student performance and requirements.',
        baseScore: 4.36,
      },
      {
        prompt: 'Explains rubrics and grading criteria before assessment activities.',
        baseScore: 4.45,
      },
    ],
  },
]

type SanitizedReportCenterPrefill = {
  reportType: ReportType
  scope: ReportScope
  academicYear: string
  semester: string
  period: string
  evaluationSource: EvaluationSource
  subject: string
  department: string | null
  departmentName: string | null
  facultyName: string | null
  origin: ReportCenterPrefill['origin']
}

function hasSelectOptionValue(options: SelectFieldOption[], value: string): boolean {
  return options.some((option) => option.value === value)
}

function hasSegmentedOptionValue<T extends string>(
  options: Array<SegmentedOption<T>>,
  value: string,
): value is T {
  return options.some((option) => option.value === value)
}

function getAllowedScopesForRole(role: ReportCenterRole): ReportScope[] {
  if (role === 'faculty') {
    return ['self']
  }
  if (role === 'department_head') {
    return ['department', 'self']
  }
  return ['university', 'department']
}

function getDepartmentValueFromPrefill(prefill: ReportCenterPrefill): string | null {
  if (prefill.departmentId) {
    const exactMatch = DEPARTMENT_OPTIONS.find((option) => option.value === prefill.departmentId)
    if (exactMatch) {
      return exactMatch.value
    }
  }

  if (prefill.departmentName) {
    const normalized = prefill.departmentName.trim().toLowerCase()
    const labelMatch = DEPARTMENT_OPTIONS.find(
      (option) => option.label.trim().toLowerCase() === normalized,
    )
    if (labelMatch) {
      return labelMatch.value
    }
  }

  return null
}

function sanitizeReportCenterPrefill(
  prefill: ReportCenterPrefill | null,
  role: ReportCenterRole,
): SanitizedReportCenterPrefill | null {
  if (!prefill) {
    return null
  }

  const allowsFacultyDirectorySelfScope =
    role === 'university_admin' &&
    prefill.origin === 'faculty_directory' &&
    prefill.scope === 'self'
  const allowedScopes = getAllowedScopesForRole(role)
  if (!allowedScopes.includes(prefill.scope) && !allowsFacultyDirectorySelfScope) {
    return null
  }

  if (!hasSelectOptionValue(ACADEMIC_YEAR_OPTIONS, prefill.academicYear)) {
    return null
  }

  let evaluationSource: EvaluationSource = prefill.evaluationSource
  if (!hasSegmentedOptionValue(EVALUATION_SOURCE_OPTIONS, evaluationSource)) {
    return null
  }

  if (role === 'department_head' && prefill.scope === 'self') {
    evaluationSource = 'students'
  }

  const semester = hasSelectOptionValue(SEMESTER_OPTIONS, prefill.semester) ? prefill.semester : ''
  const period = hasSelectOptionValue(PERIOD_OPTIONS, prefill.period) ? prefill.period : ''

  const allowPrefilledSubject =
    prefill.origin === 'evaluation_result' ||
    prefill.origin === 'faculty_directory' ||
    shouldShowSubjectField({
      role,
      scope: prefill.scope,
      evaluationSource,
    })
  const subjectFromPrefill = prefill.subject?.trim() ?? ''
  const subject = allowPrefilledSubject ? subjectFromPrefill : ''

  const department =
    role === 'university_admin' &&
    (prefill.scope === 'department' || prefill.origin === 'faculty_directory')
      ? getDepartmentValueFromPrefill(prefill)
      : null

  return {
    reportType: prefill.reportType,
    scope: prefill.scope,
    academicYear: prefill.academicYear,
    semester,
    period,
    evaluationSource,
    subject,
    department,
    departmentName: prefill.departmentName?.trim() ?? null,
    facultyName: prefill.facultyName?.trim() ?? null,
    origin: prefill.origin,
  }
}

function getInitialReportCenterPrefill(
  role: ReportCenterRole,
): SanitizedReportCenterPrefill | null {
  if (typeof window === 'undefined') {
    return null
  }

  return sanitizeReportCenterPrefill(parseReportCenterPrefill(window.location.search), role)
}

function getOptionLabel(
  options: SelectFieldOption[] | Array<SegmentedOption<string>>,
  value: string | null,
): string | null {
  if (!value) {
    return null
  }

  const option = options.find((item) => item.value === value)
  return option?.label ?? null
}

const SUBJECT_LABEL_OVERRIDES: Record<string, string> = {
  'math-101': 'MATH 101',
  'programming-1': 'Programming 1',
  'distributed-systems': 'Distributed Systems',
}

function getSubjectDisplayLabel(subject: string | null): string | null {
  if (!subject) {
    return null
  }

  const trimmed = subject.trim()
  if (!trimmed) {
    return null
  }

  const optionLabel = getOptionLabel(SUBJECT_OPTIONS, trimmed)
  if (optionLabel) {
    return optionLabel
  }

  const normalized = trimmed.toLowerCase()
  if (normalized === 'overall') {
    return 'Overall'
  }

  const overrideLabel = SUBJECT_LABEL_OVERRIDES[normalized]
  if (overrideLabel) {
    return overrideLabel
  }

  return trimmed
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase())
}

function getDefaultScopeForRole(role: ReportCenterRole): ReportScope | null {
  if (role === 'faculty') {
    return 'self'
  }
  return null
}

function getScopeLabel(scope: ReportScope): string {
  if (scope === 'university') return 'University'
  if (scope === 'department') return 'Department'
  return 'Self'
}

function shouldShowSubjectField({
  role,
  scope,
  evaluationSource,
}: {
  role: ReportCenterRole
  scope: ReportScope | null
  evaluationSource: EvaluationSource | null
}): boolean {
  if (evaluationSource === null || evaluationSource === 'department_head') {
    return false
  }

  if (role === 'faculty') {
    return true
  }

  if (role === 'department_head') {
    return scope === 'self'
  }

  return false
}

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function roundTo(value: number, precision = 2): number {
  return Number(value.toFixed(precision))
}

function clampScore(value: number): number {
  return roundTo(Math.min(5, Math.max(1, value)))
}

function average(values: number[]): number {
  if (values.length === 0) {
    return 0
  }
  return roundTo(values.reduce((sum, value) => sum + value, 0) / values.length)
}

function getRatingLabel(score: number): string {
  if (score >= 4.2) return 'Excellent'
  if (score >= 3.4) return 'Very Satisfactory'
  if (score >= 2.6) return 'Satisfactory'
  if (score >= 1.8) return 'Not Bad'
  return 'Need Improvement'
}

function getAcademicYearBoost(value: string): number {
  if (value === '2025-2026') return 0.18
  if (value === '2024-2025') return 0.11
  if (value === '2023-2024') return 0.05
  return -0.02
}

function getSemesterBoost(value: string): number {
  if (value === 'second-semester') return 0.05
  if (value === 'first-semester') return 0.01
  if (value === 'summer') return -0.04
  return 0
}

function getPeriodBoost(value: string): number {
  if (value === 'final') return 0.06
  if (value === 'midterm') return 0.02
  return 0
}

function getEvaluationSourceBoost(value: EvaluationSource): number {
  if (value === 'combined') return 0.08
  if (value === 'students') return 0.03
  return -0.02
}

function getSelectedDepartment(value: string | null) {
  if (!value) {
    return null
  }

  return UNIVERSITY_DEPARTMENT_DEFINITIONS.find((department) => department.value === value) ?? null
}

function buildExportRows({
  scope,
  department,
  academicYear,
  semester,
  period,
  evaluationSource,
  subject,
}: {
  scope: ReportScope
  department: string | null
  academicYear: string
  semester: string
  period: string
  evaluationSource: EvaluationSource
  subject: string
}): ExportRow[] {
  const selectedDepartment = getSelectedDepartment(department)
  const academicYearLabel = getOptionLabel(ACADEMIC_YEAR_OPTIONS, academicYear) ?? academicYear
  const semesterLabel = getOptionLabel(SEMESTER_OPTIONS, semester) ?? 'All Semester'
  const periodLabel = getOptionLabel(PERIOD_OPTIONS, period) ?? 'All Period'
  const evaluationSourceLabel =
    getOptionLabel(EVALUATION_SOURCE_OPTIONS, evaluationSource) ?? evaluationSource
  const subjectLabel = getSubjectDisplayLabel(subject)
  const scopeLabel = getScopeLabel(scope)

  if (scope === 'self') {
    const fallbackDepartment = selectedDepartment ?? DEFAULT_ASSIGNED_DEPARTMENT
    if (!fallbackDepartment) {
      return []
    }

    const score = clampScore(
      4.12 +
        fallbackDepartment.delta * 0.42 +
        getAcademicYearBoost(academicYear) +
        getSemesterBoost(semester) +
        getPeriodBoost(period) +
        getEvaluationSourceBoost(evaluationSource),
    )

    const respondents = Math.max(
      48,
      Math.round(
        96 +
          getAcademicYearBoost(academicYear) * 42 +
          getSemesterBoost(semester) * 34 +
          getPeriodBoost(period) * 22 +
          fallbackDepartment.delta * 35,
      ),
    )

    const row: ExportRow = {
      department_code: fallbackDepartment.code,
      department_name: fallbackDepartment.label,
      scope: scopeLabel,
      academic_year: academicYearLabel,
      semester: semesterLabel,
      period: periodLabel,
      evaluation_source: evaluationSourceLabel,
      respondents,
      overall_score: roundTo(score),
      rating: getRatingLabel(score),
    }

    if (subjectLabel) {
      row.subject = subjectLabel
    }

    return [row]
  }

  const departments =
    scope === 'department' && selectedDepartment
      ? [selectedDepartment]
      : UNIVERSITY_DEPARTMENT_DEFINITIONS

  return departments.map((departmentDefinition, index) => {
    const score = clampScore(
      4.08 +
        departmentDefinition.delta * 0.55 +
        getAcademicYearBoost(academicYear) +
        getSemesterBoost(semester) +
        getPeriodBoost(period) +
        getEvaluationSourceBoost(evaluationSource),
    )

    const respondents = Math.max(
      64,
      Math.round(
        (scope === 'department' ? 148 : 112) +
          index * 9 +
          getAcademicYearBoost(academicYear) * 60 +
          getSemesterBoost(semester) * 45 +
          getPeriodBoost(period) * 30 +
          departmentDefinition.delta * 48,
      ),
    )

    return {
      department_code: departmentDefinition.code,
      department_name: departmentDefinition.label,
      scope: scopeLabel,
      academic_year: academicYearLabel,
      semester: semesterLabel,
      period: periodLabel,
      evaluation_source: evaluationSourceLabel,
      respondents,
      overall_score: roundTo(score),
      rating: getRatingLabel(score),
    } as ExportRow
  })
}

function buildCsvBlob(rows: ExportRow[]): Blob {
  if (rows.length === 0) {
    return new Blob([''], { type: 'text/csv;charset=utf-8' })
  }

  const headers = Object.keys(rows[0])
  const lines = [
    headers.join(','),
    ...rows.map((row) =>
      headers
        .map((header) => {
          const value = row[header]
          const raw = typeof value === 'number' ? value.toString() : String(value)
          return `"${raw.replace(/"/g, '""')}"`
        })
        .join(','),
    ),
  ]

  return new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' })
}

function createCrc32Table(): Uint32Array {
  const table = new Uint32Array(256)

  for (let index = 0; index < 256; index += 1) {
    let current = index

    for (let bit = 0; bit < 8; bit += 1) {
      current = current & 1 ? 0xedb88320 ^ (current >>> 1) : current >>> 1
    }

    table[index] = current >>> 0
  }

  return table
}

const CRC32_TABLE = createCrc32Table()

function getCrc32(bytes: Uint8Array): number {
  let current = 0xffffffff

  for (let index = 0; index < bytes.length; index += 1) {
    current = CRC32_TABLE[(current ^ bytes[index]) & 0xff] ^ (current >>> 8)
  }

  return (current ^ 0xffffffff) >>> 0
}

function createZipHeader(size: number): DataView {
  return new DataView(new ArrayBuffer(size))
}

function toExcelColumn(index: number): string {
  let value = index + 1
  let column = ''

  while (value > 0) {
    const remainder = (value - 1) % 26
    column = String.fromCharCode(65 + remainder) + column
    value = Math.floor((value - 1) / 26)
  }

  return column
}

function createXlsxBlob(rows: ExportRow[]): Blob {
  const encoder = new TextEncoder()
  const headers = rows.length > 0 ? Object.keys(rows[0]) : []
  const sheetRows: Array<Array<string | number>> = [
    headers,
    ...rows.map((row) => headers.map((header) => row[header])),
  ]

  const worksheetRows = sheetRows
    .map((row, rowIndex) => {
      const cells = row
        .map((value, cellIndex) => {
          const cellReference = `${toExcelColumn(cellIndex)}${rowIndex + 1}`
          if (typeof value === 'number') {
            return `<c r="${cellReference}"><v>${value}</v></c>`
          }

          return `<c r="${cellReference}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`
        })
        .join('')

      return `<row r="${rowIndex + 1}">${cells}</row>`
    })
    .join('')

  const files = [
    {
      name: '[Content_Types].xml',
      data: encoder.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
          '</Types>',
      ),
    },
    {
      name: '_rels/.rels',
      data: encoder.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
          '</Relationships>',
      ),
    },
    {
      name: 'xl/workbook.xml',
      data: encoder.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
          '<sheets><sheet name="Report Export" sheetId="1" r:id="rId1"/></sheets>' +
          '</workbook>',
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: encoder.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
          '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
          '</Relationships>',
      ),
    },
    {
      name: 'xl/styles.xml',
      data: encoder.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
          '<fonts count="1"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>' +
          '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
          '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
          '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
          '<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>' +
          '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
          '</styleSheet>',
      ),
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      data: encoder.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
          `<sheetData>${worksheetRows}</sheetData>` +
          '</worksheet>',
      ),
    },
  ]

  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0

  files.forEach((file) => {
    const nameBytes = encoder.encode(file.name)
    const dataBytes = file.data
    const crc32 = getCrc32(dataBytes)

    const localHeaderView = createZipHeader(30 + nameBytes.length)
    localHeaderView.setUint32(0, 0x04034b50, true)
    localHeaderView.setUint16(4, 20, true)
    localHeaderView.setUint16(6, 0, true)
    localHeaderView.setUint16(8, 0, true)
    localHeaderView.setUint16(10, 0, true)
    localHeaderView.setUint16(12, 0, true)
    localHeaderView.setUint32(14, crc32, true)
    localHeaderView.setUint32(18, dataBytes.length, true)
    localHeaderView.setUint32(22, dataBytes.length, true)
    localHeaderView.setUint16(26, nameBytes.length, true)
    localHeaderView.setUint16(28, 0, true)

    const localHeader = new Uint8Array(localHeaderView.buffer)
    localHeader.set(nameBytes, 30)
    localParts.push(localHeader, dataBytes)

    const centralHeaderView = createZipHeader(46 + nameBytes.length)
    centralHeaderView.setUint32(0, 0x02014b50, true)
    centralHeaderView.setUint16(4, 20, true)
    centralHeaderView.setUint16(6, 20, true)
    centralHeaderView.setUint16(8, 0, true)
    centralHeaderView.setUint16(10, 0, true)
    centralHeaderView.setUint16(12, 0, true)
    centralHeaderView.setUint16(14, 0, true)
    centralHeaderView.setUint32(16, crc32, true)
    centralHeaderView.setUint32(20, dataBytes.length, true)
    centralHeaderView.setUint32(24, dataBytes.length, true)
    centralHeaderView.setUint16(28, nameBytes.length, true)
    centralHeaderView.setUint16(30, 0, true)
    centralHeaderView.setUint16(32, 0, true)
    centralHeaderView.setUint16(34, 0, true)
    centralHeaderView.setUint16(36, 0, true)
    centralHeaderView.setUint32(38, 0, true)
    centralHeaderView.setUint32(42, offset, true)

    const centralHeader = new Uint8Array(centralHeaderView.buffer)
    centralHeader.set(nameBytes, 46)
    centralParts.push(centralHeader)

    offset += localHeader.length + dataBytes.length
  })

  const centralDirectorySize = centralParts.reduce((sum, part) => sum + part.length, 0)
  const endRecordView = createZipHeader(22)
  endRecordView.setUint32(0, 0x06054b50, true)
  endRecordView.setUint16(4, 0, true)
  endRecordView.setUint16(6, 0, true)
  endRecordView.setUint16(8, files.length, true)
  endRecordView.setUint16(10, files.length, true)
  endRecordView.setUint32(12, centralDirectorySize, true)
  endRecordView.setUint32(16, offset, true)
  endRecordView.setUint16(20, 0, true)

  return new Blob([...localParts, ...centralParts, new Uint8Array(endRecordView.buffer)], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

function formatScore(value: number): string {
  return value
    .toFixed(2)
    .replace(/\.00$/, '.0')
    .replace(/(\.\d)0$/, '$1')
}

function buildSummarySectionDataset({
  scope,
  department,
  academicYear,
  semester,
  period,
  evaluationSource,
  subject,
}: {
  scope: ReportScope
  department: string | null
  academicYear: string
  semester: string
  period: string
  evaluationSource: EvaluationSource
  subject: string
}): SummaryReportSection[] {
  const selectedDepartment = getSelectedDepartment(department)
  const departmentDelta = selectedDepartment?.delta ?? DEFAULT_ASSIGNED_DEPARTMENT?.delta ?? 0
  const scopeBoost = scope === 'self' ? 0.08 : scope === 'department' ? 0.04 : -0.02
  const subjectBoost = subject.length > 0 ? ((subject.charCodeAt(0) % 5) - 2) * 0.012 : 0
  const adjustment =
    getAcademicYearBoost(academicYear) +
    getSemesterBoost(semester) +
    getPeriodBoost(period) +
    getEvaluationSourceBoost(evaluationSource) +
    departmentDelta * 0.34 +
    scopeBoost +
    subjectBoost

  return SUMMARY_REPORT_SECTION_TEMPLATES.map((section, sectionIndex) => {
    const questions = section.questions.map((question, questionIndex) => {
      const score = clampScore(
        question.baseScore + adjustment + sectionIndex * 0.02 - questionIndex * 0.015,
      )
      return {
        prompt: question.prompt,
        score,
        rating: getRatingLabel(score),
      }
    })
    const averageScore = average(questions.map((question) => question.score))

    return {
      title: section.title,
      questions,
      averageScore,
      averageRating: getRatingLabel(averageScore),
    }
  })
}

function buildSummaryRespondentsCount({
  scope,
  department,
  academicYear,
  semester,
  period,
  evaluationSource,
}: {
  scope: ReportScope
  department: string | null
  academicYear: string
  semester: string
  period: string
  evaluationSource: EvaluationSource
}): number {
  const selectedDepartment = getSelectedDepartment(department)
  const departmentDelta = selectedDepartment?.delta ?? DEFAULT_ASSIGNED_DEPARTMENT?.delta ?? 0
  const baseRespondents = scope === 'self' ? 141 : scope === 'department' ? 196 : 318
  const computed = Math.round(
    baseRespondents +
      getAcademicYearBoost(academicYear) * 60 +
      getSemesterBoost(semester) * 42 +
      getPeriodBoost(period) * 28 +
      getEvaluationSourceBoost(evaluationSource) * 36 +
      departmentDelta * 55,
  )

  return Math.max(scope === 'self' ? 45 : 90, computed)
}

function buildSummaryTermLine({
  academicYear,
  semester,
  period,
}: {
  academicYear: string
  semester: string
  period: string
}): string {
  const year = getOptionLabel(ACADEMIC_YEAR_OPTIONS, academicYear) ?? academicYear
  const semesterLabel = getOptionLabel(SEMESTER_OPTIONS, semester) ?? 'All Semester'
  const periodLabel = getOptionLabel(PERIOD_OPTIONS, period) ?? 'All Period'
  return `${semesterLabel} AY ${year} ${periodLabel}`
}

function normalizePrintTitleEntity(value: string): string {
  return value
    .replace(/\b(Dr|Mr|Mrs|Ms|Prof)\.\s+/g, '$1.')
    .replace(/\s+/g, ' ')
    .trim()
}

function resolveSummaryPrintTitleEntity({
  role,
  scope,
  department,
  prefilledDepartmentName,
  prefilledFacultyName,
}: {
  role: ReportCenterRole
  scope: ReportScope
  department: string | null
  prefilledDepartmentName: string | null
  prefilledFacultyName: string | null
}): string | null {
  if (scope === 'self') {
    const fallbackFacultyName =
      role === 'department_head'
        ? SUMMARY_REPORT_IDENTITIES.department_head.name
        : SUMMARY_REPORT_IDENTITIES.faculty.name
    return normalizePrintTitleEntity(prefilledFacultyName?.trim() || fallbackFacultyName)
  }

  if (scope === 'department') {
    const selectedDepartment = getSelectedDepartment(department)
    const fallbackDepartmentName =
      role === 'department_head'
        ? SUMMARY_REPORT_IDENTITIES.department_head.department
        : (selectedDepartment?.label ?? '')
    const departmentName = (prefilledDepartmentName?.trim() || fallbackDepartmentName).trim()
    return departmentName.length > 0 ? departmentName : null
  }

  return null
}

function buildSummaryPrintTitle({
  role,
  scope,
  department,
  academicYear,
  semester,
  period,
  prefilledDepartmentName,
  prefilledFacultyName,
}: {
  role: ReportCenterRole
  scope: ReportScope
  department: string | null
  academicYear: string
  semester: string
  period: string
  prefilledDepartmentName: string | null
  prefilledFacultyName: string | null
}): string {
  const termLine = buildSummaryTermLine({ academicYear, semester, period })
  const titleEntity = resolveSummaryPrintTitleEntity({
    role,
    scope,
    department,
    prefilledDepartmentName,
    prefilledFacultyName,
  })

  return titleEntity ? `${termLine} - ${titleEntity}` : termLine
}

function buildPrintableSummaryReportHtml({
  role,
  scope,
  department,
  academicYear,
  semester,
  period,
  evaluationSource,
  subject,
  prefilledDepartmentName,
  prefilledFacultyName,
}: {
  role: ReportCenterRole
  scope: ReportScope
  department: string | null
  academicYear: string
  semester: string
  period: string
  evaluationSource: EvaluationSource
  subject: string
  prefilledDepartmentName: string | null
  prefilledFacultyName: string | null
}): string {
  const selectedDepartment = getSelectedDepartment(department)
  const respondentsCount = buildSummaryRespondentsCount({
    scope,
    department,
    academicYear,
    semester,
    period,
    evaluationSource,
  })
  const sections = buildSummarySectionDataset({
    scope,
    department,
    academicYear,
    semester,
    period,
    evaluationSource,
    subject,
  })

  const sourceLabel =
    getOptionLabel(EVALUATION_SOURCE_OPTIONS, evaluationSource) ?? evaluationSource
  const subjectLabel = getSubjectDisplayLabel(subject)
  const subjectVisible = subjectLabel !== null

  let identityLabel = 'Report Scope'
  let identityValue =
    scope === 'university' ? 'University-wide Evaluation Results' : getScopeLabel(scope)
  let identitySubtext = ''

  if (scope === 'self') {
    identityLabel = 'Faculty Name'
    identityValue =
      prefilledFacultyName ??
      (role === 'department_head'
        ? SUMMARY_REPORT_IDENTITIES.department_head.name
        : SUMMARY_REPORT_IDENTITIES.faculty.name)
    identitySubtext =
      prefilledDepartmentName ??
      (role === 'department_head'
        ? SUMMARY_REPORT_IDENTITIES.department_head.department
        : SUMMARY_REPORT_IDENTITIES.faculty.department)
  } else if (scope === 'department') {
    identityLabel = 'Department Name'
    identityValue =
      prefilledDepartmentName ?? selectedDepartment?.label ?? 'Department-level aggregate view'
    identitySubtext = 'Department-level aggregate view'
  }

  const printTitle = buildSummaryPrintTitle({
    role,
    scope,
    department,
    academicYear,
    semester,
    period,
    prefilledDepartmentName,
    prefilledFacultyName,
  })

  const sectionMarkup = sections
    .map(
      (section) => `
        <section class="report-section">
          <table class="report-table">
            <colgroup>
              <col />
              <col class="report-col-score" />
              <col class="report-col-rating" />
            </colgroup>
            <thead>
              <tr>
                <th class="report-section-heading">${escapeHtml(section.title)}</th>
                <th class="report-column-score">Score</th>
                <th class="report-column-rating">Rating</th>
              </tr>
            </thead>
            <tbody>
              ${section.questions
                .map(
                  (question) => `
                    <tr>
                      <td class="report-cell-copy">${escapeHtml(question.prompt)}</td>
                      <td class="report-cell-score">${escapeHtml(formatScore(question.score))}</td>
                      <td class="report-cell-rating">${escapeHtml(question.rating)}</td>
                    </tr>
                  `,
                )
                .join('')}
              <tr class="report-summary-row">
                <td class="report-summary-label">Section Rating Average</td>
                <td class="report-cell-score report-summary-score">${escapeHtml(formatScore(section.averageScore))}</td>
                <td class="report-cell-rating report-summary-score">${escapeHtml(section.averageRating)}</td>
              </tr>
            </tbody>
          </table>
        </section>
      `,
    )
    .join('')

  const numericalAverage = average(sections.map((section) => section.averageScore))
  const openEndedQuestions =
    evaluationSource === 'department_head'
      ? []
      : [
          {
            prompt: 'What teaching practices worked best for you?',
            positive: 2,
            neutral: 1,
            constructive: 1,
            score: clampScore(numericalAverage - 0.11),
          },
          {
            prompt: 'What areas should the teacher improve?',
            positive: 1,
            neutral: 1,
            constructive: 2,
            score: clampScore(numericalAverage + 0.13),
          },
        ]
  const commentAverage =
    openEndedQuestions.length > 0
      ? average(openEndedQuestions.map((question) => question.score))
      : null
  const overallAverage =
    commentAverage === null
      ? numericalAverage
      : roundTo(numericalAverage * 0.8 + commentAverage * 0.2)
  const totalPositive = openEndedQuestions.reduce((sum, question) => sum + question.positive, 0)
  const totalNeutral = openEndedQuestions.reduce((sum, question) => sum + question.neutral, 0)
  const totalConstructive = openEndedQuestions.reduce(
    (sum, question) => sum + question.constructive,
    0,
  )

  const openEndedMarkup =
    openEndedQuestions.length === 0
      ? `
          <section class="report-card">
            <div class="report-panel-title">Open-Ended Questions</div>
            <div class="report-empty-state">
              Open-ended student comments are not included when source is set to Dept. Head.
            </div>
          </section>
        `
      : `
          <section class="report-card">
            <div class="report-panel-title">Open-Ended Questions</div>
            <table class="report-table report-open-ended-table">
              <colgroup>
                <col />
                <col class="report-col-count" />
                <col class="report-col-count" />
                <col class="report-col-count" />
                <col class="report-col-score" />
                <col class="report-col-rating" />
              </colgroup>
              <thead>
                <tr>
                  <th class="report-section-heading">Comments</th>
                  <th class="report-column-score">Positive</th>
                  <th class="report-column-score">Neutral</th>
                  <th class="report-column-score">Constructive</th>
                  <th class="report-column-score">Score</th>
                  <th class="report-column-rating">Result</th>
                </tr>
              </thead>
              <tbody>
                ${openEndedQuestions
                  .map(
                    (question) => `
                      <tr>
                        <td class="report-cell-copy">${escapeHtml(question.prompt)}</td>
                        <td class="report-cell-score">${question.positive}</td>
                        <td class="report-cell-score">${question.neutral}</td>
                        <td class="report-cell-score">${question.constructive}</td>
                        <td class="report-cell-score">${escapeHtml(formatScore(question.score))}</td>
                        <td class="report-cell-rating">${escapeHtml(getRatingLabel(question.score))}</td>
                      </tr>
                    `,
                  )
                  .join('')}
                <tr class="report-summary-row">
                  <td class="report-summary-label">Comment Rating Average</td>
                  <td class="report-cell-score">${totalPositive}</td>
                  <td class="report-cell-score">${totalNeutral}</td>
                  <td class="report-cell-score">${totalConstructive}</td>
                  <td class="report-cell-score report-summary-score">${escapeHtml(formatScore(commentAverage ?? 0))}</td>
                  <td class="report-cell-rating report-summary-score">${escapeHtml(getRatingLabel(commentAverage ?? 0))}</td>
                </tr>
              </tbody>
            </table>
          </section>
        `

  const evaluationResultMarkup = `
    <section class="report-card report-evaluation-result">
      <table class="report-table report-result-table">
        <colgroup>
          <col />
          <col class="report-col-score" />
          <col class="report-col-rating" />
        </colgroup>
        <thead>
          <tr>
            <th class="report-section-heading">Evaluation Result</th>
            <th class="report-column-score">Score</th>
            <th class="report-column-rating">Rating</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="report-cell-copy">Numerical Average (80%)</td>
            <td class="report-cell-score">${escapeHtml(formatScore(numericalAverage))}</td>
            <td class="report-cell-rating">${escapeHtml(getRatingLabel(numericalAverage))}</td>
          </tr>
          <tr>
            <td class="report-cell-copy">Comments (20%)</td>
            <td class="report-cell-score">${
              commentAverage === null ? 'N/A' : escapeHtml(formatScore(commentAverage))
            }</td>
            <td class="report-cell-rating">${
              commentAverage === null
                ? 'Not applicable'
                : escapeHtml(getRatingLabel(commentAverage))
            }</td>
          </tr>
          <tr class="report-final-row">
            <td class="report-summary-label">Overall Evaluation Average</td>
            <td class="report-cell-score">${escapeHtml(formatScore(overallAverage))}</td>
            <td class="report-cell-rating">${escapeHtml(getRatingLabel(overallAverage))}</td>
          </tr>
        </tbody>
      </table>
    </section>
  `

  return `
    <!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${escapeHtml(printTitle)}</title>
        <style>
          @page {
            size: A4 portrait;
            margin: 24px;
          }

          :root {
            color-scheme: light;
            --report-primary: #1e4fa8;
            --report-text: #1f2937;
            --report-muted: #5d6677;
            --report-border: #d6deeb;
            --report-fill: #f3f7ff;
            --report-surface: #ffffff;
          }

          * {
            box-sizing: border-box;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }

          html,
          body {
            margin: 0;
            padding: 0;
            background: #f5f6f8;
            color: var(--report-text);
            font-family: 'Satoshi', 'Segoe UI', Arial, sans-serif;
          }

          body {
            padding: 8px 0;
            font-size: 12px;
            line-height: 1.55;
          }

          .report-page {
            max-width: 820px;
            margin: 0 auto;
            background: var(--report-surface);
            border: 1px solid #b8bec8;
            padding: 20px;
          }

          .report-header {
            text-align: center;
          }

          .report-university {
            margin: 0;
            color: var(--report-primary);
            font-size: 24px;
            line-height: 1.08;
            font-weight: 700;
            letter-spacing: -0.03em;
            white-space: nowrap;
          }

          .report-term-line {
            margin: 8px 0 0;
            font-size: 20px;
            line-height: 1.35;
            font-weight: 600;
          }

          .report-divider {
            width: 70px;
            height: 4px;
            margin: 14px auto 12px;
            border-radius: 999px;
            background: var(--report-primary);
          }

          .report-title {
            margin: 0;
            font-size: 26px;
            line-height: 1.15;
            font-weight: 700;
          }

          .report-card {
            margin-top: 14px;
            border: 1px solid var(--report-border);
            border-radius: 12px;
            background: var(--report-surface);
            overflow: hidden;
            break-inside: avoid-page;
            page-break-inside: avoid;
          }

          .report-identity {
            padding: 12px 16px;
          }

          .report-identity-label {
            color: var(--report-primary);
            font-size: 10px;
            font-weight: 700;
            letter-spacing: 0.08em;
            text-transform: uppercase;
          }

          .report-identity-value {
            margin-top: 6px;
            font-size: 22px;
            line-height: 1.2;
            font-weight: 700;
          }

          .report-identity-subtext {
            margin-top: 4px;
            font-size: 14px;
            color: var(--report-muted);
          }

          .report-meta-grid {
            display: grid;
            grid-template-columns: minmax(0, 1fr) 1px minmax(0, 1fr)${
              subjectVisible ? ' 1px minmax(0, 1fr)' : ''
            };
            align-items: stretch;
          }

          .report-meta-item {
            padding: 10px 14px;
          }

          .report-meta-divider {
            width: 1px;
            background: var(--report-border);
          }

          .report-meta-label {
            color: var(--report-muted);
            font-size: 10px;
            font-weight: 700;
            letter-spacing: 0.08em;
            text-transform: uppercase;
          }

          .report-meta-value {
            margin-top: 4px;
            font-size: 17px;
            font-weight: 700;
          }

          .report-panel-title {
            padding: 10px 14px;
            border-bottom: 1px solid var(--report-border);
            background: var(--report-fill);
            font-size: 15px;
            font-weight: 700;
          }

          .report-legend-grid {
            display: grid;
            grid-template-columns: repeat(5, minmax(0, 1fr));
            gap: 8px;
            padding: 12px 12px 13px;
          }

          .report-legend-item {
            border: 1px solid var(--report-border);
            border-radius: 10px;
            background: #fafcff;
            padding: 10px 8px;
            text-align: center;
          }

          .report-legend-label {
            color: var(--report-muted);
            font-size: 10px;
            font-weight: 700;
            letter-spacing: 0.04em;
            text-transform: uppercase;
          }

          .report-legend-range {
            margin-top: 4px;
            color: var(--report-primary);
            font-size: 16px;
            font-weight: 700;
          }

          .report-section {
            margin-top: 12px;
            border: 1px solid var(--report-border);
            border-radius: 12px;
            overflow: hidden;
            background: var(--report-surface);
            break-inside: avoid-page;
            page-break-inside: avoid;
          }

          .report-table {
            width: 100%;
            border-collapse: collapse;
            table-layout: fixed;
          }

          .report-table th,
          .report-table td {
            border: 1px solid var(--report-border);
            padding: 9px 12px;
            vertical-align: top;
          }

          .report-table thead th {
            background: var(--report-fill);
            font-size: 12px;
            font-weight: 700;
          }

          .report-table tr,
          .report-legend-item {
            break-inside: avoid-page;
            page-break-inside: avoid;
          }

          .report-section-heading {
            text-align: left;
            font-size: 14px;
            font-weight: 700;
          }

          .report-column-score {
            text-align: center;
          }

          .report-col-score {
            width: 86px;
          }

          .report-column-rating {
            text-align: center;
          }

          .report-col-rating {
            width: 140px;
          }

          .report-col-count {
            width: 72px;
          }

          .report-cell-copy {
            line-height: 1.6;
          }

          .report-cell-score {
            text-align: center;
            font-weight: 700;
            white-space: nowrap;
          }

          .report-cell-rating {
            font-weight: 700;
            text-align: center;
            white-space: nowrap;
          }

          .report-summary-row td {
            background: #f8fbff;
            font-weight: 700;
          }

          .report-summary-label {
            text-align: right;
          }

          .report-summary-score {
            color: var(--report-primary);
          }

          .report-open-ended-table .report-summary-label {
            text-align: right;
          }

          .report-evaluation-result .report-table thead th {
            color: var(--report-primary);
          }

          .report-result-table .report-final-row td {
            background: #e9f0ff;
            color: var(--report-primary);
            font-size: 16px;
            font-weight: 800;
          }

          .report-empty-state {
            padding: 14px 16px;
            color: var(--report-muted);
            line-height: 1.6;
          }
        </style>
      </head>
      <body>
        <main class="report-page">
          <header class="report-header">
            <h1 class="report-university">${escapeHtml(UNIVERSITY_NAME)}</h1>
            <p class="report-term-line">${escapeHtml(buildSummaryTermLine({ academicYear, semester, period }))}</p>
            <div class="report-divider"></div>
            <h2 class="report-title">Evaluation Report</h2>
          </header>

          <section class="report-card report-identity">
            <div class="report-identity-label">${escapeHtml(identityLabel)}</div>
            <div class="report-identity-value">${escapeHtml(identityValue)}</div>
            ${
              identitySubtext.length > 0
                ? `<div class="report-identity-subtext">${escapeHtml(identitySubtext)}</div>`
                : ''
            }
          </section>

          <section class="report-card">
            <div class="report-meta-grid">
              <div class="report-meta-item">
                <div class="report-meta-label">Respondents</div>
                <div class="report-meta-value">${respondentsCount}</div>
              </div>
              <div class="report-meta-divider"></div>
              <div class="report-meta-item">
                <div class="report-meta-label">Source</div>
                <div class="report-meta-value">${escapeHtml(sourceLabel)}</div>
              </div>
              ${
                subjectVisible
                  ? `
                    <div class="report-meta-divider"></div>
                    <div class="report-meta-item">
                      <div class="report-meta-label">Subject</div>
                      <div class="report-meta-value">${escapeHtml(subjectLabel ?? 'Overall')}</div>
                    </div>
                  `
                  : ''
              }
            </div>
          </section>

          <section class="report-card">
            <div class="report-panel-title">Rating Scale Legend</div>
            <div class="report-legend-grid">
              ${SUMMARY_RATING_SCALE_LEGEND.map(
                (item) => `
                  <div class="report-legend-item">
                    <div class="report-legend-label">${escapeHtml(item.label)}</div>
                    <div class="report-legend-range">${escapeHtml(item.range)}</div>
                  </div>
                `,
              ).join('')}
            </div>
          </section>

          ${sectionMarkup}
          ${openEndedMarkup}
          ${evaluationResultMarkup}
        </main>
      </body>
    </html>
  `
}

function printMarkupInHiddenFrame(markup: string, title: string): void {
  if (typeof document === 'undefined' || !document.body) {
    return
  }

  const originalDocumentTitle = document.title
  let titleRestored = false

  const restoreDocumentTitle = (): void => {
    if (titleRestored) {
      return
    }
    document.title = originalDocumentTitle
    titleRestored = true
  }

  document.getElementById('report-center-summary-print-frame')?.remove()

  const iframe = document.createElement('iframe')
  iframe.id = 'report-center-summary-print-frame'
  iframe.title = 'Report center summary print frame'
  iframe.setAttribute('aria-hidden', 'true')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  iframe.style.opacity = '0'
  iframe.style.pointerEvents = 'none'

  const cleanup = (): void => {
    restoreDocumentTitle()
    window.setTimeout(() => {
      iframe.remove()
    }, 0)
  }

  document.title = title

  iframe.onload = () => {
    const frameWindow = iframe.contentWindow

    if (!frameWindow) {
      cleanup()
      return
    }

    frameWindow.document.title = title
    frameWindow.focus?.()
    window.addEventListener('afterprint', cleanup, { once: true })
    frameWindow.addEventListener?.('afterprint', cleanup, { once: true })
    frameWindow.print?.()
    window.setTimeout(cleanup, 1000)
  }

  iframe.srcdoc = markup
  document.body.appendChild(iframe)
}

function buildReviewRows({
  reportType,
  scope,
  includeScope,
  department,
  prefilledDepartmentName,
  prefilledFacultyName,
  origin,
  academicYear,
  semester,
  period,
  evaluationSource,
  outputFormat,
  subject,
}: {
  reportType: ReportType
  scope: ReportScope
  includeScope: boolean
  department: string | null
  prefilledDepartmentName: string | null
  prefilledFacultyName: string | null
  origin: ReportCenterPrefill['origin'] | null
  academicYear: string
  semester: string
  period: string
  evaluationSource: EvaluationSource
  outputFormat: OutputFormat | null
  subject: string
}): Array<{ label: string; value: string }> {
  const selectedDepartment = getSelectedDepartment(department)
  const departmentLabel =
    selectedDepartment?.label ??
    (prefilledDepartmentName?.trim().length ? prefilledDepartmentName.trim() : null)
  const facultyName = prefilledFacultyName?.trim() ?? ''
  const subjectLabel = getSubjectDisplayLabel(subject)
  const hasFacultyContext = facultyName.length > 0
  const rows: Array<{ label: string; value: string }> = [
    {
      label: 'Report Type',
      value: reportType === 'summary' ? 'Summary Report' : 'Data Export',
    },
    {
      label: 'Output Format',
      value:
        reportType === 'summary'
          ? 'PDF'
          : (getOptionLabel(OUTPUT_FORMAT_OPTIONS, outputFormat) ?? 'Unselected'),
    },
  ]

  if (includeScope) {
    rows.push({
      label: 'Scope',
      value: getScopeLabel(scope),
    })
  }

  if (hasFacultyContext) {
    rows.push({ label: 'Faculty Name', value: facultyName })
  }

  if (origin === 'faculty_directory' && departmentLabel) {
    rows.push({ label: 'Department', value: departmentLabel })
    if (subjectLabel) {
      rows.push({ label: 'Subject', value: subjectLabel })
    }
  } else if (origin === 'evaluation_result') {
    if (departmentLabel && (scope === 'department' || hasFacultyContext)) {
      rows.push({ label: 'Department', value: departmentLabel })
    }
    if (subjectLabel) {
      rows.push({ label: 'Subject', value: subjectLabel })
    }
  } else {
    if (departmentLabel && (scope === 'department' || hasFacultyContext)) {
      rows.push({ label: 'Department', value: departmentLabel })
    }
    if (subjectLabel) {
      rows.push({
        label: 'Subject',
        value: subjectLabel,
      })
    }
  }

  rows.push({
    label: 'Academic Year',
    value: getOptionLabel(ACADEMIC_YEAR_OPTIONS, academicYear) ?? academicYear,
  })

  if (semester) {
    rows.push({
      label: 'Semester',
      value: getOptionLabel(SEMESTER_OPTIONS, semester) ?? semester,
    })
  }

  if (period) {
    rows.push({
      label: 'Period',
      value: getOptionLabel(PERIOD_OPTIONS, period) ?? period,
    })
  }

  rows.push({
    label: 'Evaluation Source',
    value: getOptionLabel(EVALUATION_SOURCE_OPTIONS, evaluationSource) ?? evaluationSource,
  })

  return rows
}

function buildDownloadFileName({
  reportType,
  scope,
  department,
  academicYear,
  outputFormat,
}: {
  reportType: ReportType
  scope: ReportScope
  department: string | null
  academicYear: string
  outputFormat: 'pdf' | OutputFormat
}): string {
  const departmentSlug = department ? `-${slugify(department)}` : ''

  return `${reportType === 'summary' ? 'summary-report' : 'data-export'}-${scope}-${slugify(academicYear)}${departmentSlug}.${outputFormat}`
}

function SectionHeading({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon
  title: string
  description?: string
}): JSX.Element {
  return (
    <div className="flex items-center gap-3">
      <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/8 text-foreground">
        <Icon className="size-6" />
      </span>
      <div className="space-y-0">
        <h3 className="text-[1.7rem] leading-none font-semibold tracking-tight text-foreground">
          {title}
        </h3>
        {description ? (
          <p className="text-sm leading-5 text-muted-foreground">{description}</p>
        ) : null}
      </div>
    </div>
  )
}

function StepCard({
  step,
  title,
  description,
  meta,
  children,
  footer,
  className,
}: {
  step: ReportStep
  title: string
  description: string
  meta?: JSX.Element | null
  children: JSX.Element
  footer: JSX.Element
  className?: string
}): JSX.Element {
  return (
    <section
      className={cn(
        'w-full overflow-hidden rounded-2xl border border-primary/25 bg-background shadow-sm',
        className,
      )}
    >
      <header className="border-b border-primary/20 bg-primary/[0.07] px-5 py-5 sm:px-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-center gap-4">
            <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary text-lg font-semibold text-primary-foreground">
              {step}
            </span>
            <div className="space-y-0">
              <h2 className="text-[2rem] leading-none font-semibold tracking-tight text-primary sm:text-[2.2rem]">
                {title}
              </h2>
              <p className="max-w-3xl text-sm leading-5 text-muted-foreground/95">{description}</p>
            </div>
          </div>
          {meta}
        </div>
      </header>

      <div className="px-5 py-6 sm:px-6 sm:py-7">{children}</div>

      <footer className="border-t border-primary/20 bg-muted/15 px-5 py-4 sm:px-6">{footer}</footer>
    </section>
  )
}

function StepMetaBadge({
  children,
  tone = 'default',
}: {
  children: string
  tone?: 'default' | 'primary'
}): JSX.Element {
  return (
    <span
      className={cn(
        'rounded-full border px-3 py-1 text-xs font-semibold tracking-[0.12em] uppercase',
        tone === 'primary'
          ? 'border-primary/25 bg-primary/10 text-primary'
          : 'border-border bg-background text-foreground',
      )}
    >
      {children}
    </span>
  )
}

function StepMeta({
  reportLabel,
  outputLabel,
}: {
  reportLabel: string
  outputLabel: string
}): JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <StepMetaBadge>{reportLabel}</StepMetaBadge>
      <StepMetaBadge tone="primary">{outputLabel}</StepMetaBadge>
    </div>
  )
}

function ReportCenterFrame({ children }: { children: JSX.Element }): JSX.Element {
  return <section className="w-full space-y-6">{children}</section>
}

function WizardBody({ children }: { children: JSX.Element }): JSX.Element {
  return <div className="space-y-6 pb-8">{children}</div>
}

function WizardStepSurface({
  children,
  className,
}: {
  children: JSX.Element
  className?: string
}): JSX.Element {
  return <div className={cn('w-full', className)}>{children}</div>
}

function WizardPageIntro(): JSX.Element {
  return (
    <PageSectionIntro
      eyebrow="Evaluation Analytics"
      title="Report Center"
      description="Generate and export academic performance reports."
      titleClassName="text-3xl font-semibold tracking-tight sm:text-4xl"
      descriptionClassName="max-w-3xl text-base text-muted-foreground sm:text-lg"
      className="space-y-4"
    />
  )
}

function WizardStepCard(props: {
  step: ReportStep
  title: string
  description: string
  meta?: JSX.Element | null
  children: JSX.Element
  footer: JSX.Element
  className?: string
}): JSX.Element {
  return (
    <WizardStepSurface className={props.className}>
      <StepCard {...props} />
    </WizardStepSurface>
  )
}

function ReportTypeCard({
  option,
  selected,
  onSelect,
}: {
  option: ReportCardOption
  selected: boolean
  onSelect: () => void
}): JSX.Element {
  const Icon = option.icon

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'flex h-full flex-col rounded-xl border p-5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        selected
          ? 'border-primary bg-primary/[0.06]'
          : 'border-primary/25 bg-card hover:border-primary/40 hover:bg-primary/[0.03]',
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <span
          className={cn(
            'inline-flex size-14 items-center justify-center rounded-xl',
            selected ? 'bg-primary/12 text-primary' : 'bg-muted text-primary',
          )}
        >
          <Icon className="size-6" />
        </span>
        <span
          className={cn(
            'rounded-md border px-2.5 py-1 text-xs font-medium',
            selected
              ? 'border-primary/20 bg-primary/8 text-primary'
              : 'border-border bg-muted/40 text-muted-foreground',
          )}
        >
          {option.outputLabel}
        </span>
      </div>

      <div className="mt-5 space-y-2.5">
        <h3 className="text-[2.15rem] font-semibold tracking-tight text-foreground">
          {option.label}
        </h3>
        <p className="text-sm leading-7 text-muted-foreground">{option.description}</p>
      </div>

      <div className="mt-auto flex items-center justify-between border-t border-border pt-4">
        <span className="text-sm font-medium text-primary">
          {selected ? 'Selected' : 'Choose report type'}
        </span>
        <ChevronRight className="size-5 text-primary" />
      </div>
    </button>
  )
}

function SegmentedChoiceGroup<T extends string>({
  label,
  helperText,
  value,
  options,
  onChange,
  required = false,
  className,
  showLabel = true,
}: {
  label: string
  helperText?: string
  value: T | null
  options: Array<SegmentedOption<T>>
  onChange: (value: T) => void
  required?: boolean
  className?: string
  showLabel?: boolean
}): JSX.Element {
  return (
    <div className={cn('space-y-2.5', className)}>
      {showLabel ? (
        <p className="text-sm font-semibold text-foreground">
          {label}
          {required ? (
            <span aria-hidden="true" className="ml-1 text-destructive">
              *
            </span>
          ) : null}
        </p>
      ) : null}

      {helperText ? <p className="text-sm leading-6 text-muted-foreground">{helperText}</p> : null}

      <div
        role="radiogroup"
        aria-label={label}
        className="inline-flex min-h-11 w-fit max-w-full flex-wrap items-center gap-1 rounded-xl border border-primary/25 bg-primary/[0.04] p-1"
      >
        {options.map((option) => {
          const isActive = value === option.value

          return (
            <Button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={isActive}
              variant="ghost"
              onClick={() => onChange(option.value)}
              className={cn(
                'h-9 flex-none rounded-md px-5 text-sm font-medium whitespace-nowrap shadow-none',
                isActive
                  ? 'bg-primary text-primary-foreground hover:bg-primary/95'
                  : 'text-primary hover:bg-primary/10 hover:text-primary',
              )}
            >
              {option.label}
            </Button>
          )
        })}
      </div>
    </div>
  )
}

function RevealBlock({ children }: { children: JSX.Element }): JSX.Element {
  return (
    <div className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-2 motion-safe:duration-200 motion-reduce:animate-none">
      {children}
    </div>
  )
}

function ReviewRow({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="flex flex-col gap-1 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="max-w-xl text-base font-semibold leading-7 text-foreground sm:text-right">
        {value}
      </p>
    </div>
  )
}

export default function UniversityAdminReportCenterPage({
  role = 'university_admin',
}: {
  role?: ReportCenterRole
}): JSX.Element {
  const defaultScope = getDefaultScopeForRole(role)
  const [prefilledState] = useState<SanitizedReportCenterPrefill | null>(() =>
    getInitialReportCenterPrefill(role),
  )
  const showScopeSection = role !== 'faculty'
  const scopeOptions: Array<SegmentedOption<ReportScope>> =
    role === 'department_head' ? DEPARTMENT_HEAD_SCOPE_OPTIONS : UNIVERSITY_ADMIN_SCOPE_OPTIONS
  const roleDepartmentValue =
    role === 'university_admin' ? null : (DEFAULT_ASSIGNED_DEPARTMENT?.value ?? null)

  const [currentStep, setCurrentStep] = useState<ReportStep>(prefilledState ? 3 : 1)
  const [reportType, setReportType] = useState<ReportType | null>(
    prefilledState?.reportType ?? null,
  )
  const [scope, setScope] = useState<ReportScope | null>(prefilledState?.scope ?? defaultScope)
  const [department, setDepartment] = useState<string | null>(prefilledState?.department ?? null)
  const [academicYear, setAcademicYear] = useState(prefilledState?.academicYear ?? '')
  const [semester, setSemester] = useState(prefilledState?.semester ?? '')
  const [period, setPeriod] = useState(prefilledState?.period ?? '')
  const [evaluationSource, setEvaluationSource] = useState<EvaluationSource | null>(
    prefilledState?.evaluationSource ?? null,
  )
  const [subject, setSubject] = useState(prefilledState?.subject ?? '')
  const [outputFormat, setOutputFormat] = useState<OutputFormat | null>(null)

  const selectedReportType = reportType
    ? (REPORT_TYPE_OPTIONS.find((option) => option.value === reportType) ?? null)
    : null
  const effectiveDepartmentValue = role === 'university_admin' ? department : roleDepartmentValue
  const isDepartmentHeadSelfScope = role === 'department_head' && scope === 'self'
  const effectiveEvaluationSource: EvaluationSource | null = isDepartmentHeadSelfScope
    ? 'students'
    : evaluationSource
  const isScopeComplete =
    scope === 'university' ||
    scope === 'self' ||
    (scope === 'department' && (role !== 'university_admin' || department !== null))
  const showTimeframeSection = isScopeComplete
  const isTimeframeConfigured = showTimeframeSection && academicYear.length > 0
  const showDataSourceSection = isTimeframeConfigured && !isDepartmentHeadSelfScope
  const showSubjectSection =
    isTimeframeConfigured &&
    shouldShowSubjectField({ role, scope, evaluationSource: effectiveEvaluationSource })
  const showOutputFormatSection =
    reportType === 'data_export' && isTimeframeConfigured && effectiveEvaluationSource !== null

  const isConfigurationComplete =
    reportType !== null &&
    scope !== null &&
    academicYear.length > 0 &&
    effectiveEvaluationSource !== null &&
    (scope !== 'department' || role !== 'university_admin' || department !== null) &&
    (reportType !== 'data_export' || outputFormat !== null)
  const isDirectContextEntry =
    prefilledState !== null &&
    (prefilledState.origin === 'evaluation_result' || prefilledState.origin === 'faculty_directory')

  const reviewRows =
    reportType && scope && effectiveEvaluationSource
      ? buildReviewRows({
          reportType,
          scope,
          includeScope: showScopeSection,
          department: effectiveDepartmentValue,
          prefilledDepartmentName: prefilledState?.departmentName ?? null,
          prefilledFacultyName: prefilledState?.facultyName ?? null,
          origin: prefilledState?.origin ?? null,
          academicYear,
          semester,
          period,
          evaluationSource: effectiveEvaluationSource,
          outputFormat,
          subject,
        })
      : []

  function resetWizard(): void {
    setCurrentStep(1)
    setReportType(null)
    setScope(defaultScope)
    setDepartment(null)
    setAcademicYear('')
    setSemester('')
    setPeriod('')
    setEvaluationSource(null)
    setSubject('')
    setOutputFormat(null)
  }

  function handleReportTypeSelect(nextReportType: ReportType): void {
    setReportType(nextReportType)
    setScope(defaultScope)
    setDepartment(null)
    setAcademicYear('')
    setSemester('')
    setPeriod('')
    setEvaluationSource(null)
    setSubject('')
    setOutputFormat(null)
    setCurrentStep(2)
  }

  function handleScopeChange(nextScope: ReportScope): void {
    setScope(nextScope)
    if (role === 'university_admin' && nextScope === 'university') {
      setDepartment(null)
    }
    setAcademicYear('')
    setSemester('')
    setPeriod('')
    setEvaluationSource(null)
    setSubject('')
    setOutputFormat(null)
  }

  function handleAcademicYearChange(value: string): void {
    setAcademicYear(value)
    setSemester('')
    setPeriod('')
    setEvaluationSource(null)
    setSubject('')
    setOutputFormat(null)
  }

  function handleSemesterChange(value: string): void {
    setSemester(value)
    setPeriod('')
  }

  function handleEvaluationSourceChange(value: EvaluationSource): void {
    setEvaluationSource(value)
    if (!shouldShowSubjectField({ role, scope, evaluationSource: value })) {
      setSubject('')
    }
  }

  function handleSubjectChange(value: string): void {
    setSubject(value === ALL_SUBJECTS_VALUE ? '' : value)
  }

  function handleReview(): void {
    if (!isConfigurationComplete) {
      return
    }

    setCurrentStep(3)
  }

  function handleBackFromReview(): void {
    if (isDirectContextEntry && typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back()
      return
    }

    setCurrentStep(2)
  }

  function handleGenerate(): void {
    if (!reportType || !scope || !effectiveEvaluationSource || !academicYear) {
      return
    }

    if (reportType === 'summary') {
      const summaryPrintTitle = buildSummaryPrintTitle({
        role,
        scope,
        department: effectiveDepartmentValue,
        academicYear,
        semester,
        period,
        prefilledDepartmentName: prefilledState?.departmentName ?? null,
        prefilledFacultyName: prefilledState?.facultyName ?? null,
      })
      const summaryMarkup = buildPrintableSummaryReportHtml({
        role,
        scope,
        department: effectiveDepartmentValue,
        academicYear,
        semester,
        period,
        evaluationSource: effectiveEvaluationSource,
        subject,
        prefilledDepartmentName: prefilledState?.departmentName ?? null,
        prefilledFacultyName: prefilledState?.facultyName ?? null,
      })
      printMarkupInHiddenFrame(summaryMarkup, summaryPrintTitle)
      return
    }

    if (!outputFormat) {
      return
    }

    const filename = buildDownloadFileName({
      reportType,
      scope,
      department: scope === 'department' ? effectiveDepartmentValue : null,
      academicYear,
      outputFormat,
    })
    const rows = buildExportRows({
      scope,
      department: effectiveDepartmentValue,
      academicYear,
      semester,
      period,
      evaluationSource: effectiveEvaluationSource,
      subject,
    })

    const blob = outputFormat === 'csv' ? buildCsvBlob(rows) : createXlsxBlob(rows)
    triggerBlobDownload(blob, filename)
  }

  return (
    <WizardBody>
      <ReportCenterFrame>
        <WizardPageIntro />

        {currentStep === 1 ? (
          <WizardStepCard
            step={1}
            title="Choose Report Type"
            description="Choose report format to unlock configuration."
            children={
              <div className="grid gap-5 lg:grid-cols-2">
                {REPORT_TYPE_OPTIONS.map((option) => (
                  <ReportTypeCard
                    key={option.value}
                    option={option}
                    selected={reportType === option.value}
                    onSelect={() => handleReportTypeSelect(option.value)}
                  />
                ))}
              </div>
            }
            footer={
              <p className="text-sm leading-6 text-muted-foreground">
                Select one report type to continue.
              </p>
            }
          />
        ) : null}

        {currentStep === 2 && selectedReportType ? (
          <WizardStepCard
            step={2}
            title="Report Configuration"
            description="Complete required fields to reveal the next section."
            meta={
              <StepMeta
                reportLabel={selectedReportType.label}
                outputLabel={selectedReportType.outputLabel}
              />
            }
            children={
              <div className="space-y-6">
                {showScopeSection ? (
                  <section className="space-y-5">
                    <SectionHeading
                      icon={Building2}
                      title="Scope Selection"
                      description="Select reporting scope."
                    />
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
                      <SegmentedChoiceGroup
                        label="Scope Selection"
                        value={scope}
                        options={scopeOptions}
                        onChange={handleScopeChange}
                        required
                        className="w-full lg:w-auto lg:max-w-[26rem]"
                      />

                      {role === 'university_admin' && scope === 'department' ? (
                        <RevealBlock>
                          <div className="w-full lg:w-[23rem] xl:w-[26rem] space-y-2">
                            <DepartmentFilterDropdown
                              id="report-center-department"
                              label="Department"
                              value={department}
                              options={DEPARTMENT_OPTIONS}
                              onValueChange={setDepartment}
                              placeholder="Select Department"
                              searchPlaceholder="Search department..."
                              allowClear
                              showDepartmentHead={false}
                              labelClassName="text-sm font-semibold text-foreground"
                              triggerClassName="h-11 rounded-lg border-border bg-background px-4 shadow-none"
                            />
                          </div>
                        </RevealBlock>
                      ) : null}
                    </div>
                  </section>
                ) : null}

                {showTimeframeSection ? (
                  <RevealBlock>
                    <div className="space-y-6">
                      {showScopeSection ? <Separator /> : null}
                      <section className="space-y-5">
                        <SectionHeading
                          icon={CalendarRange}
                          title="Timeframe Configuration"
                          description="Academic Year is required."
                        />

                        <div className="grid gap-4 lg:grid-cols-3">
                          <SelectField
                            id="report-center-academic-year"
                            label="Academic Year"
                            value={academicYear}
                            options={ACADEMIC_YEAR_OPTIONS}
                            onValueChange={handleAcademicYearChange}
                            placeholder="Select Academic Year"
                            containerClassName="space-y-2"
                            labelClassName="text-sm font-semibold text-foreground after:ml-1 after:text-destructive after:content-['*']"
                            triggerClassName="h-11 rounded-lg border-border bg-background px-4 shadow-none"
                          />

                          <SelectField
                            id="report-center-semester"
                            label="Semester"
                            value={semester}
                            options={SEMESTER_OPTIONS}
                            onValueChange={handleSemesterChange}
                            placeholder="All or Select Semester"
                            disabled={academicYear.length === 0}
                            containerClassName="space-y-2"
                            labelClassName="text-sm font-semibold text-foreground"
                            triggerClassName="h-11 rounded-lg border-border bg-background px-4 shadow-none"
                          />

                          <SelectField
                            id="report-center-period"
                            label="Period"
                            value={period}
                            options={PERIOD_OPTIONS}
                            onValueChange={setPeriod}
                            placeholder="All or Select Period"
                            disabled={
                              academicYear.length === 0 ||
                              (role === 'university_admin' && semester.length === 0)
                            }
                            containerClassName="space-y-2"
                            labelClassName="text-sm font-semibold text-foreground"
                            triggerClassName="h-11 rounded-lg border-border bg-background px-4 shadow-none"
                          />
                        </div>
                      </section>
                    </div>
                  </RevealBlock>
                ) : null}

                {showDataSourceSection ? (
                  <RevealBlock>
                    <div className="space-y-6">
                      <Separator />
                      <section className="space-y-5">
                        <SectionHeading
                          icon={Database}
                          title="Data Source"
                          description="Select evaluation source."
                        />
                        <SegmentedChoiceGroup
                          label="Evaluation Source Selection"
                          value={evaluationSource}
                          options={EVALUATION_SOURCE_OPTIONS}
                          onChange={handleEvaluationSourceChange}
                          required
                          className="w-full lg:max-w-[50rem]"
                        />
                      </section>
                    </div>
                  </RevealBlock>
                ) : null}

                {showSubjectSection ? (
                  <RevealBlock>
                    <div className="space-y-6">
                      <Separator />
                      <section className="space-y-5">
                        <SectionHeading
                          icon={BookOpen}
                          title="Subject"
                          description="Optional filter."
                        />
                        <div className="w-full lg:max-w-[24rem]">
                          <SelectField
                            id="report-center-subject"
                            label="Subject"
                            value={subject || ALL_SUBJECTS_VALUE}
                            options={SUBJECT_FILTER_OPTIONS}
                            onValueChange={handleSubjectChange}
                            placeholder="All or Select Subject"
                            containerClassName="space-y-2"
                            labelClassName="text-sm font-semibold text-foreground"
                            triggerClassName="h-11 rounded-lg border-border bg-background px-4 shadow-none"
                          />
                        </div>
                      </section>
                    </div>
                  </RevealBlock>
                ) : null}

                {showOutputFormatSection ? (
                  <RevealBlock>
                    <div className="space-y-6">
                      <Separator />
                      <section className="space-y-5">
                        <SectionHeading
                          icon={FileSpreadsheet}
                          title="Output Format"
                          description="Required for Data Export."
                        />
                        <SegmentedChoiceGroup
                          label="Output Format"
                          value={outputFormat}
                          options={OUTPUT_FORMAT_OPTIONS}
                          onChange={setOutputFormat}
                          required
                          className="w-full lg:max-w-[24rem]"
                        />
                      </section>
                    </div>
                  </RevealBlock>
                ) : null}
              </div>
            }
            footer={
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={resetWizard}
                  className="justify-start rounded-lg px-2 text-base text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </Button>

                <Button
                  type="button"
                  onClick={handleReview}
                  disabled={!isConfigurationComplete}
                  className="h-11 rounded-lg px-6 text-base font-semibold sm:min-w-40"
                >
                  Review
                </Button>
              </div>
            }
          />
        ) : null}

        {currentStep === 3 &&
        selectedReportType &&
        reportType &&
        scope &&
        effectiveEvaluationSource ? (
          <WizardStepCard
            step={3}
            title="Review and Generate"
            description="Confirm selected configuration before download."
            meta={
              <StepMeta
                reportLabel={selectedReportType.label}
                outputLabel={
                  reportType === 'summary'
                    ? 'PDF'
                    : (getOptionLabel(OUTPUT_FORMAT_OPTIONS, outputFormat) ?? 'Export')
                }
              />
            }
            children={
              <div className="space-y-6">
                <div className="rounded-xl border border-border bg-muted/25 px-5 py-2">
                  {reviewRows.map((row, index) => (
                    <div key={`${row.label}-${index}`}>
                      <ReviewRow label={row.label} value={row.value} />
                      {index < reviewRows.length - 1 ? <Separator /> : null}
                    </div>
                  ))}
                </div>

                <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/25 px-4 py-4 text-sm leading-6 text-muted-foreground">
                  <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" />
                  <p>
                    This summary reflects exactly what will be generated. No hidden filters or
                    assumptions will be applied, and exports never include evaluator identity or
                    traceable response attribution.
                  </p>
                </div>
              </div>
            }
            footer={
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={handleBackFromReview}
                  className="justify-start rounded-lg px-2 text-base text-muted-foreground hover:text-foreground"
                >
                  Back
                </Button>

                <Button
                  type="button"
                  onClick={handleGenerate}
                  className="h-11 rounded-lg px-6 text-base font-semibold sm:min-w-52"
                >
                  {reportType === 'summary' ? 'Generate Report' : 'Generate Export'}
                </Button>
              </div>
            }
          />
        ) : null}
      </ReportCenterFrame>
    </WizardBody>
  )
}
