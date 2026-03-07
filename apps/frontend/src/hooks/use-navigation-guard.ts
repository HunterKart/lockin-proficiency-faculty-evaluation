import { useCallback, useEffect } from 'react'
import { useBlocker } from '@tanstack/react-router'
import type { ShouldBlockFn } from '@tanstack/react-router'

type NavigationGuardOptions = {
  isDirty: boolean
  disabled?: boolean
  enableBeforeUnload?: boolean
  enableBlocker?: boolean
  shouldBlockFn?: ShouldBlockFn
}

type NavigationGuardResult = ReturnType<typeof useBlocker> & {
  isBlocked: boolean
  proceedAfterSave: (saveFn: () => Promise<unknown>) => Promise<boolean>
}

export function useNavigationGuard({
  isDirty,
  disabled,
  enableBeforeUnload = true,
  enableBlocker = true,
  shouldBlockFn,
}: NavigationGuardOptions): NavigationGuardResult {
  const allowGuardsInTest =
    import.meta.env.VITE_ENABLE_GUARDS_IN_TEST === 'true' ||
    ((globalThis as { __ENABLE_GUARDS_IN_TEST__?: boolean }).__ENABLE_GUARDS_IN_TEST__ ?? false)
  const shouldDisable = disabled ?? (import.meta.env.TEST && !allowGuardsInTest)
  const isBlockerDisabled = shouldDisable || !enableBlocker

  const shouldBlock = useCallback<ShouldBlockFn>(
    (args) => {
      if (!isDirty) {
        return false
      }
      return shouldBlockFn ? shouldBlockFn(args) : true
    },
    [isDirty, shouldBlockFn],
  )

  const blocker = useBlocker({
    shouldBlockFn: shouldBlock,
    disabled: isBlockerDisabled,
    enableBeforeUnload: false,
    withResolver: true,
  })

  useEffect(() => {
    if (shouldDisable || !enableBeforeUnload || !isDirty) {
      return undefined
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [enableBeforeUnload, isDirty, shouldDisable])

  const proceedAfterSave = useCallback(
    async (saveFn: () => Promise<unknown>) => {
      if (blocker.status !== 'blocked') {
        return false
      }

      try {
        await saveFn()
        blocker.proceed()
        return true
      } catch (error) {
        blocker.reset()
        throw error
      }
    },
    [blocker],
  )

  return {
    ...blocker,
    isBlocked: blocker.status === 'blocked',
    proceedAfterSave,
  }
}
