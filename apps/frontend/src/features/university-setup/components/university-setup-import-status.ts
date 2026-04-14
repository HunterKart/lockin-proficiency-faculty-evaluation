import type { UniversitySetupImportStatus } from '@/api/university-admin/university-setup-imports'
import type { UniversitySetupImportOverviewItem } from '@/api/university-admin/university-setup-imports'

const PENDING_IMPORT_STATUSES: UniversitySetupImportStatus[] = [
  'analysis_queued',
  'analyzing',
  'apply_queued',
  'applying',
]
const DISCARDABLE_IMPORT_STATUSES: UniversitySetupImportStatus[] = [
  'ready_for_apply',
  'analysis_failed',
  'apply_failed',
  'expired',
]

export function isUniversitySetupImportPending(
  status: UniversitySetupImportStatus | null | undefined,
): boolean {
  return status != null && PENDING_IMPORT_STATUSES.includes(status)
}

export function isUniversitySetupImportDiscardable(
  status: UniversitySetupImportStatus | null | undefined,
): boolean {
  return status != null && DISCARDABLE_IMPORT_STATUSES.includes(status)
}

type ImportReviewSession = Pick<UniversitySetupImportOverviewItem, 'status' | 'hasStagedRows'>

export function shouldShowUniversitySetupImportReviewSurface(
  session: ImportReviewSession | null | undefined,
): boolean {
  return (
    session?.hasStagedRows === true &&
    (session.status === 'ready_for_apply' || session.status === 'analysis_failed')
  )
}
