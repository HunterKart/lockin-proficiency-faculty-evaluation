import type { RoleName } from '@/api/auth'

export type RoleMenuLink = {
  label: string
  view: string
}

export type RoleMenuGroup = {
  label: string
  children: RoleMenuLink[]
}

export type RoleMenuItem = RoleMenuLink | RoleMenuGroup

export type RoleMenuSection = {
  label?: string
  items: RoleMenuItem[]
}

export type RoleMenu = {
  sections: RoleMenuSection[]
}

function dashboardItem(): RoleMenuLink {
  return { label: 'Dashboard', view: 'home' }
}

const studentMenu: RoleMenu = {
  sections: [
    { items: [dashboardItem(), { label: 'Evaluation History', view: 'evaluation_history' }] },
  ],
}

const facultyMenu: RoleMenu = {
  sections: [
    {
      items: [
        dashboardItem(),
        {
          label: 'Evaluation Analytics',
          children: [
            { label: 'Evaluation Result', view: 'evaluation_insights' },
            { label: 'AI Suggestions', view: 'ai_suggestions' },
            { label: 'Reports Center', view: 'reports_center' },
          ],
        },
      ],
    },
  ],
}

const departmentHeadMenu: RoleMenu = {
  sections: [
    {
      items: [
        dashboardItem(),
        { label: 'Evaluate Faculty', view: 'evaluate_faculty' },
        { label: 'Evaluation History', view: 'evaluation_history' },
        {
          label: 'Evaluation Analytics',
          children: [
            { label: 'Evaluation Result', view: 'evaluation_insights' },
            { label: 'Faculty Directory', view: 'faculty_directory' },
            { label: 'AI Suggestions', view: 'ai_suggestions' },
            { label: 'Reports Center', view: 'reports_center' },
          ],
        },
      ],
    },
  ],
}

const universityAdminMenu: RoleMenu = {
  sections: [
    {
      items: [
        dashboardItem(),
        {
          label: 'Evaluation Analytics',
          children: [
            { label: 'Evaluation Result', view: 'evaluation_insights' },
            { label: 'Faculty Directory', view: 'faculty_directory' },
            { label: 'Reports Center', view: 'reports_center' },
          ],
        },
        {
          label: 'Evaluation Management',
          children: [
            { label: 'Evaluation Form', view: 'evaluation_form' },
            { label: 'Evaluation Assignment', view: 'evaluation_assignment' },
            { label: 'Flagged Evaluations', view: 'flagged_evaluations' },
          ],
        },
        {
          label: 'University Setup',
          children: [
            { label: 'Departments & Programs', view: 'university_setup_departments_programs' },
            { label: 'Users', view: 'university_setup_users' },
            { label: 'Subjects', view: 'university_setup_subjects' },
            { label: 'Subject Offerings', view: 'university_setup_subject_offerings' },
            { label: 'Enrollments', view: 'university_setup_enrollments' },
            { label: 'Historical Evaluations', view: 'university_setup_historical_data' },
          ],
        },
        { label: 'Registration Management', view: 'registration_management' },
      ],
    },
  ],
}

const superAdminMenu: RoleMenu = {
  sections: [
    {
      items: [
        dashboardItem(),
        { label: 'University Registration', view: 'university_registration_requests' },
        { label: 'University Directory', view: 'university_directory' },
      ],
    },
  ],
}

export const ROLE_MENU_MAP: Record<RoleName, RoleMenu> = {
  student: studentMenu,
  faculty: facultyMenu,
  department_head: departmentHeadMenu,
  university_admin: universityAdminMenu,
  super_admin: superAdminMenu,
}

export function getMenuForRole(role: RoleName): RoleMenu {
  return ROLE_MENU_MAP[role]
}

export function allowedViewsForRole(role: RoleName): string[] {
  const { sections } = getMenuForRole(role)
  const views: string[] = []
  for (const section of sections) {
    for (const item of section.items) {
      if ('view' in item) views.push(item.view)
      if ('children' in item) {
        views.push(...item.children.map((c) => c.view))
        if (item.label === 'University Setup') {
          views.push('university_setup')
        }
      }
    }
  }
  // Always allow profile from account footer
  views.push('profile')
  // Allow in-shell Contact for all except super admin
  if (role !== 'super_admin') {
    views.push('contact')
  }
  return Array.from(new Set(views))
}

export function getFooterItemsForRole(role: RoleName): Array<'contact' | 'logout'> {
  if (role === 'super_admin') return ['logout']
  return ['contact', 'logout']
}
