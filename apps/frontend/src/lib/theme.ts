import type { ThemeMode } from '@/api/users'
import { logger } from '@/lib/logger'

export const THEME_STORAGE_KEY = 'proficiency:themeMode'
export const THEME_PENDING_KEY = 'proficiency:themeMode:pending'
export const THEME_TRANSITION_DURATION = 320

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

export function prefersDark(): boolean {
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

export function applyTheme(mode: ThemeMode, withTransition: boolean): void {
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
