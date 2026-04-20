import type { JSX, ReactNode } from 'react'

import type {
  CriterionScoreItem,
  DepartmentFacultyResultItem,
  FacultyQualitativeResponseItem,
  FacultySubjectScoreItem,
  KeywordSummaryItem,
  SentimentDistributionItem,
  UniversityDepartmentResultItem,
} from '@/api/evaluations/analysis'
import { OperationalDataEmptyState } from '@/components/common/OperationalDataEmptyState'
import {
  formatAnalysisCount,
  formatAnalysisNormalizedScore,
  formatAnalysisScore,
  formatAnalysisScoreComposition,
  formatAnalysisSentiment,
} from '@/features/evaluations/shared/analysis-contract'
import { cn } from '@/lib/utils'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

type AnalysisMetricCardProps = {
  label: string
  value: ReactNode
  hint?: ReactNode
}

export function AnalysisMetricGrid({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}): JSX.Element {
  return <div className={cn('grid gap-4 md:grid-cols-2 xl:grid-cols-4', className)}>{children}</div>
}

export function AnalysisMetricCard({ label, value, hint }: AnalysisMetricCardProps): JSX.Element {
  return (
    <article className="rounded-xl border border-border bg-card px-5 py-4 shadow-sm">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-foreground">{value}</p>
      {hint ? <p className="mt-2 text-sm leading-6 text-muted-foreground">{hint}</p> : null}
    </article>
  )
}

export function AnalysisSectionCard({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children: ReactNode
}): JSX.Element {
  return (
    <section className="rounded-xl border border-border bg-card px-5 py-5 shadow-sm">
      <div className="space-y-1">
        <h3 className="text-lg font-semibold text-foreground">{title}</h3>
        {description ? (
          <p className="text-sm leading-6 text-muted-foreground">{description}</p>
        ) : null}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  )
}

