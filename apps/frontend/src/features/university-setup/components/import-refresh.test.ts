import { describe, expect, it, vi } from 'vitest'

import {
  refreshUniversitySetupImportViews,
  refreshUniversitySetupReadiness,
} from './import-refresh'

describe('refreshUniversitySetupReadiness', () => {
  it('invalidates every university setup readiness query', async () => {
    const invalidateQueries = vi.fn().mockResolvedValue(undefined)
    const queryClient = { invalidateQueries } as never

    await refreshUniversitySetupReadiness(queryClient)

    expect(invalidateQueries).toHaveBeenCalledTimes(1)
    const [{ predicate, refetchType }] = invalidateQueries.mock.calls[0] as [
      {
        predicate: (query: { queryKey: unknown[] }) => boolean
        refetchType: string
      },
    ]
    expect(refetchType).toBe('all')
    expect(predicate({ queryKey: ['university-setup', 'subjects', 'readiness'] })).toBe(true)
    expect(
      predicate({ queryKey: ['university-setup', 'historical-evaluation-archives', 'readiness'] }),
    ).toBe(true)
    expect(predicate({ queryKey: ['university-setup', 'imports', 'overview', 'readiness'] })).toBe(
      true,
    )
    expect(predicate({ queryKey: ['university-setup', 'subjects'] })).toBe(false)
    expect(predicate({ queryKey: ['academic', 'school-years', 'readiness'] })).toBe(false)
  })
})

describe('refreshUniversitySetupImportViews', () => {
  it('also refreshes readiness caches when requested', async () => {
    const invalidateQueries = vi.fn().mockResolvedValue(undefined)
    const queryClient = { invalidateQueries } as never

    await refreshUniversitySetupImportViews({
      queryClient,
      sourceQueryKey: ['university-setup', 'subjects'],
      includeReadiness: true,
    })

    expect(invalidateQueries).toHaveBeenCalledTimes(4)
    const sourceCall = invalidateQueries.mock.calls.find(
      ([arg]) => typeof arg?.predicate === 'function' && arg?.refetchType == null,
    )?.[0] as
      | {
          predicate: (query: { queryKey: unknown[] }) => boolean
        }
      | undefined
    expect(sourceCall).toBeDefined()
    expect(sourceCall?.predicate({ queryKey: ['university-setup', 'subjects', '', 1, 5] })).toBe(
      true,
    )
    expect(
      sourceCall?.predicate({
        queryKey: ['university-setup', 'subjects', 'import', 'session', 41],
      }),
    ).toBe(false)
    expect(sourceCall?.predicate({ queryKey: ['university-setup', 'subjects', 'readiness'] })).toBe(
      false,
    )
    expect(
      invalidateQueries.mock.calls.find(
        ([arg]) => Array.isArray(arg?.queryKey) && arg.queryKey.at(-1) === 'import',
      )?.[0],
    ).toMatchObject({
      queryKey: ['university-setup', 'subjects', 'import'],
    })
    expect(
      invalidateQueries.mock.calls.find(
        ([arg]) =>
          Array.isArray(arg?.queryKey) &&
          arg.queryKey.join('|') === 'university-setup|imports|overview',
      )?.[0],
    ).toMatchObject({
      queryKey: ['university-setup', 'imports', 'overview'],
      exact: true,
      refetchType: 'all',
    })
    expect(
      invalidateQueries.mock.calls.find(
        ([arg]) => typeof arg?.predicate === 'function' && arg?.refetchType === 'all',
      )?.[0],
    ).toMatchObject({
      refetchType: 'all',
    })
  })

  it('skips source data invalidation when only import status views need refresh', async () => {
    const invalidateQueries = vi.fn().mockResolvedValue(undefined)
    const queryClient = { invalidateQueries } as never

    await refreshUniversitySetupImportViews({
      queryClient,
      sourceQueryKey: ['university-setup', 'users'],
      includeSourceData: false,
      includeReadiness: true,
    })

    expect(invalidateQueries).toHaveBeenCalledTimes(3)
    expect(invalidateQueries.mock.calls[0]?.[0]).toMatchObject({
      queryKey: ['university-setup', 'users', 'import'],
    })
    expect(invalidateQueries.mock.calls[1]?.[0]).toMatchObject({
      queryKey: ['university-setup', 'imports', 'overview'],
      exact: true,
      refetchType: 'all',
    })
    expect(invalidateQueries.mock.calls[2]?.[0]).toMatchObject({
      refetchType: 'all',
    })
  })
})
