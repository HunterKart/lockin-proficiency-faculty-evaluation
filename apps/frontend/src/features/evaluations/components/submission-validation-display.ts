import type { EvaluationQuestionIssue, EvaluationTriggeredRule } from '@/api/evaluations/execution'

export function getValidationRuleHelperText(rule: EvaluationTriggeredRule): string {
  switch (rule.code) {
    case 'too_fast_completion':
      return 'Review the completion timing and make sure the answers reflect a careful evaluation.'
    case 'straight_lining':
      return 'Check whether the same rating was applied too broadly across different criteria.'
    case 'low_information':
      return 'Add specific examples or details that are useful to the faculty member.'
    case 'exact_duplicate':
    case 'high_similarity':
      return 'Tailor this answer to the current faculty member instead of reusing previous wording.'
    case 'profanity':
      return 'Remove inappropriate language before sending this evaluation.'
    case 'gibberish':
      return 'Rewrite unreadable or meaningless text as clear, understandable feedback.'
    case 'symbols_only':
      return 'Replace symbols-only or number-only text with meaningful written feedback.'
    default:
      return 'Review this response before continuing.'
  }
}

export function getQuestionIssueDisplayMessage(issue: EvaluationQuestionIssue): string {
  switch (issue.code) {
    case 'meaningful_feedback_required':
      return 'Meaningful feedback required. Make this response specific to this faculty.'
    case 'invalid_text_detected':
      return 'Invalid text detected. Rewrite this response clearly.'
    case 'avoid_symbols_only':
      return 'Avoid symbols only. Enter meaningful text instead.'
    case 'inappropriate_language_warning':
      return 'Inappropriate language warning. Remove offensive language before submitting.'
    case 'generic_response_warning':
      return 'Generic response warning. Add specific details.'
    default:
      return issue.message
  }
}
