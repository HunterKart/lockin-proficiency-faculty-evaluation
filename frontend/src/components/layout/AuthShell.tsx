import type { ReactNode } from 'react'

import { Link } from '@tanstack/react-router'

import { cn } from '@/lib/utils'
import { publicPaths } from '@/routes/paths'

export type AuthBackLink = { label: string; to: string } | { label: string; onClick: () => void }

type AuthShellProps = {
  children: ReactNode
  className?: string
  backLink?: AuthBackLink
}

export function AuthShell({ children, className, backLink }: AuthShellProps) {
  const renderBackLink = () => {
    if (!backLink) return <div aria-hidden className="h-12 w-12" />

    const shared =
      'inline-flex h-9 items-center rounded-full px-3 text-xs font-medium text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

    if ('to' in backLink) {
      return (
        <Link to={backLink.to} preload="intent" className={shared}>
          ← {backLink.label}
        </Link>
      )
    }

    return (
      <button type="button" onClick={backLink.onClick} className={shared}>
        ← {backLink.label}
      </button>
    )
  }

  return (
    <main className="min-h-screen bg-muted/20">
      <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-4 py-10 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between">
          <Link
            to={publicPaths.home}
            preload="intent"
            className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-border/60 bg-background/80 shadow-[0_0_20px_rgba(59,130,246,0.15)] transition hover:shadow-[0_0_28px_rgba(59,130,246,0.25)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Go to Home"
          >
            <img src="/proficiency-logo.svg" alt="" className="h-7 w-auto" />
          </Link>
          {renderBackLink()}
        </div>
        <div className={cn('mt-10 flex-1', className)}>{children}</div>
      </div>
    </main>
  )
}
