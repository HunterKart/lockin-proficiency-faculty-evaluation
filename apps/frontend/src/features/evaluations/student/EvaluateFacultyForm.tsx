import type {
  EvaluationDraftState,
  EvaluationPendingDetail,
  EvaluationSubmitResult,
  EvaluationSubmitRequest,
} from '@/api/evaluations/execution'
import type { EvaluationDraftUpsertRequest } from '@/api/evaluations/execution'
import { FacultyEvaluationForm } from '@/features/evaluations/components/FacultyEvaluationForm'

type EvaluateFacultyFormProps = {
  detail: EvaluationPendingDetail
  onBack: () => void
  onSubmitSuccess: () => void
  onSaveDraft: (payload: EvaluationDraftUpsertRequest) => Promise<EvaluationDraftState>
  onSubmitEvaluation: (payload: EvaluationSubmitRequest) => Promise<EvaluationSubmitResult>
  onPendingChangesChange?: (hasPendingChanges: boolean) => void
}

export default function EvaluateFacultyForm({
  detail,
  onBack,
  onSubmitSuccess,
  onSaveDraft,
  onSubmitEvaluation,
  onPendingChangesChange,
}: EvaluateFacultyFormProps) {
  return (
    <FacultyEvaluationForm
      evaluationId={detail.evaluation_id}
      evaluatorRole="student"
      facultyName={detail.faculty.display_name}
      profileFields={[
        { label: 'Teacher Name', value: detail.faculty.display_name },
        { label: 'EDP Code', value: detail.subject_offering?.edp_code ?? 'Not assigned' },
        {
          label: 'Course Code',
          value: detail.subject?.subject_name_abbreviated ?? 'Unknown course',
        },
      ]}
      template={detail.template}
      initialDraft={detail.draft}
      canSubmit={detail.can_submit}
      onBack={onBack}
      onSubmitSuccess={onSubmitSuccess}
      onSaveDraft={onSaveDraft}
      onSubmitEvaluation={onSubmitEvaluation}
      onPendingChangesChange={onPendingChangesChange}
    />
  )
}
