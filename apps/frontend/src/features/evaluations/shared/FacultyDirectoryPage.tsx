import { useDeferredValue, useEffect, useMemo, useState, type JSX } from 'react'
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  Search,
} from 'lucide-react'

import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { TablePagination, type TablePaginationState } from '@/components/common/TablePagination'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { SelectField, type SelectFieldOption } from '@/components/ui/select-field'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  DetailedCommentsModal,
  getDefaultDetailedCommentsFilter,
  type DetailedCommentsFeedbackFilter,
} from '@/features/evaluations/shared/DetailedCommentsModal'
import { DepartmentFilterDropdown } from '@/features/evaluations/shared/DepartmentFilterDropdown'
import {
  dashboardControlBarContainerClassName,
  dashboardControlBarContentClassName,
  dashboardEnabledTriggerClassName,
} from '@/features/evaluations/shared/dashboard-control-bar'
import {
  UNIVERSITY_DEPARTMENT_DEFINITIONS,
  type EvaluationDepartmentDefinition,
} from '@/features/evaluations/shared/department-directory'
import { cn } from '@/lib/utils'

type ViewMode = 'directory' | 'report'
type EvaluationSource = 'combined' | 'students' | 'dept_head'
type FeedbackTone = 'positive' | 'neutral' | 'constructive'

type FeedbackComment = {
  id: string
  sentiment: FeedbackTone
  text: string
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
  reportSections: ReportSection[]
  openEndedQuestions: OpenEndedQuestion[]
  numericalAverage: number
  commentsAverage: number | null
  finalOverallAverage: number
}

type SubjectDataset = {
  value: string
  label: string
  combined: InsightDataset
  students: InsightDataset
}

type FacultyEvaluationPeriodRecord = {
  id: string
  academicYear: string
  semester: string
  term: string
  institutionName: string
  subjects: SubjectDataset[]
  deptHead: InsightDataset
}

type FacultyDirectoryMember = {
  id: string
  facultyId: string
  fullName: string
  departmentCode: EvaluationDepartmentDefinition['value']
  departmentName: string
  records: FacultyEvaluationPeriodRecord[]
}

const DEFAULT_PAGE_SIZE = 5
const REPORT_SCORE_COLUMN_CLASS_NAME = 'w-28'
const REPORT_RATING_COLUMN_CLASS_NAME = 'w-44'

const RATING_SCALE_LEGEND_ITEMS = [
  { label: 'Excellence', range: '4.20 - 5.00' },
  { label: 'Very Satisfactory', range: '3.40 - 4.19' },
  { label: 'Satisfactory', range: '2.60 - 3.39' },
  { label: 'Not Bad', range: '1.80 - 2.59' },
  { label: 'Need Improvement', range: '1.00 - 1.79' },
] as const

const EVALUATION_SOURCE_OPTIONS: SelectFieldOption[] = [
  { value: 'combined', label: 'Combined' },
  { value: 'students', label: 'Students' },
  { value: 'dept_head', label: 'Dept. Head' },
]

const SUBJECT_DEFINITIONS: Array<{ value: string; label: string; delta: number }> = [
  { value: 'overall', label: 'Overall', delta: 0 },
  { value: 'math-101', label: 'MATH 101', delta: -0.08 },
  { value: 'programming-1', label: 'Programming 1', delta: 0.1 },
  { value: 'distributed-systems', label: 'Distributed Systems', delta: 0.04 },
]

const BASE_REPORT_SECTIONS: ReportSection[] = [
  {
    title: 'I. Instruction Clarity (40%)',
    items: [
      {
        prompt:
          'Provides students opportunities to engage in active learning (i.e. peer review, interactive simulations, web research, problem/project-based learning and multimedia presentations) and responds to questions with clarity.',
        score: 4.52,
      },
      {
        prompt:
          'Utilizes appropriate online and offline applications and/or multimedia resources to enhance the teaching-learning process.',
        score: 4.31,
      },
      {
        prompt: 'Encourages mutual respect among students.',
        score: 4.18,
      },
    ],
  },
  {
    title: 'II. Teaching and Learning Process',
    items: [
      {
        prompt: 'Checks attendance and manages class session time efficiently.',
        score: 4.66,
      },
      {
        prompt:
          'Demonstrates mastery of the subject matter and answers questions confidently.',
        score: 4.74,
      },
      {
        prompt:
          'Uses various teaching strategies that engage students in critical thinking.',
        score: 4.38,
      },
    ],
  },
  {
    title: 'III. Assessment',
    items: [
      {
        prompt:
          'Provides constructive feedback on student performance and requirements.',
        score: 4.14,
      },
      {
        prompt:
          'Explains rubrics and grading criteria before assessment activities.',
        score: 4.48,
      },
    ],
  },
]

const FACULTY_PERIOD_BLUEPRINTS = [
  {
    academicYear: '2025 - 2026',
    semester: '2nd Semester',
    term: 'Final',
    respondentsCount: 141,
    delta: 0.14,
  },
  {
    academicYear: '2025 - 2026',
    semester: '1st Semester',
    term: 'Midterm',
    respondentsCount: 138,
    delta: 0.06,
  },
  {
    academicYear: '2024 - 2025',
    semester: '2nd Semester',
    term: 'Final',
    respondentsCount: 134,
    delta: 0.01,
  },
  {
    academicYear: '2024 - 2025',
    semester: '1st Semester',
    term: 'Midterm',
    respondentsCount: 129,
    delta: -0.12,
  },
  {
    academicYear: '2023 - 2024',
    semester: '2nd Semester',
    term: 'Preliminary',
    respondentsCount: 126,
    delta: -0.18,
  },
] as const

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

