import type { RoleName } from '@/api/auth'

export const ROLE_ROUTE_SEGMENTS = {
  student: 'student',
  faculty: 'faculty',
  department_head: 'department-head',
  university_admin: 'university-admin',
  super_admin: 'super-admin',
} as const satisfies Record<RoleName, string>

export type RoleRouteSegment = (typeof ROLE_ROUTE_SEGMENTS)[RoleName]

export const ROLE_ROUTE_MAP = {
  student: `/dashboard/${ROLE_ROUTE_SEGMENTS.student}`,
  faculty: `/dashboard/${ROLE_ROUTE_SEGMENTS.faculty}`,
  department_head: `/dashboard/${ROLE_ROUTE_SEGMENTS.department_head}`,
  university_admin: `/dashboard/${ROLE_ROUTE_SEGMENTS.university_admin}`,
  super_admin: `/dashboard/${ROLE_ROUTE_SEGMENTS.super_admin}`,
} as const satisfies Record<RoleName, `/dashboard/${string}`>

export type RoleDashboardPath = (typeof ROLE_ROUTE_MAP)[RoleName]

export function routeForRole(role: RoleName): RoleDashboardPath {
  return ROLE_ROUTE_MAP[role]
}
