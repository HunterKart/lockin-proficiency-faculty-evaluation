import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'

import type { TemplateStatus, TemplateSummary } from '@/api/evaluations/templates'
import { getUniversitySetupReadiness } from '@/api/university-admin/university-setup-imports'
import {
  analyzeHistoricalEvaluationsImport,
  applyHistoricalEvaluationsImport,
  discardHistoricalEvaluationsImportSession,
  downloadHistoricalEvaluationArchiveGroup,
  downloadHistoricalEvaluationsImportTemplate,
  getActiveHistoricalEvaluationsImportSession,
  getHistoricalEvaluationsImportSession,
  listHistoricalEvaluationsImportRows,
  listHistoricalEvaluationArchives,
  revalidateHistoricalEvaluationsImport,
} from '@/api/university-admin/historical-evaluations'
import { listDepartmentsPrograms } from '@/api/university-admin/university-setup'
import HistoricalDataPage from '@/features/university-setup/pages/HistoricalDataPage'
import { createTestQueryClient, renderWithQueryClient, selectOptionByLabel } from '@/test/utils'

const navigateMock = vi.fn()
const routerStateMock = {
  location: {
    pathname: '/university-admin/dashboard',
    search: {
      view: 'university_setup_historical_data',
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

const schedulingTemplatesQueryState: {
  data: TemplateSummary[]
  isLoading: boolean
  isError: boolean
} = {
  data: [],
  isLoading: false,
  isError: false,
}

const academicTermsQueryState: {
  data: Array<{
    id: number
    year_start: number
    year_end: number
    label: string
    is_active: boolean
    can_retire: boolean
    retire_lock_message: string | null
    version: number
    owned_by_tenant: boolean | null
    source: 'system' | 'tenant' | null
    terms: Array<{
      id: number
      semester: '1st Semester' | '2nd Semester' | 'Summer'
      label: string
    }>
  }>
  isLoading: boolean
  isError: boolean
} = {
  data: [],
  isLoading: false,
  isError: false,
}

vi.mock('@/hooks/useEvaluationTemplates', () => ({
  useAssignmentSchedulingTemplates: () => schedulingTemplatesQueryState,
}))

vi.mock('@/hooks/useAcademicReferences', () => ({
  useAcademicTerms: () => academicTermsQueryState,
}))

vi.mock('@/api/university-admin/historical-evaluations', () => ({
  listHistoricalEvaluationArchives: vi.fn(),
  analyzeHistoricalEvaluationsImport: vi.fn(),
  applyHistoricalEvaluationsImport: vi.fn(),
  discardHistoricalEvaluationsImportSession: vi.fn(),
  getActiveHistoricalEvaluationsImportSession: vi.fn(),
  getHistoricalEvaluationsImportSession: vi.fn(),
  listHistoricalEvaluationsImportRows: vi.fn(),
  downloadHistoricalEvaluationArchiveGroup: vi.fn(),
  downloadHistoricalEvaluationsImportTemplate: vi.fn(),
  revalidateHistoricalEvaluationsImport: vi.fn(),
}))

vi.mock('@/api/university-admin/university-setup', () => ({
  listDepartmentsPrograms: vi.fn(),
}))

vi.mock('@/api/university-admin/university-setup-imports', () => ({
  getUniversitySetupReadiness: vi.fn(),
}))

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

const listArchivesMock = vi.mocked(listHistoricalEvaluationArchives)
const analyzeImportMock = vi.mocked(analyzeHistoricalEvaluationsImport)
const applyImportMock = vi.mocked(applyHistoricalEvaluationsImport)
const discardImportMock = vi.mocked(discardHistoricalEvaluationsImportSession)
const getActiveImportSessionMock = vi.mocked(getActiveHistoricalEvaluationsImportSession)
const getImportSessionMock = vi.mocked(getHistoricalEvaluationsImportSession)
const listImportRowsMock = vi.mocked(listHistoricalEvaluationsImportRows)
const downloadArchiveGroupMock = vi.mocked(downloadHistoricalEvaluationArchiveGroup)
const downloadTemplateMock = vi.mocked(downloadHistoricalEvaluationsImportTemplate)
const revalidateImportMock = vi.mocked(revalidateHistoricalEvaluationsImport)
const getReadinessMock = vi.mocked(getUniversitySetupReadiness)
const listDepartmentsProgramsMock = vi.mocked(listDepartmentsPrograms)

function buildTemplateSummary(
  id: number,
  name: string,
  status: TemplateStatus,
  version: number,
  intendedEvaluator: TemplateSummary['intended_evaluator'] = 'student',
): TemplateSummary {
  return {
    id,
    code: `TMP-${id}`,
    name,
    intended_evaluator: intendedEvaluator,
    status,
    likert_scale: '5_point',
    version,
    created_at: '2026-04-01T00:00:00.000Z',
    updated_at: '2026-04-01T00:00:00.000Z',
    assigned_counts: { active: 0, scheduled: 0 },
    can_edit: true,
    can_archive: status !== 'assigned',
    edit_lock_message: null,
    archive_lock_message: null,
  }
}

const READY_IMPORT_SESSION = {
  sessionId: 41,
  status: 'ready_for_apply' as const,
  sourceFilename: 'BasicEd.xlsx',
  rowsDetected: 1,
  validRows: 1,
  warningCount: 0,
  errorCount: 0,
  globalErrors: [],
  lastErrorCode: null,
  lastErrorMessage: null,
  hasStagedRows: true,
  createdAt: '2026-04-11T08:00:00.000Z',
  updatedAt: '2026-04-11T08:00:00.000Z',
  completedAt: null,
  expiresAt: '2026-04-12T08:00:00.000Z',
  sourceLabel: 'BasicEd.xlsx',
  academicYearLabel: '2026-2027',
  semesterLabel: '1st Semester',
  majorDepartmentId: 301,
  majorDepartmentLabel: 'College',
  groupId: null,
  importMode: 'students_only' as const,
  evaluatorSource: 'student' as const,
  templateId: 101,
  templateVersionNumber: 3,
  taxonomyMappings: [],
  rowResolutions: [],
  departmentResolutionOptions: [],
  majorDepartmentResolutionOptions: [],
  duplicateCandidates: [],
  potentialDuplicateMode: null,
  result: null,
}

const COMPLETED_IMPORT_SESSION = {
  ...READY_IMPORT_SESSION,
  status: 'completed' as const,
  completedAt: '2026-04-11T08:05:00.000Z',
  result: {
    archiveId: 91,
    rowsDetected: 1,
    validRows: 1,
    warningCount: 0,
    errorCount: 0,
    recordsCreated: 1,
    sectionsCreated: 1,
  },
}

const IMPORT_ROWS_RESPONSE = {
  rows: [
    {
      rowNumber: 2,
      studentSchoolId: '8399206',
      studentLastName: 'OCAÑA',
      studentFirstName: 'MARY JOYCE',
      subjectOfferingEdpCode: '39016',
      subjectTitle: 'BRN CHEM 101',
      subjectSubType: null,
      facultySchoolId: '200324',
      facultyLastName: 'ARANZADO',
      facultyFirstName: 'MARIA LEE',
      majorDepartmentLabel: 'College',
      departmentLabel: 'College of Nursing',
      programLabel: 'BSN',
      classSectionLabel: 'BSN-1A',
      activeTermLabel: '2024-2025 1st sem',
      registeredOn: '8/12/2024 16:40',
      sections: [{ sectionNumber: 1, ratingValuesCsv: '3,3,3,3,3,3,3,3', sectionScore: 4 }],
      openResponses: [{ responseOrder: 1, responseText: 'Respectful teacher' }],
      status: 'valid' as const,
      messages: [],
      matchedStudentId: 11,
      matchedFacultyId: 12,
      matchedSubjectOfferingId: 13,
      resolvedMajorDepartmentLabel: 'College',
      resolvedDepartmentLabel: 'College of Nursing',
      majorDepartmentResolutionStatus: 'provided' as const,
      departmentResolutionStatus: 'provided' as const,
      suggestedMajorDepartmentId: null,
      suggestedMajorDepartmentLabel: null,
      suggestedDepartmentId: null,
      suggestedDepartmentLabel: null,
    },
  ],
  pagination: {
    page: 1,
    pageSize: 5,
    totalItems: 1,
    totalPages: 1,
  },
}

async function advanceToUploadStep(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByRole('button', { name: /^Import$/i }))
  const dialog = screen.getByRole('dialog', { name: /Import Historical Evaluations/i })
  await user.click(within(dialog).getByRole('radio', { name: /^Students only$/i }))
  await selectOptionByLabel(user, /Academic Year/i, /^2026-2027$/i)
  await selectOptionByLabel(user, /Major Department/i, /^College \(COL\)$/i)
  await selectOptionByLabel(user, /Semester/i, /^1st Semester$/i)
  await selectOptionByLabel(user, /Student template/i, /Student Faculty Evaluation · Active · v3/i)
  await user.click(within(dialog).getByRole('button', { name: /^Continue$/i }))
}

describe('HistoricalDataPage', () => {
  beforeEach(() => {
    navigateMock.mockReset()
    routerStateMock.location.pathname = '/university-admin/dashboard'
    routerStateMock.location.search = {
      view: 'university_setup_historical_data',
    }

    schedulingTemplatesQueryState.isLoading = false
    schedulingTemplatesQueryState.isError = false
    schedulingTemplatesQueryState.data = [
      buildTemplateSummary(101, 'Student Faculty Evaluation', 'active', 3),
      buildTemplateSummary(102, 'Legacy Faculty Evaluation', 'archived', 2),
      buildTemplateSummary(103, 'Department Head Evaluation', 'active', 1, 'department_head'),
    ]
    academicTermsQueryState.isLoading = false
    academicTermsQueryState.isError = false
    academicTermsQueryState.data = [
      {
        id: 1,
        year_start: 2026,
        year_end: 2027,
        label: '2026-2027',
        is_active: true,
        can_retire: false,
        retire_lock_message: null,
        version: 1,
        owned_by_tenant: true,
        source: 'tenant',
        terms: [
          { id: 11, semester: '1st Semester', label: '1st Semester' },
          { id: 12, semester: '2nd Semester', label: '2nd Semester' },
        ],
      },
      {
        id: 2,
        year_start: 2025,
        year_end: 2026,
        label: '2025-2026',
        is_active: false,
        can_retire: false,
        retire_lock_message: null,
        version: 1,
        owned_by_tenant: true,
        source: 'tenant',
        terms: [{ id: 21, semester: '1st Semester', label: '1st Semester' }],
      },
    ]
    listDepartmentsProgramsMock.mockResolvedValue({
      departments: [],
      headUsers: [],
      majorDepartments: [{ id: 301, name: 'College', shortName: 'COL' }],
      pagination: { page: 1, pageSize: 1, totalItems: 0, totalPages: 1 },
    })

    listArchivesMock.mockResolvedValue({
      groups: [
        {
          academicYearLabel: '2024-2025',
          semesterLabel: '1st Semester',
          archiveCount: 2,
          rowCount: 25,
          warningCount: 1,
          errorCount: 0,
          latestCreatedAt: '2026-04-05T08:00:00.000Z',
          majorDepartmentLabels: ['College'],
          importModes: ['shared'],
          evaluatorSources: ['department_head'],
          templateNames: ['Student Faculty Evaluation'],
          downloadAvailable: true,
        },
      ],
      academicYearOptions: ['2024-2025'],
      semesterOptions: ['1st Semester'],
      pagination: {
        page: 1,
        pageSize: 5,
        totalItems: 1,
        totalPages: 1,
      },
    })
    getReadinessMock.mockResolvedValue({
      items: [
        {
          view: 'university_setup_historical_data',
          title: 'Historical Evaluations',
          status: 'ready',
          message: 'Ready',
          count: 1,
          actionLabel: 'Open prerequisites',
          actionView: 'evaluation_form',
        },
      ],
    })
    getActiveImportSessionMock.mockResolvedValue(null)
    getImportSessionMock.mockResolvedValue(READY_IMPORT_SESSION)
    listImportRowsMock.mockResolvedValue(IMPORT_ROWS_RESPONSE)
    analyzeImportMock.mockResolvedValue(READY_IMPORT_SESSION)
    applyImportMock.mockResolvedValue(COMPLETED_IMPORT_SESSION)
    revalidateImportMock.mockResolvedValue(READY_IMPORT_SESSION)
    discardImportMock.mockResolvedValue({
      sessionId: READY_IMPORT_SESSION.sessionId,
      discarded: true,
    })
    downloadArchiveGroupMock.mockResolvedValue(undefined)
    downloadTemplateMock.mockResolvedValue(undefined)
  })

  it('loads historical archives from the backend and downloads an archive', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<HistoricalDataPage />)

    expect(await screen.findByText(/2024-2025/i)).toBeVisible()
    expect(screen.getByText(/2 files · 25 rows/i)).toBeVisible()
    expect(screen.getByText(/Modes:\s*Shared/i)).toBeVisible()
    expect(screen.getByText(/Sources:\s*Department Head/i)).toBeVisible()

    await user.click(
      screen.getByRole('button', {
        name: /Download grouped archive for 2024-2025 1st Semester/i,
      }),
    )

    expect(downloadArchiveGroupMock).toHaveBeenCalledWith({
      academicYear: '2024-2025',
      semester: '1st Semester',
    })
  })

  it('skips readiness fetch on first render and checks it when import opens', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<HistoricalDataPage />)

    expect(await screen.findByText(/2024-2025/i)).toBeVisible()
    expect(getReadinessMock).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /^Import$/i }))

    expect(getReadinessMock).toHaveBeenCalledTimes(1)
    expect(
      await screen.findByRole('dialog', { name: /Import Historical Evaluations/i }),
    ).toBeInTheDocument()
  })

  it('hides the empty-state import action when historical prerequisites are not ready', async () => {
    listArchivesMock.mockResolvedValue({
      groups: [],
      academicYearOptions: [],
      semesterOptions: [],
      pagination: {
        page: 1,
        pageSize: 5,
        totalItems: 0,
        totalPages: 1,
      },
    })
    getReadinessMock.mockResolvedValue({
      items: [
        {
          view: 'university_setup_historical_data',
          title: 'Historical Evaluations',
          status: 'blocked',
          message: 'Historical imports require a student evaluation form template.',
          count: 0,
          actionLabel: 'Open prerequisites',
          actionView: 'evaluation_form',
        },
      ],
    })

    const queryClient = createTestQueryClient()
    queryClient.setQueryData(['university-setup', 'readiness'], {
      items: [
        {
          view: 'university_setup_historical_data',
          title: 'Historical Evaluations',
          status: 'blocked',
          message: 'Historical imports require a student evaluation form template.',
          count: 0,
          actionLabel: 'Open prerequisites',
          actionView: 'evaluation_form',
        },
      ],
    })
    renderWithQueryClient(<HistoricalDataPage />, queryClient)

    const emptyState = (await screen.findByText(/No historical evaluation terms yet/i)).closest(
      'td',
    )
    expect(emptyState).not.toBeNull()
    expect(
      within(emptyState as HTMLTableCellElement).queryByRole('button', { name: /^Import$/i }),
    ).not.toBeInTheDocument()
  })

  it('filters templates by selected mode and evaluator source', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<HistoricalDataPage />)

    await user.click(screen.getByRole('button', { name: /^Import$/i }))

    const dialog = screen.getByRole('dialog', { name: /Import Historical Evaluations/i })
    expect(within(dialog).getByText(/^Details$/i)).toBeVisible()

    await user.click(within(dialog).getByRole('radio', { name: /^Students only$/i }))
    await selectOptionByLabel(user, /Academic Year/i, /^2026-2027$/i)
    await selectOptionByLabel(user, /Major Department/i, /^College \(COL\)$/i)
    await selectOptionByLabel(user, /Semester/i, /^1st Semester$/i)
    await selectOptionByLabel(
      user,
      /Student template/i,
      /Legacy Faculty Evaluation · Archived · v2/i,
    )

    expect(
      within(dialog).getByText(/Students-only mode uses one student template and one file\./i),
    ).toBeVisible()

    await user.click(within(dialog).getByRole('radio', { name: /Students \+ dept heads/i }))
    await selectOptionByLabel(
      user,
      /Department Head template/i,
      /Department Head Evaluation · Active · v1/i,
    )
    expect(
      within(dialog).getByRole('combobox', { name: /Department Head template/i }),
    ).toHaveTextContent(/Department Head Evaluation · Active · v1/i)
  })

  it('requires an evaluation form template before continuing', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<HistoricalDataPage />)

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    const dialog = screen.getByRole('dialog', { name: /Import Historical Evaluations/i })

    await user.click(within(dialog).getByRole('radio', { name: /^Students only$/i }))
    await selectOptionByLabel(user, /Academic Year/i, /^2026-2027$/i)
    await selectOptionByLabel(user, /Major Department/i, /^College \(COL\)$/i)
    await selectOptionByLabel(user, /Semester/i, /^1st Semester$/i)
    await user.click(within(dialog).getByRole('button', { name: /^Continue$/i }))

    expect(within(dialog).getByText(/Student template is required\./i)).toBeVisible()
  })

  it('submits selected historical label links when revalidating a review session', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    routerStateMock.location.search = {
      view: 'university_setup_historical_data',
      importSessionId: '41',
    }
    getImportSessionMock.mockResolvedValueOnce({
      ...READY_IMPORT_SESSION,
      taxonomyMappings: [
        {
          labelType: 'department',
          sourceLabel: 'College of Nursing',
          matchedId: null,
          matchedLabel: null,
          matchedAutomatically: false,
          options: [
            { id: 501, label: 'College of Nursing' },
            { id: 502, label: 'School of Allied Health' },
          ],
        },
      ],
    })

    renderWithQueryClient(<HistoricalDataPage />)

    expect(await screen.findByText(/Validation and import/i)).toBeVisible()
    await user.click(screen.getByRole('button', { name: /^Back$/i }))
    expect(await screen.findByRole('button', { name: /Validate links/i })).toBeVisible()
    await selectOptionByLabel(user, /Linked value/i, /^College of Nursing$/i)
    await user.click(screen.getByRole('button', { name: /Validate links/i }))

    expect(revalidateImportMock).toHaveBeenCalledWith({
      sessionId: 41,
      potentialDuplicateMode: null,
      taxonomyMappings: [
        {
          labelType: 'department',
          sourceLabel: 'College of Nursing',
          targetId: 501,
        },
      ],
      rowResolutions: [],
    })
  })

  it('shows major department historical links on the dedicated linking step', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    routerStateMock.location.search = {
      view: 'university_setup_historical_data',
      importSessionId: '41',
    }
    getImportSessionMock.mockResolvedValueOnce({
      ...READY_IMPORT_SESSION,
      taxonomyMappings: [
        {
          labelType: 'major_department',
          sourceLabel: 'JH',
          matchedId: 301,
          matchedLabel: 'College',
          matchedAutomatically: false,
          options: [{ id: 301, label: 'College (COL)' }],
        },
      ],
    })

    renderWithQueryClient(<HistoricalDataPage />)

    expect(await screen.findByText(/Validation and import/i)).toBeVisible()
    await user.click(screen.getByRole('button', { name: /^Back$/i }))

    expect(await screen.findByRole('button', { name: /Validate links/i })).toBeVisible()
    expect(screen.getByText(/^JH$/i)).toBeVisible()
    expect(screen.getAllByText(/^Major department$/i).length).toBeGreaterThan(0)
  })

  it('shows file-level errors when analysis fails before staging rows', async () => {
    routerStateMock.location.search = {
      view: 'university_setup_historical_data',
      importSessionId: '41',
    }
    getImportSessionMock.mockResolvedValueOnce({
      ...READY_IMPORT_SESSION,
      status: 'analysis_failed',
      hasStagedRows: false,
      warningCount: 0,
      errorCount: 1,
      globalErrors: ['Row major department must match the selected major department "College".'],
    })

    renderWithQueryClient(<HistoricalDataPage />)

    expect(
      await screen.findByText(/Row major department must match the selected major department/i),
    ).toBeVisible()
    expect(
      screen.getByText(/Row preview is unavailable because the file failed before rows could/i),
    ).toBeVisible()
    expect(listImportRowsMock).not.toHaveBeenCalled()
  })

  it('shows one potential duplicate handling surface and sends selected duplicate mode', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    routerStateMock.location.search = {
      view: 'university_setup_historical_data',
      importSessionId: '41',
    }
    getImportSessionMock.mockResolvedValueOnce({
      ...READY_IMPORT_SESSION,
      warningCount: 1,
      duplicateCandidates: [
        {
          rowNumber: 3,
          matchingRowNumbers: [2],
          studentSchoolId: '8399206',
          subjectOfferingEdpCode: '39016',
          registeredOn: '8/12/2024 16:40',
        },
      ],
    })
    listImportRowsMock.mockResolvedValueOnce({
      rows: [
        {
          ...IMPORT_ROWS_RESPONSE.rows[0],
          rowNumber: 3,
          status: 'warning',
          messages: ['This row looks like a duplicate of an earlier row in the same file.'],
        },
      ],
      pagination: IMPORT_ROWS_RESPONSE.pagination,
    })

    renderWithQueryClient(<HistoricalDataPage />)

    expect(await screen.findByText(/Validation and import/i)).toBeVisible()
    await user.click(screen.getByRole('button', { name: /^Back$/i }))
    expect(await screen.findByText(/Potential duplicate handling/i)).toBeVisible()

    await user.click(screen.getByRole('radio', { name: /Skip later duplicate rows/i }))
    await user.click(screen.getByRole('button', { name: /Validate links/i }))

    expect(revalidateImportMock).toHaveBeenCalledWith({
      sessionId: 41,
      potentialDuplicateMode: 'skip_later',
      taxonomyMappings: [],
      rowResolutions: [],
    })
  })

  it('opens the evaluation form recovery chooser when no student templates are available', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    schedulingTemplatesQueryState.data = []

    renderWithQueryClient(<HistoricalDataPage />)

    await user.click(screen.getByRole('button', { name: /^Import$/i }))
    const dialog = screen.getByRole('dialog', { name: /Import Historical Evaluations/i })

    expect(
      within(dialog).getByText(/Historical imports need evaluation form templates first\./i),
    ).toBeVisible()

    await user.click(within(dialog).getByRole('button', { name: /Open Evaluation Form/i }))
    const chooser = await screen.findByRole('dialog', { name: /Open Evaluation Form/i })
    await user.click(within(chooser).getByRole('button', { name: /Import Form/i }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/university-admin/dashboard',
      search: {
        view: 'evaluation_form',
        templateMode: 'import',
      },
    })
  })

  it('downloads the backend-generated template for the selected evaluation form', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<HistoricalDataPage />)
    await advanceToUploadStep(user)

    const dialog = screen.getByRole('dialog', { name: /Import Historical Evaluations/i })
    await user.click(within(dialog).getByRole('button', { name: /Download import template/i }))

    expect(downloadTemplateMock).toHaveBeenCalledWith({
      templateId: 101,
      templateVersionNumber: 3,
    })
  })

  it('surfaces background historical analysis failures from terminal session status', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    const queuedSession = {
      ...READY_IMPORT_SESSION,
      status: 'analysis_queued' as const,
    }
    const failedSession = {
      ...queuedSession,
      status: 'analysis_failed' as const,
      errorCount: 1,
      lastErrorCode: 'IMPORT_VALIDATION_FAILED',
      lastErrorMessage: 'Resolve all import errors before applying.',
    }
    analyzeImportMock.mockResolvedValueOnce(queuedSession)
    let pollCount = 0
    getImportSessionMock.mockImplementation(async () => {
      pollCount += 1
      return pollCount < 4 ? queuedSession : failedSession
    })

    renderWithQueryClient(<HistoricalDataPage />)
    await advanceToUploadStep(user)

    const fileInput = screen
      .getByRole('dialog', { name: /Import Historical Evaluations/i })
      .ownerDocument.getElementById('historical-import-file') as HTMLInputElement

    await user.upload(
      fileInput,
      new File(['header\nvalue\n'], 'BasicEd.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    )
    await user.click(screen.getByRole('button', { name: /^Analyze File$/i }))

    await waitFor(
      () => {
        expect(toast.error).toHaveBeenCalledWith('Resolve all import errors before applying.')
      },
      { timeout: 5_000 },
    )
  })

  it('shows the updated 50 MB helper copy and rejects oversized historical files', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<HistoricalDataPage />)
    await advanceToUploadStep(user)

    expect(screen.getByText(/CSV or XLSX files only \(Max\. 50MB\)/i)).toBeVisible()

    const oversizedFile = new File(['header\nvalue\n'], 'BasicEd.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    Object.defineProperty(oversizedFile, 'size', {
      configurable: true,
      value: 50 * 1024 * 1024 + 1,
    })

    const fileInput = screen
      .getByRole('dialog', { name: /Import Historical Evaluations/i })
      .ownerDocument.getElementById('historical-import-file') as HTMLInputElement

    await user.upload(fileInput, oversizedFile)

    expect(
      screen.getByText(/Upload a CSV or XLSX historical evaluation file up to 50 MB\./i),
    ).toBeVisible()
    expect(analyzeImportMock).not.toHaveBeenCalled()
  })

  it('keeps the historical import modal open for inline review after analysis starts', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<HistoricalDataPage />)
    await advanceToUploadStep(user)

    const fileInput = screen
      .getByRole('dialog', { name: /Import Historical Evaluations/i })
      .ownerDocument.getElementById('historical-import-file') as HTMLInputElement

    await user.upload(
      fileInput,
      new File(['header\nvalue\n'], 'BasicEd.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    )
    await user.click(screen.getByRole('button', { name: /^Analyze File$/i }))

    expect(analyzeImportMock).toHaveBeenCalledWith(
      {
        sourceLabel: 'BasicEd.xlsx',
        academicYearLabel: '2026-2027',
        semesterLabel: '1st Semester',
        majorDepartmentId: 301,
        groupId: null,
        importMode: 'students_only',
        evaluatorSource: 'student',
        templateId: 101,
        templateVersionNumber: 3,
      },
      expect.objectContaining({ name: 'BasicEd.xlsx' }),
    )
    expect(
      await screen.findByRole('dialog', { name: /Import Historical Evaluations/i }),
    ).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /Validate links/i })).toBeVisible()
  })

  it('resumes a historical review session from the overview deep link and defaults row review to all rows', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    routerStateMock.location.search = {
      view: 'university_setup_historical_data',
      importSessionId: '41',
    }

    renderWithQueryClient(<HistoricalDataPage />)

    expect(await screen.findByText(/Validation and import/i)).toBeVisible()
    await waitFor(() => {
      expect(listImportRowsMock).toHaveBeenCalledWith({
        sessionId: 41,
        page: 1,
        pageSize: 5,
        status: 'all',
      })
    })

    await user.click(screen.getByRole('button', { name: /Import Historical Evaluations/i }))

    expect(applyImportMock).toHaveBeenCalledWith({
      sessionId: 41,
      duplicateWarningsAcknowledged: false,
      potentialDuplicateMode: null,
      taxonomyMappings: [],
      rowResolutions: [],
    })
    expect(
      screen.queryByRole('dialog', { name: /Import Historical Evaluations/i }),
    ).not.toBeInTheDocument()
  })
})
