import type { EvaluationQuestionIssue, EvaluationTriggeredRule } from '@/api/evaluations/execution'

export function getValidationRuleSeverity(rule: EvaluationTriggeredRule): 'warn' | 'block' {
  return rule.action === 'block' ? 'block' : 'warn'
}

export function getValidationRuleHeadline(rule: EvaluationTriggeredRule): string {
  return rule.message
}

export function getValidationRuleHelperText(rule: EvaluationTriggeredRule): string {
  switch (rule.code) {
    case 'too_fast_completion':
      return 'The form was finished unusually quickly, so it is worth checking that the answers reflect a careful evaluation.'
    case 'straight_lining':
      return 'The same rating was used repeatedly across criteria, so review whether each rating still matches the specific item.'
    case 'low_information':
      switch (rule.metadata.classification_reason) {
        case 'generic_feedback':
          return 'The response is understandable but too generic and needs more specific detail.'
        case 'repetitive_content':
          return 'The response is understandable, but it repeats the same words or sentences too much.'
        default:
          return 'The response is understandable, but it needs more specific and meaningful detail.'
      }
    case 'exact_duplicate':
    case 'high_similarity':
      return 'The response is too similar to earlier feedback and should be tailored to this faculty member.'
    case 'profanity':
      return 'Offensive or abusive language must be removed before the evaluation can be submitted.'
    case 'gibberish':
      return rule.action === 'block' || rule.metadata.classification === 'block'
        ? 'The response is not understandable yet and must be rewritten using clear, readable feedback.'
        : 'The response includes some meaningless text, but there is still enough context to review and improve it.'
    case 'symbols_only':
      return 'The response uses only symbols or numbers without meaningful written feedback and must be replaced.'
    default:
      return 'Review this response before continuing.'
  }
}

export function getValidationRuleOutcomeExplanation(rule: EvaluationTriggeredRule): string {
  return getValidationRuleSeverity(rule) === 'block'
    ? 'This must be changed before you can submit.'
    : 'This is a warning. You may review it or submit anyway.'
}

export function getValidationBannerHeadline(rules: EvaluationTriggeredRule[]): string {
  return rules.some((rule) => getValidationRuleSeverity(rule) === 'block')
    ? 'Some responses must be corrected before submitting.'
    : 'Some responses may need review before submitting.'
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
