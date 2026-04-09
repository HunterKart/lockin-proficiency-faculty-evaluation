import type {
  EvaluationDraftState,
  EvaluationPendingDetail,
  EvaluationSubmitResult,
  EvaluationSubmitRequest,
} from '@/api/evaluations/execution'
import type { EvaluationDraftUpsertRequest } from '@/api/evaluations/execution'
import { FacultyEvaluationForm } from '@/features/evaluations/components/FacultyEvaluationForm'

type DepartmentHeadEvaluateFacultyFormProps = {
  detail: EvaluationPendingDetail
  onBack: () => void
  onSubmitSuccess: () => void
  onSaveDraft: (payload: EvaluationDraftUpsertRequest) => Promise<EvaluationDraftState>
  onSubmitEvaluation: (payload: EvaluationSubmitRequest) => Promise<EvaluationSubmitResult>
  onPendingChangesChange?: (hasPendingChanges: boolean) => void
}

export default function DepartmentHeadEvaluateFacultyForm({
  detail,
  onBack,
  onSubmitSuccess,
  onSaveDraft,
  onSubmitEvaluation,
  onPendingChangesChange,
}: DepartmentHeadEvaluateFacultyFormProps) {
  return (
    <FacultyEvaluationForm
      evaluationId={detail.evaluation_id}
      evaluatorRole="department_head"
      facultyName={detail.faculty.display_name}
      profileFields={[
        { label: 'Teacher Name', value: detail.faculty.display_name },
        ...(detail.subject_offering?.edp_code
          ? [{ label: 'Faculty ID / EDP', value: detail.subject_offering.edp_code }]
          : []),
        ...(detail.faculty.department_name
          ? [{ label: 'Department', value: detail.faculty.department_name }]
          : []),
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
