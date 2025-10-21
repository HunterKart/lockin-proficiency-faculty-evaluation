import { Link, Outlet } from '@tanstack/react-router'

const appName = import.meta.env.VITE_APP_NAME ?? 'Proficiency'

export default function AppShell() {
  const currentYear = new Date().getFullYear()

  return (
    <div className="flex min-h-screen flex-col bg-background font-sans text-foreground">
      <header className="border-b border-border bg-sidebar text-sidebar-foreground">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link to="/" className="text-lg font-semibold tracking-tight">
            {appName}
          </Link>
          <nav className="flex items-center gap-4 text-sm font-medium">
            <Link to="/" preload="intent" className="transition hover:text-sidebar-foreground/80">
              Overview
            </Link>
          </nav>
        </div>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="border-t border-border bg-muted text-muted-foreground">
        <div className="mx-auto flex w-full max-w-6xl flex-col justify-between gap-2 px-4 py-6 text-xs sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <p>
            &copy; {currentYear} {appName}. All rights reserved.
          </p>
          <Link to="/" className="font-medium transition hover:text-foreground/80">
            System status
          </Link>
        </div>
      </footer>
    </div>
  )
}
