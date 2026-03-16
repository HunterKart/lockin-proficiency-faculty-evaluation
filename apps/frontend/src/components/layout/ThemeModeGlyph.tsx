import { Moon, Sun } from 'lucide-react'

import { cn } from '@/lib/utils'

type ThemeModeGlyphProps = {
  isDark: boolean
  className?: string
}

export default function ThemeModeGlyph({
  isDark,
  className,
}: ThemeModeGlyphProps) {
  return (
    <span className={cn('relative flex size-4 items-center justify-center', className)}>
      <Sun
        className={cn(
          'absolute size-4 text-primary transition-transform duration-300 motion-reduce:transition-none',
          isDark ? 'rotate-0 scale-100 opacity-100' : 'rotate-90 scale-75 opacity-0',
        )}
      />
      <Moon
        className={cn(
          'absolute size-4 text-muted-foreground transition-transform duration-300 motion-reduce:transition-none',
          isDark ? '-rotate-90 scale-75 opacity-0' : 'rotate-0 scale-100 opacity-100',
        )}
      />
    </span>
  )
}
