import { useEffect, useMemo, useState, type JSX } from 'react'
import { useQuery } from '@tanstack/react-query'

import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { SelectField, type SelectFieldOption } from '@/components/ui/select-field'
import {
  AnalysisCriterionScoresTable,
  AnalysisDepartmentResultsTable,
  AnalysisMetricCard,
  AnalysisMetricGrid,
  AnalysisSectionCard,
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
import { universityAnalysisSummaryQueryOptions } from '@/hooks/useEvaluationAnalysis'

const ALL_DEPARTMENTS = 'all'

export default function UniversityAdminEvaluationResultsDashboard(): JSX.Element {
  const [evaluatorSource, setEvaluatorSource] =
    useState<AnalysisResultUiEvaluatorSource>('combined')
  const [departmentFilter, setDepartmentFilter] = useState(ALL_DEPARTMENTS)

  const summaryQuery = useQuery(
    universityAnalysisSummaryQueryOptions({
      evaluatorSource: toAnalysisApiEvaluatorSource(evaluatorSource),
    }),
  )

  const response = summaryQuery.data

  const departmentOptions = useMemo<SelectFieldOption[]>(
    () => [
      { value: ALL_DEPARTMENTS, label: 'All departments' },
      ...(response?.collections.department_results_preview ?? []).map((department) => ({
        value: String(department.department_id),
        label: department.department_name,
      })),
    ],
    [response?.collections.department_results_preview],
  )

  const filteredDepartments = useMemo(() => {
    const departments = response?.collections.department_results_preview ?? []
    if (departmentFilter === ALL_DEPARTMENTS) {
      return departments
    }
    return departments.filter((department) => String(department.department_id) === departmentFilter)
  }, [departmentFilter, response?.collections.department_results_preview])

  useEffect(() => {
    if (departmentFilter === ALL_DEPARTMENTS || !response) {
      return
    }

    const departments = response.collections.department_results_preview
    const hasSelectedDepartment = departments.some(
      (department) => String(department.department_id) === departmentFilter,
    )

    if (!hasSelectedDepartment) {
      setDepartmentFilter(ALL_DEPARTMENTS)
    }
  }, [departmentFilter, response])

  const selectedDepartment =
    departmentFilter === ALL_DEPARTMENTS
      ? null
      : (filteredDepartments.find(
          (department) => String(department.department_id) === departmentFilter,
        ) ?? null)

  return (
    <section className="space-y-6">
      <PageSectionIntro
        eyebrow="Evaluation Analytics"
        title="Evaluation Results"
        description="Review the university-wide analysis summary and the backend-native department rollups available to university admins."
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
            <SelectField
              label="Department"
              options={departmentOptions}
              value={departmentFilter}
              onValueChange={setDepartmentFilter}
              className="w-full min-w-0 sm:w-64"
            />
          </>
        }
      />

      {summaryQuery.isPending ? (
        <AnalysisLoadingState label="Loading the university analysis summary." />
      ) : null}

      {summaryQuery.isError ? (
        <AnalysisSurfaceState
          title="We couldn’t load the university analysis summary"
          description={resolveAnalysisErrorMessage(
            summaryQuery.error,
            'Try again after confirming the analysis pipeline is enabled and your university-admin session is active.',
          )}
          tone="error"
        />
      ) : null}

      {response?.incomplete_result_warning.has_warning ? (
        <AnalysisWarningState
          title="These results may be incomplete"
          description="The latest university analysis run completed with partial output. Department rollups below may still be missing failed-batch data."
        />
      ) : null}

      {response?.empty_state.is_empty ? (
        <AnalysisSurfaceState
          title="No university analysis results are available yet"
          description={formatAnalysisEmptyStateReason(response.empty_state.reason)}
        />
      ) : null}

      {response && !response.empty_state.is_empty ? (
        <>
          <AnalysisMetricGrid>
            <AnalysisMetricCard
              label="Overall university score"
              value={formatAnalysisNormalizedScore(response.summary.overall_score)}
              hint={formatAnalysisPeriodLine(response.period)}
            />
            <AnalysisMetricCard
              label="Departments evaluated"
              value={response.summary.departments_evaluated_count}
              hint={`${response.summary.departments_total_count} departments in scope`}
            />
            <AnalysisMetricCard
              label="Faculty evaluated"
              value={response.summary.total_faculty_evaluated}
              hint={formatAnalysisScoreComposition(response.summary.score_composition)}
            />
            <AnalysisMetricCard
              label="Dominant sentiment"
              value={formatAnalysisSentiment(response.summary.dominant_sentiment)}
              hint="Materialized from the university summary endpoint."
            />
          </AnalysisMetricGrid>

          {selectedDepartment ? (
            <AnalysisMetricGrid className="xl:grid-cols-3">
              <AnalysisMetricCard
                label="Selected department"
                value={selectedDepartment.department_name}
                hint={`Department ID ${selectedDepartment.department_id}`}
              />
              <AnalysisMetricCard
                label="Department score"
                value={formatAnalysisNormalizedScore(selectedDepartment.overall_score)}
                hint={formatAnalysisSentiment(selectedDepartment.dominant_sentiment)}
              />
              <AnalysisMetricCard
                label="Faculty evaluated"
                value={selectedDepartment.faculty_evaluated_count}
                hint={`${selectedDepartment.faculty_total_count} faculty total`}
              />
            </AnalysisMetricGrid>
          ) : null}

          <div className="grid gap-5 xl:grid-cols-[0.9fr_1.1fr]">
            <AnalysisSectionCard title="Criterion overview">
              <AnalysisCriterionScoresTable criteria={response.collections.criterion_scores} />
            </AnalysisSectionCard>
            <AnalysisSectionCard
              title="Department rollups"
              description="The department list uses backend identifiers directly instead of the old local placeholder keys."
            >
              <AnalysisDepartmentResultsTable departments={filteredDepartments} />
            </AnalysisSectionCard>
          </div>
        </>
      ) : null}
    </section>
  )
}
