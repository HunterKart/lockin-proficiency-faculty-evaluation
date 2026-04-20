import type { JSX } from 'react'

import { useRouterState } from '@tanstack/react-router'

import { hasUniversitySetupView, renderUniversitySetupView } from '@/features/university-setup'
import { getDashboardView } from '@/routes/dashboard-search'

export default function UniversitySetupView(): JSX.Element {
  const search = useRouterState({ select: (state) => state.location.search })
  const dashboardView = getDashboardView(search)
  const view = hasUniversitySetupView(dashboardView) ? dashboardView : 'university_setup_overview'

  return renderUniversitySetupView(view)
}
