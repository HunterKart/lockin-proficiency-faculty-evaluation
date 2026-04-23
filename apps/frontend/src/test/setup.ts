import '@testing-library/jest-dom/vitest'

import httpAdapter from 'axios/lib/adapters/http.js'
import { afterAll, afterEach, beforeAll, vi } from 'vitest'

import { apiClient } from '@/api/client'
import { resetServerState, server } from './msw/server'

if (process.env.VITEST === 'true') {
  apiClient.defaults.adapter = httpAdapter
}

if (!HTMLElement.prototype.scrollIntoView) {
  HTMLElement.prototype.scrollIntoView = () => {}
}

if (!Element.prototype.hasPointerCapture) {
  Element.prototype.hasPointerCapture = () => false
}

if (!Element.prototype.setPointerCapture) {
  Element.prototype.setPointerCapture = () => {}
}

if (!Element.prototype.releasePointerCapture) {
  Element.prototype.releasePointerCapture = () => {}
}

const actWarningPattern = /not wrapped in act\(\.\.\.\)/i
let consoleErrorSpy: ReturnType<typeof vi.spyOn> | null = null

beforeAll(() => {
  const originalConsoleError = console.error
  consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation((...args) => {
    const message = args.map(String).join(' ')
    if (actWarningPattern.test(message)) {
      originalConsoleError(...args)
      throw new Error(
        'React act warning detected in tests. Wrap state-updating calls in act(...) or use userEvent.',
      )
    }
    originalConsoleError(...args)
  })
  server.listen({ onUnhandledRequest: 'error' })
})
afterEach(() => {
  server.resetHandlers()
  resetServerState()
  const root = document.documentElement
  if (root && root.dataset && root.dataset.themeSwitching !== undefined) {
    delete root.dataset.themeSwitching
  }
  const overlay = document.getElementById('theme-transition-overlay')
  if (overlay) {
    overlay.dataset.state = 'hidden'
    overlay.removeAttribute('style')
  }
})
afterAll(() => {
  server.close()
  consoleErrorSpy?.mockRestore()
})

// jsdom: polyfill matchMedia for components that use responsive hooks
// Some environments define the property but not as a function.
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

// jsdom: polyfill ResizeObserver used by some UI components/animations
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
