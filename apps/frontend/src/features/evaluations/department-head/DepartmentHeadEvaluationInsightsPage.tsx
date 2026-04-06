import { useState, type JSX } from 'react'
import { useQuery } from '@tanstack/react-query'

import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/select-field'
import {
  AnalysisCriterionScoresTable,
  AnalysisFacultyResultsTable,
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
  formatAnalysisScoreComposition,
  formatAnalysisSentiment,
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
  departmentAnalysisDetailQueryOptions,
  departmentAnalysisSummaryQueryOptions,
  facultyAnalysisDetailQueryOptions,
  facultyAnalysisSummaryQueryOptions,
} from '@/hooks/useEvaluationAnalysis'

type DepartmentHeadScope = 'department' | 'self'

export default function DepartmentHeadEvaluationInsightsPage(): JSX.Element {
  const [scope, setScope] = useState<DepartmentHeadScope>('department')
  const [evaluatorSource, setEvaluatorSource] =
    useState<AnalysisResultUiEvaluatorSource>('combined')

  const selfSummaryQuery = useQuery({
    ...facultyAnalysisSummaryQueryOptions({
      evaluatorSource: toAnalysisApiEvaluatorSource(evaluatorSource),
    }),
    enabled: scope === 'self',
  })
  const selfDetailQuery = useQuery({
    ...facultyAnalysisDetailQueryOptions({
      evaluatorSource: toAnalysisApiEvaluatorSource(evaluatorSource),
    }),
    enabled: scope === 'self',
  })
  const departmentSummaryQuery = useQuery({
    ...departmentAnalysisSummaryQueryOptions({
      evaluatorSource: toAnalysisApiEvaluatorSource(evaluatorSource),
    }),
    enabled: scope === 'department',
  })
  const departmentDetailQuery = useQuery({
    ...departmentAnalysisDetailQueryOptions({
      evaluatorSource: toAnalysisApiEvaluatorSource(evaluatorSource),
    }),
    enabled: scope === 'department',
  })

  const selfSummary = selfSummaryQuery.data
  const selfDetail = selfDetailQuery.data
  const departmentSummary = departmentSummaryQuery.data
  const departmentDetail = departmentDetailQuery.data
  const activeSummaryQuery = scope === 'self' ? selfSummaryQuery : departmentSummaryQuery
  const activeDetailQuery = scope === 'self' ? selfDetailQuery : departmentDetailQuery
  const response = activeSummaryQuery.data
  const activeError = activeSummaryQuery.error ?? activeDetailQuery.error

  function handleOpenReportCenter(): void {
    if (!response) {
      return
    }

    if (scope === 'self' && response.scope.scope === 'faculty') {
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
      return
    }

    if (response.scope.scope === 'department') {
      redirectToReportCenter({
        reportType: 'summary',
        scope: 'department',
        academicYear: toReportCenterAcademicYear(response.period.school_year_label ?? ''),
        semester: toReportCenterSemester(response.period.semester ?? ''),
        period: toReportCenterPeriod(response.period.assessment_period ?? ''),
        evaluationSource: toReportCenterEvaluationSource(evaluatorSource),
        departmentName: response.scope.department_name,
        origin: 'evaluation_result',
      })
    }
  }

  return (
    <section className="space-y-6">
      <PageSectionIntro
        eyebrow="Evaluation Analytics"
        title="Evaluation Result"
        description="Inspect the department aggregate or your own faculty detail using the frozen analysis results contract."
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

      {activeSummaryQuery.isPending || activeDetailQuery.isPending ? (
        <AnalysisLoadingState label="Loading the selected analysis scope." />
      ) : null}

      {activeError ? (
        <AnalysisSurfaceState
          title="We couldn’t load this evaluation detail"
          description={resolveAnalysisErrorMessage(
            activeError,
            'Try again after confirming the selected scope is available to your department-head account.',
          )}
          tone="error"
        />
      ) : null}

      {response?.incomplete_result_warning.has_warning ? (
        <AnalysisWarningState
          title="This detail view reflects a partial run"
          description="The latest analysis run for this slice completed with partial output. Treat the detail as advisory until an admin reviews the run."
        />
      ) : null}

      {response?.empty_state.is_empty ? (
        <AnalysisSurfaceState
          title="No analysis detail is available for this scope"
          description={formatAnalysisEmptyStateReason(response.empty_state.reason)}
        />
      ) : null}

      {selfSummary &&
      selfDetail &&
      scope === 'self' &&
      !selfSummary.empty_state.is_empty &&
      selfSummary.scope.scope === 'faculty' ? (
        <>
          <AnalysisMetricGrid>
            <AnalysisMetricCard
              label="Overall score"
              value={formatAnalysisNormalizedScore(selfSummary.summary.overall_score)}
              hint={formatAnalysisPeriodLine(selfSummary.period)}
            />
            <AnalysisMetricCard
              label="Quantitative score"
              value={formatAnalysisNormalizedScore(
                selfSummary.summary.quantitative_score_normalized,
              )}
              hint={formatAnalysisScoreComposition(selfSummary.summary.score_composition)}
            />
            <AnalysisMetricCard
              label="Qualitative score"
              value={formatAnalysisNormalizedScore(selfSummary.summary.qualitative_score)}
              hint={`Dominant sentiment: ${formatAnalysisSentiment(selfSummary.summary.dominant_sentiment)}`}
            />
            <AnalysisMetricCard
              label="Qualitative responses"
              value={selfDetail.collections.qualitative_responses.length}
              hint={`${selfDetail.collections.subject_results.length} subject-level rows`}
            />
          </AnalysisMetricGrid>

          <div className="grid gap-5 xl:grid-cols-[0.95fr_1.05fr]">
            <AnalysisSectionCard title="Criterion overview">
              <AnalysisCriterionScoresTable criteria={selfSummary.collections.criterion_scores} />
            </AnalysisSectionCard>
            <AnalysisSectionCard title="Subject results">
              <AnalysisSubjectResultsTable subjects={selfDetail.collections.subject_results} />
            </AnalysisSectionCard>
          </div>

          <AnalysisSectionCard title="Qualitative responses">
            <AnalysisQualitativeResponsesTable
              responses={selfDetail.collections.qualitative_responses}
            />
          </AnalysisSectionCard>
        </>
      ) : null}

      {departmentSummary &&
      departmentDetail &&
      scope === 'department' &&
      !departmentSummary.empty_state.is_empty &&
      departmentSummary.scope.scope === 'department' ? (
        <>
          <AnalysisMetricGrid>
            <AnalysisMetricCard
              label="Overall department score"
              value={formatAnalysisNormalizedScore(departmentSummary.summary.overall_score)}
              hint={formatAnalysisPeriodLine(departmentSummary.period)}
            />
            <AnalysisMetricCard
              label="Faculty evaluated"
              value={departmentSummary.summary.faculty_evaluated_count}
              hint={`${departmentSummary.summary.faculty_total_count} faculty in scope`}
            />
            <AnalysisMetricCard
              label="Dominant sentiment"
              value={formatAnalysisSentiment(departmentSummary.summary.dominant_sentiment)}
              hint={formatAnalysisScoreComposition(departmentSummary.summary.score_composition)}
            />
            <AnalysisMetricCard
              label="Department"
              value={departmentSummary.scope.department_name}
              hint="Materialized from the normalized department detail endpoint."
            />
          </AnalysisMetricGrid>

          <div className="grid gap-5 xl:grid-cols-[0.9fr_1.1fr]">
            <AnalysisSectionCard title="Criterion overview">
              <AnalysisCriterionScoresTable
                criteria={departmentSummary.collections.criterion_scores}
              />
            </AnalysisSectionCard>
            <AnalysisSectionCard title="Faculty results">
              <AnalysisFacultyResultsTable
                facultyResults={departmentDetail.collections.faculty_results}
              />
            </AnalysisSectionCard>
          </div>
        </>
      ) : null}
    </section>
  )
}
