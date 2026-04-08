import { StrictMode } from 'react'

import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { AutosaveStatus } from '@/features/evaluations/components/AutosaveStatus'
import { formatSavedTimestamp } from '@/features/evaluations/components/autosave-time'
import { useAutosaveStatus } from '@/features/evaluations/components/useAutosaveStatus'

function AutosaveHarness({ onSave }: { onSave?: () => Promise<number | string | Date | void> }) {
  const { phase, lastSavedAt, errorReason, errorMessage, markDirty, retrySave } = useAutosaveStatus(
    {
      debounceMs: 300,
      saveDelayMs: 400,
      onSave,
    },
  )

  return (
    <div>
      <button type="button" onClick={markDirty}>
        Simulate Typing
      </button>
      <AutosaveStatus
        phase={phase}
        lastSavedAt={lastSavedAt}
        errorReason={errorReason}
        errorMessage={errorMessage}
        onRetry={() => {
          void retrySave()
        }}
      />
    </div>
  )
}

describe('autosave status', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('formats saved timestamps as user-friendly relative labels', () => {
    const now = new Date('2026-03-17T10:00:00.000Z').getTime()

    expect(formatSavedTimestamp(null, now)).toBe('All changes saved')
    expect(formatSavedTimestamp(now - 5_000, now)).toBe('All changes saved just now')
    expect(formatSavedTimestamp(now - 30_000, now)).toBe('Saved just now')
    expect(formatSavedTimestamp(now - 120_000, now)).toBe('Saved 2 minutes ago')
  })

  it('transitions from unsaved to saving and to live saved timestamps', async () => {
    vi.useFakeTimers()

    render(<AutosaveHarness />)
    expect(screen.getByText('All changes saved')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Simulate Typing' }))
    expect(screen.getByText('Unsaved Changes')).toBeVisible()

    act(() => {
      vi.advanceTimersByTime(300)
    })
    expect(screen.getByText('Saving...')).toBeVisible()

    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(screen.getByText('All changes saved just now')).toBeVisible()

    act(() => {
      vi.advanceTimersByTime(75_000)
    })
    expect(screen.getByText('Saved 1 minute ago')).toBeVisible()
  })

  it('completes autosave in React StrictMode without getting stuck on saving', () => {
    vi.useFakeTimers()

    render(
      <StrictMode>
        <AutosaveHarness />
      </StrictMode>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Simulate Typing' }))
    expect(screen.getByText('Unsaved Changes')).toBeVisible()

    act(() => {
      vi.advanceTimersByTime(300)
    })
    expect(screen.getByText('Saving...')).toBeVisible()

    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(screen.getByText('All changes saved just now')).toBeVisible()
  })

  it('renders failed state with retry affordance and offline hint', async () => {
    const retrySpy = vi.fn()
    const user = userEvent.setup()

    render(
      <AutosaveStatus
        phase="error"
        lastSavedAt={Date.now()}
        errorReason="offline"
        onRetry={retrySpy}
      />,
    )

    const retryButton = screen.getByRole('button', { name: 'Save failed. Retry' })
    expect(retryButton).toBeVisible()
    expect(screen.getByText('Reconnecting... Offline draft saved locally.')).toBeVisible()

    await user.click(retryButton)
    expect(retrySpy).toHaveBeenCalledTimes(1)
  })

  it('surfaces non-retryable autosave validation failures distinctly', async () => {
    vi.useFakeTimers()

    render(
      <AutosaveHarness
        onSave={() =>
          Promise.reject({
            status: 422,
            message: 'Open-ended response for question 13 must be between 30 and 2000 characters.',
            requestId: 'autosave-422',
          })
        }
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Simulate Typing' }))

    await act(async () => {
      vi.advanceTimersByTime(300)
    })
    expect(screen.getByText('Saving...')).toBeVisible()

    await act(async () => {
      vi.advanceTimersByTime(400)
      await Promise.resolve()
    })

    expect(screen.getByText('Autosave paused')).toBeVisible()
    expect(
      screen.getByText(
        /Open-ended response for question 13 must be between 30 and 2000 characters\./i,
      ),
    ).toBeVisible()
    expect(screen.queryByRole('button', { name: /save failed\. retry/i })).not.toBeInTheDocument()
  })
})
