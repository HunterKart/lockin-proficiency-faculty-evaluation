import type { ReactNode } from 'react'

import { AuthShell, type AuthBackLink } from '@/components/layout/AuthShell'

type UniversitySignupShellProps = {
  children: ReactNode
  backLink?: AuthBackLink
  stepLabel: string
  title: string
  description?: string
  className?: string
}

export function UniversitySignupShell({
  children,
  backLink,
  stepLabel,
  title,
  description,
  className,
}: UniversitySignupShellProps) {
  return (
    <AuthShell className={className ?? 'max-w-3xl'} backLink={backLink}>
      <div className="w-full rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-12">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary sm:text-sm">
          {stepLabel}
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          {title}
        </h1>
        {description ? (
          <p className="mt-4 text-base leading-relaxed text-muted-foreground">{description}</p>
        ) : null}
        <div className="mt-6">{children}</div>
      </div>
    </AuthShell>
  )
}
