export type FeedbackCloudFilter = 'overall' | 'positive' | 'neutral' | 'negative'

type FeedbackCloudEntryLike = {
  sentiment: Exclude<FeedbackCloudFilter, 'overall'>
}

export const FEEDBACK_CLOUD_FILTER_OPTIONS = [
  { value: 'overall', label: 'Overall' },
  { value: 'positive', label: 'Positive' },
  { value: 'neutral', label: 'Neutral' },
  { value: 'negative', label: 'Negative' },
] as const satisfies Array<{ value: FeedbackCloudFilter; label: string }>

export function filterFeedbackCloudEntries<T extends FeedbackCloudEntryLike>(
  entries: readonly T[],
  filter: FeedbackCloudFilter,
): T[] {
  if (filter === 'overall') {
    return [...entries]
  }

  return entries.filter((entry) => entry.sentiment === filter)
}

export function getFeedbackCloudAriaDescription(
  filter: FeedbackCloudFilter,
  subject: string,
): string {
  return filter === 'overall'
    ? `Word cloud showing overall ${subject}.`
    : `Word cloud showing ${filter} ${subject}.`
}
