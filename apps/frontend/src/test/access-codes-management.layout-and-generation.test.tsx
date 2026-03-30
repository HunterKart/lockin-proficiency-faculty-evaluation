import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import {
  API_BASE_URL,
  AccessCodesPage,
  chooseStatusFilter,
  dateMatcher,
  exitGenerateFlowFromReview,
  http,
  HttpResponse,
  openGenerateForm,
  renderWithQueryClient,
  selectGenerateExpiryDate,
  server,
  shiftDateByDays,
  trackPreviewDiscard,
} from './access-codes-management.helpers'

describe('AccessCodesPage layout and generation', { timeout: 90000 }, () => {
  it('keeps the page title, primary action, and visible KPI toggle in the same header band', async () => {
    renderWithQueryClient(<AccessCodesPage />)

    const heading = await screen.findByRole('heading', { name: /access codes/i }, { timeout: 5000 })
    const header = heading.closest('header')

    expect(header).not.toBeNull()
    expect(
      within(header as HTMLElement).getByRole('button', { name: 'Generate Access Code' }),
    ).toBeInTheDocument()
    expect(
      within(header as HTMLElement).getByRole('button', { name: /hide kpis/i }),
    ).toBeInTheDocument()
  })

  it('keeps dropdown filters consistent by closing after selection', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await user.click(screen.getByRole('button', { name: 'All Roles' }))
    expect(await screen.findByRole('menuitem', { name: 'Faculty' })).toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: 'Faculty' }))

    await waitFor(() => {
      expect(screen.queryByRole('menuitem', { name: 'Faculty' })).not.toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Faculty' })).toBeInTheDocument()
  })

  it('shows inline guidance and blocks progression when usage limit is 0', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await openGenerateForm(user)

    const usageInput = await screen.findByLabelText('Generate usage limit')
    await user.clear(usageInput)
    await user.type(usageInput, '0')

    expect(screen.getByLabelText('Generate usage limit')).toHaveValue('0')
    expect(
      await screen.findByText(
        'Usage limit must be at least 1. To make a code unusable, revoke it after creation.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
  })

  it('disables selecting today in the generation expiry date picker', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await openGenerateForm(user)

    const expiryTrigger = await screen.findByLabelText('Generate expiry date')
    await user.click(expiryTrigger)

    const todayOption = await screen.findByRole('button', { name: dateMatcher(new Date()) })
    expect(todayOption).toBeDisabled()
    expect(todayOption).not.toHaveAttribute('data-selected-single', 'true')

    const futureDate = new Date()
    futureDate.setDate(futureDate.getDate() + 2)

    const futureOption = await screen.findByRole('button', { name: dateMatcher(futureDate) })
    await user.click(futureOption)
    expect(expiryTrigger).toHaveTextContent(
      futureDate.toLocaleDateString('en-US', {
        month: 'numeric',
        day: 'numeric',
        year: 'numeric',
      }),
    )

    await user.click(expiryTrigger)
    const reopenedTodayOption = await screen.findByRole('button', { name: dateMatcher(new Date()) })
    const reopenedFutureOption = await screen.findByRole('button', {
      name: dateMatcher(futureDate),
    })
    expect(reopenedTodayOption).not.toHaveAttribute('data-selected-single', 'true')
    expect(reopenedFutureOption).toHaveAttribute('data-selected-single', 'true')
  })

  it('starts generation with no default role or expiry choice and blocks progression until both are explicit', async () => {
    const user = userEvent.setup()
    const previewDiscarded = trackPreviewDiscard()
    renderWithQueryClient(<AccessCodesPage />)

    await openGenerateForm(user)

    expect(screen.getByText('UCLM-ROLE-XXXXXXXX')).toBeInTheDocument()
    expect(screen.getByText('Use without a limit.')).toBeInTheDocument()
    expect(screen.getByText('Keep this code valid without an end date.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Go to Configure step' })).toHaveAttribute(
      'aria-current',
      'step',
    )
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    expect(screen.queryByText('System-generated only')).not.toBeInTheDocument()
    expect(
      screen.queryByText('If you need to disable a code later, revoke it from the details panel.'),
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Student' }))
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()

    const expirySwitches = screen.getAllByRole('switch')
    await user.click(expirySwitches[1] as HTMLElement)
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText('Review Configuration')).toBeInTheDocument()
    expect(screen.getByText('No expiry')).toBeInTheDocument()

    await exitGenerateFlowFromReview(user)
    await previewDiscarded.promise
  })

  it('removes quick-add presets from generation expiry and still allows picker selection', async () => {
    const user = userEvent.setup()
    const previewDiscarded = trackPreviewDiscard()
    renderWithQueryClient(<AccessCodesPage />)

    await openGenerateForm(user)

    expect(screen.queryByRole('button', { name: '+7 days' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+30 days' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+90 days' })).not.toBeInTheDocument()

    const selectedDate = shiftDateByDays(new Date(), 1)
    const expiryTrigger = await selectGenerateExpiryDate(user, selectedDate)
    await user.click(screen.getByRole('button', { name: 'Student' }))

    expect(expiryTrigger).toHaveTextContent(selectedDate.toLocaleDateString('en-US'))

    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText('Review Configuration')).toBeInTheDocument()

    await exitGenerateFlowFromReview(user)
    await previewDiscarded.promise
  })

  it('uses clickable step navigation without allowing invalid skip-ahead', async () => {
    const user = userEvent.setup()
    const previewDiscarded = trackPreviewDiscard()
    renderWithQueryClient(<AccessCodesPage />)

    await openGenerateForm(user)

    const usageInput = await screen.findByLabelText('Generate usage limit')
    await user.clear(usageInput)
    await user.type(usageInput, '0')
    await user.click(screen.getByRole('button', { name: 'Go to Review step' }))
    expect(screen.getByText('Configuration Details')).toBeInTheDocument()
    expect(screen.queryByText('Review Configuration')).not.toBeInTheDocument()

    await user.clear(usageInput)
    await user.type(usageInput, '3')
    await user.click(screen.getByRole('button', { name: 'Student' }))
    await selectGenerateExpiryDate(user, shiftDateByDays(new Date(), 2))
    await user.click(screen.getByRole('button', { name: 'Go to Review step' }))
    expect(await screen.findByText('Review Configuration')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Go to Review step' })).toHaveAttribute(
      'aria-current',
      'step',
    )

    await exitGenerateFlowFromReview(user)
    await previewDiscarded.promise
  })

  it('shows review code by default and supports hide/reveal toggle', async () => {
    const user = userEvent.setup()
    const previewDiscarded = trackPreviewDiscard()
    renderWithQueryClient(<AccessCodesPage />)

    await openGenerateForm(user)
    await user.click(screen.getByRole('button', { name: 'Student' }))
    await selectGenerateExpiryDate(user, shiftDateByDays(new Date(), 2))
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    expect(await screen.findByText('Review Configuration')).toBeInTheDocument()
    expect(screen.getByText(/^UCLM-STU-[A-Z0-9]{8}$/)).toBeInTheDocument()
    expect(screen.queryByText('••••-•••-••••••••')).not.toBeInTheDocument()
    expect(
      screen.queryByText(
        /This reserved code is shown now and is saved only when you click Generate Code\./i,
      ),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Hide preview code' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Hide preview code' }))
    expect(screen.getByText('••••-•••-••••••••')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Reveal preview code' }))
    expect(screen.getByText(/^UCLM-STU-[A-Z0-9]{8}$/)).toBeInTheDocument()

    await exitGenerateFlowFromReview(user)
    await previewDiscarded.promise
  })

  it('stores the same reserved code shown in review after confirmation', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await openGenerateForm(user)
    await user.click(screen.getByRole('button', { name: 'Student' }))
    await selectGenerateExpiryDate(user, shiftDateByDays(new Date(), 2))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByText('Review Configuration')

    const previewCodeNode = screen.getByText(/^UCLM-STU-[A-Z0-9]{8}$/)
    const previewCode = previewCodeNode.textContent
    expect(previewCode).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Generate Code' }))
    expect(await screen.findByText('Code Successfully Generated')).toBeInTheDocument()
    expect(screen.getByText(previewCode as string)).toBeInTheDocument()
  })

  it('shows Archived as the status for archived codes', async () => {
    const user = userEvent.setup()
    renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('button', { name: 'Generate Access Code' })
    await chooseStatusFilter(user, 'Archived')

    await waitFor(() => {
      expect(screen.getByText('Page 1 of 1 (1 total)')).toBeInTheDocument()
    })

    const table = screen.getByRole('table')
    expect(within(table).getByText('Archived')).toBeInTheDocument()
  })

  it('persists hide/unhide KPI preference through admin_group_state', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 'never' })
    let adminGroupState: Record<string, unknown> | null = null
    const preferencePayloads: Record<string, unknown>[] = []

    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me/preferences`, () =>
        HttpResponse.json(
          {
            theme_mode: 'system',
            panel_collapsed: false,
            admin_group_state: adminGroupState,
          },
          { status: 200 },
        ),
      ),
      http.put(`${API_BASE_URL}/api/v1/users/me/preferences`, async ({ request }) => {
        const payload = (await request.json()) as Record<string, unknown>
        preferencePayloads.push(payload)
        adminGroupState =
          (payload.admin_group_state as Record<string, unknown> | undefined | null) ?? null
        return HttpResponse.json(
          {
            theme_mode: 'system',
            panel_collapsed: false,
            admin_group_state: adminGroupState,
          },
          { status: 200 },
        )
      }),
    )

    const firstRender = renderWithQueryClient(<AccessCodesPage />)

    await screen.findByRole('heading', { name: /access codes/i }, { timeout: 5000 })
    await user.click(screen.getByRole('button', { name: /hide kpis/i }))

    await waitFor(() => expect(preferencePayloads).toHaveLength(1))
    const firstAdminGroupState = preferencePayloads[0].admin_group_state as Record<string, unknown>
    const firstKpiSection = firstAdminGroupState.registration_management as Record<string, unknown>
    expect(firstKpiSection.kpis_hidden).toBe(true)
    expect(screen.getByText(/kpis hidden/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /hide kpis/i })).not.toBeInTheDocument()

    firstRender.unmount()

    renderWithQueryClient(<AccessCodesPage />)
    await screen.findByText(/kpis hidden/i, undefined, { timeout: 5000 })
    await user.click(screen.getByRole('button', { name: /show kpis/i }))

    await waitFor(() => expect(preferencePayloads).toHaveLength(2))
    const secondAdminGroupState = preferencePayloads[1].admin_group_state as Record<string, unknown>
    const secondKpiSection = secondAdminGroupState.registration_management as Record<
      string,
      unknown
    >
    expect(secondKpiSection.kpis_hidden).toBe(false)
    expect(screen.getByText('Active Codes')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /hide kpis/i })).toBeInTheDocument()
  })
})
