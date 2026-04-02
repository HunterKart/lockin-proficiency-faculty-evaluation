/* eslint-disable react-refresh/only-export-components */

import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createBrowserHistory, createMemoryHistory } from '@tanstack/react-router'
import { http, HttpResponse } from 'msw'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, vi } from 'vitest'

import { createAppRouter } from '@/routes/router'
import { getTestApiBase } from '@/test/api'
import { createDeferred } from '@/test/deferred'
import { createTestQueryClient } from '@/test/utils'

import { resetServerState, server } from '../msw/server'

export const API_BASE_URL = getTestApiBase()
export const ROUTING_STARTUP_TIMEOUT_MS = 10000

function normalizeSearchValue(value: string) {
  const trimmed = value.trim()
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (typeof parsed === 'string') {
        return parsed
      }
    } catch {
      // Fall through to the raw value when the router search entry is not JSON-encoded.
    }
  }
  return value
}

export function getSearchFromHref(href: string) {
  const queryIndex = href.indexOf('?')
  if (queryIndex === -1) return {}
  const params = new URLSearchParams(href.slice(queryIndex + 1))
  const result: Record<string, string> = {}
  params.forEach((value, key) => {
    result[key] = normalizeSearchValue(value)
  })
  return result
}

export function createBrowserHistoryWithEntry(entry: string) {
  window.history.replaceState({}, '', entry)
  return createBrowserHistory()
}

export async function waitForTemplateListReady(
  router?: { state: { location: { href: string } } },
  options?: { waitForLegacyFilterCleanup?: boolean },
) {
  await screen.findByRole(
    'heading',
    { name: /evaluation templates/i },
    { timeout: ROUTING_STARTUP_TIMEOUT_MS },
  )

  if (!router) {
    return
  }

  await waitFor(() => {
    const search = getSearchFromHref(router.state.location.href)
    expect(search).toMatchObject({
      view: 'evaluation_form',
    })

    if (options?.waitForLegacyFilterCleanup) {
      expect(search).not.toHaveProperty('templateStatus')
      expect(search).not.toHaveProperty('templateSearch')
    }
  })
}

export async function fillLikertPrompts(user: ReturnType<typeof userEvent.setup>) {
  const fields = screen.getAllByLabelText(/likert question/i)
  for (const [index, field] of fields.entries()) {
    const node = field as HTMLTextAreaElement
    if (!node.value.trim()) {
      await user.type(field, `Likert prompt ${index + 1}`)
    }
  }
}

export async function removeBlankEntriesAndContinue(user: ReturnType<typeof userEvent.setup>) {
  let dialog: HTMLElement | null = null
  try {
    dialog = await screen.findByRole(
      'dialog',
      { name: /remove blank question entries/i },
      { timeout: 1500 },
    )
  } catch {
    dialog = null
  }

  if (!dialog) {
    return
  }

  await user.click(
    within(dialog).getByRole('button', { name: /remove blank entries and continue/i }),
  )
}

export function mockUniversityAdminSession() {
  server.use(
    http.get(`${API_BASE_URL}/api/v1/auth/session`, () =>
      HttpResponse.json(
        {
          userId: 1,
          role: 'university_admin',
          tenantId: 1,
          redirectPath: '/university-admin/dashboard',
        },
        { status: 200 },
      ),
    ),
  )
}

export function setupTemplateWizardRoutingSuite() {
  beforeEach(() => {
    resetServerState()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })
}

export {
  QueryClientProvider,
  RouterProvider,
  createAppRouter,
  createDeferred,
  createMemoryHistory,
  createTestQueryClient,
  expect,
  http,
  HttpResponse,
  render,
  screen,
  server,
  userEvent,
  vi,
  waitFor,
  within,
}
