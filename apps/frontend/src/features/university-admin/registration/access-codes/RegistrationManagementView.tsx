import { useCallback, useMemo, useState, type JSX } from 'react'

import { useNavigate, useRouterState } from '@tanstack/react-router'

import { UnsavedChangesDialog } from '@/components/common/UnsavedChangesDialog'
import { useNavigationGuard } from '@/hooks/use-navigation-guard'

import AccessCodesPage, { type AccessCodesPageMode } from './AccessCodesPage'

function searchToObject(search: unknown): Record<string, unknown> {
  if (!search) return {}
  if (typeof search === 'string') {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
    return Object.fromEntries(params.entries())
  }
  if (search instanceof URLSearchParams) {
    return Object.fromEntries(search.entries())
  }
  return search as Record<string, unknown>
}

export default function RegistrationManagementView(): JSX.Element {
  const navigate = useNavigate()
  const location = useRouterState({ select: (state) => state.location })
  const currentSearch = useMemo(() => searchToObject(location.search), [location.search])
  const mode: AccessCodesPageMode =
    currentSearch.registrationMode === 'generate' ? 'generate' : 'list'
  const [isGenerateFlowDirty, setIsGenerateFlowDirty] = useState(false)

  const navigationGuard = useNavigationGuard({
    isDirty: isGenerateFlowDirty,
    enableBeforeUnload: true,
    enableBlocker: true,
  })

  const handleModeChange = useCallback(
    (nextMode: AccessCodesPageMode) => {
      if (nextMode === mode) return

      const nextSearch: Record<string, unknown> = {
        ...currentSearch,
        view: 'registration_management',
      }
      if (nextMode === 'generate') {
        nextSearch.registrationMode = 'generate'
      } else {
        delete nextSearch.registrationMode
      }

      void navigate({
        to: location.pathname,
        search: nextSearch,
      } as unknown as {
        to: string
        search: Record<string, unknown>
      })
    },
    [currentSearch, location.pathname, mode, navigate],
  )

  return (
    <>
      <AccessCodesPage
        mode={mode}
        onModeChange={handleModeChange}
        onGenerateInProgressChange={setIsGenerateFlowDirty}
      />
      <UnsavedChangesDialog
        open={navigationGuard.isBlocked}
        onOpenChange={(open) => {
          if (!open) {
            navigationGuard.reset?.()
          }
        }}
        title="Leave access code generation?"
        description="You have an in-progress access code setup. If you leave now, your current generation progress will be discarded."
        continueLabel="Continue editing"
        leaveLabel="Discard Changes"
        onContinue={() => navigationGuard.reset?.()}
        onLeave={() => navigationGuard.proceed?.()}
      />
    </>
  )
}
