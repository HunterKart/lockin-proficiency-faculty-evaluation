import { Suspense, lazy, type JSX } from 'react'

import type { RoleName } from '@/api/auth'

const AssignmentPage = lazy(() => import('@/features/evaluations/admin/AssignmentPage'))
const TemplatesPage = lazy(() => import('@/features/evaluations/admin/TemplatesPage'))

type EvaluationViewId =
  | 'evaluation_form'
  | 'evaluation_assignment'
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
  flagged_evaluations: {
    title: 'Flagged Evaluations',
    description:
      'Monitor integrity nudges (low variance, empty qualitative answers, recycled responses) requiring review.',
  },
  evaluate_faculty: {
    title: 'Faculty Evaluations',
    description:
      'View your pending evaluator tasks, launch the guided form, and submit once per faculty/subject pairing.',
    hint: 'Reminders and countdown timers will surface according to the evaluation window settings.',
  },
  evaluation_history: {
    title: 'Evaluation History',
    description:
      'Browse previous submissions, filter by term or faculty, and open a read-only detail view for auditing.',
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

function renderEvaluationViewFallback(): JSX.Element {
  return <div className="px-4 py-10 text-sm text-muted-foreground">Loading evaluation view…</div>
}

export function renderEvaluationView(view: EvaluationViewId): JSX.Element {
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
  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-medium text-muted-foreground">Evaluations</p>
        <h2 className="text-xl font-semibold text-foreground">{config.title}</h2>
      </div>
      <p className="text-base text-muted-foreground">{config.description}</p>
      {config.hint ? (
        <div className="rounded-lg border border-dashed border-muted-foreground/40 bg-muted/30 p-3 text-sm text-muted-foreground">
          {config.hint}
        </div>
      ) : null}
      <p className="text-sm leading-5 text-muted-foreground">
        Placeholder view — full UI will follow contracts in specs/006-faculty-evaluation-flow.
      </p>
    </div>
  )
}
