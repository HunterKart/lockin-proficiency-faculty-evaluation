import { describe, expect, it } from 'vitest'

import {
  FEEDBACK_CLOUD_FILTER_OPTIONS,
  filterFeedbackCloudEntries,
  getFeedbackCloudAriaDescription,
} from '@/features/evaluations/shared/feedback-cloud-filter'

const SAMPLE_ENTRIES = [
  { text: 'Helpful', sentiment: 'positive' as const },
  { text: 'Structured', sentiment: 'neutral' as const },
  { text: 'Pacing', sentiment: 'negative' as const },
]

describe('feedback-cloud-filter', () => {
  it('exposes the shared sentiment-aligned filter options', () => {
    expect(FEEDBACK_CLOUD_FILTER_OPTIONS).toEqual([
      { value: 'overall', label: 'Overall' },
      { value: 'positive', label: 'Positive' },
      { value: 'neutral', label: 'Neutral' },
      { value: 'negative', label: 'Negative' },
    ])
  })

  it('filters entries by sentiment while preserving the full set for overall', () => {
    expect(filterFeedbackCloudEntries(SAMPLE_ENTRIES, 'overall')).toEqual(SAMPLE_ENTRIES)
    expect(filterFeedbackCloudEntries(SAMPLE_ENTRIES, 'positive')).toEqual([
      SAMPLE_ENTRIES[0],
    ])
    expect(filterFeedbackCloudEntries(SAMPLE_ENTRIES, 'neutral')).toEqual([SAMPLE_ENTRIES[1]])
    expect(filterFeedbackCloudEntries(SAMPLE_ENTRIES, 'negative')).toEqual([
      SAMPLE_ENTRIES[2],
    ])
  })

  it('builds accessible descriptions that match the selected sentiment filter', () => {
    expect(getFeedbackCloudAriaDescription('overall', 'feedback themes')).toBe(
      'Word cloud showing overall feedback themes.',
    )
    expect(getFeedbackCloudAriaDescription('positive', 'department feedback themes')).toBe(
      'Word cloud showing positive department feedback themes.',
    )
  })
})
