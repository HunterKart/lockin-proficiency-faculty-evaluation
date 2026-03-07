import { useMemo, type JSX } from 'react'

import { Link, useRouterState } from '@tanstack/react-router'

import { publicPaths } from '@/routes/paths'
import PublicThemeToggle from '@/components/layout/PublicThemeToggle'

const navLinkBaseClass = 'transition-colors duration-150 hover:text-primary'
const navLinkActiveClass = 'text-primary underline decoration-primary underline-offset-8'
const ctaBaseClass =
  'inline-flex items-center justify-center rounded-md text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50'
const signUpClass = `${ctaBaseClass} h-10 px-4 bg-primary text-primary-foreground shadow-sm hover:bg-primary/90`
const loginClass = `${ctaBaseClass} h-10 px-4 border border-input bg-background hover:bg-muted hover:text-foreground`

type PublicHeaderProps = {
  authenticatedRedirectPath?: string | null
}

function toDashboardHomePath(path: string): string {
  try {
    const url = new URL(path, 'http://localhost')
    if (!url.pathname.endsWith('/dashboard')) {
      return path
    }
    url.searchParams.set('view', 'home')
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return path
  }
}

export default function PublicHeader({
  authenticatedRedirectPath = null,
}: PublicHeaderProps): JSX.Element {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const dashboardHomePath = useMemo(
    () =>
      authenticatedRedirectPath && authenticatedRedirectPath.length > 0
        ? toDashboardHomePath(authenticatedRedirectPath)
        : null,
    [authenticatedRedirectPath],
  )

  const navLinkClass = (to: string) => {
    const isActive = to === publicPaths.home ? pathname === to : pathname.startsWith(to)
    return `${navLinkBaseClass} ${isActive ? navLinkActiveClass : ''}`.trim()
  }

  return (
    <header className="border-b border-border bg-background/90 text-foreground backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center px-4 sm:px-6 lg:px-8">
        <Link
          to={publicPaths.home}
          preload="intent"
          aria-label="Proficiency"
          className="flex items-center"
        >
          <img
            src="/proficiency-logo.svg"
            alt=""
            className="h-11 w-auto transition-[height] duration-200 sm:h-[3.1rem]"
          />
        </Link>

        <div className="ml-auto flex flex-wrap items-center gap-3 sm:gap-6">
          <nav
            aria-label="Public primary navigation"
            className="hidden items-center gap-5 text-sm font-medium sm:flex"
          >
            <Link to={publicPaths.home} preload="intent" className={navLinkClass(publicPaths.home)}>
              Home
            </Link>
            <Link
              to={publicPaths.about}
              preload="intent"
              className={navLinkClass(publicPaths.about)}
            >
              About Us
            </Link>
            <Link
              to={publicPaths.contact}
              preload="intent"
              className={navLinkClass(publicPaths.contact)}
            >
              Contact Us
            </Link>
          </nav>
          <div className="flex items-center gap-2 text-xs font-semibold sm:hidden">
            <Link to={publicPaths.home} preload="intent" className={navLinkClass(publicPaths.home)}>
              Home
            </Link>
            <Link
              to={publicPaths.about}
              preload="intent"
              className={navLinkClass(publicPaths.about)}
            >
              About
            </Link>
            <Link
              to={publicPaths.contact}
              preload="intent"
              className={navLinkClass(publicPaths.contact)}
            >
              Contact
            </Link>
          </div>
          <div className="flex items-center">
            <PublicThemeToggle />
          </div>
          {dashboardHomePath ? (
            <div className="flex items-center gap-2 text-sm font-medium sm:gap-3">
              <Link to={dashboardHomePath} preload="render" className={loginClass}>
                Back to Dashboard
              </Link>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-sm font-medium sm:gap-3">
              <Link to={publicPaths.login} preload="intent" className={loginClass}>
                Log in
              </Link>
              <Link to={publicPaths.signup} preload="intent" className={signUpClass}>
                Sign up
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
