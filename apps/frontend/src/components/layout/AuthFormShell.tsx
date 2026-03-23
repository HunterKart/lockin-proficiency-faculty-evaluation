import type { ReactNode } from 'react'

import { Link } from '@tanstack/react-router'

import PublicThemeToggle from '@/components/layout/PublicThemeToggle'
import { cn } from '@/lib/utils'
import { publicPaths } from '@/routes/paths'

export type AuthBackLink = { label: string; to: string } | { label: string; onClick: () => void }

type AuthFormShellProps = {
  children: ReactNode
  className?: string
  backLink?: AuthBackLink
  showThemeToggle?: boolean
}

export function AuthFormShell({
  children,
  className,
  backLink,
  showThemeToggle,
}: AuthFormShellProps) {
  const sharedBackLinkClass =
    'inline-flex h-9 items-center rounded-full px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 cursor-pointer'

  const backLinkNode = (() => {
    if (!backLink) return null

    if ('to' in backLink) {
      return (
        <Link to={backLink.to} preload="intent" className={sharedBackLinkClass}>
          ← {backLink.label}
        </Link>
      )
    }

    return (
      <button type="button" onClick={backLink.onClick} className={sharedBackLinkClass}>
        ← {backLink.label}
      </button>
    )
  })()

  const contentWidth = cn('w-full', className)

  return (
    <main className="relative min-h-screen bg-muted/20">
      <Link
        to={publicPaths.home}
        preload="intent"
        className="absolute left-4 top-4 z-10 inline-flex h-12 w-12 items-center justify-center rounded-full border border-border/60 bg-background/85 shadow-[0_0_20px_rgba(59,130,246,0.15)] transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_0_28px_rgba(59,130,246,0.25)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 cursor-pointer sm:left-6 sm:top-6"
        aria-label="Go to Home"
      >
        <img src="/proficiency-logo.svg" alt="" className="h-7 w-auto" />
      </Link>
      {showThemeToggle ? (
        <div className="absolute right-4 top-4 z-10 sm:right-6 sm:top-6">
          <PublicThemeToggle buttonClassName="size-12" iconClassName="size-5" />
        </div>
      ) : null}
      <div className="flex min-h-screen flex-col">
        <div className="flex flex-1 items-center justify-center px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <div className="mx-auto w-full max-w-6xl">
            <div className="flex w-full flex-col items-center gap-6 transition-transform duration-200 ease-out md:-translate-y-6 lg:-translate-y-8">
              <div className={contentWidth}>
                {backLinkNode ? (
                  <div className="flex justify-start">{backLinkNode}</div>
                ) : (
                  <div aria-hidden className="h-9" />
                )}
              </div>
              <div className={cn('flex w-full flex-col items-stretch gap-6', contentWidth)}>
                {children}
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
