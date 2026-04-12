import type { RoleName } from '@/api/auth'

export const ROLE_ROUTE_SEGMENTS = {
  student: 'student',
  faculty: 'faculty',
  department_head: 'department-head',
  university_admin: 'university-admin',
  platform_admin: 'super-admin',
} as const satisfies Record<RoleName, string>

export type RoleRouteSegment = (typeof ROLE_ROUTE_SEGMENTS)[RoleName]

export const ROLE_ROUTE_MAP = {
  student: `/${ROLE_ROUTE_SEGMENTS.student}/dashboard`,
  faculty: `/${ROLE_ROUTE_SEGMENTS.faculty}/dashboard`,
  department_head: `/${ROLE_ROUTE_SEGMENTS.department_head}/dashboard`,
  university_admin: `/${ROLE_ROUTE_SEGMENTS.university_admin}/dashboard`,
  platform_admin: `/${ROLE_ROUTE_SEGMENTS.platform_admin}/dashboard`,
} as const satisfies Record<RoleName, `/${string}/dashboard`>

export type RoleDashboardPath = (typeof ROLE_ROUTE_MAP)[RoleName]

export function routeForRole(role: RoleName): RoleDashboardPath {
  return ROLE_ROUTE_MAP[role]
}
