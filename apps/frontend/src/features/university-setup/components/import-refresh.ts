import type { QueryClient, QueryKey } from '@tanstack/react-query'

const UNIVERSITY_SETUP_IMPORT_OVERVIEW_QUERY_KEY = [
  'university-setup',
  'imports',
  'overview',
] as const
const UNIVERSITY_SETUP_QUERY_KEY_PREFIX = ['university-setup'] as const
const UNIVERSITY_SETUP_IMPORT_SEGMENT = 'import'

function matchesQueryKeyPrefix(candidate: QueryKey, prefix: QueryKey): boolean {
  return (
    Array.isArray(candidate) &&
    candidate.length >= prefix.length &&
    prefix.every((segment, index) => candidate[index] === segment)
  )
}

async function invalidateUniversitySetupSourceDataQueries(
  queryClient: QueryClient,
  sourceQueryKey: QueryKey,
): Promise<void> {
  await queryClient.invalidateQueries({
    predicate: (query) => {
      const key = query.queryKey
      if (!matchesQueryKeyPrefix(key, sourceQueryKey)) {
        return false
      }
      const nextSegment = key[sourceQueryKey.length]
      return nextSegment !== UNIVERSITY_SETUP_IMPORT_SEGMENT && key.at(-1) !== 'readiness'
    },
  })
}

export function resolveUniversitySetupImportSourceQueryKeys(importType: string): QueryKey[] | null {
  switch (importType) {
    case 'users':
      return [['university-setup', 'users']]
    case 'departments_programs':
      return [['university-setup', 'departments-programs']]
    case 'subjects':
      return [['university-setup', 'subjects']]
    case 'subject_offerings':
      return [['university-setup', 'subject-offerings']]
    case 'enrollments':
      return [
        ['university-setup', 'enrollment-terms'],
        ['university-setup', 'enrollment-term-detail'],
        ['university-setup', 'enrollment-term-records'],
      ]
    case 'historical_evaluations':
      return [['university-setup', 'historical-evaluation-archives']]
    default:
      return null
  }
}

type RefreshUniversitySetupImportViewsArgs = {
  queryClient: QueryClient
  sourceQueryKey: QueryKey
  additionalSourceQueryKeys?: QueryKey[]
  includeSourceData?: boolean
  includeReadiness?: boolean
}

export async function refreshUniversitySetupReadiness(queryClient: QueryClient): Promise<void> {
  await queryClient.invalidateQueries({
    predicate: (query) => {
      const key = query.queryKey
      return (
        Array.isArray(key) &&
        key[0] === UNIVERSITY_SETUP_QUERY_KEY_PREFIX[0] &&
        key.at(-1) === 'readiness'
      )
    },
    refetchType: 'all',
  })
}

export async function refreshUniversitySetupImportViews({
  queryClient,
  sourceQueryKey,
  additionalSourceQueryKeys = [],
  includeSourceData = true,
  includeReadiness = false,
}: RefreshUniversitySetupImportViewsArgs): Promise<void> {
  const sourceQueryKeys = [sourceQueryKey, ...additionalSourceQueryKeys]
  const tasks: Array<Promise<void>> = [
    queryClient.invalidateQueries({ queryKey: [...sourceQueryKey, 'import'] }),
    queryClient.invalidateQueries({
      queryKey: UNIVERSITY_SETUP_IMPORT_OVERVIEW_QUERY_KEY,
      exact: true,
      refetchType: 'all',
    }),
  ]

  if (includeReadiness) {
    tasks.push(refreshUniversitySetupReadiness(queryClient))
  }
  if (includeSourceData) {
    tasks.unshift(
      ...sourceQueryKeys.map((queryKey) =>
        invalidateUniversitySetupSourceDataQueries(queryClient, queryKey),
      ),
    )
  }

  await Promise.all(tasks)
}
