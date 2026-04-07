import type { JSX } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'

import ContactForm from '@/features/contact/ContactForm'

export default function ContactRoute(): JSX.Element {
  const { location } = useRouterState()
  const search =
    typeof window !== 'undefined'
      ? window.location.search
      : typeof location.search === 'string'
        ? location.search
        : ''
  const params = new URLSearchParams(search)
  const returnTo = params.get('returnTo') ?? undefined

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
      <header className="space-y-3">
        <p className="text-sm font-semibold uppercase tracking-[0.08em] text-primary">Contact Us</p>
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Let’s start a conversation about smarter evaluations.
        </h1>
        <p className="text-sm text-muted-foreground sm:text-base">
          Need support or have an inquiry? Use the form below and we’ll follow up by email within 2
          business days. We may ask for a few more details to help.
        </p>
        {returnTo ? (
          <div className="pt-2">
            <Link
              to={returnTo}
              className="inline-flex items-center justify-center rounded-md border border-input bg-background px-3 py-2 text-sm font-medium text-foreground shadow-sm transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Return to Sign up
            </Link>
          </div>
        ) : null}
      </header>

      <ContactForm
        successExtra={
          returnTo ? (
            <Link
              to={returnTo}
              className="inline-flex items-center justify-center rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Return to Sign up
            </Link>
          ) : null
        }
      />
    </main>
  )
}
