import { useEffect, useMemo, useRef, useState, type JSX } from 'react'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  getMyPreferences,
  updateMyPreferences,
  type ThemeMode,
  type UserPreferences,
} from '@/api/users'
import ThemeModeGlyph from '@/components/layout/ThemeModeGlyph'
import { Switch } from '@/components/ui/switch'
import {
  applyTheme,
  getLocalTheme,
  getPendingTheme,
  isDarkTheme,
  setLocalTheme,
  setPendingTheme,
} from '@/lib/theme'
import { logger } from '@/lib/logger'

export default function ThemeToggle(): JSX.Element {
  const queryClient = useQueryClient()
  const firstRender = useRef(true)
  const switchRef = useRef<HTMLButtonElement>(null)
  const transitionTriggerRef = useRef<HTMLElement | null>(null)
  const [optimisticMode, setOptimisticMode] = useState<ThemeMode | null>(null)
  const { data } = useQuery<UserPreferences>({
    queryKey: ['users', 'preferences'],
    queryFn: getMyPreferences,
  })

  const currentMode: ThemeMode = useMemo(() => {
    return optimisticMode ?? data?.theme_mode ?? getLocalTheme() ?? 'system'
  }, [data, optimisticMode])

  // Effective boolean for the Switch (Option A: non-destructive for 'system')
  const isDark: boolean = useMemo(() => isDarkTheme(currentMode), [currentMode])

  const { mutateAsync: saveTheme, isPending } = useMutation({
    mutationFn: async (mode: ThemeMode) => {
      const updated = await updateMyPreferences({ theme_mode: mode })
      return updated
    },
    onSuccess: (updated) => {
      setPendingTheme(null)
      setLocalTheme(updated.theme_mode)
      setOptimisticMode(null)
      queryClient.setQueryData(['users', 'preferences'], updated)
    },
    onError: () => {
      // Store pending preference for later reconciliation
      // Keep local UI updated
    },
  })

  // Apply theme on load and whenever currentMode changes
  useEffect(() => {
    const withTransition = firstRender.current ? false : true
    applyTheme(currentMode, withTransition, transitionTriggerRef.current)
    setLocalTheme(currentMode)
    transitionTriggerRef.current = null
    firstRender.current = false

    if (
      currentMode === 'system' &&
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function'
    ) {
      const mql = window.matchMedia('(prefers-color-scheme: dark)')
      const handler = () => applyTheme('system', false)
      try {
        mql.addEventListener?.('change', handler)
        return () => mql.removeEventListener?.('change', handler)
      } catch (error) {
        if (import.meta.env.DEV) {
          logger.warn('Theme preference listener setup failed', error)
        }
      }
    }
    return
  }, [currentMode])

  // Reconciliation: if a pending theme exists, try to push to server
  useEffect(() => {
    const pending = getPendingTheme()
    if (!pending) return
    if (isPending) return
    ;(async () => {
      try {
        await saveTheme(pending)
      } catch (error) {
        if (import.meta.env.DEV) {
          logger.warn('Failed to reconcile pending theme preference', error)
        }
      }
    })()
  }, [saveTheme, isPending])

  async function onToggle(checked: boolean): Promise<void> {
    const nextMode: ThemeMode = checked ? 'dark' : 'light'
    transitionTriggerRef.current = switchRef.current
    setOptimisticMode(nextMode)
    try {
      await saveTheme(nextMode)
    } catch {
      setPendingTheme(nextMode)
    }
  }

  return (
    <div className="flex items-center gap-2">
      <ThemeModeGlyph isDark={isDark} />
      <div className="flex items-center gap-2 text-sm text-foreground">
        <Switch
          ref={switchRef}
          checked={isDark}
          aria-label="Theme mode"
          onCheckedChange={onToggle}
        />
        <div className="relative hidden h-5 w-26 overflow-hidden sm:block">
          <span
            className={`absolute inset-0 select-none transition-opacity duration-150 ${
              isDark ? 'opacity-100' : 'opacity-0'
            }`}
            aria-hidden
          >
            Dark mode
          </span>
          <span
            className={`absolute inset-0 select-none transition-opacity duration-150 ${
              isDark ? 'opacity-0' : 'opacity-100'
            }`}
            aria-hidden
          >
            Light mode
          </span>
          <span className="sr-only">{isDark ? 'Dark mode' : 'Light mode'}</span>
        </div>
      </div>
    </div>
  )
}
