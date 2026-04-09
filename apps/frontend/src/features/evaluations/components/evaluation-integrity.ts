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
  sectionKeys?: string[]
}

type EvaluationIntegritySection = {
  key: string
  ratings: number[]
}

type DetectEvaluationIntegrityIssuesInput = {
  startedAtMs: number
  submittedAtMs: number
  ratings: number[]
  sections?: EvaluationIntegritySection[]
  comments: string[]
  ratingQuestionCount: number
  requiredOpenQuestionCount: number
  optionalOpenQuestionCount: number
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

export function getFastCompletionThresholdSeconds({
  ratingQuestionCount,
  requiredOpenQuestionCount,
  optionalOpenQuestionCount,
}: Pick<
  DetectEvaluationIntegrityIssuesInput,
  'ratingQuestionCount' | 'requiredOpenQuestionCount' | 'optionalOpenQuestionCount'
>): number {
  const threshold =
    10 + ratingQuestionCount * 0.9 + requiredOpenQuestionCount * 7 + optionalOpenQuestionCount * 4
  return Math.min(60, Math.max(15, Math.round(threshold)))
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

function getDominanceThreshold(answeredLikertCount: number): number {
  if (answeredLikertCount <= 9) {
    return 0.9
  }

  if (answeredLikertCount <= 19) {
    return 0.85
  }

  return 0.8
}

function detectRepetitiveRatings(
  ratings: number[],
  sections: EvaluationIntegritySection[] = [],
):
  | {
      answeredLikertCount: number
      distinctRatingCount: number
      dominantShare: number
      triggerReason: 'global_dominance' | 'uniform_sections'
      uniformSectionKeys: string[]
    }
  | undefined {
  const answeredLikertCount = ratings.length
  if (answeredLikertCount < 6) {
    return undefined
  }

  const frequencyByRating = new Map<number, number>()
  ratings.forEach((rating) => {
    frequencyByRating.set(rating, (frequencyByRating.get(rating) ?? 0) + 1)
  })

  const distinctRatingCount = frequencyByRating.size
  const dominantShare = Math.max(...frequencyByRating.values()) / answeredLikertCount
  const uniformSectionKeys = sections
    .filter((section) => section.ratings.length >= 3 && new Set(section.ratings).size === 1)
    .map((section) => section.key)

  if (uniformSectionKeys.length >= 2) {
    return {
      answeredLikertCount,
      distinctRatingCount,
      dominantShare,
      triggerReason: 'uniform_sections',
      uniformSectionKeys,
    }
  }

  if (distinctRatingCount <= 2 && dominantShare >= getDominanceThreshold(answeredLikertCount)) {
    return {
      answeredLikertCount,
      distinctRatingCount,
      dominantShare,
      triggerReason: 'global_dominance',
      uniformSectionKeys,
    }
  }

  return undefined
}

export function detectEvaluationIntegrityIssues({
  startedAtMs,
  submittedAtMs,
  ratings,
  sections,
  comments,
  ratingQuestionCount,
  requiredOpenQuestionCount,
  optionalOpenQuestionCount,
}: DetectEvaluationIntegrityIssuesInput): EvaluationIntegrityIssue[] {
  const issues: EvaluationIntegrityIssue[] = []
  const elapsedSeconds = Math.max(0, (submittedAtMs - startedAtMs) / 1000)
  const fastCompletionThresholdSeconds = getFastCompletionThresholdSeconds({
    ratingQuestionCount,
    requiredOpenQuestionCount,
    optionalOpenQuestionCount,
  })

  if (elapsedSeconds < fastCompletionThresholdSeconds) {
    issues.push({
      code: 'fast_completion',
      message: 'This evaluation was completed much faster than expected',
      helperText:
        'Please take one more look and make sure your answers match what you want to submit.',
      target: 'header',
    })
  }

  const repetitiveRatingPattern = detectRepetitiveRatings(ratings, sections)

  if (repetitiveRatingPattern) {
    issues.push({
      code: 'identical_ratings',
      message: 'Your ratings follow a very repetitive pattern',
      helperText:
        'Most of your ratings use the same score, or multiple sections repeat one score from top to bottom.',
      target: 'ratings',
      sectionKeys: repetitiveRatingPattern.uniformSectionKeys,
    })
  }

  if (hasRatingCommentMismatch(ratings, comments)) {
    issues.push({
      code: 'rating_comment_mismatch',
      message: 'Your comment may not match the ratings you selected',
      helperText: 'Please make sure your written feedback lines up with your scores.',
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
