import { type ReactNode, useCallback, useState } from 'react'

import { UnsavedChangesDialog } from '@/components/common/UnsavedChangesDialog'
import { useNavigationGuard } from '@/hooks/use-navigation-guard'

type UniversitySetupImportGuardOptions = {
  isDirty: boolean
  canKeepForLater?: boolean
  canDiscard?: boolean
  isDiscarding?: boolean
  onCloseClean: () => void
  onKeepForLater: () => void | Promise<void>
  onDiscard: () => void | Promise<void>
}

type UniversitySetupImportGuardResult = {
  dialog: ReactNode
  navigationGuard: ReturnType<typeof useNavigationGuard>
  requestClose: () => void
  requestDiscardConfirmation: () => void
}

export function useUniversitySetupImportGuard({
  isDirty,
  canKeepForLater = false,
  canDiscard = true,
  isDiscarding = false,
  onCloseClean,
  onKeepForLater,
  onDiscard,
}: UniversitySetupImportGuardOptions): UniversitySetupImportGuardResult {
  const navigationGuard = useNavigationGuard({
    isDirty,
    enableBeforeUnload: true,
    enableBlocker: true,
  })
  const [localPromptOpen, setLocalPromptOpen] = useState(false)

  const closePrompt = useCallback(() => {
    setLocalPromptOpen(false)
    if (navigationGuard.isBlocked) {
      navigationGuard.reset?.()
    }
  }, [navigationGuard])

  const performDiscard = useCallback(async () => {
    await onDiscard()
    setLocalPromptOpen(false)
    if (navigationGuard.isBlocked) {
      navigationGuard.proceed?.()
    }
  }, [navigationGuard, onDiscard])

  const requestClose = useCallback(() => {
    if (!isDirty) {
      onCloseClean()
      return
    }
    setLocalPromptOpen(true)
  }, [isDirty, onCloseClean])

  const requestDiscardConfirmation = useCallback(() => {
    if (!canDiscard) {
      return
    }
    void performDiscard().catch(() => undefined)
  }, [canDiscard, performDiscard])

  const handleKeepForLater = useCallback(async () => {
    await onKeepForLater()
    setLocalPromptOpen(false)
    if (navigationGuard.isBlocked) {
      navigationGuard.proceed?.()
    }
  }, [navigationGuard, onKeepForLater])

  const handleDiscard = useCallback(async () => {
    await performDiscard()
  }, [performDiscard])

  return {
    dialog: (
      <UnsavedChangesDialog
        open={localPromptOpen || navigationGuard.isBlocked}
        onOpenChange={(open) => {
          if (!open) {
            closePrompt()
          }
        }}
        title="Leave import review?"
        description="Your import progress is still staged for review. Keep it for later to resume from this draft, or discard it to permanently remove the staged import state."
        continueLabel="Continue editing"
        saveLabel="Keep for Later"
        leaveLabel="Discard Review"
        onContinue={closePrompt}
        onSaveAndLeave={
          canKeepForLater
            ? () => {
                void handleKeepForLater().catch(() => undefined)
              }
            : undefined
        }
        onLeave={() => {
          void handleDiscard().catch(() => undefined)
        }}
        isSaving={isDiscarding}
        isSaveDisabled={!canKeepForLater}
        isLeaveDisabled={!canDiscard}
      />
    ),
    navigationGuard,
    requestClose,
    requestDiscardConfirmation,
  }
}
