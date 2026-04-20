import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fetchAcademicModalities, fetchAcademicTerms } from '@/api/academic'
import { getUniversitySetupReadiness } from '@/api/university-admin/university-setup-imports'
import {
  analyzeUniversitySetupSubjectOfferingsImport,
  applyUniversitySetupSubjectOfferingsImport,
  createUniversitySetupSubjectOffering,
  discardUniversitySetupSubjectOfferingsImportSession,
  deleteUniversitySetupSubjectOffering,
  downloadSubjectOfferingsTemplate,
  getActiveUniversitySetupSubjectOfferingsImportSession,
  getUniversitySetupSubjectOfferingsImportSession,
  listUniversitySetupSubjectOfferingFacultyOptions,
  listUniversitySetupSubjectOfferingSubjectOptions,
  listUniversitySetupSubjectOfferings,
  listUniversitySetupSubjectOfferingsImportRows,
  updateUniversitySetupSubjectOffering,
} from '@/api/university-admin/subject-offerings'
import SubjectOfferingsPage from '@/features/university-setup/pages/SubjectOfferingsPage'
import { createTestQueryClient, renderWithQueryClient, selectOptionByLabel } from '@/test/utils'

const SUBJECT_OFFERINGS_TEST_TIMEOUT_MS = 35_000
const navigateMock = vi.fn()
const routerStateMock = {
  location: {
    pathname: '/university-admin/dashboard',
    search: {
      view: 'university_setup_subject_offerings',
    } as Record<string, unknown>,
  },
}

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateMock,
  useBlocker: () => ({
    status: 'idle',
    reset: vi.fn(),
    proceed: vi.fn(),
  }),
  useRouterState: ({
    select,
  }: {
    select?: (state: typeof routerStateMock) => unknown
  } = {}) => (select ? select(routerStateMock) : routerStateMock),
}))

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock('@/api/university-admin/subject-offerings', () => ({
  analyzeUniversitySetupSubjectOfferingsImport: vi.fn(),
  applyUniversitySetupSubjectOfferingsImport: vi.fn(),
  discardUniversitySetupSubjectOfferingsImportSession: vi.fn(),
  listUniversitySetupSubjectOfferings: vi.fn(),
  createUniversitySetupSubjectOffering: vi.fn(),
  updateUniversitySetupSubjectOffering: vi.fn(),
  deleteUniversitySetupSubjectOffering: vi.fn(),
  downloadSubjectOfferingsTemplate: vi.fn(),
  getActiveUniversitySetupSubjectOfferingsImportSession: vi.fn(),
  getUniversitySetupSubjectOfferingsImportSession: vi.fn(),
  listUniversitySetupSubjectOfferingsImportRows: vi.fn(),
  listUniversitySetupSubjectOfferingSubjectOptions: vi.fn(),
  listUniversitySetupSubjectOfferingFacultyOptions: vi.fn(),
}))

vi.mock('@/api/academic', () => ({
  fetchAcademicTerms: vi.fn(),
  fetchAcademicModalities: vi.fn(),
}))

vi.mock('@/api/university-admin/university-setup-imports', () => ({
  getUniversitySetupReadiness: vi.fn(),
}))

