import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { TemplateStatus, TemplateSummary } from '@/api/evaluations/templates'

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

import HistoricalDataPage from '@/features/university-setup/pages/HistoricalDataPage'

const IMPORT_FLOW_TIMEOUT_MS = 50_000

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
      buildTemplateSummary(104, 'Shared Evaluation Form', 'assigned', 4, 'shared'),
    ]
  })

  it(
    'uses academic year, semester, and evaluation form dropdowns in the import dialog',
    { timeout: IMPORT_FLOW_TIMEOUT_MS },
    async () => {
      const user = userEvent.setup({ pointerEventsCheck: 'never' })

      render(<HistoricalDataPage />)

      await user.click(screen.getByRole('button', { name: /Import historical evaluations/i }))

      const dialog = screen.getByRole('dialog', { name: /Import Historical Evaluations/i })
      expect(within(dialog).getByText(/^Fill Up$/i)).toBeInTheDocument()
      const academicYearField = within(dialog).getByRole('combobox', { name: /Academic Year/i })
      const semesterField = within(dialog).getByRole('combobox', { name: /Semester/i })
      const templateField = within(dialog).getByRole('combobox', {
        name: /Evaluation Form Template/i,
      })

      expect(within(dialog).queryByLabelText(/^Start year$/i)).not.toBeInTheDocument()
      expect(within(dialog).queryByLabelText(/^End year$/i)).not.toBeInTheDocument()
      expect(within(dialog).queryByRole('button', { name: /^1st SEM$/i })).not.toBeInTheDocument()

      await user.click(academicYearField)
      let listbox = await screen.findByRole('listbox')
      expect(within(listbox).getByRole('option', { name: /^2026-2027$/i })).toBeInTheDocument()
      expect(within(listbox).getByRole('option', { name: /^2022-2023$/i })).toBeInTheDocument()
      await user.click(within(listbox).getByRole('option', { name: /^2026-2027$/i }))

      await user.click(semesterField)
      listbox = await screen.findByRole('listbox')
      expect(within(listbox).getByRole('option', { name: /^1st Semester$/i })).toBeInTheDocument()
      expect(within(listbox).getByRole('option', { name: /^2nd Semester$/i })).toBeInTheDocument()
      expect(within(listbox).getByRole('option', { name: /^Summer$/i })).toBeInTheDocument()
      await user.click(within(listbox).getByRole('option', { name: /^1st Semester$/i }))

      await user.click(templateField)
      listbox = await screen.findByRole('listbox')
      expect(
        within(listbox).getByRole('option', {
          name: /Student Faculty Evaluation · Active · v3/i,
        }),
      ).toBeInTheDocument()
      expect(
        within(listbox).getByRole('option', {
          name: /Legacy Faculty Evaluation · Archived · v2/i,
        }),
      ).toBeInTheDocument()
      expect(
        within(listbox).queryByRole('option', {
          name: /Department Head Evaluation · Active · v1/i,
        }),
      ).not.toBeInTheDocument()
      expect(
        within(listbox).queryByRole('option', {
          name: /Shared Evaluation Form · Assigned · v4/i,
        }),
      ).not.toBeInTheDocument()
      expect(
        within(dialog).getByText(
          /Historical evaluations currently support student evaluation forms only\./i,
        ),
      ).toBeVisible()
    },
  )

  it(
    'provides back buttons on the upload and analyze steps',
    { timeout: IMPORT_FLOW_TIMEOUT_MS },
    async () => {
      const user = userEvent.setup({ pointerEventsCheck: 'never' })

      render(<HistoricalDataPage />)

      await user.click(screen.getByRole('button', { name: /Import historical evaluations/i }))

      const metaDialog = screen.getByRole('dialog', {
        name: /Import Historical Evaluations/i,
      })

      await user.click(within(metaDialog).getByRole('radio', { name: /^Basic Ed$/i }))
      await user.click(within(metaDialog).getByRole('combobox', { name: /Academic Year/i }))
      let listbox = await screen.findByRole('listbox')
      await user.click(within(listbox).getByRole('option', { name: /^2021-2022$/i }))
      await user.click(within(metaDialog).getByRole('combobox', { name: /Semester/i }))

      listbox = await screen.findByRole('listbox')
      await user.click(within(listbox).getByRole('option', { name: /^1st Semester$/i }))
      await user.click(
        within(metaDialog).getByRole('combobox', { name: /Evaluation Form Template/i }),
      )
      listbox = await screen.findByRole('listbox')
      await user.click(
        within(listbox).getByRole('option', {
          name: /Student Faculty Evaluation · Active · v3/i,
        }),
      )
      await user.click(within(metaDialog).getByRole('button', { name: /^Continue$/i }))

      const uploadDialog = screen.getByRole('dialog', {
        name: /Import Historical Evaluations/i,
      })
      expect(within(uploadDialog).getByText(/^Upload File$/i)).toBeInTheDocument()
      expect(within(uploadDialog).getByRole('button', { name: /^Back$/i })).toBeInTheDocument()

      await user.click(within(uploadDialog).getByRole('button', { name: /^Back$/i }))

      const metaDialogAgain = screen.getByRole('dialog', {
        name: /Import Historical Evaluations/i,
      })
      expect(metaDialogAgain).toBeInTheDocument()
      expect(within(metaDialogAgain).getByText(/^Fill Up$/i)).toBeInTheDocument()
      await user.click(within(metaDialogAgain).getByRole('button', { name: /^Continue$/i }))

      const uploadDialogAgain = screen.getByRole('dialog', {
        name: /Import Historical Evaluations/i,
      })
      const fileInput = uploadDialog.ownerDocument.getElementById(
        'historical-import-file',
      ) as HTMLInputElement
      const file = new File(
        ['academic_year,semester,type\n2021-2022,1st Semester,Basic Ed\n'],
        'historical_data_template.csv',
        {
          type: 'text/csv',
        },
      )

      await user.upload(fileInput, file)
      await user.click(within(uploadDialogAgain).getByRole('button', { name: /^Analyze File$/i }))

      const analyzeDialog = screen.getByRole('dialog', {
        name: /Import Historical Evaluations/i,
      })
      expect(within(analyzeDialog).getByText(/^Analyze File$/i)).toBeInTheDocument()
      expect(analyzeDialog).toHaveClass('lg:max-w-5xl')
      expect(analyzeDialog).toHaveClass('max-h-[calc(100vh-1.5rem)]')
      expect(screen.getByTestId('historical-import-modal-body')).toHaveClass('overflow-y-auto')
      expect(within(analyzeDialog).getByText(/Validation summary/i)).toBeInTheDocument()
      expect(within(analyzeDialog).getByText(/Import details/i)).toBeInTheDocument()
      expect(within(analyzeDialog).getByRole('button', { name: /^Back$/i })).toBeInTheDocument()

      await user.click(within(analyzeDialog).getByRole('button', { name: /^Back$/i }))

      expect(
        screen.getByRole('dialog', { name: /Import Historical Evaluations/i }),
      ).toBeInTheDocument()
      expect(screen.getByText(/^Upload File$/i)).toBeInTheDocument()
    },
  )

  it('requires an evaluation form template before continuing', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<HistoricalDataPage />)

    await user.click(screen.getByRole('button', { name: /Import historical evaluations/i }))
    const dialog = screen.getByRole('dialog', { name: /Import Historical Evaluations/i })

    await user.click(within(dialog).getByRole('radio', { name: /^Basic Ed$/i }))
    await user.click(within(dialog).getByRole('combobox', { name: /Academic Year/i }))
    let listbox = await screen.findByRole('listbox')
    await user.click(within(listbox).getByRole('option', { name: /^2021-2022$/i }))
    await user.click(within(dialog).getByRole('combobox', { name: /Semester/i }))
    listbox = await screen.findByRole('listbox')
    await user.click(within(listbox).getByRole('option', { name: /^1st Semester$/i }))

    await user.click(within(dialog).getByRole('button', { name: /^Continue$/i }))

    expect(within(dialog).getByText(/Evaluation form template is required\./i)).toBeVisible()
    expect(within(dialog).getByText(/^Fill Up$/i)).toBeVisible()
  })

  it('opens the evaluation form recovery chooser when no templates are available and routes to import', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    schedulingTemplatesQueryState.data = []

    render(<HistoricalDataPage />)

    await user.click(screen.getByRole('button', { name: /Import historical evaluations/i }))
    const dialog = screen.getByRole('dialog', { name: /Import Historical Evaluations/i })

    expect(
      within(dialog).getByText(
        /a student evaluation form template is required before you can import historical evaluations/i,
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

  it('shows the student-template recovery notice when only non-student templates exist', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    schedulingTemplatesQueryState.data = [
      buildTemplateSummary(201, 'Department Head Evaluation', 'active', 1, 'department_head'),
      buildTemplateSummary(202, 'Shared Evaluation Form', 'assigned', 2, 'shared'),
    ]

    render(<HistoricalDataPage />)

    await user.click(screen.getByRole('button', { name: /Import historical evaluations/i }))
    const dialog = screen.getByRole('dialog', { name: /Import Historical Evaluations/i })

    expect(
      within(dialog).getByText(
        /a student evaluation form template is required before you can import historical evaluations/i,
      ),
    ).toBeVisible()
    expect(
      within(dialog).getByText(
        /does not have a student evaluation form template available for historical imports yet/i,
      ),
    ).toBeVisible()
  })

  it('routes the evaluation form recovery chooser to manual template creation', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    schedulingTemplatesQueryState.data = []

    render(<HistoricalDataPage />)

    await user.click(screen.getByRole('button', { name: /Import historical evaluations/i }))
    await user.click(screen.getByRole('button', { name: /Open Evaluation Form/i }))

    const chooser = await screen.findByRole('dialog', { name: /Open Evaluation Form/i })
    await user.click(within(chooser).getByRole('button', { name: /Create Template/i }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/university-admin/dashboard',
      search: {
        view: 'evaluation_form',
        templateMode: 'create',
      },
    })
  })

  it(
    'shows the mapped evaluation form in the success summary and archive table after import',
    { timeout: IMPORT_FLOW_TIMEOUT_MS },
    async () => {
      const user = userEvent.setup({ pointerEventsCheck: 'never' })

      render(<HistoricalDataPage />)

      await user.click(screen.getByRole('button', { name: /Import historical evaluations/i }))
      const metaDialog = screen.getByRole('dialog', {
        name: /Import Historical Evaluations/i,
      })

      await user.click(within(metaDialog).getByRole('radio', { name: /^Basic Ed$/i }))
      await user.click(within(metaDialog).getByRole('combobox', { name: /Academic Year/i }))
      let listbox = await screen.findByRole('listbox')
      await user.click(within(listbox).getByRole('option', { name: /^2021-2022$/i }))
      await user.click(within(metaDialog).getByRole('combobox', { name: /Semester/i }))
      listbox = await screen.findByRole('listbox')
      await user.click(within(listbox).getByRole('option', { name: /^1st Semester$/i }))
      await user.click(
        within(metaDialog).getByRole('combobox', { name: /Evaluation Form Template/i }),
      )
      listbox = await screen.findByRole('listbox')
      await user.click(
        within(listbox).getByRole('option', {
          name: /Legacy Faculty Evaluation · Archived · v2/i,
        }),
      )
      await user.click(within(metaDialog).getByRole('button', { name: /^Continue$/i }))

      const fileInput = screen
        .getByRole('dialog', { name: /Import Historical Evaluations/i })
        .ownerDocument.getElementById('historical-import-file') as HTMLInputElement

      await user.upload(
        fileInput,
        new File(
          ['academic_year,semester,type\n2021-2022,1st Semester,Basic Ed\n'],
          'historical_evaluations.csv',
          { type: 'text/csv' },
        ),
      )
      await user.click(screen.getByRole('button', { name: /^Analyze File$/i }))
      await user.click(screen.getByRole('button', { name: /Import Historical Evaluations/i }))

      const successDialog = await screen.findByRole('dialog', {
        name: /File Successfully Imported/i,
      })
      expect(
        within(successDialog).getByText(/Legacy Faculty Evaluation · Archived · v2/i),
      ).toBeVisible()

      await user.click(
        within(successDialog).getByRole('button', { name: /Go to Historical Evaluations/i }),
      )

      expect(screen.getByRole('table')).toHaveTextContent(
        /Legacy Faculty Evaluation · Archived · v2/i,
      )
      expect(screen.getByRole('table')).toHaveTextContent(/2021-2022/i)
      expect(screen.getByRole('table')).toHaveTextContent(/Basic Ed/i)
    },
  )

  it('links academic year helper to manage school years modal in evaluation assignment', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })

    render(<HistoricalDataPage />)

    await user.click(screen.getByRole('button', { name: /Import historical evaluations/i }))
    await user.click(screen.getByRole('button', { name: /Manage school years/i }))

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/university-admin/dashboard',
      search: {
        view: 'evaluation_assignment',
        manageSchoolYears: 'open',
      },
    })
  })
})
