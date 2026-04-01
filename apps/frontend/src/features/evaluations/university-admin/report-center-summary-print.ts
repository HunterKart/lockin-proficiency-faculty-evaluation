export type ReportCenterSummaryPrintPayload = {
  title: string
  markup: string
}

export type ReportCenterSummaryPrintQuestion = {
  prompt: string
  score: number
  rating: string
}

export type ReportCenterSummaryPrintSection = {
  title: string
  questions: ReportCenterSummaryPrintQuestion[]
  averageScore: number
  averageRating: string
}

type EvaluationSource = 'students' | 'department_head' | 'combined'

const DEFAULT_UNIVERSITY_NAME = 'UNIVERSITY OF CEBU LAPU-LAPU AND MANDAUE'

const SUMMARY_RATING_SCALE_LEGEND = [
  { label: 'Excellence', range: '4.20 - 5.00' },
  { label: 'Very Satisfactory', range: '3.40 - 4.19' },
  { label: 'Satisfactory', range: '2.60 - 3.39' },
  { label: 'Not Bad', range: '1.80 - 2.59' },
  { label: 'Need Improvement', range: '1.00 - 1.79' },
] as const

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

function formatScore(value: number): string {
  return value
    .toFixed(2)
    .replace(/\.00$/, '.0')
    .replace(/(\.\d)0$/, '$1')
}

export function buildReportCenterSummaryPrintPayload({
  title,
  termLine,
  respondentsCount,
  sourceLabel,
  subjectLabel,
  identityLabel,
  identityValue,
  identitySubtext,
  sections,
  evaluationSource,
  universityName = DEFAULT_UNIVERSITY_NAME,
}: {
  title: string
  termLine: string
  respondentsCount: number
  sourceLabel: string
  subjectLabel: string | null
  identityLabel: string
  identityValue: string
  identitySubtext: string
  sections: ReportCenterSummaryPrintSection[]
  evaluationSource: EvaluationSource
  universityName?: string
}): ReportCenterSummaryPrintPayload {
  const subjectVisible = subjectLabel !== null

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

  return {
    title,
    markup: `
      <!doctype html>
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>${escapeHtml(title)}</title>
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
              <h1 class="report-university">${escapeHtml(universityName)}</h1>
              <p class="report-term-line">${escapeHtml(termLine)}</p>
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
    `,
  }
}

export function printReportCenterSummaryPayload(payload: ReportCenterSummaryPrintPayload): void {
  if (typeof document === 'undefined' || !document.body) {
    return
  }

  const { title, markup } = payload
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
