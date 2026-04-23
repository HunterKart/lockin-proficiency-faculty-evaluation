import { describe, expect, it } from 'vitest'

import {
  buildDashboardSearchForView,
  getDashboardView,
  normalizeDashboardSearchForView,
  pruneViewLocalSearch,
  validateDashboardSearch,
} from '@/routes/dashboard-search'

describe('dashboard search helpers', () => {
  it('keeps only canonical assignment params and strips defaults', () => {
    const validated = validateDashboardSearch({
      view: 'evaluation_assignment',
      notice: 'invalid_view',
      assignmentStatus: 'scheduled',
      assignmentRole: 'student',
      assignmentSearch: '  calculus  ',
      assignmentPage: '1',
      assignmentPageSize: '10',
      schoolYearStatus: 'active',
      schoolYearPage: '1',
      schoolYearPageSize: '10',
      random: 'drop-me',
    })

    expect(normalizeDashboardSearchForView(validated, 'evaluation_assignment')).toEqual({
      view: 'evaluation_assignment',
      notice: 'invalid_view',
      assignmentStatus: 'scheduled',
      assignmentRole: 'student',
      assignmentSearch: 'calculus',
    })
  })

  it('preserves report-center deep-link keys and strips foreign keys', () => {
    const next = buildDashboardSearchForView(
      {
        view: 'university_setup_overview',
        assignmentSearch: 'stale',
        random: 'drop-me',
        report_prefill: '1',
        report_scope: 'department',
        report_department_id: '5',
      },
      'reports_center',
    )

    expect(next).toEqual({
      view: 'reports_center',
      report_prefill: '1',
      report_scope: 'department',
      report_department_id: '5',
    })
  })

  it('preserves AI Suggestions route state for the ai_suggestions view and strips defaults', () => {
    const validated = validateDashboardSearch({
      view: 'ai_suggestions',
      aiSuggestionsMode: 'generate',
      aiSuggestionId: '42',
      aiSuggestionsPage: '1',
      aiSuggestionsPageSize: '5',
      aiSuggestionsStatus: 'all',
      aiSuggestionsScope: 'faculty',
      random: 'drop-me',
    })

    expect(normalizeDashboardSearchForView(validated, 'ai_suggestions')).toEqual({
      view: 'ai_suggestions',
      aiSuggestionsMode: 'generate',
      aiSuggestionId: '42',
      aiSuggestionsScope: 'faculty',
    })
  })

  it('drops registration mode on sidebar navigation unless explicitly preserved', () => {
    const current = {
      view: 'registration_management',
      registrationMode: 'generate',
    }

    expect(buildDashboardSearchForView(current, 'registration_management')).toEqual({
      view: 'registration_management',
    })

    expect(
      buildDashboardSearchForView(current, 'registration_management', {
        preserveRegistrationMode: true,
      }),
    ).toEqual({
      view: 'registration_management',
      registrationMode: 'generate',
    })
  })

  it('prunes view-local search while preserving shared keys', () => {
    expect(
      pruneViewLocalSearch({
        view: 'analysis_runs',
        notice: 'invalid_view',
        analysisRunSearch: '2026',
        aiSuggestionsMode: 'detail',
        aiSuggestionId: '15',
        assignmentSearch: 'stale',
        importSessionId: '12',
        report_department_id: '8',
      }),
    ).toEqual({
      view: 'analysis_runs',
      notice: 'invalid_view',
    })
  })

  it('parses invalid or noisy search into canonical dashboard view', () => {
    expect(getDashboardView('?view=evaluation_history&random=value')).toBe('evaluation_history')
    expect(getDashboardView('?random=value')).toBe('home')
  })
})
