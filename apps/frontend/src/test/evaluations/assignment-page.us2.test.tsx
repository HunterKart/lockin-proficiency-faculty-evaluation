import { afterEach, beforeEach, describe, it } from 'vitest'

import {
  ROUTING_STARTUP_TIMEOUT_MS,
  apiClient,
  expect,
  getSearchFromHref,
  mockUniversityAdminSession,
  renderAssignmentRoute,
  resetServerState,
  screen,
  selectOptionByLabel,
  userEvent,
  vi,
  waitFor,
  within,
} from './assignment-page.helpers'

describe('AssignmentPage US2', { timeout: 90000 }, () => {
  beforeEach(() => {
    resetServerState()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    resetServerState()
  })

  it('creates, searches, retires, reactivates, and reuses school years in the same session', async () => {
    mockUniversityAdminSession()

    const { router } = renderAssignmentRoute(
      '/university-admin/dashboard?view=evaluation_assignment',
    )

    await screen.findByRole(
      'heading',
      { name: /evaluation assignment/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /manage school years/i }))

    let schoolYearManagerDialog = await screen.findByRole('dialog', {
      name: /manage school years/i,
    })
    let schoolYearManager = within(schoolYearManagerDialog).getByRole('table', {
      name: /school year manager/i,
    })

    expect(
      within(schoolYearManagerDialog).getByRole('button', {
        name: /filter school years by status/i,
      }),
    ).toHaveTextContent('All school years')
    expect(within(schoolYearManager).getByText('AY 2025 - 2026')).toBeVisible()
    expect(within(schoolYearManager).getByText('AY 2024 - 2025')).toBeVisible()
    expect(within(schoolYearManagerDialog).getByText(/Page 1 of 1 \(3 total\)/i)).toBeVisible()

    await user.click(
      within(schoolYearManagerDialog).getByRole('button', { name: /create school year/i }),
    )
    const createSchoolYearDialog = await screen.findByRole('dialog', {
      name: /^create school year$/i,
    })
    const createSchoolYearSubmitButton = within(createSchoolYearDialog).getByRole('button', {
      name: /^create school year$/i,
    })

    await user.type(within(createSchoolYearDialog).getByLabelText(/start year/i), '2025')
    await waitFor(() => {
      expect(
        within(createSchoolYearDialog).getByText(
          /this school year already exists for your university/i,
        ),
      ).toBeVisible()
      expect(createSchoolYearSubmitButton).toBeDisabled()
    })

    await user.clear(within(createSchoolYearDialog).getByLabelText(/start year/i))
    await user.type(within(createSchoolYearDialog).getByLabelText(/start year/i), '2028')
    await waitFor(() => {
      expect(
        within(createSchoolYearDialog).queryByText(
          /this school year already exists for your university/i,
        ),
      ).not.toBeInTheDocument()
      expect(createSchoolYearSubmitButton).toBeEnabled()
    })
    expect(within(createSchoolYearDialog).getByText(/^Academic year$/i)).toBeVisible()
    expect(within(createSchoolYearDialog).getByText(/^AY 2028 - 2029$/i)).toBeVisible()
    expect(
      within(createSchoolYearDialog).queryByText(
        /choose the terms admins can use when scheduling assignments for this school year/i,
      ),
    ).not.toBeInTheDocument()
    await user.click(
      within(createSchoolYearDialog).getByRole('checkbox', { name: /2nd semester/i }),
    )
    await user.click(within(createSchoolYearDialog).getByRole('checkbox', { name: /summer/i }))
    expect(
      within(createSchoolYearDialog).getByText(
        /one-term school years are allowed, but most academic years include more than one term/i,
      ),
    ).toBeVisible()
    await user.click(
      within(createSchoolYearDialog).getByRole('button', { name: /^create school year$/i }),
    )
    const singleTermConfirmDialog = await screen.findByRole('dialog', {
      name: /create school year with one term/i,
    })
    expect(
      within(singleTermConfirmDialog).getByText(/ay 2028 - 2029 will include only 1st semester/i),
    ).toBeVisible()
    await user.click(within(singleTermConfirmDialog).getByRole('button', { name: /^proceed$/i }))

    schoolYearManagerDialog = await screen.findByRole('dialog', { name: /manage school years/i })
    schoolYearManager = within(schoolYearManagerDialog).getByRole('table', {
      name: /school year manager/i,
    })
    expect(within(schoolYearManager).getByText('AY 2028 - 2029')).toBeVisible()
    expect(within(schoolYearManager).getByText(/^1st Semester$/i)).toBeVisible()

    const year2025Row = within(schoolYearManager).getByText('AY 2025 - 2026').closest('tr')
    expect(year2025Row).not.toBeNull()
    await user.click(
      within(year2025Row as HTMLElement).getByRole('button', {
        name: /edit terms for ay 2025 - 2026/i,
      }),
    )
    const lockedTermsDialog = await screen.findByRole('dialog', {
      name: /edit school year terms/i,
    })
    expect(within(lockedTermsDialog).getByText(/^AY 2025 - 2026$/i)).toBeVisible()
    expect(
      within(lockedTermsDialog).getByText(
        /this term already has linked records and cannot be removed/i,
      ),
    ).toBeVisible()
    expect(
      within(lockedTermsDialog).getByRole('checkbox', { name: /enable 1st semester/i }),
    ).toBeDisabled()
    await user.click(within(lockedTermsDialog).getByRole('button', { name: /cancel/i }))

    const year2028Row = within(schoolYearManager).getByText('AY 2028 - 2029').closest('tr')
    expect(year2028Row).not.toBeNull()
    await user.click(
      within(year2028Row as HTMLElement).getByRole('button', {
        name: /edit terms for ay 2028 - 2029/i,
      }),
    )
    const editTermsDialog = await screen.findByRole('dialog', {
      name: /edit school year terms/i,
    })
    expect(within(editTermsDialog).getByText(/^AY 2028 - 2029$/i)).toBeVisible()
    await user.click(within(editTermsDialog).getByRole('checkbox', { name: /2nd semester/i }))
    await user.click(within(editTermsDialog).getByRole('button', { name: /save terms/i }))
    schoolYearManagerDialog = await screen.findByRole('dialog', { name: /manage school years/i })
    schoolYearManager = within(schoolYearManagerDialog).getByRole('table', {
      name: /school year manager/i,
    })
    expect(within(schoolYearManager).getByText(/^1st Semester · 2nd Semester$/i)).toBeVisible()

    const schoolYearSearch = within(schoolYearManagerDialog).getByRole('textbox', {
      name: /search school years/i,
    })
    await user.type(schoolYearSearch, '2028')

    await waitFor(() => {
      expect(within(schoolYearManager).getByText('AY 2028 - 2029')).toBeVisible()
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        schoolYearSearch: '2028',
      })
    })

    await user.click(within(schoolYearManagerDialog).getByRole('button', { name: /close/i }))
    expect(screen.queryByRole('dialog', { name: /manage school years/i })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /manage school years/i }))
    schoolYearManagerDialog = await screen.findByRole('dialog', { name: /manage school years/i })
    schoolYearManager = within(schoolYearManagerDialog).getByRole('table', {
      name: /school year manager/i,
    })
    expect(
      within(schoolYearManagerDialog).getByRole('textbox', { name: /search school years/i }),
    ).toHaveValue('')
    expect(within(schoolYearManager).getByText('AY 2025 - 2026')).toBeVisible()
    expect(within(schoolYearManager).getByText('AY 2028 - 2029')).toBeVisible()
    expect(getSearchFromHref(router.state.location.href)).toEqual({
      view: 'evaluation_assignment',
    })

    await user.type(
      within(schoolYearManagerDialog).getByRole('textbox', { name: /search school years/i }),
      '2028',
    )

    await waitFor(() => {
      expect(within(schoolYearManager).getByText('AY 2028 - 2029')).toBeVisible()
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        schoolYearSearch: '2028',
      })
    })

    const filteredYear2028Row = within(schoolYearManager).getByText('AY 2028 - 2029').closest('tr')
    expect(filteredYear2028Row).not.toBeNull()
    await user.click(
      within(filteredYear2028Row as HTMLElement).getByRole('button', {
        name: /retire ay 2028 - 2029/i,
      }),
    )
    await within(filteredYear2028Row as HTMLElement).findByRole('button', {
      name: /activate ay 2028 - 2029/i,
    })
    expect(
      within(schoolYearManagerDialog).getByRole('textbox', { name: /search school years/i }),
    ).toHaveValue('2028')

    await user.click(
      within(filteredYear2028Row as HTMLElement).getByRole('button', {
        name: /activate ay 2028 - 2029/i,
      }),
    )
    await waitFor(() => {
      const row = within(schoolYearManager).getByText('AY 2028 - 2029').closest('tr')
      expect(row).not.toBeNull()
      expect(row).toHaveTextContent('Active')
    })

    await user.click(within(schoolYearManagerDialog).getByRole('button', { name: /close/i }))

    await user.click(screen.getByRole('button', { name: /new assignment/i }))
    const composerDialog = await screen.findByRole('dialog', {
      name: /schedule one-off assignment/i,
    })
    await selectOptionByLabel(user, /^School year$/i, /AY 2028 - 2029/i, composerDialog)
    await user.click(within(composerDialog).getByRole('combobox', { name: /^Semester$/i }))
    const semesterListbox = await screen.findByRole('listbox')
    expect(within(semesterListbox).getByRole('option', { name: /1st Semester/i })).toBeVisible()
    expect(within(semesterListbox).getByRole('option', { name: /2nd Semester/i })).toBeVisible()
    expect(
      within(semesterListbox).queryByRole('option', { name: /Summer/i }),
    ).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(
      within(composerDialog).getByRole('combobox', { name: /^School year$/i }),
    ).toHaveTextContent('AY 2028 - 2029')
  })

  it('resets school year manager search back to the default list state', async () => {
    mockUniversityAdminSession()

    const { router } = renderAssignmentRoute(
      '/university-admin/dashboard?view=evaluation_assignment',
    )

    await screen.findByRole(
      'heading',
      { name: /evaluation assignment/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /manage school years/i }))

    const schoolYearManagerDialog = await screen.findByRole('dialog', {
      name: /manage school years/i,
    })
    const schoolYearManager = within(schoolYearManagerDialog).getByRole('table', {
      name: /school year manager/i,
    })
    const schoolYearSearch = within(schoolYearManagerDialog).getByRole('textbox', {
      name: /search school years/i,
    })

    await user.type(schoolYearSearch, '2025')

    await waitFor(() => {
      expect(within(schoolYearManager).getByText('AY 2025 - 2026')).toBeVisible()
      expect(getSearchFromHref(router.state.location.href)).toMatchObject({
        schoolYearSearch: '2025',
      })
    })

    await user.click(
      within(schoolYearManagerDialog).getByRole('button', {
        name: /reset school year filters/i,
      }),
    )

    await waitFor(() => {
      expect(getSearchFromHref(router.state.location.href)).toEqual({
        view: 'evaluation_assignment',
      })
    })

    expect(
      within(
        await screen.findByRole('dialog', {
          name: /manage school years/i,
        }),
      ).getByRole('textbox', {
        name: /search school years/i,
      }),
    ).toHaveValue('')
    expect(within(schoolYearManager).getByText('AY 2025 - 2026')).toBeVisible()
    expect(within(schoolYearManager).getByText('AY 2027 - 2028')).toBeVisible()
    expect(within(schoolYearManager).getByText('AY 2024 - 2025')).toBeVisible()
    expect(within(schoolYearManagerDialog).getByText(/Page 1 of 1 \(3 total\)/i)).toBeVisible()
  })

  it('blocks retiring a school year once linked assignments already exist', async () => {
    mockUniversityAdminSession()
    const patchSpy = vi.spyOn(apiClient, 'patch')

    renderAssignmentRoute('/university-admin/dashboard?view=evaluation_assignment')

    await screen.findByRole(
      'heading',
      { name: /evaluation assignment/i },
      { timeout: ROUTING_STARTUP_TIMEOUT_MS },
    )

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /manage school years/i }))

    const schoolYearManagerDialog = await screen.findByRole('dialog', {
      name: /manage school years/i,
    })
    const schoolYearManager = within(schoolYearManagerDialog).getByRole('table', {
      name: /school year manager/i,
    })
    const year2025Row = within(schoolYearManager).getByText('AY 2025 - 2026').closest('tr')
    expect(year2025Row).not.toBeNull()
    const retireButton = within(year2025Row as HTMLElement).getByRole('button', {
      name: /retire ay 2025 - 2026/i,
    })

    expect(retireButton).toHaveAttribute('aria-disabled', 'true')

    await user.hover(retireButton)
    expect(
      await screen.findByRole('tooltip', {
        name: /this school year already has linked evaluation data and cannot be retired\./i,
      }),
    ).toBeVisible()

    await user.click(retireButton)

    await waitFor(() => {
      expect(patchSpy).not.toHaveBeenCalled()
    })
    expect(
      within(year2025Row as HTMLElement).getByRole('button', {
        name: /retire ay 2025 - 2026/i,
      }),
    ).toHaveAttribute('aria-disabled', 'true')
    expect(
      within(year2025Row as HTMLElement).queryByRole('button', {
        name: /activate ay 2025 - 2026/i,
      }),
    ).toBeNull()
  })
})
