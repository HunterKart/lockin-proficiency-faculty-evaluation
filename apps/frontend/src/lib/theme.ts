import type { ThemeMode } from '@/api/users'
import { logger } from '@/lib/logger'

export const THEME_STORAGE_KEY = 'proficiency:themeMode'
export const THEME_PENDING_KEY = 'proficiency:themeMode:pending'
export const THEME_TRANSITION_DURATION = 220

const THEME_TRANSITION_STYLE_ID = 'theme-transition-disable-style'
const THEME_TRANSITION_EASING = 'ease-out'
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

export function prefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  } catch {
    return false
  }
}

function applyResolvedTheme(shouldDark: boolean): void {
  const root = document.documentElement
  root.classList.toggle('dark', shouldDark)
  root.style.colorScheme = shouldDark ? 'dark' : 'light'
}

function shouldReduceMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }

  try {
    return window.matchMedia(REDUCED_MOTION_QUERY).matches
  } catch {
    return false
  }
}

function disableThemeTransitions(): () => void {
  const existing = document.getElementById(THEME_TRANSITION_STYLE_ID)
  existing?.remove()

  const style = document.createElement('style')
  style.id = THEME_TRANSITION_STYLE_ID
  style.textContent = `
    *, *::before, *::after {
      transition-property: none !important;
      transition-duration: 0s !important;
      animation-duration: 0s !important;
      animation-delay: 0s !important;
    }
  `

  document.head.appendChild(style)

  return () => {
    void window.getComputedStyle(document.body)
    requestAnimationFrame(() => {
      style.remove()
    })
  }
}

export function applyTheme(
  mode: ThemeMode,
  withTransition: boolean,
  trigger?: HTMLElement | null,
): void {
  if (typeof document === 'undefined') return
  const shouldDark = mode === 'dark' || (mode === 'system' && prefersDark())

  if (!withTransition) {
    applyResolvedTheme(shouldDark)
    return
  }

  const cleanup = disableThemeTransitions()

  if (typeof document.startViewTransition !== 'function' || shouldReduceMotion() || !trigger) {
    applyResolvedTheme(shouldDark)
    cleanup()
    return
  }

  const transition = document.startViewTransition(() => {
    applyResolvedTheme(shouldDark)
  })

  transition.ready
    .then(() => {
      document.documentElement.animate(
        {
          opacity: [0, 1],
        },
        {
          duration: THEME_TRANSITION_DURATION,
          easing: THEME_TRANSITION_EASING,
          pseudoElement: '::view-transition-new(root)',
        },
      )
    })
    .catch(() => {})
    .finally(() => {
      transition.finished.catch(() => {}).finally(cleanup)
    })
}

export function getLocalTheme(): ThemeMode | null {
  if (typeof window === 'undefined') return null
  try {
    const v = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (v === 'light' || v === 'dark' || v === 'system') return v
    return null
  } catch {
    return null
  }
}

export function setLocalTheme(mode: ThemeMode): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode)
  } catch (error) {
    if (import.meta.env.DEV) {
      logger.warn('Failed to persist theme locally', error)
    }
  }
}

export function getPendingTheme(): ThemeMode | null {
  if (typeof window === 'undefined') return null
  try {
    const v = window.localStorage.getItem(THEME_PENDING_KEY)
    if (v === 'light' || v === 'dark' || v === 'system') return v
    return null
  } catch {
    return null
  }
}

export function setPendingTheme(mode: ThemeMode | null): void {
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

export function isDarkTheme(mode: ThemeMode): boolean {
  if (mode === 'dark') return true
  if (mode === 'light') return false
  return prefersDark()
}
