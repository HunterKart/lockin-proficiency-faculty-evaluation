import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  isStaleDynamicImportError,
  loadRouteModuleWithRecovery,
  STALE_CHUNK_RELOAD_GUARD_KEY,
} from '@/routes/lazy-route'

describe('loadRouteModuleWithRecovery', () => {
  const reloadSpy = vi.fn()
  let locationDescriptor: PropertyDescriptor | undefined

  beforeEach(() => {
    window.sessionStorage.clear()
    reloadSpy.mockReset()
    locationDescriptor = Object.getOwnPropertyDescriptor(window, 'location')
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { reload: reloadSpy },
    })
  })

  afterEach(() => {
    if (locationDescriptor) {
      Object.defineProperty(window, 'location', locationDescriptor)
    }
  })

  it('reloads once for a stale dynamic import failure and records the guard', async () => {
    const loader = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch dynamically imported module'))

    const resultPromise = loadRouteModuleWithRecovery(loader)

    await expect(Promise.race([resultPromise, Promise.resolve('pending')])).resolves.toBe('pending')
    expect(reloadSpy).toHaveBeenCalledTimes(1)
    expect(window.sessionStorage.getItem(STALE_CHUNK_RELOAD_GUARD_KEY)).toBe('true')
  })

  it('rethrows non-chunk errors without reloading', async () => {
    const error = new Error('Unexpected route failure')
    const loader = vi.fn().mockRejectedValue(error)

    await expect(loadRouteModuleWithRecovery(loader)).rejects.toBe(error)
    expect(reloadSpy).not.toHaveBeenCalled()
    expect(window.sessionStorage.getItem(STALE_CHUNK_RELOAD_GUARD_KEY)).toBeNull()
  })

  it('rethrows a second stale import failure after the guard is set', async () => {
    const error = new TypeError('Importing a module script failed')
    window.sessionStorage.setItem(STALE_CHUNK_RELOAD_GUARD_KEY, 'true')
    const loader = vi.fn().mockRejectedValue(error)

    await expect(loadRouteModuleWithRecovery(loader)).rejects.toBe(error)
    expect(reloadSpy).not.toHaveBeenCalled()
  })
})

describe('isStaleDynamicImportError', () => {
  it('matches known stale-chunk browser error shapes', () => {
    expect(isStaleDynamicImportError(new Error('ChunkLoadError: Loading chunk 42 failed.'))).toBe(
      true,
    )
    expect(isStaleDynamicImportError('Failed to fetch dynamically imported module')).toBe(true)
  })

  it('ignores unrelated errors', () => {
    expect(isStaleDynamicImportError(new Error('Network request failed'))).toBe(false)
    expect(isStaleDynamicImportError({})).toBe(false)
  })
})
