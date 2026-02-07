import type { JSX } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Moon, Sun } from 'lucide-react'

import type { ThemeMode } from '@/api/users'
import { Button } from '@/components/ui/button'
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
  const [mode, setMode] = useState<ThemeMode>(() => getLocalTheme() ?? 'system')

  const isDark = useMemo(() => isDarkTheme(mode), [mode])

  useEffect(() => {
    const withTransition = firstRender.current ? false : true
    applyTheme(mode, withTransition)
    setLocalTheme(mode)
    firstRender.current = false
  }, [mode])

  useEffect(() => {
    if (
      mode === 'system' &&
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function'
    ) {
      const mql = window.matchMedia('(prefers-color-scheme: dark)')
      const handler = () => applyTheme('system', true)
      mql.addEventListener?.('change', handler)
      return () => mql.removeEventListener?.('change', handler)
    }
    return
  }, [mode])

  const onToggle = () => {
    const nextMode: ThemeMode = isDark ? 'light' : 'dark'
    setMode(nextMode)
  }

  const iconClass = cn('size-4', iconClassName)
  const icon = isDark ? <Moon className={iconClass} /> : <Sun className={iconClass} />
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
      <span
        className={`inline-flex items-center justify-center transition-transform duration-200 ${
          isDark ? 'rotate-0' : '-rotate-12'
        } group-hover:scale-110`}
        aria-hidden
      >
        {icon}
      </span>
      <span className="sr-only">{label}</span>
    </Button>
  )
}
