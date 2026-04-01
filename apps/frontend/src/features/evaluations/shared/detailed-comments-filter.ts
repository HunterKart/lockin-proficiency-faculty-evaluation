export type DetailedCommentsFeedbackFilter = 'all' | 'positive' | 'neutral' | 'constructive'

export function getDefaultDetailedCommentsFilter(
  questionPrompt: string,
): DetailedCommentsFeedbackFilter {
  return questionPrompt.toLowerCase().includes('improve') ? 'constructive' : 'all'
}
