import { useState, type JSX } from 'react'
import { useQuery } from '@tanstack/react-query'

import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/select-field'
import {
  AnalysisCriterionScoresTable,
  AnalysisMetricCard,
  AnalysisMetricGrid,
  AnalysisQualitativeResponsesTable,
  AnalysisSectionCard,
  AnalysisSubjectResultsTable,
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
import {
  redirectToReportCenter,
  toReportCenterAcademicYear,
  toReportCenterEvaluationSource,
  toReportCenterPeriod,
  toReportCenterSemester,
} from '@/features/evaluations/shared/report-center-prefill'
import {
  facultyAnalysisDetailQueryOptions,
  facultyAnalysisSummaryQueryOptions,
} from '@/hooks/useEvaluationAnalysis'

export default function FacultyEvaluationInsightsPage(): JSX.Element {
  const [evaluatorSource, setEvaluatorSource] =
    useState<AnalysisResultUiEvaluatorSource>('combined')

  const summaryQuery = useQuery(
    facultyAnalysisSummaryQueryOptions({
      evaluatorSource: toAnalysisApiEvaluatorSource(evaluatorSource),
    }),
  )
  const detailQuery = useQuery(
    facultyAnalysisDetailQueryOptions({
      evaluatorSource: toAnalysisApiEvaluatorSource(evaluatorSource),
    }),
  )

  const response = summaryQuery.data
  const detail = detailQuery.data
  const activeError = summaryQuery.error ?? detailQuery.error

  function handleOpenReportCenter(): void {
    if (!response) {
      return
    }

    redirectToReportCenter({
      reportType: 'summary',
      scope: 'self',
      academicYear: toReportCenterAcademicYear(response.period.school_year_label ?? ''),
      semester: toReportCenterSemester(response.period.semester ?? ''),
      period: toReportCenterPeriod(response.period.assessment_period ?? ''),
      evaluationSource: toReportCenterEvaluationSource(evaluatorSource),
      facultyName: response.scope.faculty_name,
      origin: 'evaluation_result',
    })
  }

  return (
    <section className="space-y-6">
      <PageSectionIntro
        eyebrow="Evaluation Analytics"
        title="Evaluation Result"
        description="Inspect the retained faculty analysis detail records behind your current evaluation summary."
        actions={
          <>
            <SelectField
              label="Evaluation Source"
              options={ANALYSIS_UI_EVALUATOR_SOURCE_OPTIONS}
              value={evaluatorSource}
              onValueChange={(value) =>
                setEvaluatorSource(value as AnalysisResultUiEvaluatorSource)
              }
              className="w-full min-w-0 sm:w-56"
            />
            <Button
              type="button"
              variant="outline"
              onClick={handleOpenReportCenter}
              disabled={!response}
            >
              Open Reports Center
            </Button>
          </>
        }
      />

      {summaryQuery.isPending || detailQuery.isPending ? (
        <AnalysisLoadingState label="Loading the faculty summary and detail analysis records." />
      ) : null}

      {activeError ? (
        <AnalysisSurfaceState
          title="We couldn’t load your evaluation detail"
          description={resolveAnalysisErrorMessage(
            activeError,
            'Try again after confirming the analysis results API is reachable.',
          )}
          tone="error"
        />
      ) : null}

      {response?.incomplete_result_warning.has_warning ? (
        <AnalysisWarningState
          title="This detail view reflects a partial run"
          description="At least one batch failed during the latest analysis run, so treat the qualitative detail as incomplete until an admin reruns the pipeline."
        />
      ) : null}

      {response?.empty_state.is_empty ? (
        <AnalysisSurfaceState
          title="No faculty analysis detail is available yet"
          description={formatAnalysisEmptyStateReason(response.empty_state.reason)}
        />
      ) : null}

      {response && detail && !response.empty_state.is_empty ? (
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
              label="Qualitative responses"
              value={detail.collections.qualitative_responses.length}
              hint={`${detail.collections.subject_results.length} subject-level rows`}
            />
          </AnalysisMetricGrid>

          <div className="grid gap-5 xl:grid-cols-[0.95fr_1.05fr]">
            <AnalysisSectionCard
              title="Criterion overview"
              description="The same criterion averages surfaced in the summary endpoint are repeated here for context."
            >
              <AnalysisCriterionScoresTable criteria={response.collections.criterion_scores} />
            </AnalysisSectionCard>

            <AnalysisSectionCard
              title="Subject results"
              description="Subject-level rows remain backend-native and quantitative-first in this phase."
            >
              <AnalysisSubjectResultsTable subjects={detail.collections.subject_results} />
            </AnalysisSectionCard>
          </div>

          <AnalysisSectionCard
            title="Qualitative responses"
            description="Each row reflects one retained qualitative response, including fallback and low-confidence flags."
          >
            <AnalysisQualitativeResponsesTable
              responses={detail.collections.qualitative_responses}
            />
          </AnalysisSectionCard>
        </>
      ) : null}
    </section>
  )
}
