import type { QueryClient, QueryKey } from '@tanstack/react-query'

const UNIVERSITY_SETUP_IMPORT_OVERVIEW_QUERY_KEY = [
  'university-setup',
  'imports',
  'overview',
] as const

type RefreshUniversitySetupImportViewsArgs = {
  queryClient: QueryClient
  sourceQueryKey: QueryKey
  includeReadiness?: boolean
}

export async function refreshUniversitySetupImportViews({
  queryClient,
  sourceQueryKey,
  includeReadiness = false,
}: RefreshUniversitySetupImportViewsArgs): Promise<void> {
  const tasks: Array<Promise<void>> = [
    queryClient.invalidateQueries({ queryKey: sourceQueryKey }),
    queryClient.invalidateQueries({ queryKey: [...sourceQueryKey, 'import'] }),
    queryClient.invalidateQueries({
      queryKey: UNIVERSITY_SETUP_IMPORT_OVERVIEW_QUERY_KEY,
      refetchType: 'all',
    }),
  ]

  if (includeReadiness) {
    tasks.push(
      queryClient.invalidateQueries({
        queryKey: [...UNIVERSITY_SETUP_IMPORT_OVERVIEW_QUERY_KEY, 'readiness'],
        refetchType: 'all',
      }),
    )
  }

  await Promise.all(tasks)
}
