import { describe, expect, it } from 'vitest'

import { hasEvaluationView } from '@/features/evaluations'

describe('evaluation view registry', () => {
  it('does not expose the removed flagged evaluations view', () => {
    expect(hasEvaluationView('flagged_evaluations')).toBe(false)
    expect(hasEvaluationView('analysis_runs')).toBe(true)
  })
})
