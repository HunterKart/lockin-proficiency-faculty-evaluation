import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

type PageSectionIntroProps = {
  eyebrow?: ReactNode
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  className?: string
  contentClassName?: string
  eyebrowClassName?: string
  titleClassName?: string
  descriptionClassName?: string
  actionsClassName?: string
  bodyClassName?: string
}

export function PageSectionIntro({
  eyebrow,
  title,
  description,
  actions,
  children,
  className,
  contentClassName,
  eyebrowClassName,
  titleClassName,
  descriptionClassName,
  actionsClassName,
  bodyClassName,
}: PageSectionIntroProps) {
  return (
    <div className={cn('space-y-5', className)}>
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className={cn('space-y-1.5', contentClassName)}>
          {eyebrow ? (
            <p
              className={cn(
                'text-sm font-semibold leading-6 text-primary uppercase',
                eyebrowClassName,
              )}
            >
              {eyebrow}
            </p>
          ) : null}
          <h2
            className={cn(
              'text-3xl font-semibold tracking-tight text-foreground sm:text-4xl',
              titleClassName,
            )}
          >
            {title}
          </h2>
          {description ? (
            <p
              className={cn(
                'max-w-4xl text-base leading-7 text-muted-foreground sm:text-lg',
                descriptionClassName,
              )}
            >
              {description}
            </p>
          ) : null}
        </div>

        {actions ? (
          <div
            className={cn(
              'flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end',
              actionsClassName,
            )}
          >
            {actions}
          </div>
        ) : null}
      </header>

      {children ? <div className={bodyClassName}>{children}</div> : null}
    </div>
  )
}
