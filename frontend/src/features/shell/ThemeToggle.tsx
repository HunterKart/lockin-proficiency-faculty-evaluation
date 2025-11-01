import { useEffect, useMemo, useRef, useState, type JSX } from 'react'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Moon, Sun } from 'lucide-react'

import {
  getMyPreferences,
  updateMyPreferences,
  type ThemeMode,
  type UserPreferences,
} from '@/api/users'
import { Switch } from '@/components/ui/switch'
import { logger } from '@/lib/logger'

const THEME_STORAGE_KEY = 'proficiency:themeMode'
const THEME_PENDING_KEY = 'proficiency:themeMode:pending'
const THEME_TRANSITION_DURATION = 320

type ThemeTransitionDocument = Document & {
  startViewTransition?: (callback: () => void) => {
    finished: Promise<void>
    ready?: Promise<void>
    updateCallbackDone?: Promise<void>
  }
}

let themeTransitionTimer: number | null = null
let themeTransitionOverlay: HTMLDivElement | null = null

function getExistingThemeOverlay(): HTMLDivElement | null {
  return themeTransitionOverlay
}

function ensureThemeOverlay(): HTMLDivElement | null {
  if (typeof document === 'undefined' || typeof document.body === 'undefined') {
    return null
  }
  if (!themeTransitionOverlay) {
    const overlay = document.createElement('div')
    overlay.id = 'theme-transition-overlay'
    overlay.setAttribute('aria-hidden', 'true')
    overlay.dataset.state = 'hidden'
    document.body.appendChild(overlay)
    themeTransitionOverlay = overlay
  }
  return themeTransitionOverlay
}

function clearThemeTransition(root: HTMLElement): void {
  if (themeTransitionTimer !== null) {
    window.clearTimeout(themeTransitionTimer)
    themeTransitionTimer = null
  }
  if (root.dataset.themeSwitching !== undefined) {
    delete root.dataset.themeSwitching
  }
  const overlay = getExistingThemeOverlay()
  if (overlay) {
    overlay.dataset.state = 'hidden'
    overlay.style.removeProperty('background-color')
  }
}

function enableThemeTransition(
  root: HTMLElement,
  mode: 'view' | 'fallback',
  overlayColor?: string | null,
): void {
  root.dataset.themeSwitching = mode
  if (themeTransitionTimer !== null) {
    window.clearTimeout(themeTransitionTimer)
  }
  if (overlayColor && mode === 'fallback') {
    const overlay = ensureThemeOverlay()
    if (overlay) {
      overlay.style.backgroundColor = overlayColor
      overlay.dataset.state = 'visible'
    }
  }
  themeTransitionTimer = window.setTimeout(() => {
    clearThemeTransition(root)
  }, THEME_TRANSITION_DURATION)
}

function fadeThemeOverlay(): void {
  const overlay = getExistingThemeOverlay()
  if (!overlay) return
  overlay.dataset.state = 'fading'
}

function scheduleFrame(callback: () => void): void {
  if (typeof window === 'undefined') return
  if (typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(() => callback())
  } else {
    window.setTimeout(callback, 16)
  }
}

function prefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  } catch {
    return false
  }
}

function getBodyBackgroundColor(): string | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null
  try {
    const body = document.body
    if (!body) return null
    return window.getComputedStyle(body).backgroundColor
  } catch {
    return null
  }
}

function applyTheme(mode: ThemeMode, withTransition: boolean): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const shouldDark = mode === 'dark' || (mode === 'system' && prefersDark())
  const toggleTheme = () => {
    root.classList.toggle('dark', shouldDark)
  }
  if (withTransition) {
    const docWithTransition = document as ThemeTransitionDocument
    if (typeof docWithTransition.startViewTransition === 'function') {
      enableThemeTransition(root, 'view')
      const transition = docWithTransition.startViewTransition(() => {
        toggleTheme()
      })
      transition.finished.finally(() => clearThemeTransition(root))
    } else {
      const overlayColor = getBodyBackgroundColor()
      enableThemeTransition(root, 'fallback', overlayColor)
      scheduleFrame(() => {
        toggleTheme()
        fadeThemeOverlay()
      })
    }
  } else {
    toggleTheme()
    clearThemeTransition(root)
  }
}

function getLocalTheme(): ThemeMode | null {
  if (typeof window === 'undefined') return null
  try {
    const v = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (v === 'light' || v === 'dark' || v === 'system') return v
    return null
  } catch {
    return null
  }
}

function setLocalTheme(mode: ThemeMode): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode)
  } catch (error) {
    if (import.meta.env.DEV) {
      logger.warn('Failed to persist theme locally', error)
    }
  }
}

function getPendingTheme(): ThemeMode | null {
  if (typeof window === 'undefined') return null
  try {
    const v = window.localStorage.getItem(THEME_PENDING_KEY)
    if (v === 'light' || v === 'dark' || v === 'system') return v
    return null
  } catch {
    return null
  }
}

function setPendingTheme(mode: ThemeMode | null): void {
  if (typeof window === 'undefined') return
  try {
    if (mode) window.localStorage.setItem(THEME_PENDING_KEY, mode)
    else window.localStorage.removeItem(THEME_PENDING_KEY)
  } catch (error) {
    if (import.meta.env.DEV) {
      logger.warn('Failed to persist pending theme reference', error)
    }
  }
}

export default function ThemeToggle(): JSX.Element {
  const queryClient = useQueryClient()
  const firstRender = useRef(true)
  const [optimisticMode, setOptimisticMode] = useState<ThemeMode | null>(null)
  const { data } = useQuery<UserPreferences>({
    queryKey: ['users', 'preferences'],
    queryFn: getMyPreferences,
  })

  const currentMode: ThemeMode = useMemo(() => {
    return optimisticMode ?? data?.theme_mode ?? getLocalTheme() ?? 'system'
  }, [data, optimisticMode])

  // Effective boolean for the Switch (Option A: non-destructive for 'system')
  const isDark: boolean = useMemo(() => {
    if (currentMode === 'dark') return true
    if (currentMode === 'light') return false
    return prefersDark()
  }, [currentMode])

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
    applyTheme(currentMode, withTransition)
    setLocalTheme(currentMode)
    firstRender.current = false

    if (
      currentMode === 'system' &&
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function'
    ) {
      const mql = window.matchMedia('(prefers-color-scheme: dark)')
      const handler = () => applyTheme('system', true)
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
    setOptimisticMode(nextMode)
    applyTheme(nextMode, true)
    setLocalTheme(nextMode)
    try {
      await saveTheme(nextMode)
    } catch {
      setPendingTheme(nextMode)
    }
  }

  const icon = isDark ? <Moon className="size-4" /> : <Sun className="size-4" />

  return (
    <div className="flex items-center gap-2">
      {icon}
      <div className="flex items-center gap-2 text-sm text-foreground">
        <Switch checked={isDark} aria-label="Theme mode" onCheckedChange={onToggle} />
        <div className="relative h-5 w-26 overflow-hidden">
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
