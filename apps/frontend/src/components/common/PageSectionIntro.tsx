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
    <div className={cn('space-y-6', className)}>
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className={cn('space-y-1', contentClassName)}>
          {eyebrow ? (
            <p
              className={cn(
                'text-xs font-medium leading-5 text-muted-foreground',
                eyebrowClassName,
              )}
            >
              {eyebrow}
            </p>
          ) : null}
          <h2
            className={cn('text-3xl font-semibold tracking-tight text-foreground', titleClassName)}
          >
            {title}
          </h2>
          {description ? (
            <p className={cn('text-base leading-7 text-muted-foreground', descriptionClassName)}>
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
