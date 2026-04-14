import { apiClient } from '@/api/client'

export type UniversitySetupPagination = {
  page: number
  pageSize: number
  totalItems: number
  totalPages: number
}

export type UniversitySetupImportType =
  | 'departments_programs'
  | 'subjects'
  | 'subject_offerings'
  | 'enrollments'
  | 'users'
  | 'historical_evaluations'

export type UniversitySetupImportStatus =
  | 'analysis_queued'
  | 'analyzing'
  | 'ready_for_apply'
  | 'analysis_failed'
  | 'apply_queued'
  | 'applying'
  | 'apply_failed'
  | 'completed'
  | 'expired'

export type UniversitySetupImportOverviewFilterStatus =
  | 'all'
  | 'in_progress'
  | 'ready_for_review'
  | 'failed'
  | 'completed'

export type UniversitySetupImportOverviewItem = {
  sessionId: number
  importType: UniversitySetupImportType
  status: UniversitySetupImportStatus
  sourceFilename: string
  rowsDetected: number
  validRows: number
  warningCount: number
  errorCount: number
  globalErrors: string[]
  lastErrorCode: string | null
  lastErrorMessage: string | null
  hasStagedRows: boolean
  createdAt: string
  updatedAt: string
  completedAt: string | null
  expiresAt: string
  createdByUserId: number | null
  createdByDisplayName: string | null
  resultSummary: Record<string, unknown> | null
}

export type UniversitySetupImportOverviewResponse = {
  items: UniversitySetupImportOverviewItem[]
  pagination: UniversitySetupPagination
  summary: {
    totalCount: number
    inProgressCount: number
    readyForReviewCount: number
    failedCount: number
    completedCount: number
  }
}

export type UniversitySetupReadinessStatusKind = 'ready' | 'recommended' | 'blocked'

export type UniversitySetupReadinessItem = {
  view: string
  title: string
  status: UniversitySetupReadinessStatusKind
  message: string
  actionLabel: string | null
  actionView: string | null
  count: number
}

export type UniversitySetupReadinessResponse = {
  items: UniversitySetupReadinessItem[]
}

export type UniversitySetupImportDiscardResponse = {
  sessionId: number
  discarded: boolean
}

export async function listUniversitySetupImportSessions(params: {
  type?: 'all' | UniversitySetupImportType
  status?: UniversitySetupImportOverviewFilterStatus
  q?: string
  page: number
  pageSize: number
}): Promise<UniversitySetupImportOverviewResponse> {
  const response = await apiClient.get<UniversitySetupImportOverviewResponse>(
    '/api/v1/university-admin/university-setup/import-sessions',
    {
      params: {
        type: params.type ?? 'all',
        status: params.status ?? 'all',
        q: params.q ?? '',
        page: params.page,
        pageSize: params.pageSize,
      },
    },
  )
  return response.data
}

export async function getUniversitySetupReadiness(): Promise<UniversitySetupReadinessResponse> {
  const response = await apiClient.get<UniversitySetupReadinessResponse>(
    '/api/v1/university-admin/university-setup/readiness',
  )
  return response.data
}
