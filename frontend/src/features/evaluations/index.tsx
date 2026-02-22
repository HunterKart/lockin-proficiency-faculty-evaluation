import type { JSX } from 'react'

import AssignmentPage from '@/features/evaluations/admin/AssignmentPage'
import TemplatesPage from '@/features/evaluations/admin/TemplatesPage'
import type { RoleName } from '@/api/auth'
import {
  DepartmentHeadDashboard,
  EvaluationHistory as DHEvaluationHistory,
} from '@/features/department-head-dashboard'
import { EvaluationHistory as StudentEvaluationHistory } from '@/features/student-dashboard'

export type EvaluationViewId =
  | 'evaluation_form'
  | 'evaluation_assignment'
  | 'flagged_evaluations'
  | 'evaluate_faculty'
  | 'evaluation_history'
  | 'evaluation_insights'
  | 'performance_trends'
  | 'ai_suggestions'
  | 'reports_center'

type EvaluationViewConfig = {
  title: string
  description: string
  hint?: string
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

export function renderEvaluationView(view: EvaluationViewId, role?: RoleName): JSX.Element {
  const config = evaluationViewRegistry[view]
  if (view === 'evaluation_form') {
    return <TemplatesPage />
  }
  if (view === 'evaluation_assignment') {
    return <AssignmentPage />
  }
  if (view === 'evaluation_history') {
    if (role === 'department_head') {
      return <DHEvaluationHistory />
    }
    return <StudentEvaluationHistory />
  }
  if (view === 'evaluate_faculty') {
    if (role === 'department_head') {
      return <DepartmentHeadDashboard />
    }
    // student role fallback or other placeholder
  }
  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm uppercase tracking-wide text-muted-foreground">Evaluations</p>
        <h2 className="text-xl font-semibold text-foreground">{config.title}</h2>
      </div>
      <p className="text-base text-muted-foreground">{config.description}</p>
      {config.hint ? (
        <div className="rounded-lg border border-dashed border-muted-foreground/40 bg-muted/30 p-3 text-sm text-muted-foreground">
          {config.hint}
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">
        Placeholder view — full UI will follow contracts in specs/006-faculty-evaluation-flow.
      </p>
    </div>
  )
}
