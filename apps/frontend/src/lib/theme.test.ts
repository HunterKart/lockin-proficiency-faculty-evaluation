import { afterEach, describe, expect, it, vi } from 'vitest'

import { applyTheme } from '@/lib/theme'

describe('applyTheme', () => {
  afterEach(() => {
    document.documentElement.classList.remove('dark')
    document.documentElement.style.colorScheme = 'light'
    Reflect.deleteProperty(document, 'startViewTransition')
  })

  it('applies the resolved theme immediately without transitions', () => {
    applyTheme('dark', false)

    expect(document.documentElement).toHaveClass('dark')
    expect(document.documentElement.style.colorScheme).toBe('dark')
  })

  it('uses a lightweight crossfade when the view transition API is available', async () => {
    const animate = vi.fn()
    document.documentElement.animate = animate

    document.startViewTransition = vi.fn((callback: () => void) => {
      callback()
      return {
        ready: Promise.resolve(),
        finished: Promise.resolve(),
        updateCallbackDone: Promise.resolve(),
        skipTransition: vi.fn(),
        types: [],
      } as unknown as ViewTransition
    })

    const trigger = document.createElement('button')

    applyTheme('dark', true, trigger)
    await Promise.resolve()
    await Promise.resolve()

    expect(document.startViewTransition).toHaveBeenCalledTimes(1)
    expect(animate).toHaveBeenCalledTimes(1)
    expect(animate).toHaveBeenCalledWith(
      { opacity: [0, 1] },
      expect.objectContaining({
        duration: expect.any(Number),
        pseudoElement: '::view-transition-new(root)',
      }),
    )
    expect(document.documentElement).toHaveClass('dark')
  })
})
