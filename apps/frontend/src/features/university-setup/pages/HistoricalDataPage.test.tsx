import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { TemplateStatus, TemplateSummary } from '@/api/evaluations/templates'
import {
  analyzeHistoricalEvaluationsImport,
  applyHistoricalEvaluationsImport,
  downloadHistoricalEvaluationArchive,
  downloadHistoricalEvaluationsImportTemplate,
  listHistoricalEvaluationArchives,
} from '@/api/university-admin/historical-evaluations'
import HistoricalDataPage from '@/features/university-setup/pages/HistoricalDataPage'
import { renderWithQueryClient, selectOptionByLabel } from '@/test/utils'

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

vi.mock('@/hooks/useEvaluationTemplates', () => ({
  useAssignmentSchedulingTemplates: () => schedulingTemplatesQueryState,
}))

vi.mock('@/api/university-admin/historical-evaluations', () => ({
  listHistoricalEvaluationArchives: vi.fn(),
  analyzeHistoricalEvaluationsImport: vi.fn(),
  applyHistoricalEvaluationsImport: vi.fn(),
  downloadHistoricalEvaluationArchive: vi.fn(),
  downloadHistoricalEvaluationsImportTemplate: vi.fn(),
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
const downloadArchiveMock = vi.mocked(downloadHistoricalEvaluationArchive)
const downloadTemplateMock = vi.mocked(downloadHistoricalEvaluationsImportTemplate)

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

async function advanceToUploadStep(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByRole('button', { name: /Import Historical Evaluations/i }))
  const dialog = screen.getByRole('dialog', { name: /Import Historical Evaluations/i })
  await user.click(within(dialog).getByRole('radio', { name: /^Basic Ed$/i }))
  await selectOptionByLabel(user, /Academic Year/i, /^2026-2027$/i, dialog)
  await selectOptionByLabel(user, /Semester/i, /^1st Semester$/i, dialog)
  await selectOptionByLabel(
    user,
    /Evaluation Form Template/i,
    /Student Faculty Evaluation · Active · v3/i,
    dialog,
  )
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

    listArchivesMock.mockResolvedValue({
      archives: [
        {
          id: 88,
          sourceKind: 'imported_file',
          sourceLabel: 'College.xlsx',
          educationLevel: 'college',
          scopeLevel: 'semester',
          academicYearLabel: '2024-2025',
          semesterLabel: '1st Semester',
          assessmentPeriodLabel: null,
          templateId: 101,
          templateVersionId: 303,
          templateVersionNumber: 3,
          templateNameSnapshot: 'Student Faculty Evaluation',
          sourcePeriodId: null,
          createdByUserId: 12,
          rowCount: 25,
          warningCount: 1,
          errorCount: 0,
          analysisStatus: 'analyzed',
          linkageStatus: 'partially_linked',
          unmatchedStudentCount: 0,
          unmatchedFacultyCount: 1,
          unmatchedSubjectOfferingCount: 2,
          availableResultScopes: [
            {
              scopeId: 501,
              scopeLevel: 'semester',
              scopeLabel: 'AY 2024-2025 · 1st Semester',
            },
          ],
          createdAt: '2026-04-05T08:00:00.000Z',
          downloadAvailable: true,
        },
      ],
    })
    analyzeImportMock.mockResolvedValue({
      rowsDetected: 1,
      validRows: 1,
      warningCount: 0,
      errorCount: 0,
      globalErrors: [],
      duplicateCandidates: [],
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
          status: 'valid',
          messages: [],
          matchedStudentId: 11,
          matchedFacultyId: 12,
          matchedSubjectOfferingId: 13,
        },
      ],
    })
    applyImportMock.mockResolvedValue({
      archiveId: 91,
      rowsDetected: 1,
      validRows: 1,
      warningCount: 0,
      errorCount: 0,
      recordsCreated: 1,
      sectionsCreated: 1,
    })
    downloadArchiveMock.mockResolvedValue(undefined)
    downloadTemplateMock.mockResolvedValue(undefined)
  })

  it('loads historical archives from the backend and downloads an archive', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<HistoricalDataPage />)

    expect(await screen.findByText(/^College\.xlsx$/i)).toBeVisible()
    expect(screen.getByText(/College\.xlsx/i)).toBeVisible()
    expect(screen.getByText(/^Semester$/i)).toBeVisible()
    expect(screen.getByText(/Analyzed/i)).toBeVisible()
    expect(screen.getByText(/Partially Linked/i)).toBeVisible()
    expect(screen.getByText(/AY 2024-2025 · 1st Semester/i)).toBeVisible()

    await user.click(
      screen.getByRole('button', {
        name: /Download archive for 2024-2025 1st Semester/i,
      }),
    )

    expect(downloadArchiveMock).toHaveBeenCalledWith(88)
  })

  it('uses scope-aware metadata fields and student template dropdowns in the import dialog', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<HistoricalDataPage />)

    await user.click(screen.getByRole('button', { name: /Import Historical Evaluations/i }))

    const dialog = screen.getByRole('dialog', { name: /Import Historical Evaluations/i })
    expect(within(dialog).getByText(/^Fill Up$/i)).toBeVisible()

    await selectOptionByLabel(user, /Scope/i, /^Academic Year Rollup$/i, dialog)
    expect(within(dialog).queryByLabelText(/^Semester$/i)).not.toBeInTheDocument()
    expect(within(dialog).queryByLabelText(/^Assessment Period$/i)).not.toBeInTheDocument()
    expect(
      within(dialog).getByText(/Academic-year rollups use the selected academic year only\./i),
    ).toBeVisible()

    await selectOptionByLabel(user, /Scope/i, /^Assessment Period$/i, dialog)
    await selectOptionByLabel(user, /Academic Year/i, /^2026-2027$/i, dialog)
    await selectOptionByLabel(user, /Semester/i, /^1st Semester$/i, dialog)
    await selectOptionByLabel(user, /Assessment Period/i, /^Midterm$/i, dialog)
    await selectOptionByLabel(
      user,
      /Evaluation Form Template/i,
      /Legacy Faculty Evaluation · Archived · v2/i,
      dialog,
    )

    expect(
      within(dialog).getByText(
        /Historical evaluations currently support student evaluation forms only\./i,
      ),
    ).toBeVisible()
    expect(
      screen.queryByRole('option', {
        name: /Department Head Evaluation · Active · v1/i,
      }),
    ).not.toBeInTheDocument()
  })

  it('requires an evaluation form template before continuing', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<HistoricalDataPage />)

    await user.click(screen.getByRole('button', { name: /Import Historical Evaluations/i }))
    const dialog = screen.getByRole('dialog', { name: /Import Historical Evaluations/i })

    await user.click(within(dialog).getByRole('radio', { name: /^Basic Ed$/i }))
    await selectOptionByLabel(user, /Academic Year/i, /^2026-2027$/i, dialog)
    await selectOptionByLabel(user, /Semester/i, /^1st Semester$/i, dialog)
    await user.click(within(dialog).getByRole('button', { name: /^Continue$/i }))

    expect(within(dialog).getByText(/Evaluation form template is required\./i)).toBeVisible()
  })

  it('requires an assessment period when the import scope is period-based', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    renderWithQueryClient(<HistoricalDataPage />)

    await user.click(screen.getByRole('button', { name: /Import Historical Evaluations/i }))
    const dialog = screen.getByRole('dialog', { name: /Import Historical Evaluations/i })

    await user.click(within(dialog).getByRole('radio', { name: /^Basic Ed$/i }))
    await selectOptionByLabel(user, /Scope/i, /^Assessment Period$/i, dialog)
    await selectOptionByLabel(user, /Academic Year/i, /^2026-2027$/i, dialog)
    await selectOptionByLabel(user, /Semester/i, /^1st Semester$/i, dialog)
    await selectOptionByLabel(
      user,
      /Evaluation Form Template/i,
      /Student Faculty Evaluation · Active · v3/i,
      dialog,
    )

    await user.click(within(dialog).getByRole('button', { name: /^Continue$/i }))

    expect(within(dialog).getByText(/Assessment period is required\./i)).toBeVisible()
  })

  it('opens the evaluation form recovery chooser when no student templates are available', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    schedulingTemplatesQueryState.data = []

    renderWithQueryClient(<HistoricalDataPage />)

    await user.click(screen.getByRole('button', { name: /Import Historical Evaluations/i }))
    const dialog = screen.getByRole('dialog', { name: /Import Historical Evaluations/i })

    expect(
      within(dialog).getByText(
        /A student evaluation form template is required before you can import historical evaluations\./i,
      ),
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
    await user.click(within(dialog).getByRole('button', { name: /Download Template/i }))

    expect(downloadTemplateMock).toHaveBeenCalledWith({
      templateId: 101,
      templateVersionNumber: 3,
    })
  })

  it('analyzes and applies the import using the normalized historical payload', async () => {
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

    expect(await screen.findByText(/Validation summary/i)).toBeVisible()
    expect(analyzeImportMock).toHaveBeenCalledWith(
      {
        sourceLabel: 'BasicEd.xlsx',
        educationLevel: 'basic_ed',
        scopeLevel: 'semester',
        academicYearLabel: '2026-2027',
        semesterLabel: '1st Semester',
        templateId: 101,
        templateVersionNumber: 3,
      },
      expect.objectContaining({ name: 'BasicEd.xlsx' }),
    )

    await user.click(screen.getByRole('button', { name: /Import Historical Evaluations/i }))

    expect(applyImportMock).toHaveBeenCalledWith({
      sourceLabel: 'BasicEd.xlsx',
      educationLevel: 'basic_ed',
      scopeLevel: 'semester',
      academicYearLabel: '2026-2027',
      semesterLabel: '1st Semester',
      templateId: 101,
      templateVersionNumber: 3,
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
        },
      ],
    })

    expect(await screen.findByText(/Historical evaluations archived/i)).toBeVisible()
    expect(
      screen.getByText(/The selected file was normalized into a historical archive\./i),
    ).toBeVisible()
  })
})
