import type { JSX } from 'react'

import DepartmentsProgramsPage from '@/features/university-setup/pages/DepartmentsProgramsPage'
import EnrollmentsPage from '@/features/university-setup/pages/EnrollmentsPage'
import HistoricalDataPage from '@/features/university-setup/pages/HistoricalDataPage'
import SubjectOfferingsPage from '@/features/university-setup/pages/SubjectOfferingsPage'
import SubjectsPage from '@/features/university-setup/pages/SubjectsPage'
import UniversitySetupOverviewPage from '@/features/university-setup/pages/UniversitySetupOverviewPage'
import UsersPage from '@/features/university-setup/pages/UsersPage'

type UniversitySetupViewId =
  | 'university_setup_overview'
  | 'university_setup_departments_programs'
  | 'university_setup_users'
  | 'university_setup_subjects'
  | 'university_setup_subject_offerings'
  | 'university_setup_enrollments'
  | 'university_setup_historical_data'

type UniversitySetupViewConfig = {
  title: string
  description: string
}

const universitySetupViewRegistry: Record<UniversitySetupViewId, UniversitySetupViewConfig> = {
  university_setup_overview: {
    title: 'Overview',
    description:
      'Track in-progress and completed University Setup imports without keeping the import modal open.',
  },
  university_setup_departments_programs: {
    title: 'Departments & Programs',
    description:
      'Define your academic structure by managing departments and their programs before evaluations and registrations run.',
  },
  university_setup_users: {
    title: 'Users',
    description:
      'Manage students, faculty, and department heads. Roles and statuses here affect access and eligibility across modules.',
  },
  university_setup_subjects: {
    title: 'Subjects',
    description:
      'Maintain your prospectus-style subject catalog (code, title, units) as the basis for offerings and historical imports.',
  },
  university_setup_subject_offerings: {
    title: 'Subject Offerings',
    description:
      'Manage study load-style offerings (EDP, schedule, room, teacher) that link subjects to terms and programs.',
  },
  university_setup_enrollments: {
    title: 'Enrollments',
    description:
      'Manage live enrollment records and import history that connect students to subject offerings for each academic term.',
  },
  university_setup_historical_data: {
    title: 'Historical Evaluations',
    description:
      'Store and review student, department head, and shared-template historical evaluation archives.',
  },
}

export function hasUniversitySetupView(view: string): view is UniversitySetupViewId {
  return view in universitySetupViewRegistry
}

export function renderUniversitySetupView(view: UniversitySetupViewId): JSX.Element {
  if (view === 'university_setup_overview') {
    return <UniversitySetupOverviewPage />
  }
  if (view === 'university_setup_departments_programs') {
    return <DepartmentsProgramsPage />
  }
  if (view === 'university_setup_users') {
    return <UsersPage />
  }
  if (view === 'university_setup_subjects') {
    return <SubjectsPage />
  }
  if (view === 'university_setup_subject_offerings') {
    return <SubjectOfferingsPage />
  }
  if (view === 'university_setup_enrollments') {
    return <EnrollmentsPage />
  }
  return <HistoricalDataPage />
}
