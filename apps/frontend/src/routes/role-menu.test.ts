import { describe, expect, it } from 'vitest'

import { allowedViewsForRole, getMenuForRole } from '@/routes/role-menu'

describe('role-menu', () => {
  it('groups faculty analytics links under Evaluation Analytics', () => {
    const menu = getMenuForRole('faculty')

    expect(menu.sections[0]?.items).toEqual([
      { label: 'Dashboard', view: 'home' },
      {
        label: 'Evaluation Analytics',
        children: [
          { label: 'Evaluation Result', view: 'evaluation_insights' },
          { label: 'AI Suggestions', view: 'ai_suggestions' },
          { label: 'Reports Center', view: 'reports_center' },
        ],
      },
    ])

    expect(allowedViewsForRole('faculty')).toEqual([
      'home',
      'evaluation_insights',
      'ai_suggestions',
      'reports_center',
      'profile',
      'contact',
    ])
  })

  it('adds Faculty Directory for department heads and removes performance trends', () => {
    const menu = getMenuForRole('department_head')

    expect(menu.sections[0]?.items).toEqual([
      { label: 'Dashboard', view: 'home' },
      { label: 'Evaluate Faculty', view: 'evaluate_faculty' },
      { label: 'Evaluation History', view: 'evaluation_history' },
      {
        label: 'Evaluation Analytics',
        children: [
          { label: 'Evaluation Result', view: 'evaluation_insights' },
          { label: 'Faculty Directory', view: 'faculty_directory' },
          { label: 'AI Suggestions', view: 'ai_suggestions' },
          { label: 'Reports Center', view: 'reports_center' },
        ],
      },
    ])

    expect(allowedViewsForRole('department_head')).toContain('evaluate_faculty')
    expect(allowedViewsForRole('department_head')).toContain('evaluation_history')
    expect(allowedViewsForRole('department_head')).toContain('faculty_directory')
    expect(allowedViewsForRole('department_head')).toContain('reports_center')
    expect(allowedViewsForRole('department_head')).not.toContain('performance_trends')
  })

  it('keeps university admin analytics limited to result, faculty directory, and reports', () => {
    const menu = getMenuForRole('university_admin')

    expect(menu.sections[0]?.items[1]).toEqual({
      label: 'Evaluation Analytics',
      children: [
        { label: 'Evaluation Result', view: 'evaluation_insights' },
        { label: 'Faculty Directory', view: 'faculty_directory' },
        { label: 'Reports Center', view: 'reports_center' },
      ],
    })
    expect(menu.sections[0]?.items[2]).toEqual({
      label: 'Evaluation Management',
      children: [
        { label: 'Evaluation Form', view: 'evaluation_form' },
        { label: 'Evaluation Assignment', view: 'evaluation_assignment' },
        { label: 'Analysis Runs', view: 'analysis_runs' },
      ],
    })

    expect(menu.sections[0]?.items[3]).toEqual({
      label: 'University Setup',
      children: [
        { label: 'Overview', view: 'university_setup_overview' },
        { label: 'Departments & Programs', view: 'university_setup_departments_programs' },
        { label: 'Users', view: 'university_setup_users' },
        { label: 'Subjects', view: 'university_setup_subjects' },
        { label: 'Subject Offerings', view: 'university_setup_subject_offerings' },
        { label: 'Enrollments', view: 'university_setup_enrollments' },
        { label: 'Historical Evaluations', view: 'university_setup_historical_data' },
      ],
    })

    const allowedViews = allowedViewsForRole('university_admin')

    expect(allowedViews).toContain('analysis_runs')
    expect(allowedViews).toContain('faculty_directory')
    expect(allowedViews).toContain('reports_center')
    expect(allowedViews).toContain('university_setup_overview')
    expect(allowedViews).toContain('university_setup_enrollments')
    expect(allowedViews).not.toContain('university_setup')
    expect(allowedViews).not.toContain('ai_suggestions')
    expect(allowedViews).not.toContain('flagged_evaluations')
    expect(allowedViews).not.toContain('performance_trends')
  })

  it('keeps platform admin navigation flat with registration and directory modules only', () => {
    const menu = getMenuForRole('platform_admin')

    expect(menu.sections[0]?.items).toEqual([
      { label: 'Dashboard', view: 'home' },
      { label: 'University Registration', view: 'university_registration_requests' },
      { label: 'University Directory', view: 'university_directory' },
    ])

    expect(allowedViewsForRole('platform_admin')).toEqual([
      'home',
      'university_registration_requests',
      'university_directory',
      'profile',
    ])
  })
})
