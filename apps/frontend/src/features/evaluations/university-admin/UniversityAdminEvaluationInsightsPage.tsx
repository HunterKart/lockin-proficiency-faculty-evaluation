import { useDeferredValue, useEffect, useState, useTransition, type JSX } from 'react'
import {
  ArrowLeft,
  BookOpenText,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  MessageSquareText,
  Search,
  Trophy,
  Users,
} from 'lucide-react'

import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { TablePagination, type TablePaginationState } from '@/components/common/TablePagination'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { SelectField, type SelectFieldOption } from '@/components/ui/select-field'
import { Separator } from '@/components/ui/separator'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  dashboardControlBarContainerClassName,
  dashboardControlBarContentClassName,
  dashboardFilterLabelClassName,
  dashboardControlBarRightGroupClassName,
  dashboardEnabledTriggerClassName,
  dashboardSegmentedControlButtonClassName,
  dashboardSegmentedControlClassName,
} from '@/features/evaluations/shared/dashboard-control-bar'
import { UNIVERSITY_DEPARTMENT_DEFINITIONS } from '@/features/evaluations/shared/department-directory'
import { DepartmentFilterDropdown } from '@/features/evaluations/shared/DepartmentFilterDropdown'
import {
  DetailedCommentsModal,
  getDefaultDetailedCommentsFilter,
} from '@/features/evaluations/shared/DetailedCommentsModal'
import { cn } from '@/lib/utils'

type EvaluationScope = 'university' | 'department'
type EvaluationSource = 'combined' | 'students' | 'dept_head'
type FeedbackFilter = 'all' | 'positive' | 'neutral' | 'constructive'
type FeedbackTone = Exclude<FeedbackFilter, 'all'>
type ViewMode = 'list' | 'summary' | 'report'

type CriteriaScore = {
  label: string
  score: number
}

type FeedbackComment = {
  id: string
  sentiment: FeedbackTone
  text: string
}

type RemarksCard = {
  author: string
  role: string
  initials: string
  body: string
}

type ReportItem = {
  prompt: string
  score: number
}

type ReportSection = {
  title: string
  items: ReportItem[]
}

type OpenEndedQuestion = {
  prompt: string
  score: number
  comments: FeedbackComment[]
}

type InsightDataset = {
  respondentsCount: number
  overallRating: number
  criteria: CriteriaScore[]
  feedbackComments: FeedbackComment[]
  reportSections: ReportSection[]
  openEndedQuestions: OpenEndedQuestion[]
  numericalAverage: number
  commentsAverage: number | null
  finalOverallAverage: number
}

type DepartmentAggregate = {
  value: string
  code: string
  label: string
  departmentHead: string
  shortLabel: string
  combined: InsightDataset
  students: InsightDataset
  deptHead: InsightDataset
}

type AggregateDatasetCollection = Pick<DepartmentAggregate, 'combined' | 'students' | 'deptHead'>

type EvaluationRecord = {
  id: string
  academicYear: string
  semester: string
  term: string
  institutionName: string
  overallUniversityRating: number
  university: {
    combined: InsightDataset
    students: InsightDataset
    deptHead: InsightDataset
  }
  departments: DepartmentAggregate[]
}

const ALL_OPTION = 'all'
const DEFAULT_PAGE_SIZE = 5
const REPORT_SCORE_COLUMN_CLASS_NAME = 'w-28'
const REPORT_RATING_COLUMN_CLASS_NAME = 'w-44'
const DEPARTMENT_PICKER_WIDTH_CLASS_NAME = 'w-full min-w-0 sm:w-[22rem]'
const REPORT_FILTER_WIDTH_CLASS_NAME = 'w-full min-w-0 sm:w-[22rem]'

const RATING_SCALE_LEGEND_ITEMS = [
  { label: 'Excellence', range: '4.20 - 5.00' },
  { label: 'Very Satisfactory', range: '3.40 - 4.19' },
  { label: 'Satisfactory', range: '2.60 - 3.39' },
  { label: 'Not Bad', range: '1.80 - 2.59' },
  { label: 'Need Improvement', range: '1.00 - 1.79' },
] as const

const EVALUATION_SOURCE_OPTIONS: SelectFieldOption[] = [
  { value: 'combined', label: 'Combined (Student and Dept. Head)' },
  { value: 'students', label: 'Students' },
  { value: 'dept_head', label: 'Dept. Head' },
]

const FEEDBACK_FILTER_OPTIONS: Array<{ value: FeedbackFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'positive', label: 'Positive' },
  { value: 'neutral', label: 'Neutral' },
  { value: 'constructive', label: 'Constructive' },
]

const SCOPE_OPTIONS: Array<{ value: EvaluationScope; label: string }> = [
  { value: 'university', label: 'University' },
  { value: 'department', label: 'Department' },
]

const BASE_CRITERIA: CriteriaScore[] = [
  { label: 'Teaching effectiveness', score: 4.62 },
  { label: 'Course content and structure', score: 4.48 },
  { label: 'Communication and clarity', score: 4.73 },
  { label: 'Accessibility and support', score: 4.34 },
  { label: 'Fairness of assessment', score: 4.57 },
]

const BASE_REPORT_SECTIONS: ReportSection[] = [
  {
    title: 'I. Instruction Clarity (40%)',
    items: [
      {
        prompt:
          'Provides students opportunities to engage in active learning and responds to questions with clarity.',
        score: 4.58,
      },
      {
        prompt:
          'Uses appropriate online and offline teaching resources to strengthen understanding of each topic.',
        score: 4.43,
      },
      {
        prompt: 'Encourages mutual respect and creates a supportive learning environment.',
        score: 4.54,
      },
    ],
  },
  {
    title: 'II. Teaching and Learning Process',
    items: [
      {
        prompt: 'Manages class time efficiently while keeping lessons paced and purposeful.',
        score: 4.76,
      },
      {
        prompt:
          'Demonstrates mastery of the subject matter and answers questions with confidence.',
        score: 4.66,
      },
      {
        prompt:
          'Uses teaching strategies that help students think critically and connect concepts.',
        score: 4.44,
      },
    ],
  },
  {
    title: 'III. Assessment',
    items: [
      {
        prompt:
          'Provides constructive feedback on student performance and sets expectations clearly.',
        score: 4.34,
      },
      {
        prompt:
          'Explains rubrics and grading criteria before assessment activities are administered.',
        score: 4.58,
      },
    ],
  },
]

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

function formatScore(value: number): string {
  return value.toFixed(2).replace(/\.00$/, '.0').replace(/(\.\d)0$/, '$1')
}

function formatParticipants(value: number): string {
  return `${value} ${value === 1 ? 'Respondent' : 'Respondents'}`
}

function getRatingLabel(score: number): string {
  if (score >= 4.2) return 'Excellent'
  if (score >= 3.4) return 'Very Satisfactory'
  if (score >= 2.6) return 'Satisfactory'
  if (score >= 1.8) return 'Not Bad'
  return 'Need Improvement'
}

function formatReportTermLine(record: EvaluationRecord): string {
  return `${record.semester} AY ${record.academicYear} ${record.term}`
}

function getResultsRange(pagination: TablePaginationState): { start: number; end: number } {
  if (pagination.totalItems === 0) {
    return { start: 0, end: 0 }
  }

  const start = (pagination.page - 1) * pagination.pageSize + 1
  const end = Math.min(pagination.page * pagination.pageSize, pagination.totalItems)
  return { start, end }
}

function getCommentCount(question: OpenEndedQuestion, sentiment: FeedbackFilter): number {
  if (sentiment === 'all') {
    return question.comments.length
  }

  return question.comments.filter((comment) => comment.sentiment === sentiment).length
}

function getFeedbackToneClassName(sentiment: FeedbackTone): string {
  if (sentiment === 'positive') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/25 dark:bg-emerald-500/12 dark:text-emerald-200'
  }
  if (sentiment === 'neutral') {
    return 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/25 dark:bg-sky-500/12 dark:text-sky-200'
  }
  return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/25 dark:bg-amber-500/12 dark:text-amber-200'
}

function getRemarksIdentityLabel(departmentLabel: string): string {
  if (
    departmentLabel === 'Senior High School' ||
    departmentLabel === 'Junior High School'
  ) {
    return `Head of ${departmentLabel}`
  }

  return `Dean of ${departmentLabel}`
}

