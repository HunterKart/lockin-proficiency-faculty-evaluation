import '@testing-library/jest-dom/vitest'

import httpAdapter from 'axios/lib/adapters/http.js'
import { cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest'

import { apiClient } from '@/api/client'
import { disposeTrackedTestQueryClients } from '@/test/utils'

type SetupHooks = {
  beforeAllHook?: () => void
  afterEachHook?: () => void
  afterAllHook?: () => void
}

if (process.env.VITEST === 'true') {
  apiClient.defaults.adapter = httpAdapter
}

if (!HTMLElement.prototype.scrollIntoView) {
  HTMLElement.prototype.scrollIntoView = () => {}
}

if (!HTMLElement.prototype.hasPointerCapture) {
  HTMLElement.prototype.hasPointerCapture = () => false
}

if (!HTMLElement.prototype.setPointerCapture) {
  HTMLElement.prototype.setPointerCapture = () => {}
}

if (!HTMLElement.prototype.releasePointerCapture) {
  HTMLElement.prototype.releasePointerCapture = () => {}
}

const actWarningPattern = /not wrapped in act\(\.\.\.\)/i

function clearThemeTransitionArtifacts() {
  const transitionStyle = document.getElementById('theme-transition-disable-style')
  transitionStyle?.remove()
  Reflect.deleteProperty(document, 'startViewTransition')
}

function clearBrowserStorage() {
  try {
    window.localStorage.clear()
  } catch {
    // Ignore storage access failures in constrained test environments.
  }

  try {
    window.sessionStorage.clear()
  } catch {
    // Ignore storage access failures in constrained test environments.
  }
}

function resetBrowserHistory() {
  window.history.replaceState({}, '', '/')
}

export function installCommonJsdomTestSetup({
  beforeAllHook,
  afterEachHook,
  afterAllHook,
}: SetupHooks = {}) {
  beforeAll(() => {
    beforeAllHook?.()
  })

  beforeEach(() => {
    const originalConsoleError = console.error
    vi.spyOn(console, 'error').mockImplementation((...args) => {
      const message = args.map(String).join(' ')
      if (actWarningPattern.test(message)) {
        originalConsoleError(...args)
        throw new Error(
          'React act warning detected in tests. Wrap state-updating calls in act(...) or use userEvent.',
        )
      }
      originalConsoleError(...args)
    })
  })

  afterEach(() => {
    cleanup()
    disposeTrackedTestQueryClients()
    afterEachHook?.()
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    clearBrowserStorage()
    clearThemeTransitionArtifacts()
    resetBrowserHistory()
    vi.restoreAllMocks()
  })

  afterAll(() => {
    afterAllHook?.()
  })
}

// jsdom: polyfill matchMedia for components that use responsive hooks.
if (typeof (window as Window & typeof globalThis).matchMedia !== 'function') {
  ;(window as Window & typeof globalThis).matchMedia = (query: string): MediaQueryList => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })
}

// jsdom: polyfill ResizeObserver used by some UI components/animations.
if (!(globalThis as unknown as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver) {
  class ResizeObserverMock implements ResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
    callback?: ResizeObserverCallback
  }

  ;(globalThis as unknown as { ResizeObserver: typeof ResizeObserver }).ResizeObserver =
    ResizeObserverMock as unknown as typeof ResizeObserver
}

if (!(globalThis as unknown as { MutationObserver?: typeof MutationObserver }).MutationObserver) {
  class MutationObserverMock implements MutationObserver {
    constructor(callback: MutationCallback) {
      void callback
    }

    disconnect(): void {}

    observe(target: Node, options?: MutationObserverInit): void {
      void target
      void options
    }

    takeRecords(): MutationRecord[] {
      return []
    }
  }

  ;(globalThis as unknown as { MutationObserver: typeof MutationObserver }).MutationObserver =
    MutationObserverMock as unknown as typeof MutationObserver
}
