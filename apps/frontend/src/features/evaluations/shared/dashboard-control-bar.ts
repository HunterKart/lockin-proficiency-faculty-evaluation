import { cn } from '@/lib/utils'

export const dashboardControlBarContainerClassName =
  'rounded-3xl border border-primary/15 bg-card px-4 py-4 shadow-sm sm:px-5'

export const dashboardControlBarContentClassName =
  'flex flex-col gap-3 min-[1280px]:flex-row min-[1280px]:items-center min-[1280px]:justify-between min-[1280px]:gap-6'

export const dashboardControlBarLeftGroupClassName =
  'flex flex-col gap-3 sm:flex-row sm:items-center min-[1280px]:shrink-0 min-[1280px]:flex-nowrap'

export const dashboardControlBarRightGroupClassName =
  'grid w-full gap-3 sm:grid-cols-2 min-[1280px]:ml-auto min-[1280px]:flex min-[1280px]:w-auto min-[1280px]:flex-nowrap min-[1280px]:items-center min-[1280px]:justify-end'

export const dashboardSegmentedControlClassName =
  'inline-flex h-11 w-full items-center gap-1 rounded-full border border-border/80 bg-muted/35 p-1 shadow-sm sm:w-fit sm:max-w-full'

export const dashboardSegmentedControlButtonClassName =
  'h-9 flex-1 rounded-full px-4 text-sm font-semibold whitespace-nowrap shadow-none sm:flex-none'

export const dashboardFilterLabelClassName =
  'text-[0.72rem] font-medium tracking-[0.01em] text-muted-foreground min-[1280px]:sr-only'

export const dashboardEnabledTriggerClassName =
  'rounded-xl bg-background/95 hover:border-primary/30 focus-visible:ring-primary/30'

export const dashboardDisabledTriggerClassName =
  'disabled:cursor-not-allowed disabled:opacity-100 disabled:border-border/80 disabled:bg-muted/50 disabled:text-foreground/80 disabled:[&_svg]:text-muted-foreground/70'

export const dashboardBaseFilterContainerClassName = 'w-full min-w-0 min-[1280px]:space-y-0'

export const dashboardDepartmentFilterContainerClassName = cn(
  dashboardBaseFilterContainerClassName,
  'min-[1280px]:w-[13.75rem]',
)

export const dashboardAcademicYearFilterContainerClassName = cn(
  dashboardBaseFilterContainerClassName,
  'min-[1280px]:w-[10rem]',
)

export const dashboardSemesterFilterContainerClassName = cn(
  dashboardBaseFilterContainerClassName,
  'min-[1280px]:w-[9.375rem]',
)

export const dashboardPeriodFilterContainerClassName = cn(
  dashboardBaseFilterContainerClassName,
  'min-[1280px]:w-[8.75rem]',
)

export function getDashboardTimeFilterTriggerClassName(isDisabled: boolean): string {
  return cn(dashboardEnabledTriggerClassName, isDisabled && dashboardDisabledTriggerClassName)
}
