import { useState, type JSX } from 'react'
import { useQuery } from '@tanstack/react-query'

import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/select-field'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  AnalysisCriterionScoresTable,
  AnalysisKeywordList,
  AnalysisMetricCard,
  AnalysisMetricGrid,
  AnalysisSectionCard,
  AnalysisSentimentList,
} from '@/features/evaluations/shared/AnalysisResultSections'
import {
  AnalysisLoadingState,
  AnalysisSurfaceState,
  AnalysisWarningState,
} from '@/features/evaluations/shared/AnalysisSurfaceState'
import {
  ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS,
  formatAnalysisEmptyStateReason,
  formatAnalysisNormalizedScore,
  formatAnalysisPeriodLine,
  formatAnalysisScoreComposition,
  formatAnalysisSentiment,
  resolveAnalysisErrorMessage,
  toAnalysisApiEvaluatorSource,
  type AnalysisResultUiEvaluatorSource,
} from '@/features/evaluations/shared/analysis-contract'
import {
  departmentAnalysisSummaryQueryOptions,
  facultyAnalysisSummaryQueryOptions,
} from '@/hooks/useEvaluationAnalysis'

type DepartmentHeadScope = 'department' | 'self'

export default function DepartmentHeadEvaluationResultsDashboard(): JSX.Element {
  const [scope, setScope] = useState<DepartmentHeadScope>('department')
  const [evaluatorSource, setEvaluatorSource] =
    useState<AnalysisResultUiEvaluatorSource>('combined')

  const selfQuery = useQuery({
    ...facultyAnalysisSummaryQueryOptions({
      evaluatorSource: toAnalysisApiEvaluatorSource(evaluatorSource),
    }),
    enabled: scope === 'self',
  })
  const departmentQuery = useQuery({
    ...departmentAnalysisSummaryQueryOptions({
      evaluatorSource: toAnalysisApiEvaluatorSource(evaluatorSource),
    }),
    enabled: scope === 'department',
  })

  const selfResponse = selfQuery.data
  const departmentResponse = departmentQuery.data
  const activeQuery = scope === 'self' ? selfQuery : departmentQuery
  const response = activeQuery.data

  return (
    <section className="space-y-6">
      <PageSectionIntro
        eyebrow="Evaluation Analytics"
        title="Evaluation Results"
        description="Switch between your department aggregate and your personal faculty analysis summary without depending on placeholder dashboards."
        actions={
          <>
            <div className="inline-flex rounded-lg border border-border bg-card p-1 shadow-sm">
              <Button
                type="button"
                variant={scope === 'department' ? 'default' : 'ghost'}
                className="px-3"
                onClick={() => setScope('department')}
              >
                Department
              </Button>
              <Button
                type="button"
                variant={scope === 'self' ? 'default' : 'ghost'}
                className="px-3"
                onClick={() => setScope('self')}
              >
                Self
              </Button>
            </div>
            <SelectField
              label="Evaluation Source"
              options={ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS}
              value={evaluatorSource}
              onValueChange={(value) =>
                setEvaluatorSource(value as AnalysisResultUiEvaluatorSource)
              }
              className="w-full min-w-0 sm:w-56"
            />
          </>
        }
      />

      {activeQuery.isPending ? (
        <AnalysisLoadingState
          label={
            scope === 'department'
              ? 'Loading the department analysis summary.'
              : 'Loading your faculty analysis summary.'
          }
        />
      ) : null}

      {activeQuery.isError ? (
        <AnalysisSurfaceState
          title="We couldn’t load these evaluation results"
          description={resolveAnalysisErrorMessage(
            activeQuery.error,
            'Try again after confirming the selected analysis scope is available to your account.',
          )}
          tone="error"
        />
      ) : null}

      {response?.incomplete_result_warning.has_warning ? (
        <AnalysisWarningState
          title="These results may be incomplete"
          description="The latest analysis run for this slice completed with partial output. Treat the aggregate as advisory until the run is reviewed."
        />
      ) : null}

      {response?.empty_state.is_empty ? (
        <AnalysisSurfaceState
          title="No analysis results are available for this scope"
          description={formatAnalysisEmptyStateReason(response.empty_state.reason)}
        />
      ) : null}

      {selfResponse && scope === 'self' && !selfResponse.empty_state.is_empty ? (
        <>
          <AnalysisMetricGrid>
            <AnalysisMetricCard
              label="Overall score"
              value={formatAnalysisNormalizedScore(selfResponse.summary.overall_score)}
              hint={formatAnalysisPeriodLine(selfResponse.period)}
            />
            <AnalysisMetricCard
              label="Quantitative score"
              value={formatAnalysisNormalizedScore(
                selfResponse.summary.quantitative_score_normalized,
              )}
              hint={formatAnalysisScoreComposition(selfResponse.summary.score_composition)}
            />
            <AnalysisMetricCard
              label="Qualitative score"
              value={formatAnalysisNormalizedScore(selfResponse.summary.qualitative_score)}
              hint={`Dominant sentiment: ${formatAnalysisSentiment(selfResponse.summary.dominant_sentiment)}`}
            />
            <AnalysisMetricCard
              label="Low-confidence responses"
              value={selfResponse.summary.low_confidence_response_count}
              hint={
                selfResponse.summary.partial_fallback
                  ? 'Primary fallback was used on at least one response.'
                  : 'No primary fallback recorded for this slice.'
              }
            />
          </AnalysisMetricGrid>

          <div className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
            <AnalysisSectionCard title="Criterion averages">
              <AnalysisCriterionScoresTable criteria={selfResponse.collections.criterion_scores} />
            </AnalysisSectionCard>
            <AnalysisSectionCard title="Sentiment distribution">
              <AnalysisSentimentList sentiments={selfResponse.collections.sentiment_distribution} />
            </AnalysisSectionCard>
          </div>

          <AnalysisSectionCard title="Keyword summary">
            <AnalysisKeywordList keywords={selfResponse.collections.keyword_summary} />
          </AnalysisSectionCard>
        </>
      ) : null}

      {departmentResponse && scope === 'department' && !departmentResponse.empty_state.is_empty ? (
        <>
          <AnalysisMetricGrid>
            <AnalysisMetricCard
              label="Overall department score"
              value={formatAnalysisNormalizedScore(departmentResponse.summary.overall_score)}
              hint={formatAnalysisPeriodLine(departmentResponse.period)}
            />
            <AnalysisMetricCard
              label="Faculty evaluated"
              value={departmentResponse.summary.faculty_evaluated_count}
              hint={`${departmentResponse.summary.faculty_total_count} faculty in scope`}
            />
            <AnalysisMetricCard
              label="Dominant sentiment"
              value={formatAnalysisSentiment(departmentResponse.summary.dominant_sentiment)}
              hint={formatAnalysisScoreComposition(departmentResponse.summary.score_composition)}
            />
            <AnalysisMetricCard
              label="Department"
              value={departmentResponse.scope.department_name}
              hint="Materialized from the normalized department summary endpoint."
            />
          </AnalysisMetricGrid>

          <AnalysisSectionCard
            title="Criterion averages"
            description="Department-level normalized criterion scores for the selected evaluator source."
          >
            <AnalysisCriterionScoresTable
              criteria={departmentResponse.collections.criterion_scores}
            />
          </AnalysisSectionCard>

          <AnalysisSectionCard
            title="Faculty preview"
            description="The preview rows come from the backend-native department summary contract."
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Faculty</TableHead>
                  <TableHead className="w-28 text-right">Overall</TableHead>
                  <TableHead className="w-32">Sentiment</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {departmentResponse.collections.faculty_results_preview.map((faculty) => (
                  <TableRow key={faculty.faculty_id}>
                    <TableCell>{faculty.faculty_name}</TableCell>
                    <TableCell className="text-right">
                      {formatAnalysisNormalizedScore(faculty.overall_score)}
                    </TableCell>
                    <TableCell>{formatAnalysisSentiment(faculty.dominant_sentiment)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </AnalysisSectionCard>
        </>
      ) : null}
    </section>
  )
}
