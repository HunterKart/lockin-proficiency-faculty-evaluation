import { afterEach, describe, expect, it, vi } from 'vitest'

import { AxiosError } from 'axios'

import { apiClient } from '@/api/client'
import { submitExecutionEvaluation } from '@/api/evaluations/execution'

describe('evaluation execution client', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('converts transport failures into structured execution errors', async () => {
    vi.spyOn(apiClient, 'post').mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK'))

    await expect(
      submitExecutionEvaluation(3, {
        started_at: '2026-04-04T05:00:00.000Z',
        responses: [],
      }),
    ).rejects.toEqual({
      status: 0,
      code: null,
      message: null,
      requestId: undefined,
    })
  })
})
