export type StudentDashboardEvaluation = {
  id: number
  edpCode: string
  courseCode: string
  facultyName: string
  facultyAvatar: string
  status: 'Pending' | 'Completed'
}

export type StudentHistoryEvaluation = StudentDashboardEvaluation & {
  academicYear: string
  semester: string
  term: 'Midterm' | 'Final'
  submittedDate: string
}

export const STUDENT_PROFILE = {
  firstName: 'Judy Lou',
  semester: '1st Semester',
  academicYear: '2025-2026',
} as const

export const STUDENT_EVALUATION_PERIOD = {
  semester: '1st Semester',
  academicYear: '2025-2026',
  startDate: 'September 1, 2026',
  endDate: 'October 30, 2026',
  isActive: true,
} as const

export const STUDENT_DASHBOARD_EVALUATIONS: StudentDashboardEvaluation[] = [
  {
    id: 1,
    edpCode: '44760',
    courseCode: 'IT-CPSTONE40',
    facultyName: 'Dr. Alexander Y. Bucol',
    facultyAvatar: '',
    status: 'Pending',
  },
  {
    id: 2,
    edpCode: '44744',
    courseCode: 'IT-FREE EL 4',
    facultyName: 'Ms. Analou S. Cag-Ong',
    facultyAvatar: '',
    status: 'Pending',
  },
  {
    id: 3,
    edpCode: '44736',
    courseCode: 'IT-ELECT3',
    facultyName: 'Ms. Jeseica C. Reyes',
    facultyAvatar: '',
    status: 'Completed',
  },
  {
    id: 4,
    edpCode: '44752',
    courseCode: 'LIT 11',
    facultyName: 'Ms. Virginia Verdun',
    facultyAvatar: '',
    status: 'Completed',
  },
]

export const STUDENT_EVALUATION_HISTORY: StudentHistoryEvaluation[] = [
  {
    id: 1,
    academicYear: '2025-2026',
    semester: '1st Semester',
    term: 'Midterm',
    edpCode: '44760',
    courseCode: 'IT-CPSTONE40',
    facultyName: 'Dr. Alexander Y. Bucol',
    submittedDate: 'Oct 15, 2025',
    facultyAvatar: '',
    status: 'Completed',
  },
  {
    id: 2,
    academicYear: '2025-2026',
    semester: '1st Semester',
    term: 'Midterm',
    edpCode: '44744',
    courseCode: 'IT-FREE EL 4',
    facultyName: 'Ms. Analou S. Cag-Ong',
    submittedDate: 'Oct 12, 2025',
    facultyAvatar: '',
    status: 'Completed',
  },
  {
    id: 3,
    academicYear: '2024-2025',
    semester: '2nd Semester',
    term: 'Final',
    edpCode: '44736',
    courseCode: 'IT-ELECT3',
    facultyName: 'Ms. Jeseica C. Reyes',
    submittedDate: 'Mar 01, 2025',
    facultyAvatar: '',
    status: 'Completed',
  },
  {
    id: 4,
    academicYear: '2024-2025',
    semester: '1st Semester',
    term: 'Final',
    edpCode: '44752',
    courseCode: 'LIT 11',
    facultyName: 'Ms. Virginia Verdun',
    submittedDate: 'Nov 20, 2024',
    facultyAvatar: '',
    status: 'Completed',
  },
]