function getRatingLabel(score: number): string {
  if (score >= 4.2) return 'Excellent'
  if (score >= 3.4) return 'Very Satisfactory'
  if (score >= 2.6) return 'Satisfactory'
  if (score >= 1.8) return 'Not Bad'
  return 'Need Improvement'
}

function formatEvaluationPeriod(record: FacultyEvaluationPeriodRecord): {
  primary: string
  secondary: string
} {
  return {
    primary: `AY ${record.academicYear} • ${record.semester}`,
    secondary: record.term,
  }
}

function formatReportTermLine(record: FacultyEvaluationPeriodRecord): string {
  return `${record.semester} AY ${record.academicYear} ${record.term}`
}

function getResultsRange(pagination: TablePaginationState): { start: number; end: number } {
  if (pagination.totalItems === 0) {
    return { start: 0, end: 0 }
  }

  const start = (pagination.page - 1) * pagination.pageSize + 1
  const end = Math.min(start + pagination.pageSize - 1, pagination.totalItems)

  return { start, end }
}

function getCommentCount(
  question: OpenEndedQuestion,
  sentiment: DetailedCommentsFeedbackFilter,
): number {
  if (sentiment === 'all') {
    return question.comments.length
  }

  return question.comments.filter((comment) => comment.sentiment === sentiment).length
}

function getUniquePreservingOrder(values: string[]): string[] {
  return Array.from(new Set(values))
}

function shiftSections(sections: ReportSection[], delta: number): ReportSection[] {
  return sections.map((section) => ({
    ...section,
    items: section.items.map((item) => ({
      ...item,
      score: clampScore(item.score + delta),
    })),
  }))
}

function shiftOpenEndedQuestions(
  questions: OpenEndedQuestion[],
  delta: number,
): OpenEndedQuestion[] {
  return questions.map((question) => ({
    ...question,
    score: clampScore(question.score + delta),
  }))
}

function buildOpenEndedQuestionComments(subjectLabel: string): OpenEndedQuestion[] {
  const subjectReference =
    subjectLabel === 'Overall' ? 'the course' : subjectLabel.toLowerCase()

  return [
    {
      prompt: 'What teaching practices worked best for you?',
      score: 4.18,
      comments: [
        {
          id: `${subjectLabel}-comments-positive-1`,
          sentiment: 'positive',
          text: `Worked examples in ${subjectReference} made it easier to connect lecture concepts to actual problem-solving tasks.`,
        },
        {
          id: `${subjectLabel}-comments-positive-2`,
          sentiment: 'positive',
          text: 'The pacing was clear and the explanations were easy to follow even during more technical topics.',
        },
        {
          id: `${subjectLabel}-comments-neutral-1`,
          sentiment: 'neutral',
          text: 'Weekly recaps helped, and adding one more short summary before ending class could make the takeaways clearer.',
        },
        {
          id: `${subjectLabel}-comments-constructive-1`,
          sentiment: 'constructive',
          text: 'Sharing activity guides a little earlier would help students prepare more effectively before lab sessions.',
        },
      ],
    },
    {
      prompt: 'What areas should the teacher improve?',
      score: 4.42,
      comments: [
        {
          id: `${subjectLabel}-improve-constructive-1`,
          sentiment: 'constructive',
          text: 'Project instructions could be more detailed at the start so expectations are clearer before submission week.',
        },
        {
          id: `${subjectLabel}-improve-constructive-2`,
          sentiment: 'constructive',
          text: 'Feedback on checkpoints sometimes comes late, which makes it difficult to adjust before the next deadline.',
        },
        {
          id: `${subjectLabel}-improve-neutral-1`,
          sentiment: 'neutral',
          text: 'Lecture pacing is manageable overall, though the final part of class can feel rushed when several topics are covered.',
        },
        {
          id: `${subjectLabel}-improve-positive-1`,
          sentiment: 'positive',
          text: 'Consultation hours are already helpful, and maintaining that availability is a strong part of the course experience.',
        },
      ],
    },
  ]
}

function createInsightDataset({
  source,
  subjectLabel,
  scoreDelta,
  respondentsCount,
}: {
  source: EvaluationSource
  subjectLabel: string
  scoreDelta: number
  respondentsCount: number
}): InsightDataset {
  const reportSections = shiftSections(BASE_REPORT_SECTIONS, scoreDelta)
  const numericalAverage = average(
    reportSections.flatMap((section) => section.items.map((item) => item.score)),
  )
  const openEndedQuestions =
    source === 'dept_head'
      ? []
      : shiftOpenEndedQuestions(buildOpenEndedQuestionComments(subjectLabel), scoreDelta / 2)
  const commentsAverage =
    openEndedQuestions.length > 0
      ? average(openEndedQuestions.map((question) => question.score))
      : null
  const finalOverallAverage =
    commentsAverage === null
      ? numericalAverage
      : roundTo(numericalAverage * 0.8 + commentsAverage * 0.2)

  return {
    respondentsCount,
    reportSections,
    openEndedQuestions,
    numericalAverage,
    commentsAverage,
    finalOverallAverage,
  }
}

