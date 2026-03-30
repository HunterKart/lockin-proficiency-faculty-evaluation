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
  { value: 'department_head', label: 'Department Head' },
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
  { value: 'first-semester', label: '1st Semester' },
  { value: 'second-semester', label: '2nd Semester' },
  { value: 'summer', label: 'Summer' },
]

const PERIOD_OPTIONS: SelectFieldOption[] = [
  { value: 'preliminary', label: 'Preliminary' },
  { value: 'midterm', label: 'Midterm' },
  { value: 'final', label: 'Final' },
]

const SUBJECT_OPTIONS: SelectFieldOption[] = [
  { value: 'CC-PRACT40', label: 'CC-PRACT40' },
  { value: 'IT-CPSTONE40', label: 'IT-CPSTONE40' },
  { value: 'CC-TECHNO32', label: 'CC-TECHNO32' },
  { value: 'IT-INTPROG32', label: 'IT-INTPROG32' },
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

function escapePdfText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

function roundTo(value: number, precision = 2): number {
  return Number(value.toFixed(precision))
}

function clampScore(value: number): number {
  return roundTo(Math.min(5, Math.max(1, value)))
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
  if (value === 'preliminary') return -0.03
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
  const semesterLabel = getOptionLabel(SEMESTER_OPTIONS, semester) ?? 'All'
  const periodLabel = getOptionLabel(PERIOD_OPTIONS, period) ?? 'All'
  const evaluationSourceLabel =
    getOptionLabel(EVALUATION_SOURCE_OPTIONS, evaluationSource) ?? evaluationSource
  const subjectLabel = getOptionLabel(SUBJECT_OPTIONS, subject)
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

function buildSummaryPdfBlob(lines: string[]): Blob {
  const encoder = new TextEncoder()
  const commands = ['BT']
  let currentY = 760

  lines.forEach((line, index) => {
    const fontSize = index === 0 ? 18 : index === 1 ? 14 : 11
    commands.push(`/F1 ${fontSize} Tf`)
    commands.push(`1 0 0 1 72 ${currentY} Tm (${escapePdfText(line)}) Tj`)
    currentY -= index < 2 ? 24 : 18
  })

  commands.push('ET')

  const content = `${commands.join('\n')}\n`
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Count 1 /Kids [3 0 R] >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${encoder.encode(content).length} >>\nstream\n${content}endstream\nendobj\n`,
  ]
  const header = '%PDF-1.4\n'
  const encodedObjects = objects.map((object) => encoder.encode(object))
  const offsets: number[] = [0]
  let offset = encoder.encode(header).length

  encodedObjects.forEach((objectBytes) => {
    offsets.push(offset)
    offset += objectBytes.length
  })

  const xrefStart = offset
  const xref =
    `xref\n0 ${objects.length + 1}\n` +
    '0000000000 65535 f \n' +
    offsets
      .slice(1)
      .map((entry) => `${entry.toString().padStart(10, '0')} 00000 n \n`)
      .join('') +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`

  return new Blob([header, ...objects, xref], { type: 'application/pdf' })
}

function buildReviewRows({
  reportType,
  scope,
  department,
  academicYear,
  semester,
  period,
  evaluationSource,
  outputFormat,
  subject,
}: {
  reportType: ReportType
  scope: ReportScope
  department: string | null
  academicYear: string
  semester: string
  period: string
  evaluationSource: EvaluationSource
  outputFormat: OutputFormat | null
  subject: string
}): Array<{ label: string; value: string }> {
  const selectedDepartment = getSelectedDepartment(department)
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
    {
      label: 'Scope',
      value: getScopeLabel(scope),
    },
    {
      label: 'Academic Year',
      value: getOptionLabel(ACADEMIC_YEAR_OPTIONS, academicYear) ?? academicYear,
    },
    {
      label: 'Evaluation Source',
      value: getOptionLabel(EVALUATION_SOURCE_OPTIONS, evaluationSource) ?? evaluationSource,
    },
  ]

  if (scope === 'department' && selectedDepartment) {
    rows.splice(3, 0, { label: 'Department', value: selectedDepartment.label })
  }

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

  if (subject) {
    rows.push({
      label: 'Subject',
      value: getOptionLabel(SUBJECT_OPTIONS, subject) ?? subject,
    })
  }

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
    <div className="flex items-start gap-3">
      <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/8 text-foreground">
        <Icon className="size-6" />
      </span>
      <div className="space-y-1">
        <h3 className="text-[1.7rem] font-semibold tracking-tight text-foreground">{title}</h3>
        {description ? (
          <p className="text-sm leading-6 text-muted-foreground">{description}</p>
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
          <div className="flex items-start gap-4">
            <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary text-lg font-semibold text-primary-foreground">
              {step}
            </span>
            <div className="space-y-1">
              <h2 className="text-[2rem] font-semibold tracking-tight text-primary sm:text-[2.2rem]">
                {title}
              </h2>
              <p className="max-w-3xl text-sm leading-6 text-muted-foreground/95">
                {description}
              </p>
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
  const showScopeSection = role !== 'faculty'
  const scopeOptions: Array<SegmentedOption<ReportScope>> =
    role === 'department_head'
      ? DEPARTMENT_HEAD_SCOPE_OPTIONS
      : UNIVERSITY_ADMIN_SCOPE_OPTIONS
  const roleDepartmentValue = role === 'university_admin' ? null : DEFAULT_ASSIGNED_DEPARTMENT?.value ?? null

  const [currentStep, setCurrentStep] = useState<ReportStep>(1)
  const [reportType, setReportType] = useState<ReportType | null>(null)
  const [scope, setScope] = useState<ReportScope | null>(defaultScope)
  const [department, setDepartment] = useState<string | null>(null)
  const [academicYear, setAcademicYear] = useState('')
  const [semester, setSemester] = useState('')
  const [period, setPeriod] = useState('')
  const [evaluationSource, setEvaluationSource] = useState<EvaluationSource | null>(null)
  const [subject, setSubject] = useState('')
  const [outputFormat, setOutputFormat] = useState<OutputFormat | null>(null)

  const selectedReportType = reportType
    ? (REPORT_TYPE_OPTIONS.find((option) => option.value === reportType) ?? null)
    : null
  const effectiveDepartmentValue = role === 'university_admin' ? department : roleDepartmentValue
  const selectedDepartment = getSelectedDepartment(effectiveDepartmentValue)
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

  const reviewRows =
    reportType && scope && effectiveEvaluationSource
      ? buildReviewRows({
          reportType,
          scope,
          department: effectiveDepartmentValue,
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

  function handleReview(): void {
    if (!isConfigurationComplete) {
      return
    }

    setCurrentStep(3)
  }

  function handleGenerate(): void {
    if (!reportType || !scope || !effectiveEvaluationSource || !academicYear) {
      return
    }

    const scopeLabel = getScopeLabel(scope)
    const summaryDepartmentLine =
      scope === 'department'
        ? selectedDepartment
          ? `Department: ${selectedDepartment.label}`
          : 'Department: All departments'
        : null
    const subjectLabel = subject ? getOptionLabel(SUBJECT_OPTIONS, subject) ?? subject : null

    if (reportType === 'summary') {
      const filename = buildDownloadFileName({
        reportType,
        scope,
        department: scope === 'department' ? effectiveDepartmentValue : null,
        academicYear,
        outputFormat: 'pdf',
      })
      const summaryLines = [
        UNIVERSITY_NAME,
        'Evaluation Report',
        `Scope: ${scopeLabel}`,
        `Academic Year: ${getOptionLabel(ACADEMIC_YEAR_OPTIONS, academicYear) ?? academicYear}`,
        `Semester: ${getOptionLabel(SEMESTER_OPTIONS, semester) ?? 'All'}`,
        `Period: ${getOptionLabel(PERIOD_OPTIONS, period) ?? 'All'}`,
        `Evaluation Source: ${getOptionLabel(EVALUATION_SOURCE_OPTIONS, effectiveEvaluationSource) ?? effectiveEvaluationSource}`,
      ]
      if (summaryDepartmentLine) {
        summaryLines.splice(3, 0, summaryDepartmentLine)
      }
      if (subjectLabel) {
        summaryLines.push(`Subject: ${subjectLabel}`)
      }
      summaryLines.push(
        'No evaluator identity or traceable response attribution is included in this export.',
      )

      triggerBlobDownload(buildSummaryPdfBlob(summaryLines), filename)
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
                        helperText="No scope is selected by default."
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
                          helperText="Filters affect exported data only."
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
                        <SectionHeading icon={BookOpen} title="Subject" description="Optional filter." />
                        <div className="w-full lg:max-w-[24rem]">
                          <SelectField
                            id="report-center-subject"
                            label="Subject"
                            value={subject}
                            options={SUBJECT_OPTIONS}
                            onValueChange={setSubject}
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

        {currentStep === 3 && selectedReportType && reportType && scope && effectiveEvaluationSource ? (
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
                    <div key={row.label}>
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
                  onClick={() => setCurrentStep(2)}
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
