import { lazy, type ComponentType, type LazyExoticComponent } from 'react'

import { logger } from '@/lib/logger'

const STALE_CHUNK_RELOAD_GUARD_KEY = 'route:stale-chunk-reload-attempted'

const staleDynamicImportPatterns = [
  /Failed to fetch dynamically imported module/i,
  /Importing a module script failed/i,
  /ChunkLoadError/i,
  /Loading chunk [\w-]+ failed/i,
  /dynamically imported module/i,
]

function getErrorMessage(error: unknown): string {
  if (typeof error === 'string') {
    return error
  }
  if (error instanceof Error) {
    return error.message
  }
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof (error as { message: unknown }).message === 'string'
  ) {
    return (error as { message: string }).message
  }
  return ''
}

export function isStaleDynamicImportError(error: unknown): boolean {
  const message = getErrorMessage(error)
  if (!message) {
    return false
  }
  return staleDynamicImportPatterns.some((pattern) => pattern.test(message))
}

function readReloadGuard(): boolean {
  if (typeof window === 'undefined') {
    return false
  }
  try {
    return window.sessionStorage.getItem(STALE_CHUNK_RELOAD_GUARD_KEY) === 'true'
  } catch {
    return false
  }
}

function writeReloadGuard(): void {
  if (typeof window === 'undefined') {
    return
  }
  try {
    window.sessionStorage.setItem(STALE_CHUNK_RELOAD_GUARD_KEY, 'true')
  } catch {
    // Ignore sessionStorage write failures and still attempt a one-time reload.
  }
}

function createPendingPromise<T>(): Promise<T> {
  return new Promise<T>(() => {
    // Keep React.lazy pending while the browser reload is in flight.
  })
}

export async function loadRouteModuleWithRecovery<T>(loader: () => Promise<T>): Promise<T> {
  try {
    return await loader()
  } catch (error) {
    if (!isStaleDynamicImportError(error) || readReloadGuard()) {
      throw error
    }

    writeReloadGuard()
    logger.warn('routes.stale_chunk_reload', error)
    window.location.reload()

    return createPendingPromise<T>()
  }
}

type LazyRouteModule<TProps> = {
  default: ComponentType<TProps>
}

export function lazyRoute<TProps>(
  loader: () => Promise<LazyRouteModule<TProps>>,
): LazyExoticComponent<ComponentType<TProps>> {
  return lazy(() => loadRouteModuleWithRecovery(loader))
}

export { STALE_CHUNK_RELOAD_GUARD_KEY }
