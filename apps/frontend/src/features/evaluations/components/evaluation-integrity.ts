export type EvaluationIntegrityIssueCode =
  | 'fast_completion'
  | 'identical_ratings'
  | 'rating_comment_mismatch'

export type EvaluationIntegrityTarget = 'header' | 'ratings' | 'comments'

export type EvaluationIntegrityIssue = {
  code: EvaluationIntegrityIssueCode
  message: string
  helperText: string
  target: EvaluationIntegrityTarget
}

type DetectEvaluationIntegrityIssuesInput = {
  startedAtMs: number
  submittedAtMs: number
  ratings: number[]
  sectionRatings?: number[][]
  comments: string[]
  ratingQuestionCount: number
  openQuestionCount: number
}

const POSITIVE_WORDS = [
  'good',
  'great',
  'excellent',
  'amazing',
  'helpful',
  'clear',
  'effective',
  'engaging',
  'supportive',
  'nice',
  'best',
  'love',
  'positive',
  'outstanding',
]

const NEGATIVE_WORDS = [
  'bad',
  'poor',
  'terrible',
  'awful',
  'unclear',
  'confusing',
  'ineffective',
  'boring',
  'rude',
  'worst',
  'hate',
  'negative',
  'difficult',
  'frustrating',
]

function getFastCompletionThresholdSeconds({
  ratingQuestionCount,
  openQuestionCount,
}: Pick<
  DetectEvaluationIntegrityIssuesInput,
  'ratingQuestionCount' | 'openQuestionCount'
>): number {
  void ratingQuestionCount
  void openQuestionCount
  return 30
}

function countKeywordMatches(text: string, keywords: string[]): number {
  return keywords.reduce((count, keyword) => {
    return count + (text.includes(keyword) ? 1 : 0)
  }, 0)
}

function hasRatingCommentMismatch(ratings: number[], comments: string[]): boolean {
  if (ratings.length === 0) {
    return false
  }

  const commentText = comments
    .map((comment) => comment.trim().toLowerCase())
    .filter((comment) => comment.length > 2)
    .join(' ')
    .replace(/[^a-z0-9\s]/g, ' ')

  if (commentText.length < 6) {
    return false
  }

  const positiveMatches = countKeywordMatches(commentText, POSITIVE_WORDS)
  const negativeMatches = countKeywordMatches(commentText, NEGATIVE_WORDS)
  const sentimentScore = positiveMatches - negativeMatches
  const averageRating = ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length
  const mostlyNegativeRatings = averageRating <= 2.2
  const mostlyPositiveRatings = averageRating >= 3.8

  if (mostlyNegativeRatings && sentimentScore >= 2) {
    return true
  }

  if (mostlyPositiveRatings && sentimentScore <= -2) {
    return true
  }

  return false
}

export function detectEvaluationIntegrityIssues({
  startedAtMs,
  submittedAtMs,
  ratings,
  sectionRatings,
  comments,
  ratingQuestionCount,
  openQuestionCount,
}: DetectEvaluationIntegrityIssuesInput): EvaluationIntegrityIssue[] {
  const issues: EvaluationIntegrityIssue[] = []
  const elapsedSeconds = Math.max(0, (submittedAtMs - startedAtMs) / 1000)
  const fastCompletionThresholdSeconds = getFastCompletionThresholdSeconds({
    ratingQuestionCount,
    openQuestionCount,
  })

  if (elapsedSeconds < fastCompletionThresholdSeconds) {
    issues.push({
      code: 'fast_completion',
      message: 'Evaluation completed very quickly',
      helperText:
        'You completed this evaluation faster than expected. Please confirm your answers.',
      target: 'header',
    })
  }

  const hasPerSectionIdenticalRatings = sectionRatings?.some(
    (section) => section.length > 1 && new Set(section).size === 1,
  )
  const hasGlobalIdenticalRatings = ratings.length > 1 && new Set(ratings).size === 1

  if (hasPerSectionIdenticalRatings || hasGlobalIdenticalRatings) {
    issues.push({
      code: 'identical_ratings',
      message: 'Same rating selected for all questions',
      helperText: 'One or more sections were given the same rating for every question.',
      target: 'ratings',
    })
  }

  if (hasRatingCommentMismatch(ratings, comments)) {
    issues.push({
      code: 'rating_comment_mismatch',
      message: 'Comments may not match the numerical ratings',
      helperText: 'This comment may not match the selected numerical ratings.',
      target: 'comments',
    })
  }

  return issues
}

export function getPrimaryIntegrityTarget(
  issues: EvaluationIntegrityIssue[],
): EvaluationIntegrityTarget {
  const hasRatingsTarget = issues.some((issue) => issue.target === 'ratings')
  if (hasRatingsTarget) {
    return 'ratings'
  }

  const hasCommentsTarget = issues.some((issue) => issue.target === 'comments')
  if (hasCommentsTarget) {
    return 'comments'
  }

  return 'header'
}
