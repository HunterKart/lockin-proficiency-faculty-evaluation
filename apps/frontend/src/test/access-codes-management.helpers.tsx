/* eslint-disable react-refresh/only-export-components */

import { http as mswHttp, HttpResponse as MswHttpResponse } from 'msw'
import { act, screen, within } from '@testing-library/react'
import type userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import AccessCodesPageComponent from '@/features/university-admin/registration/access-codes/AccessCodesPage'
import { getTestApiBase } from '@/test/api'
import { createDeferred as createDeferredImpl } from '@/test/deferred'
import { server as mswServer } from '@/test/msw/server'
import {
  renderWithQueryClient as renderWithQueryClientImpl,
  selectOptionByLabel as selectOptionByLabelImpl,
} from '@/test/utils'

const toastError = vi.fn()
const toastSuccess = vi.fn()

vi.mock('sonner', () => ({
  toast: {
    error: (...args: unknown[]) => toastError(...args),
    success: (...args: unknown[]) => toastSuccess(...args),
  },
}))

export const http = mswHttp
export const HttpResponse = MswHttpResponse
export const AccessCodesPage = AccessCodesPageComponent
export const createDeferred = createDeferredImpl
export const server = mswServer
export const renderWithQueryClient = renderWithQueryClientImpl
export const selectOptionByLabel = selectOptionByLabelImpl

export const API_BASE_URL = getTestApiBase()
export const ACCESS_CODES_URL = `${API_BASE_URL}/api/v1/university-admin/registration/access-codes`
export { toastError, toastSuccess }

export function dateMatcher(value: Date): RegExp {
  const month = value.toLocaleDateString('en-US', { month: 'long' })
  const escapedMonth = month.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const day = String(value.getDate())
  const year = String(value.getFullYear())
  return new RegExp(`\\b${escapedMonth}\\s+${day}(?:st|nd|rd|th)?,\\s+${year}\\b`, 'i')
}

export function shiftDateByDays(value: Date, days: number): Date {
  const next = new Date(value)
  next.setDate(next.getDate() + days)
  return next
}

export async function waitForAccessCodesReady(router?: {
  load: () => Promise<void>
}): Promise<HTMLElement> {
  if (router) {
    await act(async () => {
      await router.load()
    })
  }
  return await screen.findByRole('heading', { name: /access codes/i }, { timeout: 5000 })
}

export async function openGenerateForm(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await screen.findByRole('button', { name: 'Generate Access Code' })
  await user.click(screen.getByRole('button', { name: 'Generate Access Code' }))
}

export async function selectGenerateExpiryDate(
  user: ReturnType<typeof userEvent.setup>,
  value: Date,
): Promise<HTMLElement> {
  const expiryTrigger = await screen.findByLabelText('Generate expiry date')
  await user.click(expiryTrigger)
  await user.click(await screen.findByRole('button', { name: dateMatcher(value) }))
  return expiryTrigger
}

export async function chooseStatusFilter(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
): Promise<void> {
  await user.click(screen.getByRole('button', { name: /filter by status/i }))
  await user.click(await screen.findByRole('menuitem', { name: new RegExp(`^${label}$`, 'i') }))
}

export async function getAccessCodeDetailButtons() {
  const table = await screen.findByRole('table', undefined, { timeout: 5000 })
  return await within(table).findAllByRole(
    'button',
    { name: /view details for/i },
    { timeout: 5000 },
  )
}

export async function openFirstAccessCodeDetails(
  user: ReturnType<typeof userEvent.setup>,
): Promise<void> {
  const [detailButton] = await getAccessCodeDetailButtons()
  await user.click(detailButton)
  await screen.findByText('Access Code Details')
}

export function trackPreviewDiscard() {
  const previewDiscarded = createDeferred<void>()
  server.use(
    http.delete(`${ACCESS_CODES_URL}/preview/:reservationId`, () => {
      previewDiscarded.resolve()
      return HttpResponse.text('', { status: 204 })
    }),
  )
  return previewDiscarded
}

export async function exitGenerateFlowFromReview(
  user: ReturnType<typeof userEvent.setup>,
): Promise<void> {
  await user.click(screen.getByRole('button', { name: 'Back' }))
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await screen.findByRole('button', { name: 'Generate Access Code' })
}
