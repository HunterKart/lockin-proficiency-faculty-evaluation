import { Suspense, lazy, type JSX } from 'react'

import type { RoleName } from '@/api/auth'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'

const AssignmentPage = lazy(() => import('@/features/evaluations/admin/AssignmentPage'))
const AnalysisRunManagementPage = lazy(
  () => import('@/features/evaluations/admin/AnalysisRunManagementPage'),
)
const FlaggedEvaluationsPage = lazy(
  () => import('@/features/evaluations/admin/FlaggedEvaluationsPage'),
)
const TemplatesPage = lazy(() => import('@/features/evaluations/admin/TemplatesPage'))
const DepartmentHeadDashboard = lazy(
  () => import('@/features/evaluations/department-head/DepartmentHeadDashboard'),
)
const DepartmentHeadEvaluationHistory = lazy(
  () => import('@/features/evaluations/department-head/EvaluationHistory'),
)
const StudentEvaluationHistory = lazy(
  () => import('@/features/evaluations/student/EvaluationHistory'),
)

export type EvaluationViewId =
  | 'evaluation_form'
  | 'evaluation_assignment'
  | 'analysis_runs'
  | 'flagged_evaluations'
  | 'evaluate_faculty'
  | 'evaluation_history'
  | 'evaluation_insights'
  | 'faculty_directory'
  | 'performance_trends'
  | 'ai_suggestions'
  | 'reports_center'

type EvaluationViewConfig = {
  title: string
  description: string
  hint?: string
  allowedRoles?: RoleName[]
}

const analyticsViews: ReadonlySet<EvaluationViewId> = new Set([
  'evaluation_insights',
  'faculty_directory',
  'performance_trends',
  'ai_suggestions',
  'reports_center',
])

const managementViews: ReadonlySet<EvaluationViewId> = new Set([
  'evaluation_form',
  'evaluation_assignment',
  'analysis_runs',
  'flagged_evaluations',
])

const evaluationViewRegistry: Record<EvaluationViewId, EvaluationViewConfig> = {
  evaluation_form: {
    title: 'Evaluation Form Builder',
    description:
      'Create and refine Likert + qualitative questions for each evaluator role before activating assignments.',
    hint: 'Templates become read-only once attached to an active evaluation period.',
  },
  evaluation_assignment: {
    title: 'Evaluation Assignments',
    description:
      'Schedule templates across academic terms, control evaluator windows, and preview template usage.',
    hint: 'Assignments enforce template overlap and evaluator minimum rules per spec FR-020.',
    allowedRoles: ['university_admin'],
  },
  analysis_runs: {
    title: 'Analysis Runs',
    description:
      'Inspect analysis run status, review partial or failed processing, and rerun the pipeline when the backend allows it.',
    allowedRoles: ['university_admin'],
  },
  flagged_evaluations: {
    title: 'Flagged Evaluations',
    description:
      'Monitor integrity nudges (low variance, empty qualitative answers, recycled responses) requiring review.',
    allowedRoles: ['university_admin'],
  },
  evaluate_faculty: {
    title: 'Faculty Evaluations',
    description:
      'View your pending evaluator tasks, launch the guided form, and submit once per faculty/subject pairing.',
    hint: 'Reminders and countdown timers will surface according to the evaluation window settings.',
    allowedRoles: ['department_head'],
  },
  evaluation_history: {
    title: 'Evaluation History',
    description:
      'Browse previous submissions, filter by term or faculty, and open a read-only detail view for auditing.',
    allowedRoles: ['student', 'department_head'],
  },
  evaluation_insights: {
    title: 'Evaluation Insights',
    description:
      'Explore aggregated scores by department or faculty once anonymity thresholds are satisfied.',
  },
  faculty_directory: {
    title: 'Faculty Directory',
    description:
      'Locate faculty members by department or term context and open their evaluation results.',
    allowedRoles: ['department_head', 'university_admin'],
  },
  performance_trends: {
    title: 'Performance Trends',
    description:
      'Track multi-term averages, highlight improvements, and drill into evaluation rollups for leadership.',
  },
  ai_suggestions: {
    title: 'AI Suggestions',
    description:
      'Summaries, nudges, and action recommendations powered by anonymised evaluation data.',
  },
  reports_center: {
    title: 'Reports Center',
    description:
      'Download CSV/PDF packs or push summaries to stakeholders based on evaluation lifecycle state.',
  },
}

export function hasEvaluationView(view: string): view is EvaluationViewId {
  return view in evaluationViewRegistry
}

export function canAccessEvaluationView(view: EvaluationViewId, role: RoleName): boolean {
  const allowedRoles = evaluationViewRegistry[view].allowedRoles
  return !allowedRoles || allowedRoles.includes(role)
}

export function getEvaluationViewTitle(view: EvaluationViewId): string {
  return evaluationViewRegistry[view].title
}

function getEvaluationEyebrow(
  view: EvaluationViewId,
): 'Evaluation Analytics' | 'Evaluation Management' | 'Dashboard' {
  if (analyticsViews.has(view)) {
    return 'Evaluation Analytics'
  }
  if (managementViews.has(view)) {
    return 'Evaluation Management'
  }
  return 'Dashboard'
}

function renderEvaluationViewFallback(): JSX.Element {
  return <div className="px-4 py-10 text-sm text-muted-foreground">Loading evaluation view…</div>
}

export function renderEvaluationView(view: EvaluationViewId, role: RoleName): JSX.Element {
  const config = evaluationViewRegistry[view]
  if (view === 'evaluation_form') {
    return (
      <Suspense fallback={renderEvaluationViewFallback()}>
        <TemplatesPage />
      </Suspense>
    )
  }
  if (view === 'evaluation_assignment') {
    return (
      <Suspense fallback={renderEvaluationViewFallback()}>
        <AssignmentPage />
      </Suspense>
    )
  }
  if (view === 'flagged_evaluations') {
    return (
      <Suspense fallback={renderEvaluationViewFallback()}>
        <FlaggedEvaluationsPage />
      </Suspense>
    )
  }
  if (view === 'analysis_runs') {
    return (
      <Suspense fallback={renderEvaluationViewFallback()}>
        <AnalysisRunManagementPage />
      </Suspense>
    )
  }
  if (view === 'evaluation_history') {
    if (role === 'department_head') {
      return (
        <Suspense fallback={renderEvaluationViewFallback()}>
          <DepartmentHeadEvaluationHistory />
        </Suspense>
      )
    }
    if (role === 'student') {
      return (
        <Suspense fallback={renderEvaluationViewFallback()}>
          <StudentEvaluationHistory />
        </Suspense>
      )
    }
  }
  if (view === 'evaluate_faculty') {
    if (role === 'department_head') {
      return (
        <Suspense fallback={renderEvaluationViewFallback()}>
          <DepartmentHeadDashboard />
        </Suspense>
      )
    }
  }
  return (
    <section className="space-y-6">
      <PageSectionIntro
        eyebrow={getEvaluationEyebrow(view)}
        title={config.title}
        description={config.description}
      />
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5">
        {config.hint ? (
          <div className="rounded-lg border border-border/70 bg-muted/20 px-3.5 py-3 text-sm text-muted-foreground">
            {config.hint}
          </div>
        ) : null}
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Placeholder view only. Existing routes and logic remain unchanged while UI buildout is in
          progress.
        </p>
      </div>
    </section>
  )
}