function getPersonInitials(name: string): string {
  const honorifics = new Set(['dr', 'mr', 'ms', 'mrs', 'engr', 'capt', 'sir'])
  const meaningfulParts = name
    .split(/\s+/)
    .map((part) => part.replace(/[^A-Za-z]/g, ''))
    .filter(Boolean)

  const filteredParts = meaningfulParts.filter((part) => !honorifics.has(part.toLowerCase()))
  const initialsSource =
    filteredParts.length >= 2
      ? [filteredParts[0], filteredParts[filteredParts.length - 1]]
      : filteredParts.length === 1
        ? filteredParts
        : meaningfulParts.slice(0, 2)

  return initialsSource
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

function buildDepartmentRemarks(department: DepartmentAggregate, score: number): RemarksCard {
  return {
    author: department.departmentHead,
    role: getRemarksIdentityLabel(department.label),
    initials: getPersonInitials(department.departmentHead),
    body: `${department.label} recorded ${getRatingLabel(score).toLowerCase()} aggregate results for the selected period. The strongest signals remain instructional coordination, academic support, and standards consistency. The clearest next step is to shorten feedback turnaround across shared assessments and major milestones.`,
  }
}

function shiftCriteria(criteria: CriteriaScore[], delta: number): CriteriaScore[] {
  return criteria.map((criterion) => ({
    ...criterion,
    score: clampScore(criterion.score + delta),
  }))
}

function shiftReportSections(sections: ReportSection[], delta: number): ReportSection[] {
  return sections.map((section) => ({
    ...section,
    items: section.items.map((item) => ({
      ...item,
      score: clampScore(item.score + delta),
    })),
  }))
}

function buildFeedbackComments(contextLabel: string, delta: number): FeedbackComment[] {
  const context = contextLabel.toLowerCase()
  return [
    {
      id: `${contextLabel}-feedback-positive-1`,
      sentiment: 'positive',
      text: `Respondents across ${context} highlighted clear expectations, strong instructional organization, and dependable academic support.`,
    },
    {
      id: `${contextLabel}-feedback-positive-2`,
      sentiment: 'positive',
      text: `${contextLabel} continues to show strong coordination between teaching delivery and assessment standards.`,
    },
    {
      id: `${contextLabel}-feedback-neutral-1`,
      sentiment: 'neutral',
      text: `Feedback from ${context} suggests workload pacing is manageable overall, though timing varies across major requirements.`,
    },
    {
      id: `${contextLabel}-feedback-constructive-1`,
      sentiment: 'constructive',
      text: `Some respondents in ${context} would like faster turnaround on major feedback checkpoints during the busiest weeks of the term.`,
    },
    {
      id: `${contextLabel}-feedback-constructive-2`,
      sentiment: 'constructive',
      text:
        delta < 0
          ? `Respondents also noted that ${context} would benefit from tighter communication around schedule changes and shared deadlines.`
          : `A smaller group of respondents still wants more consistent follow-through on action items surfaced during evaluation cycles in ${context}.`,
    },
  ]
}

function buildOpenEndedQuestions(contextLabel: string, delta: number): OpenEndedQuestion[] {
  return [
    {
      prompt: 'What teaching practices worked best for you?',
      score: clampScore(4.22 + delta),
      comments: [
        {
          id: `${contextLabel}-open-1`,
          sentiment: 'positive',
          text: `${contextLabel} respondents consistently praised clear rubrics, structured course organization, and practical classroom examples.`,
        },
        {
          id: `${contextLabel}-open-2`,
          sentiment: 'positive',
          text: `Across ${contextLabel.toLowerCase()}, students appreciated timely reminders and clearer sequencing of major deliverables.`,
        },
        {
          id: `${contextLabel}-open-3`,
          sentiment: 'neutral',
          text: `Some comments from ${contextLabel.toLowerCase()} described the overall experience as steady, with room for sharper pacing in peak weeks.`,
        },
      ],
    },
    {
      prompt: 'What areas should the teacher improve?',
      score: clampScore(4.09 + delta),
      comments: [
        {
          id: `${contextLabel}-open-4`,
          sentiment: 'constructive',
          text: `Respondents asked ${contextLabel.toLowerCase()} to shorten turnaround time for feedback on major requirements.`,
        },
        {
          id: `${contextLabel}-open-5`,
          sentiment: 'constructive',
          text: `Some feedback from ${contextLabel.toLowerCase()} suggested earlier release of schedules and more consistent communication around changes.`,
        },
        {
          id: `${contextLabel}-open-6`,
          sentiment: 'neutral',
          text: `Comments also noted that workload distribution in ${contextLabel.toLowerCase()} is generally manageable but can spike near common deadlines.`,
        },
      ],
    },
  ]
}

function createInsightDataset({
  contextLabel,
  respondentsCount,
  delta,
  source,
}: {
  contextLabel: string
  respondentsCount: number
  delta: number
  source: EvaluationSource
}): InsightDataset {
  const sourceDelta =
    source === 'combined' ? 0.08 : source === 'students' ? 0 : -0.2
  const criteria = shiftCriteria(BASE_CRITERIA, delta + sourceDelta)
  const reportSections = shiftReportSections(BASE_REPORT_SECTIONS, delta + sourceDelta)
  const openEndedQuestions =
    source === 'dept_head' ? [] : buildOpenEndedQuestions(contextLabel, (delta + sourceDelta) / 2)
  const numericalAverage = average(
    reportSections.map((section) => average(section.items.map((item) => item.score))),
  )
  const commentsAverage =
    openEndedQuestions.length === 0
      ? null
      : average(openEndedQuestions.map((question) => question.score))
  const finalOverallAverage =
    commentsAverage === null
      ? numericalAverage
      : roundTo(numericalAverage * 0.8 + commentsAverage * 0.2)

  return {
    respondentsCount,
    overallRating: finalOverallAverage,
    criteria,
    feedbackComments: buildFeedbackComments(contextLabel, delta + sourceDelta),
    reportSections,
    openEndedQuestions,
    numericalAverage,
    commentsAverage,
    finalOverallAverage,
  }
}

function buildRecord({
  id,
  academicYear,
  semester,
  term,
  universityRespondents,
  baseDelta,
}: {
  id: string
  academicYear: string
  semester: string
  term: string
  universityRespondents: number
  baseDelta: number
}): EvaluationRecord {
  const institutionName = 'UNIVERSITY OF CEBU LAPU-LAPU AND MANDAUE'
  const university = {
    combined: createInsightDataset({
      contextLabel: 'University',
      respondentsCount: universityRespondents,
      delta: baseDelta + 0.1,
      source: 'combined',
    }),
    students: createInsightDataset({
      contextLabel: 'University',
      respondentsCount: Math.max(1200, universityRespondents - 126),
      delta: baseDelta + 0.04,
      source: 'students',
    }),
    deptHead: createInsightDataset({
      contextLabel: 'University',
      respondentsCount: Math.max(120, Math.round(universityRespondents * 0.12)),
      delta: baseDelta - 0.08,
      source: 'dept_head',
    }),
  }

  const departments = UNIVERSITY_DEPARTMENT_DEFINITIONS.map((definition, index) => {
    const respondentsCount = Math.max(
      84,
      Math.round(universityRespondents / (UNIVERSITY_DEPARTMENT_DEFINITIONS.length + 1)) +
        index * 7,
    )

    return {
      value: definition.value,
      code: definition.code,
      label: definition.label,
      departmentHead: definition.departmentHead,
      shortLabel: definition.shortLabel,
      combined: createInsightDataset({
        contextLabel: definition.label,
        respondentsCount,
        delta: baseDelta + definition.delta,
        source: 'combined',
      }),
      students: createInsightDataset({
        contextLabel: definition.label,
        respondentsCount: Math.max(94, respondentsCount - 16),
        delta: baseDelta + definition.delta - 0.04,
        source: 'students',
      }),
      deptHead: createInsightDataset({
        contextLabel: definition.label,
        respondentsCount: Math.max(18, Math.round(respondentsCount * 0.18)),
        delta: baseDelta + definition.delta - 0.16,
        source: 'dept_head',
      }),
    }
  })

  return {
    id,
    academicYear,
    semester,
    term,
    institutionName,
    overallUniversityRating: university.combined.finalOverallAverage,
    university,
    departments,
  }
}

const EVALUATION_RECORDS: EvaluationRecord[] = [
  buildRecord({
    id: '2022-2023-1st-summer',
    academicYear: '2022 - 2023',
    semester: '1st Semester',
    term: 'Summer',
    universityRespondents: 1462,
    baseDelta: 0.1,
  }),
  buildRecord({
    id: '2024-2025-2nd-midterm',
    academicYear: '2024 - 2025',
    semester: '2nd Semester',
    term: 'Midterm',
    universityRespondents: 1388,
    baseDelta: -0.22,
  }),
  buildRecord({
    id: '2025-2026-2nd-final',
    academicYear: '2025 - 2026',
    semester: '2nd Semester',
    term: 'Final',
    universityRespondents: 1536,
    baseDelta: -0.48,
  }),
  buildRecord({
    id: '2020-2021-1st-midterm',
    academicYear: '2020 - 2021',
    semester: '1st Semester',
    term: 'Midterm',
    universityRespondents: 1294,
    baseDelta: -0.85,
  }),
  buildRecord({
    id: '2021-2022-1st-final',
    academicYear: '2021 - 2022',
    semester: '1st Semester',
    term: 'Final',
    universityRespondents: 1410,
    baseDelta: -0.35,
  }),
]

const ACADEMIC_YEAR_OPTIONS: SelectFieldOption[] = [
  { value: ALL_OPTION, label: 'Filter by Academic Year' },
  ...EVALUATION_RECORDS.map((record) => ({
    value: record.academicYear,
    label: record.academicYear,
  })),
]

const SEMESTER_OPTIONS: SelectFieldOption[] = [
  { value: ALL_OPTION, label: 'Filter by Semester' },
  ...Array.from(new Set(EVALUATION_RECORDS.map((record) => record.semester))).map((semester) => ({
    value: semester,
    label: semester,
  })),
]

const TERM_OPTIONS: SelectFieldOption[] = [
  { value: ALL_OPTION, label: 'Filter by Term' },
  ...Array.from(new Set(EVALUATION_RECORDS.map((record) => record.term))).map((term) => ({
    value: term,
    label: term,
  })),
]

function getSelectedDepartment(
  record: EvaluationRecord,
  departmentValue: string | null,
): DepartmentAggregate | null {
  if (!departmentValue) {
    return null
  }

  return record.departments.find((department) => department.value === departmentValue) ?? null
}

function getDatasetForSource(
  datasets: AggregateDatasetCollection,
  source: EvaluationSource,
): InsightDataset {
  if (source === 'combined') {
    return datasets.combined
  }
  if (source === 'students') {
    return datasets.students
  }
  return datasets.deptHead
}

function getSummaryDataset(
  record: EvaluationRecord,
  scope: EvaluationScope,
  departmentValue: string | null,
): InsightDataset | null {
  if (scope === 'university') {
    return record.university.combined
  }

  return getSelectedDepartment(record, departmentValue)?.combined ?? null
}

function getReportDataset(
  record: EvaluationRecord,
  scope: EvaluationScope,
  source: EvaluationSource,
  departmentValue: string | null,
): InsightDataset | null {
  if (scope === 'university') {
    return getDatasetForSource(record.university, source)
  }

  const department = getSelectedDepartment(record, departmentValue)
  return department ? getDatasetForSource(department, source) : null
}

function getEvaluationSourceLabel(source: EvaluationSource): string {
  return EVALUATION_SOURCE_OPTIONS.find((option) => option.value === source)?.label ?? source
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function buildPrintMetadataPair(label: string, value: string, className = 'report-metadata-summary-pair'): string {
  return `
    <div class="${className}">
      <div class="report-meta-label">${escapeHtml(label)}</div>
      <div class="report-meta-value">${escapeHtml(value)}</div>
    </div>
  `
}

function buildPrintIdentityBlock(label: string, value: string, supportingText?: string): string {
  return `
    <section class="report-panel report-avoid-break report-identity-shell">
      <div class="report-identity-label">${escapeHtml(label)}</div>
      <div class="report-identity-value">${escapeHtml(value)}</div>
      ${supportingText ? `<div class="report-identity-subtext">${escapeHtml(supportingText)}</div>` : ''}
    </section>
  `
}

function buildPrintableReportHtml({
  record,
  dataset,
  scope,
  source,
  departmentLabel,
}: {
  record: EvaluationRecord
  dataset: InsightDataset
  scope: EvaluationScope
  source: EvaluationSource
  departmentLabel: string | null
}): string {
  const commentAverage = dataset.commentsAverage
  const headerTermLine = formatReportTermLine(record)
  const metadataItems = [
    buildPrintMetadataPair('Respondents', String(dataset.respondentsCount)),
    buildPrintMetadataPair('Evaluation Source', getEvaluationSourceLabel(source)),
  ].join('<div class="report-metadata-divider"></div>')

  const reportSectionsMarkup = dataset.reportSections
    .map((section) => {
      const sectionAverage = average(section.items.map((item) => item.score))

      return `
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
                <th class="report-column-heading report-column-score">Score</th>
                <th class="report-column-heading">Rating</th>
              </tr>
            </thead>
            <tbody>
              ${section.items
                .map(
                  (item) => `
                    <tr>
                      <td class="report-cell-copy">${escapeHtml(item.prompt)}</td>
                      <td class="report-cell-score">${escapeHtml(formatScore(item.score))}</td>
                      <td class="report-cell-rating">${escapeHtml(getRatingLabel(item.score))}</td>
                    </tr>
                  `,
                )
                .join('')}
              <tr class="report-summary-row">
                <td class="report-summary-label">Section Rating Average</td>
                <td class="report-cell-score report-summary-score">${escapeHtml(formatScore(sectionAverage))}</td>
                <td class="report-cell-rating report-summary-score">${escapeHtml(getRatingLabel(sectionAverage))}</td>
              </tr>
            </tbody>
          </table>
        </section>
      `
    })
    .join('')

  const openEndedMarkup =
    dataset.openEndedQuestions.length === 0
      ? `
          <section class="report-panel report-avoid-break">
            <div class="report-panel-title">Open-Ended Questions</div>
            <div class="report-empty-state">
              Open-ended student comments are not included in the Dept. Head source.
            </div>
          </section>
        `
      : `
          <section class="report-panel">
            <div class="report-panel-title">Open-Ended Questions</div>
            <div class="report-table-shell">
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
                    <th>Comments</th>
                    <th class="report-column-score">Positive</th>
                    <th class="report-column-score">Neutral</th>
                    <th class="report-column-score">Constructive</th>
                    <th class="report-column-score">Score</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  ${dataset.openEndedQuestions
                    .map(
                      (question) => `
                        <tr>
                          <td class="report-cell-copy">${escapeHtml(question.prompt)}</td>
                          <td class="report-cell-score">${getCommentCount(question, 'positive')}</td>
                          <td class="report-cell-score">${getCommentCount(question, 'neutral')}</td>
                          <td class="report-cell-score">${getCommentCount(question, 'constructive')}</td>
                          <td class="report-cell-score">${escapeHtml(formatScore(question.score))}</td>
                          <td class="report-cell-rating">${escapeHtml(getRatingLabel(question.score))}</td>
                        </tr>
                      `,
                    )
                    .join('')}
                  <tr class="report-summary-row">
                    <td class="report-summary-label">Comment Rating Average</td>
                    <td class="report-cell-score">${dataset.openEndedQuestions.reduce(
                      (sum, question) => sum + getCommentCount(question, 'positive'),
                      0,
                    )}</td>
                    <td class="report-cell-score">${dataset.openEndedQuestions.reduce(
                      (sum, question) => sum + getCommentCount(question, 'neutral'),
                      0,
                    )}</td>
                    <td class="report-cell-score">${dataset.openEndedQuestions.reduce(
                      (sum, question) => sum + getCommentCount(question, 'constructive'),
                      0,
                    )}</td>
                    <td class="report-cell-score report-summary-score">${
                      commentAverage === null ? 'N/A' : escapeHtml(formatScore(commentAverage))
                    }</td>
                    <td class="report-cell-rating report-summary-score">${
                      commentAverage === null
                        ? 'Not applicable'
                        : escapeHtml(getRatingLabel(commentAverage))
                    }</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        `

  return `
    <!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${escapeHtml(`${headerTermLine} Evaluation Report`)}</title>
        <style>
          @page {
            size: A4 portrait;
            margin: 28px;
          }

          @font-face {
            font-family: 'Satoshi';
            src:
              url('/fonts/satoshi/satoshi-400.woff2') format('woff2'),
              url('/fonts/satoshi/satoshi-400.woff') format('woff');
            font-style: normal;
            font-weight: 400;
            font-display: swap;
          }

          @font-face {
            font-family: 'Satoshi';
            src:
              url('/fonts/satoshi/satoshi-500.woff2') format('woff2'),
              url('/fonts/satoshi/satoshi-500.woff') format('woff');
            font-style: normal;
            font-weight: 500;
            font-display: swap;
          }

          @font-face {
            font-family: 'Satoshi';
            src:
              url('/fonts/satoshi/satoshi-700.woff2') format('woff2'),
              url('/fonts/satoshi/satoshi-700.woff') format('woff');
            font-style: normal;
            font-weight: 700;
            font-display: swap;
          }

          :root {
            color-scheme: light;
            --report-primary: #1e4fa8;
            --report-primary-soft: #edf3ff;
            --report-fill: #f3f7ff;
            --report-border: #d6deeb;
            --report-muted: #5d6677;
            --report-text: #172033;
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
            background: #ffffff;
            color: var(--report-text);
            font-family: 'Satoshi', 'Segoe UI', Arial, sans-serif;
          }

          body {
            font-size: 12px;
            line-height: 1.55;
          }

          .report-document {
            width: 100%;
            max-width: 100%;
            margin: 0 auto;
          }

          .report-header {
            text-align: center;
          }

          .report-university {
            margin: 0;
            color: var(--report-primary);
            display: inline-block;
            max-width: 100%;
            font-size: 23px;
            line-height: 1.08;
            font-weight: 700;
            letter-spacing: -0.03em;
            white-space: nowrap;
          }

          .report-period {
            margin: 10px 0 0;
            font-size: 16px;
            line-height: 1.4;
            font-weight: 600;
          }

          .report-divider {
            width: 90px;
            height: 2px;
            margin: 14px auto 12px;
            border-radius: 999px;
            background: color-mix(in srgb, var(--report-primary) 78%, white);
          }

          .report-title {
            margin: 0;
            font-size: 22px;
            line-height: 1.25;
            font-weight: 700;
          }

          .report-panel,
          .report-section {
            margin-top: 18px;
            border: 1px solid var(--report-border);
            border-radius: 12px;
            overflow: hidden;
            background: var(--report-surface);
          }

          .report-identity-shell {
            padding: 18px 20px;
          }

          .report-identity-label {
            color: var(--report-primary);
            font-size: 10px;
            line-height: 1.3;
            font-weight: 700;
            letter-spacing: 0.08em;
            text-transform: uppercase;
          }

          .report-identity-value {
            margin-top: 8px;
            font-size: 22px;
            line-height: 1.2;
            font-weight: 700;
            color: var(--report-text);
          }

          .report-identity-subtext {
            margin-top: 6px;
            font-size: 14px;
            line-height: 1.4;
            color: var(--report-muted);
          }

          .report-avoid-break {
            break-inside: avoid-page;
            page-break-inside: avoid;
          }

          .report-metadata-shell {
            margin-top: 18px;
            border: 1px solid var(--report-border);
            border-radius: 12px;
            background: var(--report-surface);
            overflow: hidden;
            padding: 6px 16px;
          }

          .report-metadata-summary-layout {
            display: grid;
            align-items: stretch;
            gap: 0;
            grid-template-columns: minmax(0, 1fr) 1px minmax(0, 1fr);
          }

          .report-metadata-summary-pair {
            min-height: 0;
            padding: 2px 16px;
            display: flex;
            flex-direction: column;
            justify-content: flex-start;
          }

          .report-metadata-divider {
            width: 1px;
            background: var(--report-border);
          }

          .report-meta-label {
            color: var(--report-muted);
            font-size: 10px;
            line-height: 1.3;
            font-weight: 700;
            letter-spacing: 0.08em;
            text-transform: uppercase;
          }

          .report-meta-value {
            margin-top: 4px;
            font-size: 15px;
            line-height: 1.25;
            font-weight: 700;
            color: var(--report-text);
          }

          .report-panel-title {
            padding: 12px 16px;
            border-bottom: 1px solid var(--report-border);
            background: var(--report-fill);
            font-size: 15px;
            line-height: 1.35;
            font-weight: 700;
          }

          .report-legend-grid {
            display: grid;
            grid-template-columns: repeat(5, minmax(0, 1fr));
            gap: 8px;
            padding: 14px 16px 16px;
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
            line-height: 1.3;
            font-weight: 700;
            letter-spacing: 0.04em;
            text-transform: uppercase;
          }

          .report-legend-range {
            margin-top: 4px;
            font-size: 15px;
            line-height: 1.35;
            font-weight: 700;
            color: var(--report-primary);
          }

          .report-table {
            width: 100%;
            border-collapse: collapse;
            table-layout: fixed;
          }

          .report-table thead {
            display: table-header-group;
          }

          .report-table th,
          .report-table td {
            border: 1px solid var(--report-border);
            padding: 10px 12px;
            vertical-align: top;
          }

          .report-table thead th {
            background: var(--report-fill);
            font-size: 12px;
            line-height: 1.35;
            font-weight: 700;
          }

          .report-section-heading {
            text-align: left;
            font-size: 15px;
            line-height: 1.35;
            font-weight: 700;
          }

          .report-column-heading,
          .report-column-score {
            text-align: center;
          }

          .report-col-score {
            width: 86px;
          }

          .report-col-count {
            width: 70px;
          }

          .report-col-rating {
            width: 140px;
          }

          .report-cell-copy {
            line-height: 1.6;
          }

          .report-cell-score {
            text-align: center;
            white-space: nowrap;
            font-weight: 700;
          }

          .report-cell-rating {
            font-weight: 700;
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

          .report-result-table .report-final-row td {
            background: var(--report-primary-soft);
            color: var(--report-primary);
            font-size: 15px;
            font-weight: 800;
          }

          .report-empty-state {
            padding: 16px;
            color: var(--report-muted);
            line-height: 1.65;
          }

          .report-footer {
            margin-top: 14px;
            color: var(--report-muted);
            font-size: 10px;
            line-height: 1.4;
            text-align: right;
            letter-spacing: 0.03em;
          }
        </style>
      </head>
      <body>
        <main class="report-document">
          <header class="report-header">
            <h1 class="report-university">${escapeHtml(record.institutionName.toUpperCase())}</h1>
            <p class="report-period">${escapeHtml(headerTermLine)}</p>
            <div class="report-divider"></div>
            <h2 class="report-title">Evaluation Report</h2>
          </header>

          ${
            scope === 'department' && departmentLabel
              ? buildPrintIdentityBlock(
                  'Department Name',
                  departmentLabel,
                  'Department-level aggregate view',
                )
              : buildPrintIdentityBlock(
                  'Report Scope',
                  'University-wide Evaluation Results',
                  'Institution-level aggregate view',
                )
          }

          <section class="report-metadata-shell report-avoid-break">
            <div class="report-metadata-summary-layout">
              ${metadataItems}
            </div>
          </section>

          <section class="report-panel report-avoid-break">
            <div class="report-panel-title">Rating Scale Legend</div>
            <div class="report-legend-grid">
              ${RATING_SCALE_LEGEND_ITEMS.map(
                (item) => `
                  <div class="report-legend-item">
                    <div class="report-legend-label">${escapeHtml(item.label)}</div>
                    <div class="report-legend-range">${escapeHtml(item.range)}</div>
                  </div>
                `,
              ).join('')}
            </div>
          </section>

          ${reportSectionsMarkup}

          ${openEndedMarkup}

          <section class="report-panel report-avoid-break">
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
                  <th>Rating</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td class="report-cell-copy">Numerical Average (80%)</td>
                  <td class="report-cell-score">${escapeHtml(formatScore(dataset.numericalAverage))}</td>
                  <td class="report-cell-rating">${escapeHtml(getRatingLabel(dataset.numericalAverage))}</td>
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
                  <td class="report-cell-score">${escapeHtml(formatScore(dataset.finalOverallAverage))}</td>
                  <td class="report-cell-rating">${escapeHtml(getRatingLabel(dataset.finalOverallAverage))}</td>
                </tr>
              </tbody>
            </table>
          </section>

          <div class="report-footer">Generated from University Admin Evaluation Insights</div>
        </main>
      </body>
    </html>
  `
}

function printMarkupInHiddenFrame(markup: string, title: string): void {
  if (typeof document === 'undefined' || !document.body) {
    return
  }

  document.getElementById('university-admin-evaluation-insights-print-frame')?.remove()

  const iframe = document.createElement('iframe')
  iframe.id = 'university-admin-evaluation-insights-print-frame'
  iframe.title = 'University admin evaluation insights print frame'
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
    window.setTimeout(() => {
      iframe.remove()
    }, 150)
  }

  iframe.onload = () => {
    const frameWindow = iframe.contentWindow

    if (!frameWindow) {
      cleanup()
      return
    }

    try {
      frameWindow.document.title = title
    } catch {
      // Ignore document title write failures inside the print frame.
    }

    const onAfterPrint = (): void => {
      cleanup()
      frameWindow.removeEventListener('afterprint', onAfterPrint)
    }

    frameWindow.addEventListener('afterprint', onAfterPrint)
    frameWindow.focus()
    frameWindow.print()
  }

  iframe.srcdoc = markup
  document.body.appendChild(iframe)
}

function SummaryCard({
  title,
  value,
  icon: Icon,
  accentClassName,
}: {
  title: string
  value: string
  icon: typeof CalendarDays
  accentClassName: string
}): JSX.Element {
  return (
    <article className={cn('rounded-[1.35rem] border border-border bg-card p-5 shadow-sm', accentClassName)}>
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-2">
          <p className="text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">
            {title}
          </p>
          <p className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">{value}</p>
        </div>
        <span className="inline-flex size-11 items-center justify-center rounded-xl bg-background text-primary shadow-sm ring-1 ring-border">
          <Icon className="size-5" />
        </span>
      </div>
    </article>
  )
}

function ScopeControl({
  scope,
  onChange,
  groupLabel,
  className,
  buttonClassName,
}: {
  scope: EvaluationScope
  onChange: (scope: EvaluationScope) => void
  groupLabel: string
  className?: string
  buttonClassName?: string
}): JSX.Element {
  return (
    <div
      role="radiogroup"
      aria-label={groupLabel}
      className={cn(dashboardSegmentedControlClassName, className)}
    >
      {SCOPE_OPTIONS.map((option) => {
        const isActive = option.value === scope

        return (
          <Button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={isActive}
            variant={isActive ? 'default' : 'ghost'}
            size="md"
            onClick={() => onChange(option.value)}
            className={cn(
              dashboardSegmentedControlButtonClassName,
              buttonClassName,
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
  )
}

function DepartmentPicker({
  record,
  value,
  onChange,
  id,
  containerClassName,
}: {
  record: EvaluationRecord
  value: string | null
  onChange: (value: string | null) => void
  id: string
  containerClassName: string
}): JSX.Element {
  return (
    <DepartmentFilterDropdown
      id={id}
      label="Select Department"
      value={value}
      onValueChange={onChange}
      options={record.departments}
      placeholder="Select Department"
      labelClassName={dashboardFilterLabelClassName}
      containerClassName={containerClassName}
      triggerClassName={cn(dashboardEnabledTriggerClassName, 'rounded-xl')}
    />
  )
}

function DepartmentSelectionEmptyState({
  description,
}: {
  description: string
}): JSX.Element {
  return (
    <section className="rounded-[1.5rem] border border-dashed border-border bg-card px-6 py-12 text-center shadow-sm">
      <h3 className="text-2xl font-semibold tracking-tight text-foreground">
        Select a department to view results
      </h3>
      <p className="mx-auto mt-3 max-w-2xl text-sm leading-7 text-muted-foreground">
        {description}
      </p>
    </section>
  )
}

function ReportSectionTable({ section }: { section: ReportSection }): JSX.Element {
  const sectionAverage = average(section.items.map((item) => item.score))

  return (
    <section className="overflow-hidden rounded-[1.25rem] border border-border bg-card shadow-sm">
      <div className="overflow-x-auto">
        <table className="min-w-full table-fixed border-collapse">
          <colgroup>
            <col />
            <col className={REPORT_SCORE_COLUMN_CLASS_NAME} />
            <col className={REPORT_RATING_COLUMN_CLASS_NAME} />
          </colgroup>
          <thead>
            <tr className="bg-primary/8">
              <th className="px-5 py-4 text-left text-lg font-semibold tracking-tight text-foreground">
                {section.title}
              </th>
              <th className="px-5 py-4 text-center text-sm font-semibold text-muted-foreground">
                Score
              </th>
              <th className="px-5 py-4 text-left text-sm font-semibold text-muted-foreground">
                Rating
              </th>
            </tr>
          </thead>
          <tbody>
            {section.items.map((item) => (
              <tr key={item.prompt} className="border-t border-border">
                <td className="px-5 py-4 text-sm leading-7 text-foreground">{item.prompt}</td>
                <td className="px-5 py-4 text-center text-sm font-semibold text-foreground">
                  {formatScore(item.score)}
                </td>
                <td className="px-5 py-4 text-sm font-semibold text-foreground">
                  {getRatingLabel(item.score)}
                </td>
              </tr>
            ))}
            <tr className="border-t border-border bg-background/70">
              <td className="px-5 py-4 text-right text-sm font-semibold text-foreground">
                Section Rating Average
              </td>
              <td className="px-5 py-4 text-center text-base font-semibold text-primary">
                {formatScore(sectionAverage)}
              </td>
              <td className="px-5 py-4 text-sm font-semibold text-primary">
                {getRatingLabel(sectionAverage)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  )
}

function UniversityOverallAverageChart({ record }: { record: EvaluationRecord }): JSX.Element {
  const universityAverage = record.university.combined.overallRating
  const strongestDepartment = record.departments.reduce((current, department) =>
    department.combined.overallRating > current.combined.overallRating ? department : current,
  )
  const lowestDepartment = record.departments.reduce((current, department) =>
    department.combined.overallRating < current.combined.overallRating ? department : current,
  )

  return (
    <article className="rounded-[1.5rem] border border-border bg-card p-6 shadow-sm">
      <div className="flex items-center gap-3">
        <BookOpenText className="size-5 text-primary" />
        <h3 className="text-2xl font-semibold tracking-tight text-foreground">
          University Overall Average
        </h3>
      </div>
      <div className="mt-8 overflow-x-auto">
        <div className="flex min-w-[92rem] items-end justify-between gap-6">
          {record.departments.map((department) => {
            const height = `${Math.max(32, (department.combined.overallRating / 5) * 280)}px`

            return (
              <div
                key={department.value}
                className="flex min-w-[6.5rem] flex-1 flex-col items-center gap-3"
              >
                <span className="text-lg font-semibold text-primary">
                  {formatScore(department.combined.overallRating)}
                </span>
                <div className="flex h-[18.5rem] items-end">
                  <div
                    className="w-24 rounded-[1rem] bg-primary shadow-sm"
                    style={{ height }}
                  />
                </div>
                <span className="text-center text-sm font-semibold text-foreground">
                  {department.shortLabel}
                </span>
              </div>
            )
          })}
          <div className="flex min-w-[7rem] flex-1 flex-col items-center gap-3">
            <span className="text-lg font-semibold text-foreground">
              {formatScore(universityAverage)}
            </span>
            <div className="flex h-[18.5rem] items-end">
              <div
                className="w-24 rounded-[1rem] border-2 border-dashed border-border bg-muted/20"
                style={{ height: `${Math.max(32, (universityAverage / 5) * 280)}px` }}
              />
            </div>
            <span className="text-center text-sm font-semibold text-foreground">Uni. Avg.</span>
          </div>
        </div>
      </div>
      <div className="mt-6 border-t border-border pt-5 text-sm leading-7 text-muted-foreground">
        {strongestDepartment.label} remains the strongest department for this cycle, while{' '}
        {lowestDepartment.label} sits closest to the university improvement threshold.
      </div>
    </article>
  )
}

function DepartmentVsUniversityPanel({
  department,
  universityAverage,
}: {
  department: DepartmentAggregate
  universityAverage: number
}): JSX.Element {
  const departmentValue = department.combined.overallRating
  const variance =
    universityAverage === 0
      ? 0
      : roundTo(((departmentValue - universityAverage) / universityAverage) * 100)
  const varianceLabel =
    variance >= 0 ? `${Math.abs(variance)}% above` : `${Math.abs(variance)}% below`

  return (
    <article className="rounded-[1.5rem] border border-border bg-card p-6 shadow-sm">
      <div className="flex items-center gap-3">
        <FileSpreadsheet className="size-5 text-primary" />
        <h3 className="text-2xl font-semibold tracking-tight text-foreground">
          Department vs. University Average
        </h3>
      </div>
      <div className="mt-8 grid gap-8 lg:grid-cols-[15rem_1fr] lg:items-center">
        <div className="flex h-56 items-end justify-center gap-7 rounded-[1.25rem] bg-background/70 px-6 py-5">
          {[
            { label: 'Department', value: departmentValue, isPrimary: true },
            { label: 'University Average', value: universityAverage, isPrimary: false },
          ].map((bar) => (
            <div key={bar.label} className="flex flex-col items-center gap-3">
              <div className="flex h-36 w-16 items-end rounded-t-[1rem] bg-primary/12">
                <div
                  className={cn(
                    'w-full rounded-t-[1rem]',
                    bar.isPrimary ? 'bg-primary' : 'bg-primary/35',
                  )}
                  style={{ height: `${Math.max(18, (bar.value / 5) * 100)}%` }}
                />
              </div>
              <div className="text-center">
                <p className="text-sm font-semibold text-foreground">{bar.label}</p>
                <p className="text-sm text-muted-foreground">{formatScore(bar.value)}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-[1.25rem] border border-border bg-background/70 p-4">
              <p className="text-sm text-muted-foreground">Department</p>
              <p className="mt-2 text-3xl font-semibold tracking-tight text-emerald-600 dark:text-emerald-300">
                {formatScore(departmentValue)}
              </p>
            </div>
            <div className="rounded-[1.25rem] border border-border bg-background/70 p-4">
              <p className="text-sm text-muted-foreground">University Average</p>
              <p className="mt-2 text-3xl font-semibold tracking-tight text-foreground">
                {formatScore(universityAverage)}
              </p>
            </div>
          </div>
          <Separator />
          <p className="text-base leading-8 text-muted-foreground">
            Department results for {department.label.toLowerCase()} are {varianceLabel} the
            university average. The clearest gains remain consistency, support, and shared
            delivery standards.
          </p>
        </div>
      </div>
    </article>
  )
}

function CriteriaBreakdownPanel({
  criteria,
  departmentAligned = false,
}: {
  criteria: CriteriaScore[]
  departmentAligned?: boolean
}): JSX.Element {
  return (
    <article className="rounded-[1.5rem] border border-border bg-card p-6 shadow-sm">
      <div className="flex items-center gap-3">
        <BookOpenText className="size-5 text-primary" />
        <h3 className="text-2xl font-semibold tracking-tight text-foreground">
          Criteria Breakdown
        </h3>
      </div>
      <div className={cn(departmentAligned ? 'mt-7 space-y-5' : 'mt-8 space-y-6')}>
        {criteria.map((criterion) => (
          <div key={criterion.label} className={cn(departmentAligned ? 'space-y-2.5' : 'space-y-3')}>
            <div className="flex items-center justify-between gap-4">
              <span className={cn(departmentAligned ? 'text-sm' : 'text-base', 'font-semibold text-foreground')}>
                {criterion.label}
              </span>
              <span
                className={cn(
                  departmentAligned
                    ? 'text-sm text-emerald-600 dark:text-emerald-300'
                    : 'text-2xl text-primary',
                  'font-semibold',
                )}
              >
                {formatScore(criterion.score)}
              </span>
            </div>
            <Progress
              value={(criterion.score / 5) * 100}
              className={cn(departmentAligned ? 'h-2.5 bg-primary/12' : 'h-3 rounded-full')}
            />
          </div>
        ))}
      </div>
    </article>
  )
}

function OverallFeedbackPanel({
  comments,
  filter,
  onFilterChange,
}: {
  comments: FeedbackComment[]
  filter: FeedbackFilter
  onFilterChange: (filter: FeedbackFilter) => void
}): JSX.Element {
  const visibleComments =
    filter === 'all'
      ? comments
      : comments.filter((comment) => comment.sentiment === filter)

  return (
    <article className="rounded-[1.5rem] border border-border bg-card shadow-sm">
      <div className="border-b border-border px-6 py-6">
        <div className="flex items-center gap-3">
          <MessageSquareText className="size-5 text-primary" />
          <h3 className="text-2xl font-semibold tracking-tight text-foreground">Overall Feedback</h3>
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          {FEEDBACK_FILTER_OPTIONS.map((option) => {
            const isActive = option.value === filter

            return (
              <Button
                key={option.value}
                type="button"
                variant="ghost"
                size="md"
                onClick={() => onFilterChange(option.value)}
                className={cn(
                  'rounded-full px-0 text-base font-semibold',
                  isActive
                    ? 'text-primary hover:bg-transparent hover:text-primary'
                    : 'text-muted-foreground hover:bg-transparent hover:text-foreground',
                )}
              >
                {option.label}
              </Button>
            )
          })}
        </div>
      </div>
      <div className="space-y-4 px-6 py-5">
        {visibleComments.map((comment) => (
          <article key={comment.id} className="border-b border-border pb-5 last:border-b-0 last:pb-0">
            <span
              className={cn(
                'inline-flex rounded-md border px-2.5 py-0.5 text-xs font-semibold tracking-[0.08em] uppercase',
                getFeedbackToneClassName(comment.sentiment),
              )}
            >
              {comment.sentiment}
            </span>
            <p className="mt-3 text-sm leading-7 text-foreground">{comment.text}</p>
          </article>
        ))}
      </div>
    </article>
  )
}

function StudentFeedbackPanel({
  comments,
  filter,
  onFilterChange,
}: {
  comments: FeedbackComment[]
  filter: FeedbackFilter
  onFilterChange: (filter: FeedbackFilter) => void
}): JSX.Element {
  const visibleComments =
    filter === 'all' ? comments : comments.filter((comment) => comment.sentiment === filter)

  return (
    <article className="rounded-[1.5rem] border border-border bg-card shadow-sm">
      <div className="flex items-center gap-3 border-b border-border px-6 py-5">
        <MessageSquareText className="size-5 text-primary" />
        <div>
          <h3 className="text-2xl font-semibold tracking-tight text-foreground">Student Feedback</h3>
          <p className="text-sm text-muted-foreground">Review qualitative comments by tone.</p>
        </div>
      </div>

      {comments.length === 0 ? (
        <div className="px-6 py-12 text-sm leading-7 text-muted-foreground">
          Student comments are not included in the current data scope.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 px-6 py-4">
            {FEEDBACK_FILTER_OPTIONS.map((option) => {
              const isActive = filter === option.value

              return (
                <Button
                  key={option.value}
                  type="button"
                  variant="ghost"
                  size="md"
                  onClick={() => onFilterChange(option.value)}
                  className={cn(
                    'rounded-full px-4',
                    isActive
                      ? 'bg-primary/10 text-primary hover:bg-primary/12'
                      : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                  )}
                >
                  {option.label}
                </Button>
              )
            })}
          </div>
          <div className="space-y-4 px-6 pb-6">
            {visibleComments.length === 0 ? (
              <div className="rounded-[1.25rem] border border-dashed border-border bg-background/60 px-5 py-10 text-sm text-muted-foreground">
                No comments matched the selected feedback filter.
              </div>
            ) : (
              visibleComments.map((comment) => (
                <article
                  key={comment.id}
                  className="rounded-[1.25rem] border border-border bg-background/65 px-5 py-4"
                >
                  <span
                    className={cn(
                      'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-[0.08em] uppercase',
                      getFeedbackToneClassName(comment.sentiment),
                    )}
                  >
                    {comment.sentiment}
                  </span>
                  <p className="mt-3 text-sm leading-7 text-foreground">{comment.text}</p>
                </article>
              ))
            )}
          </div>
        </>
      )}
    </article>
  )
}

function DepartmentRemarksPanel({ remarks }: { remarks: RemarksCard | null }): JSX.Element {
  return (
    <article className="rounded-[1.5rem] border border-border bg-card shadow-sm">
      <div className="flex items-center gap-3 border-b border-border px-6 py-5">
        <Users className="size-5 text-primary" />
        <div>
          <h3 className="text-2xl font-semibold tracking-tight text-foreground">
            Department Remarks
          </h3>
          <p className="text-sm text-muted-foreground">
            Department-level interpretation for the selected period.
          </p>
        </div>
      </div>

      {remarks ? (
        <div className="space-y-5 px-6 py-6">
          <div className="flex items-center gap-4">
            <Avatar className="size-12 ring-1 ring-border">
              <AvatarFallback className="bg-primary/12 font-semibold text-primary">
                {remarks.initials}
              </AvatarFallback>
            </Avatar>
            <div>
              <p className="text-lg font-semibold text-foreground">{remarks.author}</p>
              <p className="text-sm text-muted-foreground">{remarks.role}</p>
            </div>
          </div>
          <div className="rounded-[1.25rem] bg-background/70 px-5 py-5 text-sm leading-8 text-foreground">
            {remarks.body}
          </div>
        </div>
      ) : (
        <div className="px-6 py-12 text-sm leading-7 text-muted-foreground">
          Remarks are not available for the current selection.
        </div>
      )}
    </article>
  )
}

export default function UniversityAdminEvaluationInsightsPage(): JSX.Element {
  const [viewMode, setViewMode] = useState<ViewMode>('list')
  const [selectedRecordId, setSelectedRecordId] = useState<string>(
    EVALUATION_RECORDS[4]?.id ?? EVALUATION_RECORDS[0].id,
  )
  const [searchInput, setSearchInput] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const deferredSearch = useDeferredValue(debouncedSearch)
  const [academicYearFilter, setAcademicYearFilter] = useState(ALL_OPTION)
  const [semesterFilter, setSemesterFilter] = useState(ALL_OPTION)
  const [termFilter, setTermFilter] = useState(ALL_OPTION)
  const [scope, setScope] = useState<EvaluationScope>('university')
  const [selectedDepartment, setSelectedDepartment] = useState<string | null>(null)
  const [evaluationSource, setEvaluationSource] = useState<EvaluationSource>('combined')
  const [feedbackFilter, setFeedbackFilter] = useState<FeedbackFilter>('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([])
  const [isLegendExpanded, setIsLegendExpanded] = useState(false)
  const [commentsModalOpen, setCommentsModalOpen] = useState(false)
  const [questionFilterState, setQuestionFilterState] = useState<Record<string, FeedbackFilter>>({})
  const [isNavigating, startNavigationTransition] = useTransition()

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim().toLowerCase())
    }, 260)

    return () => {
      window.clearTimeout(timeoutId)
    }
  }, [searchInput])

  useEffect(() => {
    setPage(1)
  }, [deferredSearch, academicYearFilter, semesterFilter, termFilter, pageSize])

  const selectedRecord =
    EVALUATION_RECORDS.find((record) => record.id === selectedRecordId) ?? EVALUATION_RECORDS[0]
  const activeDepartment = getSelectedDepartment(selectedRecord, selectedDepartment)
  const summaryDataset = getSummaryDataset(selectedRecord, scope, selectedDepartment)
  const reportDataset = getReportDataset(
    selectedRecord,
    scope,
    evaluationSource,
    selectedDepartment,
  )
  const departmentRemarks = activeDepartment
    ? buildDepartmentRemarks(activeDepartment, activeDepartment.combined.finalOverallAverage)
    : null

  const filteredRecords = EVALUATION_RECORDS.filter((record) => {
    const matchesSearch =
      deferredSearch.length === 0 ||
      `${record.academicYear} ${record.semester} ${record.term} ${formatScore(record.overallUniversityRating)}`.toLowerCase().includes(deferredSearch)
    const matchesAcademicYear =
      academicYearFilter === ALL_OPTION || record.academicYear === academicYearFilter
    const matchesSemester = semesterFilter === ALL_OPTION || record.semester === semesterFilter
    const matchesTerm = termFilter === ALL_OPTION || record.term === termFilter

    return matchesSearch && matchesAcademicYear && matchesSemester && matchesTerm
  })

  const totalPages = filteredRecords.length === 0 ? 0 : Math.ceil(filteredRecords.length / pageSize)
  const currentPage = totalPages === 0 ? 1 : Math.min(page, totalPages)
  const paginatedRecords = filteredRecords.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  )
  const pagination: TablePaginationState = {
    page: currentPage,
    pageSize,
    totalItems: filteredRecords.length,
    totalPages,
  }
  const { start, end } = getResultsRange(pagination)
  const allVisibleSelected =
    paginatedRecords.length > 0 && paginatedRecords.every((record) => selectedRowIds.includes(record.id))

  useEffect(() => {
    if ((!reportDataset || reportDataset.openEndedQuestions.length === 0) && commentsModalOpen) {
      setCommentsModalOpen(false)
    }
  }, [commentsModalOpen, reportDataset])

  function openRecord(recordId: string): void {
    startNavigationTransition(() => {
      setSelectedRecordId(recordId)
      setScope('university')
      setSelectedDepartment(null)
      setEvaluationSource('combined')
      setFeedbackFilter('all')
      setIsLegendExpanded(false)
      setCommentsModalOpen(false)
      setViewMode('summary')
    })
  }

  function handleBack(): void {
    startNavigationTransition(() => {
      setViewMode((current) => (current === 'report' ? 'summary' : 'list'))
    })
  }

  function handleScopeChange(nextScope: EvaluationScope): void {
    startNavigationTransition(() => {
      setScope(nextScope)
      setCommentsModalOpen(false)
    })
  }

  function handleDepartmentChange(value: string | null): void {
    startNavigationTransition(() => {
      setSelectedDepartment(value)
    })
  }

  function handleEvaluationSourceChange(value: EvaluationSource): void {
    startNavigationTransition(() => {
      setEvaluationSource(value)
    })
  }

  function handleSelectAll(checked: boolean): void {
    if (checked) {
      setSelectedRowIds((current) =>
        Array.from(new Set([...current, ...paginatedRecords.map((record) => record.id)])),
      )
      return
    }

    setSelectedRowIds((current) =>
      current.filter((rowId) => !paginatedRecords.some((record) => record.id === rowId)),
    )
  }

  function handleSelectRow(recordId: string, checked: boolean): void {
    setSelectedRowIds((current) =>
      checked ? Array.from(new Set([...current, recordId])) : current.filter((rowId) => rowId !== recordId),
    )
  }

  function openDetailedCommentsModal(): void {
    if (!reportDataset || reportDataset.openEndedQuestions.length === 0) {
      return
    }

    setQuestionFilterState(
      Object.fromEntries(
        reportDataset.openEndedQuestions.map((question) => [
          question.prompt,
          getDefaultDetailedCommentsFilter(question.prompt),
        ]),
      ),
    )
    startNavigationTransition(() => {
      setCommentsModalOpen(true)
    })
  }

  function handleQuestionFilterChange(questionPrompt: string, filter: FeedbackFilter): void {
    setQuestionFilterState((current) => ({
      ...current,
      [questionPrompt]: filter,
    }))
  }

  function handleGenerateReport(): void {
    if (typeof window === 'undefined' || !reportDataset) {
      return
    }

    const markup = buildPrintableReportHtml({
      record: selectedRecord,
      dataset: reportDataset,
      scope,
      source: evaluationSource,
      departmentLabel: scope === 'department' ? activeDepartment?.label ?? null : null,
    })

    printMarkupInHiddenFrame(
      markup,
      `${formatReportTermLine(selectedRecord)} Evaluation Report`,
    )
  }

  function renderListView(): JSX.Element {
    return (
      <div aria-busy={isNavigating} className="space-y-6 pb-8">
        <PageSectionIntro
          eyebrow="Evaluation Analytics"
          title="Evaluation Result"
          description="Analyze evaluation results to identify strengths, improvement areas, and performance patterns."
          titleClassName="text-3xl font-semibold tracking-tight sm:text-4xl"
          descriptionClassName="max-w-4xl text-base text-muted-foreground sm:text-lg"
          className="space-y-2"
        />

        <section className={dashboardControlBarContainerClassName}>
          <div className={dashboardControlBarContentClassName}>
            <div className="w-full min-[1280px]:max-w-[26rem]">
              <label htmlFor="university-admin-evaluation-insights-search" className="sr-only">
                Search Evaluation Insights
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="university-admin-evaluation-insights-search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Search Evaluation Insights..."
                  className="rounded-xl pl-11"
                />
              </div>
            </div>

            <div className={cn(dashboardControlBarRightGroupClassName, 'items-end')}>
              <SelectField
                id="university-admin-evaluation-insights-academic-year"
                label="Academic Year"
                value={academicYearFilter}
                onValueChange={setAcademicYearFilter}
                options={ACADEMIC_YEAR_OPTIONS}
                placeholder="Filter by Academic Year"
                containerClassName="w-full min-[1280px]:w-[13rem]"
                labelClassName="sr-only"
                triggerClassName={cn(dashboardEnabledTriggerClassName, 'rounded-xl')}
              />
              <SelectField
                id="university-admin-evaluation-insights-semester"
                label="Semester"
                value={semesterFilter}
                onValueChange={setSemesterFilter}
                options={SEMESTER_OPTIONS}
                placeholder="Filter by Semester"
                containerClassName="w-full min-[1280px]:w-[11.5rem]"
                labelClassName="sr-only"
                triggerClassName={cn(dashboardEnabledTriggerClassName, 'rounded-xl')}
              />
              <SelectField
                id="university-admin-evaluation-insights-term"
                label="Term"
                value={termFilter}
                onValueChange={setTermFilter}
                options={TERM_OPTIONS}
                placeholder="Filter by Term"
                containerClassName="w-full min-[1280px]:w-[10rem]"
                labelClassName="sr-only"
                triggerClassName={cn(dashboardEnabledTriggerClassName, 'rounded-xl')}
              />
            </div>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
          <div className="overflow-x-auto">
            <Table className="min-w-[920px]">
              <TableHeader className="bg-muted/40">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-12 px-5 py-4 text-primary">
                    <Checkbox
                      aria-label="Select all visible university insight rows"
                      checked={allVisibleSelected}
                      onCheckedChange={(checked) => handleSelectAll(Boolean(checked))}
                    />
                  </TableHead>
                  <TableHead className="px-5 py-4 text-primary">Academic Year</TableHead>
                  <TableHead className="px-5 py-4 text-primary">Semester</TableHead>
                  <TableHead className="px-5 py-4 text-primary">Term</TableHead>
                  <TableHead className="px-5 py-4 text-primary">Overall University Rating</TableHead>
                  <TableHead className="px-5 py-4 text-right text-primary">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginatedRecords.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={6} className="px-5 py-12 text-center text-sm text-muted-foreground">
                      No evaluation insight records matched the selected filters.
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedRecords.map((record) => (
                    <TableRow key={record.id} className="hover:bg-background/70">
                      <TableCell className="px-5 py-4">
                        <Checkbox
                          aria-label={`Select ${record.semester} ${record.academicYear} ${record.term}`}
                          checked={selectedRowIds.includes(record.id)}
                          onCheckedChange={(checked) => handleSelectRow(record.id, Boolean(checked))}
                        />
                      </TableCell>
                      <TableCell className="px-5 py-4 font-medium text-foreground">
                        {record.academicYear}
                      </TableCell>
                      <TableCell className="px-5 py-4">{record.semester}</TableCell>
                      <TableCell className="px-5 py-4">{record.term}</TableCell>
                      <TableCell className="px-5 py-4 text-lg font-semibold text-foreground">
                        {formatScore(record.overallUniversityRating)}
                      </TableCell>
                      <TableCell className="px-5 py-4 text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="md"
                          onClick={() => openRecord(record.id)}
                          aria-label={`View details for ${record.semester} ${record.academicYear} ${record.term}`}
                          className="rounded-full border-primary/15 px-4 text-primary hover:bg-primary/5"
                        >
                          View Details
                          <ChevronRight className="ml-1 size-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <div className="border-t border-border px-5 py-4">
            <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
              <p className="text-sm text-muted-foreground">
                Showing <span className="font-semibold text-foreground">{start}</span> to{' '}
                <span className="font-semibold text-foreground">{end}</span> of{' '}
                <span className="font-semibold text-foreground">{filteredRecords.length}</span>{' '}
                results
              </p>
              <TablePagination
                pagination={pagination}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                disabled={filteredRecords.length === 0}
                isUpdating={searchInput.trim().toLowerCase() !== deferredSearch}
                updatingLabel="Refreshing results"
                className="xl:ml-auto"
              />
            </div>
          </div>
        </section>
      </div>
    )
  }

  function renderSummaryView(): JSX.Element {
    const canViewDepartmentScope = scope === 'university' || activeDepartment !== null

    return (
      <div aria-busy={isNavigating} className="mx-auto max-w-[1440px] space-y-6 pb-8">
        <section className="space-y-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={handleBack}
                aria-label="Back to Evaluation Insights"
                className="size-12 rounded-full border-primary/20 bg-card text-primary shadow-sm hover:bg-primary/5"
              >
                <ArrowLeft className="size-5" />
              </Button>
              <div className="space-y-1.5">
                <p className="text-sm font-semibold tracking-[0.12em] text-primary uppercase">
                  Evaluation Details
                </p>
                <h2 className="text-3xl font-semibold tracking-tight text-foreground sm:text-[2.1rem]">
                  {selectedRecord.semester} {selectedRecord.academicYear} Report
                </h2>
              </div>
            </div>

            <Button
              type="button"
              size="lg"
              onClick={() => startNavigationTransition(() => setViewMode('report'))}
              disabled={!canViewDepartmentScope}
              className="h-11 rounded-xl px-5 self-start lg:self-center"
            >
              View Detailed Evaluation Results
            </Button>
          </div>

          <div className="rounded-[1.25rem] border border-border bg-background/80 px-4 py-4 shadow-sm sm:px-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <ScopeControl
                scope={scope}
                onChange={handleScopeChange}
                groupLabel="Evaluation Scope"
              />
              {scope === 'department' ? (
                <DepartmentPicker
                  record={selectedRecord}
                  value={selectedDepartment}
                  onChange={handleDepartmentChange}
                  id="university-admin-evaluation-insights-summary-department"
                  containerClassName={DEPARTMENT_PICKER_WIDTH_CLASS_NAME}
                />
              ) : null}
            </div>
          </div>
        </section>

        {scope === 'department' && !activeDepartment ? (
          <DepartmentSelectionEmptyState description="Choose a department to load the department-level evaluation summary for the selected period." />
        ) : summaryDataset ? (
          <>
            <section className="grid gap-4 lg:grid-cols-3">
              <SummaryCard
                title="Term"
                value={`${selectedRecord.academicYear} | ${selectedRecord.semester} | ${selectedRecord.term}`}
                icon={CalendarDays}
                accentClassName="border-t-4 border-t-primary"
              />
              <SummaryCard
                title="Participants"
                value={formatParticipants(summaryDataset.respondentsCount)}
                icon={Users}
                accentClassName="border-t-4 border-t-emerald-500"
              />
              <SummaryCard
                title="Overall Rating"
                value={`${formatScore(summaryDataset.overallRating)} / 5.0`}
                icon={Trophy}
                accentClassName="border-t-4 border-t-amber-500"
              />
            </section>

            {scope === 'university' ? (
              <>
                <UniversityOverallAverageChart record={selectedRecord} />
                <section className="grid gap-4 xl:grid-cols-[1.05fr_1fr]">
                  <OverallFeedbackPanel
                    comments={summaryDataset.feedbackComments}
                    filter={feedbackFilter}
                    onFilterChange={setFeedbackFilter}
                  />
                  <CriteriaBreakdownPanel criteria={summaryDataset.criteria} />
                </section>
              </>
            ) : (
              <>
                <section className="grid gap-4 xl:grid-cols-[1.55fr_1fr]">
                  <DepartmentVsUniversityPanel
                    department={activeDepartment as DepartmentAggregate}
                    universityAverage={selectedRecord.university.combined.overallRating}
                  />
                  <CriteriaBreakdownPanel
                    criteria={summaryDataset.criteria}
                    departmentAligned
                  />
                </section>

                <section className="grid gap-4 xl:grid-cols-[1.15fr_1fr]">
                  <StudentFeedbackPanel
                    comments={summaryDataset.feedbackComments}
                    filter={feedbackFilter}
                    onFilterChange={setFeedbackFilter}
                  />
                  <DepartmentRemarksPanel remarks={departmentRemarks} />
                </section>
              </>
            )}
          </>
        ) : null}
      </div>
    )
  }

  function renderReportView(): JSX.Element {
    const commentAverage = reportDataset?.commentsAverage ?? null
    const reportTermLine = formatReportTermLine(selectedRecord)
    const identityLabel = scope === 'department' ? 'Department Name' : 'Report Scope'
    const identityValue =
      scope === 'department'
        ? activeDepartment?.label ?? 'Select Department'
        : 'University-wide Evaluation Results'
    const identitySubtext =
      scope === 'department'
        ? activeDepartment
          ? 'Department-level aggregate view'
          : 'Select a department from the summary view to load the department-level detailed report.'
        : 'Institution-level aggregate view'
    const exportDisabled = scope === 'department' && !activeDepartment

    return (
      <div aria-busy={isNavigating} className="mx-auto max-w-[1440px] pb-8">
        <section className="mx-auto max-w-[1220px] rounded-[1.75rem] border border-border bg-card px-4 py-6 shadow-sm sm:px-8 sm:py-8">
          <header className="space-y-8">
            <div className="flex flex-col gap-5 sm:relative sm:items-center sm:justify-center">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Back to Evaluation Summary"
                onClick={handleBack}
                className="size-14 self-start rounded-full border-primary/20 text-primary hover:bg-primary/5 sm:absolute sm:left-0 sm:top-1/2 sm:-translate-y-1/2"
              >
                <ArrowLeft className="size-7" />
              </Button>

              <div className="space-y-3 text-center sm:px-16 lg:px-12">
                <h2 className="text-[2.15rem] font-semibold leading-[1.05] tracking-[-0.04em] text-primary sm:text-[2.35rem] lg:whitespace-nowrap lg:text-[2.55rem]">
                  {selectedRecord.institutionName.toUpperCase()}
                </h2>
                <p className="text-xl font-semibold text-foreground">{reportTermLine}</p>
                <div className="mx-auto h-1 w-28 rounded-full bg-primary/75" />
                <h3 className="text-3xl font-semibold tracking-tight text-foreground">
                  Evaluation Report
                </h3>
              </div>
            </div>

            <div className="border-t border-border pt-6">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold tracking-[0.14em] text-primary uppercase">
                  {identityLabel}
                </p>
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
                  <h3 className="text-[1.95rem] font-semibold tracking-tight text-foreground sm:text-[2.1rem]">
                    {identityValue}
                  </h3>

                  <Button
                    type="button"
                    size="lg"
                    onClick={handleGenerateReport}
                    disabled={exportDisabled || !reportDataset}
                    className="h-12 shrink-0 self-start rounded-xl px-6 lg:self-center"
                  >
                    <Download className="mr-2 size-5" />
                    Export Report
                  </Button>
                </div>
                <p className="text-base text-muted-foreground">{identitySubtext}</p>
              </div>
            </div>
          </header>

          <section className="mt-8 rounded-[1.25rem] border border-border bg-card p-5 shadow-sm sm:p-6">
            <div className="grid gap-4 min-[1280px]:grid-cols-[auto_minmax(0,1fr)_auto] min-[1280px]:items-end min-[1280px]:gap-6">
              <div className="sm:min-w-[11.5rem]">
                <div className="flex h-11 items-center rounded-xl border border-border bg-background/70 px-4">
                  <span className="text-sm text-muted-foreground">Respondents:</span>
                  <span className="ml-2 text-lg font-semibold tracking-tight text-foreground">
                    {reportDataset?.respondentsCount ?? '--'}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3 min-[1280px]:justify-center">
                <span className="text-sm font-medium text-muted-foreground whitespace-nowrap">
                  Evaluation Source
                </span>
                <SelectField
                  id="university-admin-evaluation-insights-report-source"
                  label="Evaluation Source"
                  value={evaluationSource}
                  onValueChange={(value) => handleEvaluationSourceChange(value as EvaluationSource)}
                  options={EVALUATION_SOURCE_OPTIONS}
                  placeholder="Select Evaluation Source"
                  containerClassName={cn(REPORT_FILTER_WIDTH_CLASS_NAME, 'space-y-0')}
                  labelClassName="sr-only"
                  triggerClassName={cn(dashboardEnabledTriggerClassName, 'rounded-xl')}
                />
              </div>

              <div className="flex w-full justify-start min-[1280px]:w-auto min-[1280px]:justify-end">
                <ScopeControl
                  scope={scope}
                  onChange={handleScopeChange}
                  groupLabel="Evaluation Scope"
                  className="h-12 w-full sm:w-auto"
                  buttonClassName="h-10 px-5"
                />
              </div>
            </div>
          </section>

          {scope === 'department' && !activeDepartment ? (
            <>
              <section className="mt-6">
                <DepartmentSelectionEmptyState description="Select a department from the summary view to load the department-level detailed report for the selected period." />
              </section>
            </>
          ) : reportDataset ? (
            <>
              <section className="mt-4 overflow-hidden rounded-[1.25rem] border border-border bg-card shadow-sm">
                <button
                  type="button"
                  onClick={() => setIsLegendExpanded((current) => !current)}
                  aria-expanded={isLegendExpanded}
                  className="flex w-full items-center justify-between gap-4 bg-primary/8 px-5 py-4 text-left"
                >
                  <span className="text-xl font-semibold tracking-tight text-foreground">
                    Rating Scale Legend
                  </span>
                  <ChevronDown
                    className={cn(
                      'size-5 text-foreground transition-transform',
                      isLegendExpanded && 'rotate-180',
                    )}
                  />
                </button>
                {isLegendExpanded ? (
                  <div className="grid gap-4 px-5 py-5 sm:grid-cols-2 xl:grid-cols-5">
                    {RATING_SCALE_LEGEND_ITEMS.map((item) => (
                      <div
                        key={item.label}
                        className="rounded-xl border border-border bg-background/70 px-4 py-3 text-center"
                      >
                        <p className="text-sm font-semibold text-muted-foreground">{item.label}</p>
                        <p className="mt-1 text-xl font-semibold text-primary">{item.range}</p>
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>

              <div className="mt-6 space-y-5">
                {reportDataset.reportSections.map((section) => (
                  <ReportSectionTable key={section.title} section={section} />
                ))}
              </div>

              <section className="mt-6 overflow-hidden rounded-[1.25rem] border border-border bg-card shadow-sm">
                <div className="flex flex-col gap-3 border-b border-border bg-primary/8 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <h3 className="text-xl font-semibold tracking-tight text-foreground">
                    Open-Ended Questions
                  </h3>
                  {reportDataset.openEndedQuestions.length > 0 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="md"
                      onClick={openDetailedCommentsModal}
                      className="justify-start px-0 text-primary hover:bg-transparent hover:text-primary/90"
                    >
                      View Detailed Comments
                      <ChevronRight className="ml-1 size-4" />
                    </Button>
                  ) : null}
                </div>
                {reportDataset.openEndedQuestions.length === 0 ? (
                  <div className="px-5 py-10 text-sm leading-7 text-muted-foreground">
                    Open-ended student comments are not included in the Dept. Head source.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full border-collapse">
                      <thead>
                        <tr className="border-b border-border">
                          <th className="px-5 py-3 text-left text-sm font-semibold text-muted-foreground">
                            Comments
                          </th>
                          <th className="px-5 py-3 text-center text-sm font-semibold text-muted-foreground">
                            Positive
                          </th>
                          <th className="px-5 py-3 text-center text-sm font-semibold text-muted-foreground">
                            Neutral
                          </th>
                          <th className="px-5 py-3 text-center text-sm font-semibold text-muted-foreground">
                            Constructive
                          </th>
                          <th className="px-5 py-3 text-center text-sm font-semibold text-muted-foreground">
                            Score
                          </th>
                          <th className="px-5 py-3 text-center text-sm font-semibold text-muted-foreground">
                            Result
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {reportDataset.openEndedQuestions.map((question) => (
                          <tr key={question.prompt} className="border-t border-border">
                            <td className="px-5 py-4 text-sm leading-7 text-foreground">
                              {question.prompt}
                            </td>
                            <td className="px-5 py-4 text-center text-sm font-semibold text-foreground">
                              {getCommentCount(question, 'positive')}
                            </td>
                            <td className="px-5 py-4 text-center text-sm font-semibold text-foreground">
                              {getCommentCount(question, 'neutral')}
                            </td>
                            <td className="px-5 py-4 text-center text-sm font-semibold text-foreground">
                              {getCommentCount(question, 'constructive')}
                            </td>
                            <td className="px-5 py-4 text-center text-sm font-semibold text-foreground">
                              {formatScore(question.score)}
                            </td>
                            <td className="px-5 py-4 text-center text-sm font-semibold text-foreground">
                              {getRatingLabel(question.score)}
                            </td>
                          </tr>
                        ))}
                        <tr className="border-t border-border bg-background/70">
                          <td className="px-5 py-4 text-right text-sm font-semibold text-foreground">
                            Comment Rating Average
                          </td>
                          <td className="px-5 py-4 text-center text-sm font-semibold text-foreground">
                            {reportDataset.openEndedQuestions.reduce(
                              (sum, question) => sum + getCommentCount(question, 'positive'),
                              0,
                            )}
                          </td>
                          <td className="px-5 py-4 text-center text-sm font-semibold text-foreground">
                            {reportDataset.openEndedQuestions.reduce(
                              (sum, question) => sum + getCommentCount(question, 'neutral'),
                              0,
                            )}
                          </td>
                          <td className="px-5 py-4 text-center text-sm font-semibold text-foreground">
                            {reportDataset.openEndedQuestions.reduce(
                              (sum, question) => sum + getCommentCount(question, 'constructive'),
                              0,
                            )}
                          </td>
                          <td className="px-5 py-4 text-center text-base font-semibold text-primary">
                            {commentAverage === null ? 'N/A' : formatScore(commentAverage)}
                          </td>
                          <td className="px-5 py-4 text-center text-sm font-semibold text-primary">
                            {commentAverage === null
                              ? 'Not applicable'
                              : getRatingLabel(commentAverage)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="mt-6 overflow-hidden rounded-[1.25rem] border border-primary/25 bg-card shadow-sm">
                <div className="overflow-x-auto">
                  <table className="min-w-full table-fixed border-collapse">
                    <colgroup>
                      <col />
                      <col className={REPORT_SCORE_COLUMN_CLASS_NAME} />
                      <col className={REPORT_RATING_COLUMN_CLASS_NAME} />
                    </colgroup>
                    <thead>
                      <tr className="border-b border-primary/15 bg-primary/6">
                        <th className="px-5 py-4 text-left text-xl font-semibold tracking-tight text-primary">
                          Evaluation Result
                        </th>
                        <th className="px-5 py-4 text-center text-sm font-semibold text-primary">
                          Score
                        </th>
                        <th className="px-5 py-4 text-left text-sm font-semibold text-primary">
                          Rating
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-b border-border">
                        <td className="px-5 py-4 text-sm text-foreground">
                          Numerical Average (80%)
                        </td>
                        <td className="px-5 py-4 text-center text-base font-semibold text-foreground">
                          {formatScore(reportDataset.numericalAverage)}
                        </td>
                        <td className="px-5 py-4 text-sm font-semibold text-foreground">
                          {getRatingLabel(reportDataset.numericalAverage)}
                        </td>
                      </tr>
                      <tr className="border-b border-border">
                        <td className="px-5 py-4 text-sm text-foreground">Comments (20%)</td>
                        <td className="px-5 py-4 text-center text-base font-semibold text-foreground">
                          {commentAverage === null ? 'N/A' : formatScore(commentAverage)}
                        </td>
                        <td className="px-5 py-4 text-sm font-semibold text-foreground">
                          {commentAverage === null
                            ? 'Not applicable'
                            : getRatingLabel(commentAverage)}
                        </td>
                      </tr>
                      <tr className="bg-primary/8">
                        <td className="px-5 py-4 text-right text-lg font-semibold tracking-tight text-primary">
                          Overall Evaluation Average
                        </td>
                        <td className="px-5 py-4 text-center text-lg font-semibold text-primary">
                          {formatScore(reportDataset.finalOverallAverage)}
                        </td>
                        <td className="px-5 py-4 text-lg font-semibold text-primary">
                          {getRatingLabel(reportDataset.finalOverallAverage)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>

            </>
          ) : null}
        </section>

        <DetailedCommentsModal
          open={commentsModalOpen}
          onOpenChange={setCommentsModalOpen}
          questions={reportDataset?.openEndedQuestions ?? []}
          filterState={questionFilterState}
          onFilterChange={handleQuestionFilterChange}
          onExport={handleGenerateReport}
        />
      </div>
    )
  }

  if (viewMode === 'summary') {
    return renderSummaryView()
  }

  if (viewMode === 'report') {
    return renderReportView()
  }

  return renderListView()
}
