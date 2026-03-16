import type { JSX } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'

import type { ThemeMode } from '@/api/users'
import { Button } from '@/components/ui/button'
import ThemeModeGlyph from '@/components/layout/ThemeModeGlyph'
import { applyTheme, getLocalTheme, isDarkTheme, setLocalTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'

type PublicThemeToggleProps = {
  buttonClassName?: string
  iconClassName?: string
}

export default function PublicThemeToggle({
  buttonClassName,
  iconClassName,
}: PublicThemeToggleProps): JSX.Element {
  const firstRender = useRef(true)
  const transitionTriggerRef = useRef<HTMLElement | null>(null)
  const [mode, setMode] = useState<ThemeMode>(() => getLocalTheme() ?? 'system')

  const isDark = useMemo(() => isDarkTheme(mode), [mode])

  useEffect(() => {
    const withTransition = firstRender.current ? false : true
    applyTheme(mode, withTransition, transitionTriggerRef.current)
    setLocalTheme(mode)
    transitionTriggerRef.current = null
    firstRender.current = false
  }, [mode])

  useEffect(() => {
    if (
      mode === 'system' &&
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function'
    ) {
      const mql = window.matchMedia('(prefers-color-scheme: dark)')
      const handler = () => applyTheme('system', false)
      mql.addEventListener?.('change', handler)
      return () => mql.removeEventListener?.('change', handler)
    }
    return
  }, [mode])

  const onToggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    const nextMode: ThemeMode = isDark ? 'light' : 'dark'
    transitionTriggerRef.current = event.currentTarget
    setMode(nextMode)
  }

  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode'

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={onToggle}
      aria-label={label}
      className={cn(
        'group size-9 cursor-pointer rounded-full border border-border/50 bg-background/70 text-foreground transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/60',
        buttonClassName,
      )}
    >
      <ThemeModeGlyph isDark={isDark} className={cn('group-hover:scale-110', iconClassName)} />
      <span className="sr-only">{label}</span>
    </Button>
  )
}
