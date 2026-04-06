import { useState, type JSX } from 'react'
import { useQuery } from '@tanstack/react-query'

import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { SelectField } from '@/components/ui/select-field'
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
  formatAnalysisSentiment,
  formatAnalysisScoreComposition,
  resolveAnalysisErrorMessage,
  toAnalysisApiEvaluatorSource,
  type AnalysisResultUiEvaluatorSource,
} from '@/features/evaluations/shared/analysis-contract'
import { facultyAnalysisSummaryQueryOptions } from '@/hooks/useEvaluationAnalysis'

export default function FacultyEvaluationResultsDashboard(): JSX.Element {
  const [evaluatorSource, setEvaluatorSource] =
    useState<AnalysisResultUiEvaluatorSource>('combined')

  const summaryQuery = useQuery(
    facultyAnalysisSummaryQueryOptions({
      evaluatorSource: toAnalysisApiEvaluatorSource(evaluatorSource),
    }),
  )

  const response = summaryQuery.data

  return (
    <section className="space-y-6">
      <PageSectionIntro
        eyebrow="Evaluation Analytics"
        title="Evaluation Results"
        description="Review the latest materialized analysis results available to your faculty account."
        actions={
          <SelectField
            label="Evaluation Source"
            options={ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS}
            value={evaluatorSource}
            onValueChange={(value) => setEvaluatorSource(value as AnalysisResultUiEvaluatorSource)}
            className="w-full min-w-0 sm:w-56"
          />
        }
      />

      {summaryQuery.isPending ? (
        <AnalysisLoadingState label="Loading your latest faculty analysis summary." />
      ) : null}

      {summaryQuery.isError ? (
        <AnalysisSurfaceState
          title="We couldn’t load your evaluation results"
          description={resolveAnalysisErrorMessage(
            summaryQuery.error,
            'Try again after confirming the analysis pipeline is enabled for your environment.',
          )}
          tone="error"
        />
      ) : null}

      {response?.incomplete_result_warning.has_warning ? (
        <AnalysisWarningState
          title="These results may be incomplete"
          description="The latest analysis run for this period finished with partial output. Treat the summary as advisory until an admin reviews the run."
        />
      ) : null}

      {response?.empty_state.is_empty ? (
        <AnalysisSurfaceState
          title="No faculty results available yet"
          description={formatAnalysisEmptyStateReason(response.empty_state.reason)}
        />
      ) : null}

      {response && !response.empty_state.is_empty ? (
        <>
          <AnalysisMetricGrid>
            <AnalysisMetricCard
              label="Overall score"
              value={formatAnalysisNormalizedScore(response.summary.overall_score)}
              hint={formatAnalysisPeriodLine(response.period)}
            />
            <AnalysisMetricCard
              label="Quantitative score"
              value={formatAnalysisNormalizedScore(response.summary.quantitative_score_normalized)}
              hint={formatAnalysisScoreComposition(response.summary.score_composition)}
            />
            <AnalysisMetricCard
              label="Qualitative score"
              value={formatAnalysisNormalizedScore(response.summary.qualitative_score)}
              hint={`Dominant sentiment: ${formatAnalysisSentiment(response.summary.dominant_sentiment)}`}
            />
            <AnalysisMetricCard
              label="Low-confidence responses"
              value={response.summary.low_confidence_response_count}
              hint={
                response.summary.partial_fallback
                  ? 'Primary fallback was used for at least one response.'
                  : 'No primary fallback recorded for this slice.'
              }
            />
          </AnalysisMetricGrid>

          <div className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
            <AnalysisSectionCard
              title="Criterion averages"
              description="The normalized criterion scores in the frozen summary contract."
            >
              <AnalysisCriterionScoresTable criteria={response.collections.criterion_scores} />
            </AnalysisSectionCard>

            <AnalysisSectionCard
              title="Sentiment distribution"
              description="Counts are derived from retained qualitative responses for the selected source."
            >
              <AnalysisSentimentList sentiments={response.collections.sentiment_distribution} />
            </AnalysisSectionCard>
          </div>

          <AnalysisSectionCard
            title="Keyword summary"
            description="The highest-frequency normalized keyphrases returned by the current analysis run."
          >
            <AnalysisKeywordList keywords={response.collections.keyword_summary} />
          </AnalysisSectionCard>
        </>
      ) : null}
    </section>
  )
}
