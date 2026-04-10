import type { JSX } from 'react'

import { useRouterState } from '@tanstack/react-router'

import { hasUniversitySetupView, renderUniversitySetupView } from '@/features/university-setup'

function searchToObject(search: unknown): Record<string, unknown> {
  if (!search) return {}
  if (typeof search === 'string') {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
    return Object.fromEntries(params.entries())
  }
  if (search instanceof URLSearchParams) {
    return Object.fromEntries(search.entries())
  }
  return search as Record<string, unknown>
}

export default function UniversitySetupView(): JSX.Element {
  const search = useRouterState({ select: (state) => state.location.search })
  const searchObject = searchToObject(search)
  const view =
    typeof searchObject.view === 'string' && hasUniversitySetupView(searchObject.view)
      ? searchObject.view
      : 'university_setup_departments_programs'

  return renderUniversitySetupView(view)
}
