import type { JSX } from 'react'

import type { LucideIcon } from 'lucide-react'

import MetricCard from '@/components/common/MetricCard'

export type SuperAdminMetricCardDefinition = {
  title: string
  value: number
  icon: LucideIcon
  accentClassName: string
  iconContainerClassName: string
  iconClassName: string
  interactive?: boolean
  onClick?: () => void
  ariaLabel?: string
  context?: string
}

export default function SuperAdminMetricCard({
  definition,
}: {
  definition: SuperAdminMetricCardDefinition
}): JSX.Element {
  const Icon = definition.icon

  return (
    <MetricCard
      title={definition.title}
      value={new Intl.NumberFormat('en-US').format(definition.value)}
      icon={<Icon className={definition.iconClassName} aria-hidden="true" />}
      accentClassName={definition.accentClassName}
      iconContainerClassName={definition.iconContainerClassName}
      interactive={definition.interactive}
      onClick={definition.onClick}
      ariaLabel={definition.ariaLabel}
      context={definition.context}
      className="border-border/80"
    />
  )
}
