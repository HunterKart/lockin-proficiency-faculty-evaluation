import { waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { renderWithQueryClient } from '@/test/utils'

import { refreshUniversitySetupImportViews } from '../components/import-refresh'
import { useUniversitySetupImportCompletionRefresh } from './use-university-setup-import-completion-refresh'

vi.mock('../components/import-refresh', () => ({
  refreshUniversitySetupImportViews: vi.fn().mockResolvedValue(undefined),
}))

function HookHarness(props: {
  sessionId: number | null
  getSession: (sessionId: number) => Promise<{ status: 'applying' | 'completed' }>
  onSettled?: () => void
}) {
  useUniversitySetupImportCompletionRefresh({
    sessionId: props.sessionId,
    sourceQueryKey: ['university-setup', 'users'],
    sessionQueryKeyPrefix: ['university-setup', 'users', 'import', 'session'],
    getSession: props.getSession,
    onSettled: props.onSettled,
  })

  return null
}

describe('useUniversitySetupImportCompletionRefresh', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('refreshes import views when background session moves from pending to completed', async () => {
    const getSession = vi
      .fn<(sessionId: number) => Promise<{ status: 'applying' | 'completed' }>>()
      .mockResolvedValueOnce({ status: 'applying' })
      .mockResolvedValueOnce({ status: 'completed' })
    const onSettled = vi.fn()

    renderWithQueryClient(
      <HookHarness sessionId={51} getSession={getSession} onSettled={onSettled} />,
    )

    await waitFor(() => expect(getSession).toHaveBeenCalledTimes(1), { timeout: 3_000 })

    await waitFor(
      () =>
        expect(refreshUniversitySetupImportViews).toHaveBeenCalledWith(
          expect.objectContaining({
            sourceQueryKey: ['university-setup', 'users'],
            includeReadiness: true,
          }),
        ),
      { timeout: 3_000 },
    )
    expect(onSettled).toHaveBeenCalledTimes(1)
  })
})