const MOCK_OFFERINGS_RESPONSE = {
  offerings: [
    {
      id: 1,
      edpCode: '49626',
      subjectId: 101,
      courseCode: 'CC-ACCTG21',
      descriptiveTitle: 'Fundamentals of Accounting',
      days: 'TTHSU',
      startTime: '14:30',
      endTime: '15:30',
      room: 'Room 302',
      subjectType: 'Standard',
      facultyId: 201,
      instructorName: 'Dr. Janette Tanquis',
      schoolTermId: 301,
      academicTermLabel: '2025-2026 · 1st Semester',
      modalityId: 401,
      modalityLabel: 'Face-to-Face',
    },
    {
      id: 2,
      edpCode: '49605',
      subjectId: 102,
      courseCode: 'IT-OOPROG21',
      descriptiveTitle: 'Object-Oriented Programming',
      days: 'MW',
      startTime: '16:30',
      endTime: '18:00',
      room: 'Lab 310',
      subjectType: 'Lab',
      facultyId: 202,
      instructorName: 'Prof. Maria Santos',
      schoolTermId: 302,
      academicTermLabel: '2025-2026 · 2nd Semester',
      modalityId: 402,
      modalityLabel: 'Online',
    },
  ],
  subjects: [
    { id: 101, courseCode: 'CC-ACCTG21', descriptiveTitle: 'Fundamentals of Accounting' },
    { id: 102, courseCode: 'IT-OOPROG21', descriptiveTitle: 'Object-Oriented Programming' },
  ],
  faculty: [
    { id: 201, fullName: 'Dr. Janette Tanquis' },
    { id: 202, fullName: 'Prof. Maria Santos' },
  ],
  pagination: {
    page: 1,
    pageSize: 5,
    totalItems: 2,
    totalPages: 1,
  },
  scopeMeta: {
    hasAnyRecords: true,
    currentScopeHasRecords: true,
    latestTermWithData: {
      schoolTermId: 302,
      academicTermLabel: '2025-2026 · 2nd Semester',
    },
    recommendedDefaultTermFilter: 'current',
  },
}

const MOCK_TERMS = [
  {
    id: 1,
    year_start: 2025,
    year_end: 2026,
    label: 'AY 2025 - 2026',
    is_active: true,
    can_retire: true,
    retire_lock_message: null,
    version: 1,
    owned_by_tenant: true,
    source: 'tenant',
    terms: [
      { id: 301, semester: '1st Semester', label: '1st Semester' },
      { id: 302, semester: '2nd Semester', label: '2nd Semester' },
    ],
  },
]

const MOCK_MODALITIES = [
  { id: 401, name: 'Face-to-Face', label: 'Face-to-Face' },
  { id: 402, name: 'Online', label: 'Online' },
]

const READY_IMPORT_SESSION = {
  sessionId: 51,
  status: 'ready_for_apply' as const,
  sourceFilename: 'subject-offerings.csv',
  rowsDetected: 2,
  validRows: 2,
  warningCount: 1,
  errorCount: 0,
  globalErrors: [],
  lastErrorCode: null,
  lastErrorMessage: null,
  hasStagedRows: true,
  createdAt: '2026-04-12T09:00:00.000Z',
  updatedAt: '2026-04-12T09:02:00.000Z',
  completedAt: null,
  expiresAt: '2026-04-13T09:00:00.000Z',
  duplicateMatches: [
    {
      rowNumber: 3,
      edpCode: '49626',
      existingId: 1,
      existingCourseCode: 'CC-ACCTG21',
      existingAcademicTermLabel: '2025-2026 · 1st Semester',
    },
  ],
  instructorConflicts: [],
  result: null,
}

const COMPLETED_IMPORT_SESSION = {
  ...READY_IMPORT_SESSION,
  status: 'completed' as const,
  completedAt: '2026-04-12T09:05:00.000Z',
  result: {
    rowsDetected: 2,
    validRows: 2,
    warningCount: 1,
    errorCount: 0,
    offeringsCreated: 1,
    offeringsUpdated: 1,
    offeringsSkipped: 0,
  },
}

const QUEUED_IMPORT_SESSION = {
  ...READY_IMPORT_SESSION,
  status: 'apply_queued' as const,
}