function buildFacultyPeriodRecords(baseDelta: number): FacultyEvaluationPeriodRecord[] {
  return FACULTY_PERIOD_BLUEPRINTS.map((blueprint) => {
    const subjects = SUBJECT_DEFINITIONS.map((subject) => ({
      value: subject.value,
      label: subject.label,
      combined: createInsightDataset({
        source: 'combined',
        subjectLabel: subject.label,
        scoreDelta: baseDelta + blueprint.delta + subject.delta,
        respondentsCount: blueprint.respondentsCount,
      }),
      students: createInsightDataset({
        source: 'students',
        subjectLabel: subject.label,
        scoreDelta: baseDelta + blueprint.delta + subject.delta - 0.12,
        respondentsCount: Math.max(24, blueprint.respondentsCount - 8),
      }),
    }))

    return {
      id: `${blueprint.academicYear}-${blueprint.semester}-${blueprint.term}-${baseDelta}`,
      academicYear: blueprint.academicYear,
      semester: blueprint.semester,
      term: blueprint.term,
      institutionName: 'UNIVERSITY OF CEBU LAPU-LAPU AND MANDAUE',
      subjects,
      deptHead: createInsightDataset({
        source: 'dept_head',
        subjectLabel: 'Overall',
        scoreDelta: baseDelta + blueprint.delta + 0.08,
        respondentsCount: 1,
      }),
    }
  })
}

function getSubjectOptions(record: FacultyEvaluationPeriodRecord): SelectFieldOption[] {
  return record.subjects.map((subject) => ({
    value: subject.value,
    label: subject.label,
  }))
}

function getSelectedSubject(
  record: FacultyEvaluationPeriodRecord,
  subjectValue: string,
): SubjectDataset {
  return record.subjects.find((subject) => subject.value === subjectValue) ?? record.subjects[0]
}

function isSubjectVisible(source: EvaluationSource): boolean {
  return source === 'combined' || source === 'students'
}

function getActiveDataset(
  record: FacultyEvaluationPeriodRecord,
  source: EvaluationSource,
  subjectValue: string,
): InsightDataset {
  if (source === 'dept_head') {
    return record.deptHead
  }

  const subject = getSelectedSubject(record, subjectValue)
  return source === 'combined' ? subject.combined : subject.students
}

function getDepartmentDefinition(
  value: EvaluationDepartmentDefinition['value'],
): EvaluationDepartmentDefinition {
  return (
    UNIVERSITY_DEPARTMENT_DEFINITIONS.find((department) => department.value === value) ??
    UNIVERSITY_DEPARTMENT_DEFINITIONS[0]
  )
}

function createFacultyMember({
  id,
  facultyId,
  fullName,
  departmentCode,
  memberDelta,
}: {
  id: string
  facultyId: string
  fullName: string
  departmentCode: EvaluationDepartmentDefinition['value']
  memberDelta: number
}): FacultyDirectoryMember {
  const department = getDepartmentDefinition(departmentCode)

  return {
    id,
    facultyId,
    fullName,
    departmentCode,
    departmentName: department.label,
    records: buildFacultyPeriodRecords(department.delta + memberDelta),
  }
}

const FACULTY_MEMBERS: FacultyDirectoryMember[] = [
  createFacultyMember({
    id: 'faculty-alexander-bucol',
    facultyId: 'UCLM-FAC-001',
    fullName: 'Dr. Alexander Y. Bucol',
    departmentCode: 'CCS',
    memberDelta: 0.08,
  }),
  createFacultyMember({
    id: 'faculty-analou-cag-ong',
    facultyId: 'UCLM-FAC-002',
    fullName: 'Ms. Analou S. Cag-Ong',
    departmentCode: 'CCS',
    memberDelta: 0.22,
  }),
  createFacultyMember({
    id: 'faculty-maria-sevilla',
    facultyId: 'UCLM-FAC-003',
    fullName: 'Prof. Maria Sevilla',
    departmentCode: 'CBA',
    memberDelta: 0.11,
  }),
  createFacultyMember({
    id: 'faculty-leo-abellar',
    facultyId: 'UCLM-FAC-004',
    fullName: 'Prof. Leo Abellar',
    departmentCode: 'CCJ',
    memberDelta: 0.05,
  }),
  createFacultyMember({
    id: 'faculty-vanessa-lim',
    facultyId: 'UCLM-FAC-005',
    fullName: 'Prof. Vanessa Lim',
    departmentCode: 'CCA',
    memberDelta: 0.03,
  }),
  createFacultyMember({
    id: 'faculty-elisa-montemayor',
    facultyId: 'UCLM-FAC-006',
    fullName: 'Dr. Elisa Montemayor',
    departmentCode: 'CTH',
    memberDelta: -0.02,
  }),
  createFacultyMember({
    id: 'faculty-paolo-sarmiento',
    facultyId: 'UCLM-FAC-007',
    fullName: 'Engr. Paolo Sarmiento',
    departmentCode: 'ENG',
    memberDelta: 0.13,
  }),
  createFacultyMember({
    id: 'faculty-teresa-alforque',
    facultyId: 'UCLM-FAC-008',
    fullName: 'Dr. Teresa Alforque',
    departmentCode: 'NURSING',
    memberDelta: 0.16,
  }),
  createFacultyMember({
    id: 'faculty-ruth-lariosa',
    facultyId: 'UCLM-FAC-009',
    fullName: 'Prof. Ruth Lariosa',
    departmentCode: 'CTE',
    memberDelta: 0.02,
  }),
  createFacultyMember({
    id: 'faculty-patricia-gonzales',
    facultyId: 'UCLM-FAC-010',
    fullName: 'Ms. Patricia Gonzales',
    departmentCode: 'SHS',
    memberDelta: -0.04,
  }),
  createFacultyMember({
    id: 'faculty-noel-acosta',
    facultyId: 'UCLM-FAC-011',
    fullName: 'Mr. Noel Acosta',
    departmentCode: 'JHS',
    memberDelta: -0.01,
  }),
  createFacultyMember({
    id: 'faculty-julius-darunday',
    facultyId: 'UCLM-FAC-012',
    fullName: 'Capt. Julius Darunday',
    departmentCode: 'MARITIME',
    memberDelta: 0.04,
  }),
].sort((left, right) => left.fullName.localeCompare(right.fullName))

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function buildPrintMetadataPair(label: string, value: string, className?: string): string {
  return `
    <div class="report-meta-pair${className ? ` ${className}` : ''}">
      <div class="report-meta-label">${escapeHtml(label)}</div>
      <div class="report-meta-value">${escapeHtml(value)}</div>
    </div>
  `
}

