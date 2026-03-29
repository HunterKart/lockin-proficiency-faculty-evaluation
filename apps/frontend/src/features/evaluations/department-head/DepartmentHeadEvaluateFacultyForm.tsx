import { FacultyEvaluationForm } from '@/features/evaluations/components/FacultyEvaluationForm'

type DepartmentHeadEvaluateFacultyFormProps = {
  facultyName: string
  edpCode?: string
  department?: string
  onBack: () => void
  onSubmit: () => void
  onPendingChangesChange?: (hasPendingChanges: boolean) => void
}

export default function DepartmentHeadEvaluateFacultyForm({
  facultyName,
  edpCode,
  department,
  onBack,
  onSubmit,
  onPendingChangesChange,
}: DepartmentHeadEvaluateFacultyFormProps) {
  return (
    <FacultyEvaluationForm
      facultyName={facultyName}
      profileFields={[
        { label: 'Teacher Name', value: facultyName },
        ...(edpCode ? [{ label: 'Faculty ID / EDP', value: edpCode }] : []),
        ...(department ? [{ label: 'Department', value: department }] : []),
      ]}
      onBack={onBack}
      onSubmit={onSubmit}
      onPendingChangesChange={onPendingChangesChange}
    />
  )
}