describe('SubjectOfferingsPage', { timeout: SUBJECT_OFFERINGS_TEST_TIMEOUT_MS }, () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routerStateMock.location.search = {
      view: 'university_setup_subject_offerings',
    }
    vi.mocked(listUniversitySetupSubjectOfferings).mockImplementation(async (params) => {
      const query = params?.q?.trim().toLowerCase() ?? ''
      const subjectId = params?.subjectId ?? null
      const facultyId = params?.facultyId ?? null
      const offerings = MOCK_OFFERINGS_RESPONSE.offerings.filter((offering) => {
        if (subjectId != null && offering.subjectId !== subjectId) return false
        if (facultyId != null && offering.facultyId !== facultyId) return false
        if (query.length === 0) return true
        return `${offering.edpCode} ${offering.courseCode} ${offering.instructorName}`
          .toLowerCase()
          .includes(query)
      })
      return {
        offerings,
        subjects: structuredClone(MOCK_OFFERINGS_RESPONSE.subjects),
        faculty: structuredClone(MOCK_OFFERINGS_RESPONSE.faculty),
        pagination: {
          page: params?.page ?? 1,
          pageSize: params?.pageSize ?? 5,
          totalItems: offerings.length,
          totalPages: 1,
        },
        scopeMeta: structuredClone(MOCK_OFFERINGS_RESPONSE.scopeMeta),
      }
    })
    vi.mocked(listUniversitySetupSubjectOfferingSubjectOptions).mockImplementation(
      async (params) => {
        const query = params?.q?.trim().toLowerCase() ?? ''
        return MOCK_OFFERINGS_RESPONSE.subjects.filter((subject) =>
          `${subject.courseCode} ${subject.descriptiveTitle}`.toLowerCase().includes(query),
        )
      },
    )
    vi.mocked(listUniversitySetupSubjectOfferingFacultyOptions).mockImplementation(
      async (params) => {
        const query = params?.q?.trim().toLowerCase() ?? ''
        return MOCK_OFFERINGS_RESPONSE.faculty.filter((faculty) =>
          faculty.fullName.toLowerCase().includes(query),
        )
      },
    )
    vi.mocked(getUniversitySetupReadiness).mockResolvedValue({
      items: [
        {
          view: 'university_setup_subject_offerings',
          title: 'Subject Offerings',
          status: 'ready',
          message: 'Ready',
          actionLabel: null,
          actionView: null,
          count: 1,
        },
      ],
    })
    vi.mocked(fetchAcademicTerms).mockResolvedValue(structuredClone(MOCK_TERMS))
    vi.mocked(fetchAcademicModalities).mockResolvedValue(structuredClone(MOCK_MODALITIES))
    vi.mocked(analyzeUniversitySetupSubjectOfferingsImport).mockResolvedValue(
      structuredClone(READY_IMPORT_SESSION),
    )
    vi.mocked(applyUniversitySetupSubjectOfferingsImport).mockResolvedValue(
      structuredClone(COMPLETED_IMPORT_SESSION),
    )
    vi.mocked(discardUniversitySetupSubjectOfferingsImportSession).mockResolvedValue({
      sessionId: READY_IMPORT_SESSION.sessionId,
      discarded: true,
    })
    vi.mocked(getActiveUniversitySetupSubjectOfferingsImportSession).mockResolvedValue(null)
    vi.mocked(getUniversitySetupSubjectOfferingsImportSession).mockResolvedValue(
      structuredClone(READY_IMPORT_SESSION),
    )
    vi.mocked(listUniversitySetupSubjectOfferingsImportRows).mockResolvedValue({
      rows: [
        {
          rowNumber: 2,
          academicYearLabel: '2025-2026',
          semester: '1st Semester',
          modality: 'Face-to-Face',
          edpCode: '00016',
          subjectCode: 'CHEM101',
          facultySchoolId: '20240021',
          subjectType: 'Standard',
          days: 'MWF',
          startTime: '08:00',
          endTime: '09:00',
          room: 'RM-201',
          status: 'valid',
          messages: [],
          courseCode: 'CHEM101',
          descriptiveTitle: 'General Chemistry',
          instructorName: 'Dr. Janette Tanquis',
          academicTermLabel: '2025-2026 · 1st Semester',
        },
        {
          rowNumber: 3,
          academicYearLabel: '2025-2026',
          semester: '1st Semester',
          modality: 'Hybrid',
          edpCode: '49626',
          subjectCode: 'HRM35',
          facultySchoolId: '20240031',
          subjectType: 'Lab',
          days: 'TTh',
          startTime: '13:00',
          endTime: '15:00',
          room: 'HRM-LAB',
          status: 'warning',
          messages: ['EDP code "49626" already exists in your university.'],
          courseCode: 'HRM35',
          descriptiveTitle: 'Hospitality Management Operations',
          instructorName: 'Prof. Maria Santos',
          academicTermLabel: '2025-2026 · 1st Semester',
        },
      ],
      pagination: {
        page: 1,
        pageSize: 5,
        totalItems: 2,
        totalPages: 1,
      },
    })
    vi.mocked(createUniversitySetupSubjectOffering).mockResolvedValue(
      MOCK_OFFERINGS_RESPONSE.offerings[0],
    )
    vi.mocked(updateUniversitySetupSubjectOffering).mockResolvedValue(
      MOCK_OFFERINGS_RESPONSE.offerings[1],
    )
    vi.mocked(deleteUniversitySetupSubjectOffering).mockResolvedValue()
    vi.mocked(downloadSubjectOfferingsTemplate).mockImplementation(() => {})
  })

  it('splits offering records and option loading while defaulting records to current scope', async () => {
    renderWithQueryClient(<SubjectOfferingsPage />)

    await waitFor(() => expect(listUniversitySetupSubjectOfferings).toHaveBeenCalled())

    expect(vi.mocked(listUniversitySetupSubjectOfferings)).toHaveBeenCalledWith(
      expect.objectContaining({
        currentOnly: true,
        includeOptions: false,
        includeRecords: true,
      }),
    )
    await waitFor(() =>
      expect(listUniversitySetupSubjectOfferingSubjectOptions).toHaveBeenCalledWith({
        q: '',
        limit: 25,
      }),
    )
    await waitFor(() =>
      expect(listUniversitySetupSubjectOfferingFacultyOptions).toHaveBeenCalledWith({
        q: '',
        limit: 25,
      }),
    )
  })

  it('loads real offerings, preserves the current columns, and keeps import visible', async () => {
    renderWithQueryClient(<SubjectOfferingsPage />)

    expect(await screen.findByText('00049626')).toBeInTheDocument()

    const namedHeaders = screen
      .getAllByRole('columnheader')
      .map((header) => header.textContent?.trim() ?? '')
      .filter(Boolean)

    expect(namedHeaders).toEqual([
      'EDP Code',
      'Course Code',
      'Schedule',
      'Academic Term',
      'Instructor',
      'Action',
    ])

    expect(screen.queryByRole('columnheader', { name: /^Program$/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Import$/i })).toBeEnabled()
    expect(screen.getByText('TTHSU • 2:30 PM – 3:30 PM')).toBeInTheDocument()
  })

  it('skips readiness fetch on first render and checks it when import opens', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectOfferingsPage />)

    await screen.findByText('00049626')
    expect(getUniversitySetupReadiness).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /^Import$/i }))

    expect(getUniversitySetupReadiness).toHaveBeenCalledTimes(1)
    expect(
      await screen.findByRole('dialog', { name: /Import Subject Offerings/i }),
    ).toBeInTheDocument()
  })

  it('filters offerings by search term and teacher', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectOfferingsPage />)
    await screen.findByText('00049626')

    await user.type(screen.getByRole('textbox', { name: /Search subject offerings/i }), 'ooprog')
    expect(await screen.findByText('IT-OOPROG21')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByText('CC-ACCTG21')).not.toBeInTheDocument()
    })

    await user.clear(screen.getByRole('textbox', { name: /Search subject offerings/i }))
    await user.click(screen.getByRole('combobox', { name: /Filter offerings by teacher/i }))
    const teacherOptions = screen.getByTestId('filter-offerings-by-teacher-options')
    await screen.findByRole('option', { name: /Prof\. Maria Santos/i })
    await user.click(within(teacherOptions).getByText(/Prof\. Maria Santos/i))
    expect((await screen.findAllByText('Prof. Maria Santos')).length).toBeGreaterThan(0)
    await waitFor(() => {
      expect(screen.queryByText('Dr. Janette Tanquis')).not.toBeInTheDocument()
    })
  })

  it('falls back to latest term with data when current scope is empty, then explains empty current scope on manual switch', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    vi.mocked(fetchAcademicTerms).mockResolvedValueOnce([
      {
        id: 1,
        year_start: 2025,
        year_end: 2026,
        label: 'AY 2025 - 2026',
        is_active: true,
        can_retire: true,
        retire_lock_message: null,
        version: 1,
        owned_by_tenant: true,
        source: 'tenant',
        terms: [{ id: 302, semester: '2nd Semester', label: '2nd Semester' }],
      },
      {
        id: 2,
        year_start: 2024,
        year_end: 2025,
        label: 'AY 2024 - 2025',
        is_active: false,
        can_retire: true,
        retire_lock_message: null,
        version: 1,
        owned_by_tenant: true,
        source: 'tenant',
        terms: [{ id: 201, semester: '2nd Semester', label: '2nd Semester' }],
      },
    ])
    vi.mocked(listUniversitySetupSubjectOfferings).mockImplementationOnce(async (params) => {
      expect(params?.currentOnly).toBe(true)
      return {
        offerings: [],
        subjects: structuredClone(MOCK_OFFERINGS_RESPONSE.subjects),
        faculty: structuredClone(MOCK_OFFERINGS_RESPONSE.faculty),
        pagination: { page: 1, pageSize: 5, totalItems: 0, totalPages: 1 },
        scopeMeta: {
          hasAnyRecords: true,
          currentScopeHasRecords: false,
          latestTermWithData: {
            schoolTermId: 201,
            academicTermLabel: '2024-2025 · 2nd Semester',
          },
          recommendedDefaultTermFilter: '201',
        },
      }
    })
    vi.mocked(listUniversitySetupSubjectOfferings).mockImplementationOnce(async (params) => {
      expect(params?.schoolTermId).toBe(201)
      expect(params?.currentOnly).toBe(false)
      return {
        offerings: [
          {
            ...MOCK_OFFERINGS_RESPONSE.offerings[0],
            edpCode: '40101',
            schoolTermId: 201,
            academicTermLabel: '2024-2025 · 2nd Semester',
          },
        ],
        subjects: structuredClone(MOCK_OFFERINGS_RESPONSE.subjects),
        faculty: structuredClone(MOCK_OFFERINGS_RESPONSE.faculty),
        pagination: { page: 1, pageSize: 5, totalItems: 1, totalPages: 1 },
        scopeMeta: {
          hasAnyRecords: true,
          currentScopeHasRecords: false,
          latestTermWithData: {
            schoolTermId: 201,
            academicTermLabel: '2024-2025 · 2nd Semester',
          },
          recommendedDefaultTermFilter: '201',
        },
      }
    })
    vi.mocked(listUniversitySetupSubjectOfferings).mockImplementation(async (params) => {
      if (params?.currentOnly) {
        return {
          offerings: [],
          subjects: structuredClone(MOCK_OFFERINGS_RESPONSE.subjects),
          faculty: structuredClone(MOCK_OFFERINGS_RESPONSE.faculty),
          pagination: { page: 1, pageSize: 5, totalItems: 0, totalPages: 1 },
          scopeMeta: {
            hasAnyRecords: true,
            currentScopeHasRecords: false,
            latestTermWithData: {
              schoolTermId: 201,
              academicTermLabel: '2024-2025 · 2nd Semester',
            },
            recommendedDefaultTermFilter: '201',
          },
        }
      }
      return {
        offerings: [
          {
            ...MOCK_OFFERINGS_RESPONSE.offerings[0],
            edpCode: '40101',
            schoolTermId: 201,
            academicTermLabel: '2024-2025 · 2nd Semester',
          },
        ],
        subjects: structuredClone(MOCK_OFFERINGS_RESPONSE.subjects),
        faculty: structuredClone(MOCK_OFFERINGS_RESPONSE.faculty),
        pagination: { page: 1, pageSize: 5, totalItems: 1, totalPages: 1 },
        scopeMeta: {
          hasAnyRecords: true,
          currentScopeHasRecords: false,
          latestTermWithData: {
            schoolTermId: 201,
            academicTermLabel: '2024-2025 · 2nd Semester',
          },
          recommendedDefaultTermFilter: '201',
        },
      }
    })

    renderWithQueryClient(<SubjectOfferingsPage />)

    expect(await screen.findByText('00040101')).toBeInTheDocument()
    await waitFor(() =>
      expect(listUniversitySetupSubjectOfferings).toHaveBeenCalledWith(
        expect.objectContaining({ schoolTermId: 201, currentOnly: false }),
      ),
    )

    await selectOptionByLabel(
      user,
      /Subject offerings academic term filter/i,
      /Current \/ active terms/i,
    )
    expect(await screen.findByText(/No current \/ active term offerings/i)).toBeInTheDocument()
    expect(
      screen.getByText(/Latest available offerings are in 2024-2025 · 2nd Semester/i),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /View latest term/i }))
    expect(await screen.findByText('00040101')).toBeInTheDocument()
  })

  it('uses searchable subject filter copy and capped scroll container', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectOfferingsPage />)
    await screen.findByText('00049626')

    const subjectFilter = screen.getByRole('combobox', { name: /Filter offerings by subject/i })
    expect(subjectFilter).toHaveTextContent(/Filter by Subject/i)

    await user.click(subjectFilter)
    const optionsList = screen.getByTestId('filter-offerings-by-subject-options')
    expect(optionsList).toHaveClass('max-h-56')

    const searchInput = screen.getByPlaceholderText(/Search subjects/i)
    await user.type(searchInput, 'Object-Oriented')
    await screen.findByRole('option', { name: /IT-OOPROG21 — Object-Oriented Programming/i })
    await user.click(await screen.findByText(/IT-OOPROG21 — Object-Oriented Programming/i))

    expect(await screen.findByText('IT-OOPROG21')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByText('CC-ACCTG21')).not.toBeInTheDocument()
    })
  })

  it('uses selectors for course code, instructor, academic term, modality, and subject type when creating', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectOfferingsPage />)
    await screen.findByText('00049626')

    await user.click(screen.getByRole('button', { name: /Add offering/i }))
    const dialog = await screen.findByRole('dialog', { name: /Add Offering Details/i })
    await waitFor(() => expect(listUniversitySetupSubjectOfferingSubjectOptions).toHaveBeenCalled())
    await waitFor(() => expect(listUniversitySetupSubjectOfferingFacultyOptions).toHaveBeenCalled())

    expect(within(dialog).queryByLabelText(/^Program$/i)).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('combobox', { name: /^Course Code$/i })).toBeInTheDocument()
    expect(within(dialog).queryByRole('combobox', { name: /^Instructor$/i })).toBeInTheDocument()
    expect(within(dialog).queryByRole('combobox', { name: /^Academic Term$/i })).toBeInTheDocument()
    expect(within(dialog).queryByRole('combobox', { name: /^Modality$/i })).toBeInTheDocument()
    expect(within(dialog).queryByRole('combobox', { name: /^Subject Type$/i })).toBeInTheDocument()

    await user.type(within(dialog).getByLabelText(/^EDP Code$/i), '60001')
    await selectOptionByLabel(user, /^Course Code$/i, /IT-OOPROG21/i, dialog)
    await selectOptionByLabel(user, /^Days$/i, /^MW$/i, dialog)
    await user.type(within(dialog).getByLabelText(/^Start time$/i), '16:30')
    await user.type(within(dialog).getByLabelText(/^End time$/i), '18:00')
    await user.type(within(dialog).getByLabelText(/^Room$/i), 'Lab 310')
    await selectOptionByLabel(user, /^Instructor$/i, /Prof. Maria Santos/i, dialog)
    await selectOptionByLabel(user, /^Academic Term$/i, /2025-2026 · 2nd Semester/i, dialog)
    await selectOptionByLabel(user, /^Modality$/i, /^Online$/i, dialog)
    await selectOptionByLabel(user, /^Subject Type$/i, /^Lab$/i, dialog)
    await user.click(within(dialog).getByRole('button', { name: /^Add Offerings$/i }))

    expect(createUniversitySetupSubjectOffering).toHaveBeenCalledWith({
      edpCode: '60001',
      subjectId: 102,
      facultyId: 202,
      schoolTermId: 302,
      modalityId: 402,
      subjectType: 'Lab',
      days: 'MW',
      startTime: '16:30',
      endTime: '18:00',
      room: 'Lab 310',
    })
  })

  it('updates an offering from the edit modal', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectOfferingsPage />)
    await screen.findByText('00049626')

    await user.click(screen.getByRole('button', { name: /Edit offering 00049626/i }))
    const dialog = await screen.findByRole('dialog', { name: /Edit Offering Details/i })

    expect(within(dialog).getByLabelText(/^EDP Code$/i)).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: /^Unlock$/i }))
    const confirmDialog = await screen.findByRole('dialog', { name: /Unlock EDP code\?/i })
    await user.click(within(confirmDialog).getByRole('button', { name: /Unlock EDP Code/i }))
    expect(within(dialog).getByLabelText(/^EDP Code$/i)).toBeEnabled()
    await user.clear(within(dialog).getByLabelText(/^EDP Code$/i))
    await user.type(within(dialog).getByLabelText(/^EDP Code$/i), '49627')
    await user.clear(within(dialog).getByLabelText(/^Room$/i))
    await user.type(within(dialog).getByLabelText(/^Room$/i), 'Hybrid Room')
    await selectOptionByLabel(user, /^Subject Type$/i, /^Lab$/i, dialog)
    await user.click(within(dialog).getByRole('button', { name: /^Edit Offerings$/i }))

    expect(updateUniversitySetupSubjectOffering).toHaveBeenCalledWith(1, {
      edpCode: '49627',
      subjectId: 101,
      facultyId: 201,
      schoolTermId: 301,
      modalityId: 401,
      subjectType: 'Lab',
      days: 'TTHSU',
      startTime: '14:30',
      endTime: '15:30',
      room: 'Hybrid Room',
    })
  })

  it('archives an offering from the archive dialog', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectOfferingsPage />)
    await screen.findByText('00049626')

    await user.click(screen.getByRole('button', { name: /Archive offering 00049626/i }))
    await user.click(screen.getByRole('button', { name: /^Archive$/i }))

    expect(deleteUniversitySetupSubjectOffering).toHaveBeenCalledWith(1)
  })

  it('downloads the subject offerings import template', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectOfferingsPage />)
    await screen.findByText('00049626')

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    await user.click(screen.getByRole('button', { name: /Download import template/i }))

    expect(downloadSubjectOfferingsTemplate).toHaveBeenCalledTimes(1)
  })

  it('hides the empty-state action when subject offering prerequisites are not ready', async () => {
    vi.mocked(listUniversitySetupSubjectOfferings).mockResolvedValue({
      offerings: [],
      subjects: [],
      faculty: [],
      pagination: {
        page: 1,
        pageSize: 5,
        totalItems: 0,
        totalPages: 1,
      },
      scopeMeta: {
        hasAnyRecords: false,
        currentScopeHasRecords: false,
        latestTermWithData: null,
        recommendedDefaultTermFilter: 'current',
      },
    })
    vi.mocked(getUniversitySetupReadiness).mockResolvedValue({
      items: [
        {
          view: 'university_setup_subject_offerings',
          title: 'Subject Offerings',
          status: 'blocked',
          message: 'Subject offerings need at least one subject and one active faculty user.',
          actionLabel: 'Open prerequisites',
          actionView: 'university_setup_subjects',
          count: 0,
        },
      ],
    })

    const queryClient = createTestQueryClient()
    queryClient.setQueryData(['university-setup', 'readiness'], {
      items: [
        {
          view: 'university_setup_subject_offerings',
          title: 'Subject Offerings',
          status: 'blocked',
          message: 'Subject offerings need at least one subject and one active faculty user.',
          actionLabel: 'Open prerequisites',
          actionView: 'university_setup_subjects',
          count: 0,
        },
      ],
    })
    renderWithQueryClient(<SubjectOfferingsPage />, queryClient)

    const emptyState = (await screen.findByText(/No offerings yet/i)).closest('td')
    expect(emptyState).not.toBeNull()
    expect(
      within(emptyState as HTMLTableCellElement).queryByRole('button', { name: /Add offering/i }),
    ).not.toBeInTheDocument()
  })

  it('analyzes and applies a subject offerings import file', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<SubjectOfferingsPage />)
    await screen.findByText('00049626')

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    const dialog = await screen.findByRole('dialog', { name: /Import Subject Offerings/i })

    const fileInput = within(dialog).getByLabelText(/CSV File/i)
    const file = new File(
      [
        'academic_year,term,delivery_mode,offering_code,subject_code,faculty_school_id,subject_type,days,start_time,end_time,room\n' +
          '2025-2026,1st Semester,Face-to-Face,00016,CHEM101,20240021,Standard,MWF,08:00,09:00,RM-201\n' +
          '2025-2026,1st Semester,Hybrid,49626,HRM35,20240031,Lab,TTh,13:00,15:00,HRM-LAB\n',
      ],
      'subject-offerings.csv',
      { type: 'text/csv' },
    )
    await user.upload(fileInput, file)
    await user.click(within(dialog).getByRole('button', { name: /Analyze File/i }))

    await waitFor(() =>
      expect(analyzeUniversitySetupSubjectOfferingsImport).toHaveBeenCalledTimes(1),
    )
    const reviewDialog = await screen.findByRole('dialog', { name: /Import Subject Offerings/i })
    expect(await within(reviewDialog).findByText(/Validation summary/i)).toBeInTheDocument()
    expect(await within(reviewDialog).findByText(/1 duplicate match detected/i)).toBeInTheDocument()

    await user.click(within(reviewDialog).getByRole('button', { name: /Import Rows/i }))

    await waitFor(() =>
      expect(applyUniversitySetupSubjectOfferingsImport).toHaveBeenCalledWith({
        sessionId: 51,
        duplicateMode: 'replace',
        instructorConflictMode: 'use_existing',
      }),
    )
  })

  it('does not refetch offerings list while import is only queued', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    vi.mocked(applyUniversitySetupSubjectOfferingsImport).mockResolvedValueOnce(
      structuredClone(QUEUED_IMPORT_SESSION),
    )

    renderWithQueryClient(<SubjectOfferingsPage />)
    await screen.findByText('00049626')
    const initialListCalls = vi.mocked(listUniversitySetupSubjectOfferings).mock.calls.length

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    const dialog = await screen.findByRole('dialog', { name: /Import Subject Offerings/i })
    await user.upload(
      within(dialog).getByLabelText(/CSV File/i),
      new File(
        [
          'academic_year,term,delivery_mode,offering_code,subject_code\n2025-2026,1st Semester,Face-to-Face,00016,CHEM101\n',
        ],
        'subject-offerings.csv',
        {
          type: 'text/csv',
        },
      ),
    )
    await user.click(within(dialog).getByRole('button', { name: /Analyze File/i }))
    const reviewDialog = await screen.findByRole('dialog', { name: /Import Subject Offerings/i })
    await user.click(within(reviewDialog).getByRole('button', { name: /Import Rows/i }))

    await waitFor(() =>
      expect(applyUniversitySetupSubjectOfferingsImport).toHaveBeenCalledWith({
        sessionId: 51,
        duplicateMode: 'replace',
        instructorConflictMode: 'use_existing',
      }),
    )
    expect(listUniversitySetupSubjectOfferings).toHaveBeenCalledTimes(initialListCalls)
  })

  it('shows instructor leading-zero conflicts and sends chosen conflict mode', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    const instructorConflictSession = {
      ...READY_IMPORT_SESSION,
      duplicateMatches: [],
      instructorConflicts: [
        {
          rowNumber: 4,
          facultySchoolId: '0201242',
          existingId: 201,
          existingSchoolId: '201242',
          existingFullName: 'Dr. Janette Tanquis',
        },
      ],
    }
    vi.mocked(getActiveUniversitySetupSubjectOfferingsImportSession).mockResolvedValue(
      instructorConflictSession,
    )
    vi.mocked(getUniversitySetupSubjectOfferingsImportSession).mockResolvedValue(
      instructorConflictSession,
    )

    renderWithQueryClient(<SubjectOfferingsPage />)
    await screen.findByText('00049626')
    await user.click(screen.getByRole('button', { name: /^Import$/i }))

    const reviewDialog = await screen.findByRole('dialog', { name: /Import Subject Offerings/i })
    expect(await within(reviewDialog).findByText(/Instructor ID conflicts/i)).toBeVisible()
    expect(
      within(reviewDialog).getAllByText(
        (_, node) =>
          node?.textContent?.includes('leading zeros from existing School ID 201242') ?? false,
      )[0],
    ).toBeVisible()
    await selectOptionByLabel(user, /Conflict mode/i, /^Skip affected rows$/i)
    await user.click(screen.getByRole('button', { name: /Import Rows/i }))

    await waitFor(() =>
      expect(applyUniversitySetupSubjectOfferingsImport).toHaveBeenCalledWith({
        sessionId: 51,
        duplicateMode: 'replace',
        instructorConflictMode: 'skip_affected',
      }),
    )
  })
})
