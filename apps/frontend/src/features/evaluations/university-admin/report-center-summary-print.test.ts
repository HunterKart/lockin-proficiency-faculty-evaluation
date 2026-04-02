import { describe, expect, it } from 'vitest'

import { buildReportCenterSummaryPrintPayload } from '@/features/evaluations/university-admin/report-center-summary-print'

const sampleSections = [
  {
    title: 'I. Instruction Clarity (40%)',
    questions: [
      {
        prompt: 'Explains concepts clearly.',
        score: 4.7,
        rating: 'Excellent',
      },
      {
        prompt: 'Uses effective learning activities.',
        score: 4.5,
        rating: 'Excellent',
      },
    ],
    averageScore: 4.6,
    averageRating: 'Excellent',
  },
] as const

function buildPayload(
  overrides: Partial<Parameters<typeof buildReportCenterSummaryPrintPayload>[0]> = {},
) {
  return buildReportCenterSummaryPrintPayload({
    title: '2nd Semester AY 2025 - 2026 Final',
    termLine: '2nd Semester AY 2025 - 2026 Final',
    respondentsCount: 141,
    sourceLabel: 'Students',
    subjectLabel: null,
    identityLabel: 'Report Scope',
    identityValue: 'University-wide Evaluation Results',
    identitySubtext: '',
    sections: [...sampleSections],
    evaluationSource: 'students',
    ...overrides,
  })
}

describe('report-center-summary-print', () => {
  it('builds a university summary payload with the supplied title and printable sections', () => {
    const payload = buildPayload()

    expect(payload.title).toBe('2nd Semester AY 2025 - 2026 Final')
    expect(payload.markup).toContain('<title>2nd Semester AY 2025 - 2026 Final</title>')
    expect(payload.markup).toContain('UNIVERSITY OF CEBU LAPU-LAPU AND MANDAUE')
    expect(payload.markup).toContain('Evaluation Report')
    expect(payload.markup).toContain('Section Rating Average')
    expect(payload.markup).toContain('Open-Ended Questions')
    expect(payload.markup).toContain('Evaluation Result')
  })

  it('renders the supplied subject label in printable summary metadata', () => {
    const payload = buildPayload({ subjectLabel: 'Distributed Systems' })

    expect(payload.markup).toContain('<div class="report-meta-label">Subject</div>')
    expect(payload.markup).toContain('<div class="report-meta-value">Distributed Systems</div>')
  })

  it('preserves faculty and department title suffixes in the printable document title', () => {
    const facultyPayload = buildPayload({
      title: '2nd Semester AY 2025 - 2026 Final - Dr.Alexander Y. Bucol',
    })
    const departmentPayload = buildPayload({
      title: '2nd Semester AY 2025 - 2026 Final - College of Computer Studies',
    })

    expect(facultyPayload.markup).toContain(
      '<title>2nd Semester AY 2025 - 2026 Final - Dr.Alexander Y. Bucol</title>',
    )
    expect(departmentPayload.markup).toContain(
      '<title>2nd Semester AY 2025 - 2026 Final - College of Computer Studies</title>',
    )
  })

  it('shows the department-head empty state when open-ended comments are unavailable', () => {
    const payload = buildPayload({
      sourceLabel: 'Dept. Head',
      evaluationSource: 'department_head',
    })

    expect(payload.markup).toContain(
      'Open-ended student comments are not included when source is set to Dept. Head.',
    )
    expect(payload.markup).toContain('<td class="report-cell-score">N/A</td>')
    expect(payload.markup).toContain('Not applicable')
  })
})
