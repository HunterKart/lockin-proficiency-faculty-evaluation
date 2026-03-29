import { afterEach, describe, expect, it, vi } from 'vitest'

import type { AxiosResponse } from 'axios'

import { apiClient } from '@/api/client'
import { exportTemplate } from '@/api/evaluations/templates'

describe('exportTemplate', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('prefers filenames provided via Content-Disposition', async () => {
    const blob = new Blob(['example'])
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: blob,
      headers: { 'content-disposition': 'attachment; filename="Custom-Template.xlsx"' },
    } as AxiosResponse<Blob>)

    const result = await exportTemplate({
      templateId: 42,
      templateName: 'Student Evaluation',
      templateCode: 'TPL-00042',
      fmt: 'xlsx',
    })

    expect(result.blob).toBe(blob)
    expect(result.filename).toBe('Custom-Template.xlsx')
    expect(getSpy).toHaveBeenCalledWith('/api/v1/evaluations/templates/42/export', {
      params: { fmt: 'xlsx' },
      responseType: 'blob',
    })
  })

  it('falls back to a sanitized name when Content-Disposition is missing', async () => {
    const blob = new Blob(['example'])
    vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: blob,
      headers: {},
    } as AxiosResponse<Blob>)

    const result = await exportTemplate({
      templateId: 7,
      templateName: 'Final Faculty Evaluation Form 2025/2026',
      templateCode: 'TPL-00007',
      fmt: 'pdf',
    })

    expect(result.filename).toBe('Final-Faculty-Evaluation-Form-20252026-TPL-00007.pdf')
    expect(result.blob).toBe(blob)
  })
})
