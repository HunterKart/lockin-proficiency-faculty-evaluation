export type DepartmentHeadTeacher = {
  id: number
  facultyName: string
  edpCode: string
  facultyAvatar: string
  status: 'Pending' | 'Completed'
  department: string
  email: string
  employmentType: string
}

export type DepartmentHeadHistoryEvaluation = DepartmentHeadTeacher & {
  academicYear: string
  semester: string
  term: 'Midterm' | 'Final'
  submittedDate: string
}

export const DEPARTMENT_HEAD_EVALUATION_PERIOD = {
  semester: '1st Semester',
  academicYear: '2025-2026',
  startDate: 'September 1, 2026',
  endDate: 'October 30, 2026',
  isActive: true,
} as const

export const DEPARTMENT_HEAD_EVALUATIONS: DepartmentHeadTeacher[] = [
  {
    id: 1,
    edpCode: 'UCLM-DEP-001A',
    facultyName: 'Dr. Alexander Y. Bucol',
    facultyAvatar: '',
    status: 'Pending',
    department: 'College of Computer Studies',
    email: 'alex.bucol@uclm.edu.ph',
    employmentType: 'Full-time Professor',
  },
  {
    id: 2,
    edpCode: 'UCLM-DEP-001B',
    facultyName: 'Ms. Analou S. Cag-Ong',
    facultyAvatar: '',
    status: 'Pending',
    department: 'College of Computer Studies',
    email: 'analou.cagong@uclm.edu.ph',
    employmentType: 'Part-time Instructor',
  },
  {
    id: 3,
    edpCode: 'UCLM-DEP-001C',
    facultyName: 'Ms. Jeseica C. Reyes',
    facultyAvatar: '',
    status: 'Completed',
    department: 'College of Computer Studies',
    email: 'jeseica.reyes@uclm.edu.ph',
    employmentType: 'Full-time Instructor',
  },
  {
    id: 4,
    edpCode: 'UCLM-DEP-001D',
    facultyName: 'Ms. Virginia Verdun',
    facultyAvatar: '',
    status: 'Completed',
    department: 'College of Computer Studies',
    email: 'virginia.verdun@uclm.edu.ph',
    employmentType: 'Associate Professor',
  },
]

export const DEPARTMENT_HEAD_EVALUATION_HISTORY: DepartmentHeadHistoryEvaluation[] = [
  {
    id: 1,
    academicYear: '2025-2026',
    semester: '1st Semester',
    term: 'Midterm',
    facultyName: 'Dr. Alexander Y. Bucol',
    edpCode: '44760',
    facultyAvatar: '',
    status: 'Completed',
    department: 'College of Computer Studies',
    email: 'alex.bucol@uclm.edu.ph',
    employmentType: 'Full-time Professor',
    submittedDate: 'Jan 10, 2026',
  },
  {
    id: 2,
    academicYear: '2024-2025',
    semester: '2nd Semester',
    term: 'Final',
    facultyName: 'Ms. Analou S. Cag-Ong',
    edpCode: '44744',
    facultyAvatar: '',
    status: 'Completed',
    department: 'College of Computer Studies',
    email: 'analou.cagong@uclm.edu.ph',
    employmentType: 'Part-time Instructor',
    submittedDate: 'Feb 1, 2026',
  },
  {
    id: 3,
    academicYear: '2025-2026',
    semester: '2nd Semester',
    term: 'Midterm',
    facultyName: 'Ms. Jeseica C. Reyes',
    edpCode: '44736',
    facultyAvatar: '',
    status: 'Completed',
    department: 'College of Computer Studies',
    email: 'jeseica.reyes@uclm.edu.ph',
    employmentType: 'Full-time Instructor',
    submittedDate: 'Mar 4, 2026',
  },
  {
    id: 4,
    academicYear: '2020-2021',
    semester: '1st Semester',
    term: 'Final',
    facultyName: 'Ms. Virginia Verdun',
    edpCode: '44752',
    facultyAvatar: '',
    status: 'Completed',
    department: 'College of Computer Studies',
    email: 'virginia.verdun@uclm.edu.ph',
    employmentType: 'Associate Professor',
    submittedDate: 'Apr 30, 2026',
  },
]
