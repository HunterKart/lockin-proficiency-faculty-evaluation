import type { JSX } from 'react'

import { Link } from '@tanstack/react-router'

type PublicFooterProps = {
  onOpenTerms: () => void
  termsOpen: boolean
}

const appName = import.meta.env.VITE_APP_NAME ?? 'Proficiency'

export default function PublicFooter({ onOpenTerms, termsOpen }: PublicFooterProps): JSX.Element {
  const currentYear = new Date().getFullYear()

  return (
    <footer className="border-t border-border bg-muted text-muted-foreground">
      <div className="mx-auto flex w-full max-w-6xl flex-col justify-between gap-3 px-4 py-6 text-sm sm:flex-row sm:items-center sm:gap-6 sm:px-6 lg:px-8">
        <p>
          &copy; {currentYear} {appName}. All rights reserved.
        </p>
        <nav
          aria-label="Public footer navigation"
          className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm"
        >
          <Link to="/about" preload="intent" className="transition hover:text-foreground/80">
            About Us
          </Link>
          <Link to="/contact" preload="intent" className="transition hover:text-foreground/80">
            Contact Us
          </Link>
          <button
            type="button"
            onClick={onOpenTerms}
            className="transition hover:text-foreground/80"
            aria-haspopup="dialog"
            aria-expanded={termsOpen}
          >
            Terms &amp; Conditions
          </button>
        </nav>
      </div>
    </footer>
  )
}
