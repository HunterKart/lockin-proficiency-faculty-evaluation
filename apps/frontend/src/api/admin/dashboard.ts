import { apiClient } from '@/api/client'

export type DashboardTotals = {
  totalUniversities: number
  pendingRegistrations: number
  totalUsers: number
  platformAdmins: number
}

export type RecentActivityItem = {
  id: number
  action: string
  title: string
  occurredAt: string
  actorName: string
  targetEntity: string | null
  targetId: number | null
  universityName: string | null
  universityAcronym: string | null
  requestId: number | null
  details: Record<string, unknown> | null
}

export type SuperAdminDashboardSummary = {
  totals: DashboardTotals
  recentActivity: RecentActivityItem[]
}

export type UniversityGrowthPoint = {
  monthKey: string
  label: string
  registrations: number
}

export type SuperAdminUniversityGrowth = {
  windowMonths: 6 | 12
  points: UniversityGrowthPoint[]
}

export async function getSuperAdminDashboardSummary(): Promise<SuperAdminDashboardSummary> {
  const response = await apiClient.get<SuperAdminDashboardSummary>(
    '/api/v1/super-admin/dashboard/summary',
  )
  return response.data
}

export async function getSuperAdminUniversityGrowth(
  windowMonths: 6 | 12 = 6,
): Promise<SuperAdminUniversityGrowth> {
  const response = await apiClient.get<SuperAdminUniversityGrowth>(
    '/api/v1/super-admin/dashboard/university-growth',
    { params: { windowMonths } },
  )
  return response.data
}
