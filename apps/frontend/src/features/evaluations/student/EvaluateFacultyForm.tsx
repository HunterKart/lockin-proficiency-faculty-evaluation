import { FacultyEvaluationForm } from '@/features/evaluations/components/FacultyEvaluationForm'

type EvaluateFacultyFormProps = {
  facultyName: string
  edpCode: string
  courseCode: string
  onBack: () => void
  onSubmit: () => void
  onPendingChangesChange?: (hasPendingChanges: boolean) => void
}

export default function EvaluateFacultyForm({
  facultyName,
  edpCode,
  courseCode,
  onBack,
  onSubmit,
  onPendingChangesChange,
}: EvaluateFacultyFormProps) {
  return (
    <FacultyEvaluationForm
      facultyName={facultyName}
      profileFields={[
        { label: 'Teacher Name', value: facultyName },
        { label: 'EDP Code', value: edpCode },
        { label: 'Course Code', value: courseCode },
      ]}
      onBack={onBack}
      onSubmit={onSubmit}
      onPendingChangesChange={onPendingChangesChange}
    />
  )
}
