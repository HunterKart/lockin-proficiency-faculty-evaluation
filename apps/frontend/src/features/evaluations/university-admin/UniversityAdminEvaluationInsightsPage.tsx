import { useEffect, useMemo, useState, type JSX } from 'react'
import { useQuery } from '@tanstack/react-query'

import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { Button } from '@/components/ui/button'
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
import {
  redirectToReportCenter,
  toReportCenterAcademicYear,
  toReportCenterEvaluationSource,
  toReportCenterPeriod,
  toReportCenterSemester,
} from '@/features/evaluations/shared/report-center-prefill'
import {
  universityAnalysisDetailQueryOptions,
  universityAnalysisSummaryQueryOptions,
} from '@/hooks/useEvaluationAnalysis'

const ALL_DEPARTMENTS = 'all'

export default function UniversityAdminEvaluationInsightsPage(): JSX.Element {
  const [evaluatorSource, setEvaluatorSource] =
    useState<AnalysisResultUiEvaluatorSource>('combined')
  const [departmentFilter, setDepartmentFilter] = useState(ALL_DEPARTMENTS)

  const summaryQuery = useQuery(
    universityAnalysisSummaryQueryOptions({
      evaluatorSource: toAnalysisApiEvaluatorSource(evaluatorSource),
    }),
  )
  const detailQuery = useQuery(
    universityAnalysisDetailQueryOptions({
      evaluatorSource: toAnalysisApiEvaluatorSource(evaluatorSource),
    }),
  )

  const response = summaryQuery.data
  const detail = detailQuery.data
  const activeError = summaryQuery.error ?? detailQuery.error

  const departmentOptions = useMemo<SelectFieldOption[]>(
    () => [
      { value: ALL_DEPARTMENTS, label: 'All departments' },
      ...(detail?.collections.department_results ?? []).map((department) => ({
        value: String(department.department_id),
        label: department.department_name,
      })),
    ],
    [detail?.collections.department_results],
  )

  const filteredDepartments = useMemo(() => {
    const departments = detail?.collections.department_results ?? []
    if (departmentFilter === ALL_DEPARTMENTS) {
      return departments
    }
    return departments.filter((department) => String(department.department_id) === departmentFilter)
  }, [departmentFilter, detail?.collections.department_results])

  useEffect(() => {
    if (departmentFilter === ALL_DEPARTMENTS || !detail) {
      return
    }

    const departments = detail.collections.department_results
    const hasSelectedDepartment = departments.some(
      (department) => String(department.department_id) === departmentFilter,
    )

    if (!hasSelectedDepartment) {
      setDepartmentFilter(ALL_DEPARTMENTS)
    }
  }, [departmentFilter, detail])

  const selectedDepartment =
    departmentFilter === ALL_DEPARTMENTS
      ? null
      : (filteredDepartments.find(
          (department) => String(department.department_id) === departmentFilter,
        ) ?? null)

  function handleOpenReportCenter(): void {
    if (!response) {
      return
    }

    redirectToReportCenter({
      reportType: 'summary',
      scope: selectedDepartment ? 'department' : 'university',
      academicYear: toReportCenterAcademicYear(response.period.school_year_label ?? ''),
      semester: toReportCenterSemester(response.period.semester ?? ''),
      period: toReportCenterPeriod(response.period.assessment_period ?? ''),
      evaluationSource: toReportCenterEvaluationSource(evaluatorSource),
      departmentId: selectedDepartment ? String(selectedDepartment.department_id) : undefined,
      departmentName: selectedDepartment?.department_name,
      origin: 'evaluation_result',
    })
  }

  return (
    <section className="space-y-6">
      <PageSectionIntro
        eyebrow="Evaluation Analytics"
        title="Evaluation Result"
        description="Inspect the university aggregate and the backend-native department detail rows available to university-admin consumers in this phase."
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
        <AnalysisLoadingState label="Loading the university analysis summary and detail rows." />
      ) : null}

      {activeError ? (
        <AnalysisSurfaceState
          title="We couldn’t load the university analysis detail"
          description={resolveAnalysisErrorMessage(
            activeError,
            'Try again after confirming the university-admin results endpoints are reachable.',
          )}
          tone="error"
        />
      ) : null}

      {response?.incomplete_result_warning.has_warning ? (
        <AnalysisWarningState
          title="This detail view reflects a partial run"
          description="At least one batch failed during the latest university analysis run, so the department detail below may still be incomplete."
        />
      ) : null}

      {response?.empty_state.is_empty ? (
        <AnalysisSurfaceState
          title="No university analysis detail is available yet"
          description={formatAnalysisEmptyStateReason(response.empty_state.reason)}
        />
      ) : null}

      {response && detail && !response.empty_state.is_empty ? (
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
              title="Department detail rows"
              description="University-admin consumers receive materialized department aggregates in this phase; the screen intentionally avoids placeholder-only report sections."
            >
              <AnalysisDepartmentResultsTable departments={filteredDepartments} />
            </AnalysisSectionCard>
          </div>
        </>
      ) : null}
    </section>
  )
}