function buildPrintableReportHtml({
  member,
  record,
  dataset,
  source,
  subjectValue,
}: {
  member: FacultyDirectoryMember
  record: FacultyEvaluationPeriodRecord
  dataset: InsightDataset
  source: EvaluationSource
  subjectValue: string
}): string {
  const commentAverage = dataset.commentsAverage
  const subjectVisible = isSubjectVisible(source)
  const headerTermLine = formatReportTermLine(record)
  const metadataSourceLabel =
    EVALUATION_SOURCE_OPTIONS.find((option) => option.value === source)?.label ?? source
  const metadataSubjectMarkup = subjectVisible
    ? `<div class="report-metadata-divider"></div>${buildPrintMetadataPair(
        'Subject',
        getSelectedSubject(record, subjectValue).label,
        'report-metadata-summary-pair',
      )}`
    : ''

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
          <section class="report-panel">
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
        <title>${escapeHtml(`${member.fullName} Evaluation Report`)}</title>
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
            font-size: 23px;
            line-height: 1.08;
            font-weight: 700;
            letter-spacing: -0.03em;
            white-space: nowrap;
          }

          .report-term-line {
            margin: 10px 0 0;
            font-size: 16px;
            line-height: 1.35;
            font-weight: 600;
            color: var(--report-text);
          }

          .report-divider {
            width: 88px;
            height: 2px;
            margin: 14px auto 12px;
            border-radius: 999px;
            background: rgba(30, 79, 168, 0.7);
          }

          .report-title {
            margin: 0;
            font-size: 24px;
            line-height: 1.25;
            font-weight: 700;
          }

          .report-metadata-shell {
            margin-top: 18px;
            border: 1px solid var(--report-border);
            border-radius: 12px;
            background: var(--report-surface);
            overflow: hidden;
            padding: 12px 18px;
          }

          .report-metadata-shell-compact {
            padding: 6px 16px;
          }

          .report-metadata-summary-layout {
            display: grid;
            align-items: stretch;
            gap: 0;
            grid-template-columns: minmax(0, 1fr) 1px minmax(0, 1fr)${
              subjectVisible ? ' 1px minmax(0, 1fr)' : ''
            };
          }

          .report-metadata-identity,
          .report-metadata-summary-pair {
            display: flex;
            flex-direction: column;
            justify-content: flex-start;
          }

          .report-metadata-identity {
            padding-right: 0;
          }

          .report-metadata-summary-pair {
            padding: 2px 16px;
          }

          .report-metadata-divider {
            width: 1px;
            background: var(--report-border);
          }

          .report-faculty-label,
          .report-meta-label {
            color: var(--report-muted);
            font-size: 10px;
            line-height: 1.3;
            font-weight: 700;
            letter-spacing: 0.08em;
            text-transform: uppercase;
          }

          .report-faculty-label {
            color: var(--report-primary);
          }

          .report-faculty-name {
            margin-top: 8px;
            font-size: 22px;
            line-height: 1.2;
            font-weight: 700;
            color: var(--report-text);
          }

          .report-faculty-department {
            margin-top: 6px;
            font-size: 14px;
            line-height: 1.4;
            color: var(--report-muted);
          }

          .report-meta-value {
            margin-top: 4px;
            font-size: 15px;
            line-height: 1.35;
            font-weight: 700;
            color: var(--report-text);
          }

          .report-panel,
          .report-section {
            margin-top: 18px;
            border: 1px solid var(--report-border);
            border-radius: 12px;
            overflow: hidden;
            background: var(--report-surface);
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
            <h1 class="report-university">${escapeHtml(record.institutionName)}</h1>
            <p class="report-term-line">${escapeHtml(headerTermLine)}</p>
            <div class="report-divider"></div>
            <h2 class="report-title">Evaluation Report</h2>
          </header>

          <section class="report-metadata-shell">
            <div class="report-metadata-identity">
              <div class="report-faculty-label">Faculty Name</div>
              <div class="report-faculty-name">${escapeHtml(member.fullName)}</div>
              <div class="report-faculty-department">${escapeHtml(member.departmentName)}</div>
            </div>
          </section>

          <section class="report-metadata-shell report-metadata-shell-compact">
            <div class="report-metadata-summary-layout">
              ${buildPrintMetadataPair(
                'Respondents',
                String(dataset.respondentsCount),
                'report-metadata-summary-pair',
              )}
              <div class="report-metadata-divider"></div>
              ${buildPrintMetadataPair(
                'Source',
                metadataSourceLabel,
                'report-metadata-summary-pair',
              )}
              ${metadataSubjectMarkup}
            </div>
          </section>

          <section class="report-panel">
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

          <section class="report-panel">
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
                  <td class="report-cell-score">${escapeHtml(
                    formatScore(dataset.finalOverallAverage),
                  )}</td>
                  <td class="report-cell-rating">${escapeHtml(
                    getRatingLabel(dataset.finalOverallAverage),
                  )}</td>
                </tr>
              </tbody>
            </table>
          </section>

          <div class="report-footer">Generated from Faculty Directory</div>
        </main>
      </body>
    </html>
  `
}

function printMarkupInHiddenFrame(markup: string, title: string): void {
  if (typeof document === 'undefined' || !document.body) {
    return
  }

  document.getElementById('university-admin-faculty-directory-print-frame')?.remove()

  const iframe = document.createElement('iframe')
  iframe.id = 'university-admin-faculty-directory-print-frame'
  iframe.title = 'University admin faculty directory print frame'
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
    }, 0)
  }

  iframe.onload = () => {
    const frameWindow = iframe.contentWindow

    if (!frameWindow) {
      cleanup()
      return
    }

    frameWindow.document.title = title
    frameWindow.focus?.()
    frameWindow.addEventListener?.('afterprint', cleanup, { once: true })
    frameWindow.print?.()
    window.setTimeout(cleanup, 1000)
  }

  iframe.srcdoc = markup
  document.body.appendChild(iframe)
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

export default function FacultyDirectoryPage(): JSX.Element {
  const departmentOptions = useMemo(
    () =>
      UNIVERSITY_DEPARTMENT_DEFINITIONS.map((department) => ({
        value: department.value,
        label: department.label,
        departmentHead: department.departmentHead,
        code: department.code,
      })),
    [],
  )

  const [viewMode, setViewMode] = useState<ViewMode>('directory')
  const [selectedFacultyId, setSelectedFacultyId] = useState(FACULTY_MEMBERS[0]?.id ?? '')
  const [searchInput, setSearchInput] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [departmentFilter, setDepartmentFilter] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([])
  const [evaluationSource, setEvaluationSource] = useState<EvaluationSource>('combined')
  const [selectedAcademicYear, setSelectedAcademicYear] = useState('')
  const [selectedSemester, setSelectedSemester] = useState('')
  const [selectedTerm, setSelectedTerm] = useState('')
  const [selectedSubject, setSelectedSubject] = useState('overall')
  const [isLegendExpanded, setIsLegendExpanded] = useState(false)
  const [commentsModalOpen, setCommentsModalOpen] = useState(false)
  const [questionFilterState, setQuestionFilterState] = useState<
    Record<string, DetailedCommentsFeedbackFilter>
  >({})
  const deferredSearch = useDeferredValue(debouncedSearch)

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
  }, [deferredSearch, departmentFilter, pageSize])

  const filteredMembers = useMemo(() => {
    return FACULTY_MEMBERS.filter((member) => {
      const matchesSearch =
        deferredSearch.length === 0 ||
        `${member.facultyId} ${member.fullName}`.toLowerCase().includes(deferredSearch)
      const matchesDepartment =
        departmentFilter === null || member.departmentCode === departmentFilter

      return matchesSearch && matchesDepartment
    })
  }, [deferredSearch, departmentFilter])

  const totalPages =
    filteredMembers.length === 0 ? 0 : Math.ceil(filteredMembers.length / pageSize)
  const currentPage = totalPages === 0 ? 1 : Math.min(page, totalPages)
  const paginatedMembers = filteredMembers.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  )
  const pagination: TablePaginationState = {
    page: currentPage,
    pageSize,
    totalItems: filteredMembers.length,
    totalPages,
  }
  const { start, end } = getResultsRange(pagination)
  const allVisibleSelected =
    paginatedMembers.length > 0 &&
    paginatedMembers.every((member) => selectedRowIds.includes(member.id))

  const selectedFaculty =
    FACULTY_MEMBERS.find((member) => member.id === selectedFacultyId) ?? FACULTY_MEMBERS[0]

  const academicYearOptions = useMemo<SelectFieldOption[]>(
    () =>
      getUniquePreservingOrder(selectedFaculty.records.map((record) => record.academicYear)).map(
        (academicYear) => ({
          value: academicYear,
          label: academicYear,
        }),
      ),
    [selectedFaculty],
  )

  const semesterOptions = useMemo<SelectFieldOption[]>(
    () =>
      getUniquePreservingOrder(
        selectedFaculty.records
          .filter((record) => record.academicYear === selectedAcademicYear)
          .map((record) => record.semester),
      ).map((semester) => ({
        value: semester,
        label: semester,
      })),
    [selectedAcademicYear, selectedFaculty],
  )

  const termOptions = useMemo<SelectFieldOption[]>(
    () =>
      getUniquePreservingOrder(
        selectedFaculty.records
          .filter(
            (record) =>
              record.academicYear === selectedAcademicYear &&
              record.semester === selectedSemester,
          )
          .map((record) => record.term),
      ).map((term) => ({
        value: term,
        label: term,
      })),
    [selectedAcademicYear, selectedFaculty, selectedSemester],
  )

  useEffect(() => {
    const latestRecord = selectedFaculty.records[0]
    if (!latestRecord) {
      return
    }

    setSelectedAcademicYear(latestRecord.academicYear)
    setSelectedSemester(latestRecord.semester)
    setSelectedTerm(latestRecord.term)
    setSelectedSubject('overall')
    setEvaluationSource('combined')
    setIsLegendExpanded(false)
    setCommentsModalOpen(false)
  }, [selectedFaculty])

  useEffect(() => {
    if (
      academicYearOptions.length > 0 &&
      !academicYearOptions.some((option) => option.value === selectedAcademicYear)
    ) {
      setSelectedAcademicYear(academicYearOptions[0].value)
    }
  }, [academicYearOptions, selectedAcademicYear])

  useEffect(() => {
    if (
      semesterOptions.length > 0 &&
      !semesterOptions.some((option) => option.value === selectedSemester)
    ) {
      setSelectedSemester(semesterOptions[0].value)
    }
  }, [selectedSemester, semesterOptions])

  useEffect(() => {
    if (termOptions.length > 0 && !termOptions.some((option) => option.value === selectedTerm)) {
      setSelectedTerm(termOptions[0].value)
    }
  }, [selectedTerm, termOptions])

  useEffect(() => {
    if (!isSubjectVisible(evaluationSource) && selectedSubject !== 'overall') {
      setSelectedSubject('overall')
    }
  }, [evaluationSource, selectedSubject])

  const selectedRecord =
    selectedFaculty.records.find(
      (record) =>
        record.academicYear === selectedAcademicYear &&
        record.semester === selectedSemester &&
        record.term === selectedTerm,
    ) ?? selectedFaculty.records[0]

  const activeDataset = getActiveDataset(selectedRecord, evaluationSource, selectedSubject)
  const subjectOptions = getSubjectOptions(selectedRecord)

  useEffect(() => {
    if (
      subjectOptions.length > 0 &&
      !subjectOptions.some((option) => option.value === selectedSubject)
    ) {
      setSelectedSubject(subjectOptions[0].value)
    }
  }, [selectedSubject, subjectOptions])

  useEffect(() => {
    if (activeDataset.openEndedQuestions.length === 0 && commentsModalOpen) {
      setCommentsModalOpen(false)
    }
  }, [activeDataset.openEndedQuestions.length, commentsModalOpen])

  function handleSelectAll(checked: boolean): void {
    if (checked) {
      setSelectedRowIds((current) =>
        Array.from(new Set([...current, ...paginatedMembers.map((member) => member.id)])),
      )
      return
    }

    setSelectedRowIds((current) =>
      current.filter((rowId) => !paginatedMembers.some((member) => member.id === rowId)),
    )
  }

  function handleSelectRow(memberId: string, checked: boolean): void {
    setSelectedRowIds((current) =>
      checked
        ? Array.from(new Set([...current, memberId]))
        : current.filter((rowId) => rowId !== memberId),
    )
  }

  function handlePageSizeChange(nextPageSize: number): void {
    setPageSize(nextPageSize)
    setPage(1)
  }

  function openFacultyReport(memberId: string): void {
    setSelectedFacultyId(memberId)
    setViewMode('report')
  }

  function handleBackToDirectory(): void {
    setCommentsModalOpen(false)
    setViewMode('directory')
  }

  function openDetailedCommentsModal(): void {
    setQuestionFilterState(
      Object.fromEntries(
        activeDataset.openEndedQuestions.map((question) => [
          question.prompt,
          getDefaultDetailedCommentsFilter(question.prompt),
        ]),
      ),
    )
    setCommentsModalOpen(true)
  }

  function handleQuestionFilterChange(
    questionPrompt: string,
    filter: DetailedCommentsFeedbackFilter,
  ): void {
    setQuestionFilterState((current) => ({
      ...current,
      [questionPrompt]: filter,
    }))
  }

  function handleExportReport(): void {
    const printableMarkup = buildPrintableReportHtml({
      member: selectedFaculty,
      record: selectedRecord,
      dataset: activeDataset,
      source: evaluationSource,
      subjectValue: selectedSubject,
    })

    printMarkupInHiddenFrame(printableMarkup, `${selectedFaculty.fullName} Evaluation Report`)
  }

  function renderDirectoryView(): JSX.Element {
    return (
      <div className="mx-auto max-w-[1440px] space-y-6 pb-8">
        <PageSectionIntro
          eyebrow="EVALUATION RESULTS"
          title="Faculty Directory"
          description="View and manage the directory of faculty members and their evaluation results history."
          eyebrowClassName="font-semibold uppercase tracking-[0.14em] text-primary"
          titleClassName="text-4xl font-semibold tracking-tight sm:text-[2.8rem]"
          descriptionClassName="max-w-4xl text-base text-muted-foreground sm:text-lg"
          className="space-y-2"
        />

        <section
          className={cn(
            dashboardControlBarContainerClassName,
            'rounded-[1.5rem] px-4 py-4 sm:px-5',
          )}
        >
          <div className={cn(dashboardControlBarContentClassName, 'gap-4')}>
            <div className="w-full min-[1280px]:max-w-[26rem]">
              <label htmlFor="university-admin-faculty-directory-search" className="sr-only">
                Search teacher&apos;s name
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="university-admin-faculty-directory-search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Search teacher's name..."
                  className="rounded-xl pl-11"
                />
              </div>
            </div>

            <div className="w-full min-[1280px]:w-auto min-[1280px]:min-w-[22rem]">
              <DepartmentFilterDropdown
                id="university-admin-faculty-directory-department"
                label="Filter by Department"
                value={departmentFilter}
                options={departmentOptions}
                onValueChange={setDepartmentFilter}
                placeholder="Filter by Department"
                containerClassName="space-y-0"
                labelClassName="sr-only"
                triggerClassName="rounded-xl"
              />
            </div>
          </div>
        </section>

        <section className="overflow-hidden rounded-[1.5rem] border border-border bg-card shadow-sm">
          <div className="overflow-x-auto">
            <Table className="min-w-[1080px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-12 px-5 py-4 text-primary">
                    <Checkbox
                      aria-label="Select all visible faculty rows"
                      checked={allVisibleSelected}
                      onChange={(event) => handleSelectAll(event.target.checked)}
                    />
                  </TableHead>
                  <TableHead className="px-5 py-4 text-primary">Faculty ID</TableHead>
                  <TableHead className="px-5 py-4 text-primary">Faculty Name</TableHead>
                  <TableHead className="px-5 py-4 text-center text-primary">Score</TableHead>
                  <TableHead className="px-5 py-4 text-primary">Evaluation Period</TableHead>
                  <TableHead className="px-5 py-4 text-right text-primary">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginatedMembers.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="px-5 py-10 text-center text-sm text-muted-foreground"
                    >
                      No faculty matched the current search or department filter.
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedMembers.map((member) => {
                    const latestRecord = member.records[0]
                    const latestDataset = getActiveDataset(latestRecord, 'combined', 'overall')
                    const latestPeriod = formatEvaluationPeriod(latestRecord)

                    return (
                      <TableRow key={member.id} className="h-[4.9rem]">
                        <TableCell className="px-5 py-4">
                          <Checkbox
                            aria-label={`Select ${member.fullName}`}
                            checked={selectedRowIds.includes(member.id)}
                            onChange={(event) =>
                              handleSelectRow(member.id, event.target.checked)
                            }
                          />
                        </TableCell>
                        <TableCell className="px-5 py-4 text-base text-foreground">
                          {member.facultyId}
                        </TableCell>
                        <TableCell className="px-5 py-4 text-[1.05rem] font-semibold text-foreground">
                          {member.fullName}
                        </TableCell>
                        <TableCell className="px-5 py-4 text-center text-[1.15rem] font-semibold text-foreground">
                          {formatScore(latestDataset.finalOverallAverage)}
                        </TableCell>
                        <TableCell className="px-5 py-4">
                          <div className="space-y-0.5">
                            <p className="text-[1.05rem] font-semibold text-foreground">
                              {latestPeriod.primary}
                            </p>
                            <p className="text-base text-muted-foreground">
                              {latestPeriod.secondary}
                            </p>
                          </div>
                        </TableCell>
                        <TableCell className="px-5 py-4 text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title="View Evaluation Results"
                            aria-label={`View evaluation results for ${member.fullName}`}
                            onClick={() => openFacultyReport(member.id)}
                            className="rounded-full text-muted-foreground hover:bg-primary/10 hover:text-primary"
                          >
                            <Eye className="size-5" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
          <div className="flex flex-col gap-4 border-t border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              Showing <span className="font-semibold text-foreground">{start}</span> to{' '}
              <span className="font-semibold text-foreground">{end}</span> of{' '}
              <span className="font-semibold text-foreground">{filteredMembers.length}</span>{' '}
              results
            </p>
            <TablePagination
              pagination={pagination}
              onPageChange={setPage}
              onPageSizeChange={handlePageSizeChange}
            />
          </div>
        </section>
      </div>
    )
  }

  function renderReportView(): JSX.Element {
    const commentAverage = activeDataset.commentsAverage

    return (
      <div className="mx-auto max-w-[1440px] pb-8">
        <section className="mx-auto max-w-[1240px] rounded-[1.75rem] border border-border bg-card px-4 py-6 shadow-sm sm:px-8 sm:py-8">
          <header className="space-y-8">
            <div className="relative flex flex-col gap-5 sm:items-center sm:justify-center">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Back to Faculty Directory"
                onClick={handleBackToDirectory}
                className="size-14 self-start rounded-full border-primary/20 text-primary hover:bg-primary/5 sm:absolute sm:left-0 sm:top-0"
              >
                <ArrowLeft className="size-7" />
              </Button>

              <div className="space-y-3 pt-2 text-center sm:px-16 lg:px-20">
                <h1 className="text-[1.95rem] font-semibold leading-[1.08] tracking-[-0.04em] text-primary sm:text-[2.15rem] lg:whitespace-nowrap lg:text-[2.55rem]">
                  {selectedRecord.institutionName}
                </h1>
                <p className="text-lg font-semibold tracking-tight text-foreground sm:text-[1.35rem]">
                  {formatReportTermLine(selectedRecord)}
                </p>
                <div className="mx-auto h-px w-24 bg-primary/55" />
                <h2 className="text-3xl font-semibold tracking-tight text-foreground">
                  Evaluation Report
                </h2>
              </div>
            </div>

            <div className="border-t border-border pt-6">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
                    Faculty Name
                  </p>
                  <h3 className="text-[1.85rem] font-semibold tracking-tight text-foreground sm:text-[2rem]">
                    {selectedFaculty.fullName}
                  </h3>
                  <p className="text-base text-muted-foreground">{selectedFaculty.departmentName}</p>
                </div>

                <Button
                  type="button"
                  size="lg"
                  onClick={handleExportReport}
                  className="h-12 shrink-0 self-start rounded-xl px-6 lg:self-center"
                >
                  <Download className="mr-2 size-5" />
                  Export Report
                </Button>
              </div>
            </div>
          </header>

          <section className="mt-8 rounded-[1.25rem] border border-border bg-card p-5 shadow-sm">
            <div
              className={cn(
                'grid gap-4 sm:grid-cols-2 xl:grid-cols-6',
                !isSubjectVisible(evaluationSource) && 'xl:grid-cols-5',
              )}
            >
              <div className="space-y-1.5">
                <div className="h-5 text-sm font-medium text-transparent select-none">
                  Respondents
                </div>
                <div className="flex h-11 items-center rounded-xl border border-border bg-background/70 px-4">
                  <span className="text-sm text-muted-foreground">Respondents:</span>
                  <span className="ml-2 text-lg font-semibold tracking-tight text-foreground">
                    {activeDataset.respondentsCount}
                  </span>
                </div>
              </div>

              <SelectField
                id="university-admin-faculty-directory-source"
                label="Evaluation Source"
                value={evaluationSource}
                onValueChange={(value) => setEvaluationSource(value as EvaluationSource)}
                options={EVALUATION_SOURCE_OPTIONS}
                placeholder="Select Evaluation Source"
                triggerClassName={cn(dashboardEnabledTriggerClassName, 'rounded-xl')}
              />
              <SelectField
                id="university-admin-faculty-directory-academic-year"
                label="Academic Year"
                value={selectedAcademicYear}
                onValueChange={setSelectedAcademicYear}
                options={academicYearOptions}
                placeholder="Select Academic Year"
                triggerClassName={cn(dashboardEnabledTriggerClassName, 'rounded-xl')}
              />
              <SelectField
                id="university-admin-faculty-directory-semester"
                label="Semester"
                value={selectedSemester}
                onValueChange={setSelectedSemester}
                options={semesterOptions}
                placeholder="Select Semester"
                triggerClassName={cn(dashboardEnabledTriggerClassName, 'rounded-xl')}
              />
              <SelectField
                id="university-admin-faculty-directory-period"
                label="Period"
                value={selectedTerm}
                onValueChange={setSelectedTerm}
                options={termOptions}
                placeholder="Select Period"
                triggerClassName={cn(dashboardEnabledTriggerClassName, 'rounded-xl')}
              />
              {isSubjectVisible(evaluationSource) ? (
                <SelectField
                  id="university-admin-faculty-directory-subject"
                  label="Subject"
                  value={selectedSubject}
                  onValueChange={setSelectedSubject}
                  options={subjectOptions}
                  placeholder="Select Subject"
                  triggerClassName={cn(dashboardEnabledTriggerClassName, 'rounded-xl')}
                />
              ) : null}
            </div>
          </section>

          <section className="mt-4 overflow-hidden rounded-[1.25rem] border border-border bg-card shadow-sm">
            <button
              type="button"
              aria-expanded={isLegendExpanded}
              onClick={() => setIsLegendExpanded((current) => !current)}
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
            {activeDataset.reportSections.map((section) => (
              <ReportSectionTable key={section.title} section={section} />
            ))}
          </div>

          <section className="mt-6 overflow-hidden rounded-[1.25rem] border border-border bg-card shadow-sm">
            <div className="flex flex-col gap-3 border-b border-border bg-primary/8 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="text-xl font-semibold tracking-tight text-foreground">
                Open-Ended Questions
              </h3>
              {evaluationSource === 'dept_head' ? null : (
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
              )}
            </div>

            {activeDataset.openEndedQuestions.length === 0 ? (
              <div className="px-5 py-10 text-sm leading-7 text-muted-foreground">
                Open-ended student comments are not included when the Evaluation Source is set to
                Dept. Head.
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
                    {activeDataset.openEndedQuestions.map((question) => (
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
                        {activeDataset.openEndedQuestions.reduce(
                          (sum, question) => sum + getCommentCount(question, 'positive'),
                          0,
                        )}
                      </td>
                      <td className="px-5 py-4 text-center text-sm font-semibold text-foreground">
                        {activeDataset.openEndedQuestions.reduce(
                          (sum, question) => sum + getCommentCount(question, 'neutral'),
                          0,
                        )}
                      </td>
                      <td className="px-5 py-4 text-center text-sm font-semibold text-foreground">
                        {activeDataset.openEndedQuestions.reduce(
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
                      {formatScore(activeDataset.numericalAverage)}
                    </td>
                    <td className="px-5 py-4 text-sm font-semibold text-foreground">
                      {getRatingLabel(activeDataset.numericalAverage)}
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
                      {formatScore(activeDataset.finalOverallAverage)}
                    </td>
                    <td className="px-5 py-4 text-lg font-semibold text-primary">
                      {getRatingLabel(activeDataset.finalOverallAverage)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </section>

        <DetailedCommentsModal
          open={commentsModalOpen}
          onOpenChange={setCommentsModalOpen}
          questions={activeDataset.openEndedQuestions}
          filterState={questionFilterState}
          onFilterChange={handleQuestionFilterChange}
          onExport={handleExportReport}
        />
      </div>
    )
  }

  return viewMode === 'directory' ? renderDirectoryView() : renderReportView()
}