export function AnalysisCriterionScoresTable({
  criteria,
}: {
  criteria: CriterionScoreItem[]
}): JSX.Element {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Criterion</TableHead>
          <TableHead className="w-32 text-right">Average</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {criteria.map((criterion) => (
          <TableRow key={criterion.criterion_id}>
            <TableCell>
              {criterion.criterion_title ?? `Criterion ${criterion.criterion_id}`}
            </TableCell>
            <TableCell className="text-right font-medium">
              {formatAnalysisScore(criterion.average_score)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

export function AnalysisKeywordList({ keywords }: { keywords: KeywordSummaryItem[] }): JSX.Element {
  if (keywords.length === 0) {
    return (
      <OperationalDataEmptyState
        title="No keywords available yet"
        description="No meaningful recurring keywords are available for this selection."
        className="max-w-none gap-2 px-4 py-8"
      />
    )
  }

  return (
    <ul className="space-y-2">
      {keywords.map((keyword) => (
        <li
          key={keyword.normalized_keyphrase}
          className="flex items-center justify-between gap-3 rounded-lg border border-border/70 px-3.5 py-3"
        >
          <div>
            <p className="text-sm font-medium text-foreground">{keyword.normalized_keyphrase}</p>
            <p className="text-xs text-muted-foreground">
              {formatAnalysisSentiment(keyword.sentiment_label)}
            </p>
          </div>
          <p className="text-sm font-semibold text-foreground">
            {formatAnalysisCount(keyword.frequency)}
          </p>
        </li>
      ))}
    </ul>
  )
}

export function AnalysisSentimentList({
  sentiments,
}: {
  sentiments: SentimentDistributionItem[]
}): JSX.Element {
  return (
    <ul className="space-y-2">
      {sentiments.map((sentiment) => (
        <li key={sentiment.label} className="rounded-lg border border-border/70 px-3.5 py-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-foreground">
              {formatAnalysisSentiment(sentiment.label)}
            </p>
            <p className="text-sm font-semibold text-foreground">
              {formatAnalysisCount(sentiment.count)}
            </p>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {sentiment.percentage.toFixed(1)}% of analyzed responses
          </p>
        </li>
      ))}
    </ul>
  )
}

export function AnalysisFacultyResultsTable({
  facultyResults,
}: {
  facultyResults: DepartmentFacultyResultItem[]
}): JSX.Element {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Faculty</TableHead>
          <TableHead className="w-28 text-right">Overall</TableHead>
          <TableHead className="w-36 text-right">Quantitative</TableHead>
          <TableHead className="w-36 text-right">Qualitative</TableHead>
          <TableHead className="w-36">Sentiment</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {facultyResults.map((faculty) => (
          <TableRow key={faculty.faculty_id}>
            <TableCell>
              <div className="space-y-1">
                <p className="font-medium text-foreground">{faculty.faculty_name}</p>
                <p className="text-xs text-muted-foreground">
                  {formatAnalysisScoreComposition(faculty.score_composition)}
                </p>
              </div>
            </TableCell>
            <TableCell className="text-right">
              {formatAnalysisNormalizedScore(faculty.overall_score)}
            </TableCell>
            <TableCell className="text-right">
              {formatAnalysisNormalizedScore(faculty.quantitative_score_normalized)}
            </TableCell>
            <TableCell className="text-right">
              {formatAnalysisNormalizedScore(faculty.qualitative_score)}
            </TableCell>
            <TableCell>
              <div className="space-y-1">
                <p className="text-sm text-foreground">
                  {formatAnalysisSentiment(faculty.dominant_sentiment)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatAnalysisCount(faculty.low_confidence_response_count)} low-confidence
                  responses
                </p>
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

export function AnalysisDepartmentResultsTable({
  departments,
}: {
  departments: UniversityDepartmentResultItem[]
}): JSX.Element {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Department</TableHead>
          <TableHead className="w-28 text-right">Overall</TableHead>
          <TableHead className="w-36 text-right">Faculty evaluated</TableHead>
          <TableHead className="w-36 text-right">Faculty total</TableHead>
          <TableHead className="w-32">Sentiment</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {departments.map((department) => (
          <TableRow key={department.department_id}>
            <TableCell>
              <div className="space-y-1">
                <p className="font-medium text-foreground">{department.department_name}</p>
                <p className="text-xs text-muted-foreground">
                  {formatAnalysisScoreComposition(department.score_composition)}
                </p>
              </div>
            </TableCell>
            <TableCell className="text-right">
              {formatAnalysisNormalizedScore(department.overall_score)}
            </TableCell>
            <TableCell className="text-right">
              {formatAnalysisCount(department.faculty_evaluated_count)}
            </TableCell>
            <TableCell className="text-right">
              {formatAnalysisCount(department.faculty_total_count)}
            </TableCell>
            <TableCell>{formatAnalysisSentiment(department.dominant_sentiment)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

export function AnalysisSubjectResultsTable({
  subjects,
}: {
  subjects: FacultySubjectScoreItem[]
}): JSX.Element {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Subject</TableHead>
          <TableHead className="w-28 text-right">Overall</TableHead>
          <TableHead className="w-36 text-right">Quantitative</TableHead>
          <TableHead className="w-40">Composition</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {subjects.map((subject) => (
          <TableRow key={subject.subject_id}>
            <TableCell>
              <div className="space-y-1">
                <p className="font-medium text-foreground">{subject.subject_name}</p>
                {subject.subject_code ? (
                  <p className="text-xs text-muted-foreground">{subject.subject_code}</p>
                ) : null}
              </div>
            </TableCell>
            <TableCell className="text-right">
              {formatAnalysisNormalizedScore(subject.overall_score)}
            </TableCell>
            <TableCell className="text-right">
              {formatAnalysisNormalizedScore(subject.quantitative_score_normalized)}
            </TableCell>
            <TableCell>{formatAnalysisScoreComposition(subject.score_composition)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

export function AnalysisQualitativeResponsesTable({
  responses,
}: {
  responses: FacultyQualitativeResponseItem[]
}): JSX.Element {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Response</TableHead>
          <TableHead className="w-32">Evaluator</TableHead>
          <TableHead className="w-32">Sentiment</TableHead>
          <TableHead className="w-36 text-right">Score</TableHead>
          <TableHead className="w-40">Keyphrases</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {responses.map((response) => (
          <TableRow key={response.analysis_response_id}>
            <TableCell>
              <div className="space-y-1">
                <p className="font-medium text-foreground">
                  Response #{response.analysis_response_id}
                </p>
                <p className="text-xs text-muted-foreground">
                  Source: {response.analysis_source.replace(/_/g, ' ')}
                  {response.low_confidence ? ' · Low confidence' : ''}
                  {response.skipped && response.skip_reason
                    ? ` · ${response.skip_reason.replace(/_/g, ' ')}`
                    : ''}
                </p>
              </div>
            </TableCell>
            <TableCell>
              {response.evaluator_role === 'department_head' ? 'Dept. Head' : 'Student'}
            </TableCell>
            <TableCell>{formatAnalysisSentiment(response.sentiment_label)}</TableCell>
            <TableCell className="text-right">
              {formatAnalysisNormalizedScore(response.qualitative_score)}
            </TableCell>
            <TableCell>
              <p className="text-sm text-foreground">
                {response.keyphrases.length > 0
                  ? response.keyphrases
                      .map(
                        (keyphrase) => keyphrase.normalized_keyphrase ?? keyphrase.keyphrase_text,
                      )
                      .join(', ')
                  : '—'}
              </p>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
