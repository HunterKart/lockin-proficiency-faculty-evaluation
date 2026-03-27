import { apiClient } from '@/api/client'

export type TemplateStatus = 'draft' | 'active' | 'assigned' | 'archived'
export type LikertScale = '4_point' | '5_point' | '7_point'
export type IntendedEvaluator = 'student' | 'department_head' | 'shared'

export type TemplateCriterion = {
  id: number
  order_index: number
  title: string
  description?: string | null
  weight_pct: number
}

export type TemplateQuestion = {
  id: number
  criterion_id: number | null
  type: 'likert' | 'open_ended'
  prompt: string
  placeholder?: string | null
  is_required: boolean
  order_index: number
}

export type TemplateAssignedCounts = {
  active: number
  scheduled: number
}

export type TemplateSummary = {
  id: number
  code: string
  name: string
  intended_evaluator: IntendedEvaluator
  status: TemplateStatus
  likert_scale: LikertScale
  version: number
  created_at: string
  updated_at: string
  assigned_counts?: TemplateAssignedCounts | null
  can_edit: boolean
  can_archive: boolean
  edit_lock_message?: string | null
  archive_lock_message?: string | null
}

export type TemplateDetail = TemplateSummary & {
  criteria: TemplateCriterion[]
  questions: TemplateQuestion[]
  activation_ready: boolean
  activation_blockers: string[]
}

export type TemplateListResponse = {
  data: TemplateSummary[]
  pagination: {
    page: number
    page_size: number
    total_items: number
    total_pages: number
  }
  summary: {
    total: number
    draft: number
    active: number
    assigned: number
    archived: number
  }
}

export type TemplateCriterionInput = {
  id?: number | null
  title: string
  description?: string | null
  weight_pct: number
  order_index: number
}

export type TemplateQuestionInput = {
  id?: number | null
  criterion_id: number | null
  type: TemplateQuestion['type']
  prompt: string
  placeholder?: string | null
  is_required: boolean
  order_index: number
}

export type TemplateUpsertPayload = {
  name: string
  intended_evaluator: IntendedEvaluator
  likert_scale: LikertScale
  criteria: TemplateCriterionInput[]
  questions: TemplateQuestionInput[]
  version?: number
  intent?: 'activate' | 'save_draft'
  assignment_cascade?: {
    mode: 'keep_existing' | 'cascade_selected'
    period_targets?: Array<{
      period_id: number
      version: number
    }> | null
  } | null
}

export type TemplateImportPreview = {
  criteria: TemplateCriterionInput[]
  questions: TemplateQuestionInput[]
  warnings: string[]
  structural_warnings?: string[]
  suggested_name?: string | null
  detected_intended_evaluator?: IntendedEvaluator | null
  detected_likert_scale?: LikertScale | null
}

export type TemplateImportPreviewResponse = {
  data: TemplateImportPreview
}

export type TemplateImportProgressEvent = {
  step: string
  percent: number
  message?: string | null
}

export type TemplateImportMetadata = {
  suggested_name?: string | null
  detected_intended_evaluator?: IntendedEvaluator | null
  detected_likert_scale?: LikertScale | null
  warnings: string[]
}

export type TemplateImportMetadataResponse = {
  data: TemplateImportMetadata
}

export type TemplateNameCheckResponse = {
  available: boolean
}

export type TemplateImportConfirmPayload = TemplateUpsertPayload & {
  source?: 'import'
}

export class TemplateImportAnalyzeError extends Error {
  status?: number
  code?: string
  requestId?: string

  constructor(message: string, options?: { status?: number; code?: string; requestId?: string }) {
    super(message)
    this.name = 'TemplateImportAnalyzeError'
    this.status = options?.status
    this.code = options?.code
    this.requestId = options?.requestId
  }
}

export type TemplateExportFormat = 'csv' | 'xlsx' | 'docx' | 'pdf'
export type TemplateExampleDownloadResult = {
  blob: Blob
  filename: string
}

export type TemplateBatchArchiveResponse = {
  archived: number[]
  failed: { id: number; reason: string }[]
}

export type TemplateBatchUnarchiveResponse = {
  unarchived: number[]
  failed: { id: number; reason: string }[]
}

export type TemplateBatchArchivePhraseResponse = {
  phrase: string
}

export type TemplateStatusFilter = 'all' | TemplateStatus

export type TemplateListParams = {
  status?: TemplateStatusFilter
  search?: string
  intended_evaluator?: IntendedEvaluator
  page?: number
  page_size?: number
}

export async function listTemplates(params: TemplateListParams): Promise<TemplateListResponse> {
  const query: Record<string, string> = {}
  if (params.status && params.status !== 'all') {
    query.status = params.status
  }
  if (params.intended_evaluator) {
    query.intended_evaluator = params.intended_evaluator
  }
  if (params.search) {
    query.q = params.search
  }
  if (typeof params.page === 'number') {
    query.page = String(params.page)
  }
  if (typeof params.page_size === 'number') {
    query.page_size = String(params.page_size)
  }
  const response = await apiClient.get<TemplateListResponse>('/api/v1/evaluations/templates', {
    params: query,
  })
  return response.data
}

export async function checkTemplateName(params: {
  name: string
  excludeId?: number | null
}): Promise<TemplateNameCheckResponse> {
  const query: Record<string, string> = { name: params.name }
  if (typeof params.excludeId === 'number') {
    query.exclude_id = String(params.excludeId)
  }
  const response = await apiClient.get<TemplateNameCheckResponse>(
    '/api/v1/evaluations/templates/name-check',
    { params: query },
  )
  return response.data
}

export async function createTemplate(payload: TemplateUpsertPayload): Promise<TemplateDetail> {
  const response = await apiClient.post<TemplateDetail>('/api/v1/evaluations/templates', payload)
  return response.data
}

export async function updateTemplate(
  templateId: number,
  payload: TemplateUpsertPayload,
): Promise<TemplateDetail> {
  const response = await apiClient.put<TemplateDetail>(
    `/api/v1/evaluations/templates/${templateId}`,
    payload,
  )
  return response.data
}

export async function fetchTemplateDetail(templateId: number): Promise<TemplateDetail> {
  const response = await apiClient.get<TemplateDetail>(
    `/api/v1/evaluations/templates/${templateId}`,
  )
  return response.data
}

export async function archiveTemplate(
  templateId: number,
  confirmationPhrase: string,
): Promise<void> {
  await apiClient.delete(`/api/v1/evaluations/templates/${templateId}`, {
    data: { confirmation_phrase: confirmationPhrase },
  })
}

export async function unarchiveTemplate(templateId: number): Promise<void> {
  await apiClient.post(`/api/v1/evaluations/templates/${templateId}/unarchive`)
}

export async function importTemplatePreview(params: {
  file: File
  intended_evaluator: IntendedEvaluator
  likert_scale: LikertScale
  column_mapping?: Record<string, string>
  template_name?: string | null
  onProgress?: (event: TemplateImportProgressEvent) => void
  signal?: AbortSignal
}): Promise<TemplateImportPreviewResponse> {
  const formData = new FormData()
  formData.append('file', params.file)
  formData.append('intended_evaluator', params.intended_evaluator)
  formData.append('likert_scale', params.likert_scale)
  if (params.column_mapping) {
    formData.append('column_mapping', JSON.stringify(params.column_mapping))
  }
  if (params.template_name) {
    formData.append('template_name', params.template_name)
  }
  const response = await apiClient.post<TemplateImportPreviewResponse>(
    '/api/v1/evaluations/templates/import/preview',
    formData,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
    },
  )
  return response.data
}

type ImportAnalyzeEvent =
  | { type: 'progress'; step: string; percent: number; message?: string | null }
  | { type: 'result'; data: TemplateImportPreview }
  | {
      type: 'error'
      error: { code?: string | null; message?: string | null; requestId?: string | null }
    }

function resolveApiBase(): string {
  const fromClient = apiClient.defaults.baseURL
  if (fromClient && fromClient.trim().length > 0) {
    return fromClient.replace(/\/$/, '')
  }
  return 'http://localhost:8000'
}

function buildImportFormData(params: {
  file: File
  intended_evaluator: IntendedEvaluator
  likert_scale: LikertScale
  column_mapping?: Record<string, string>
  template_name?: string | null
}): FormData {
  const formData = new FormData()
  formData.append('file', params.file)
  formData.append('intended_evaluator', params.intended_evaluator)
  formData.append('likert_scale', params.likert_scale)
  if (params.column_mapping) {
    formData.append('column_mapping', JSON.stringify(params.column_mapping))
  }
  if (params.template_name) {
    formData.append('template_name', params.template_name)
  }
  return formData
}

function parseApiErrorMessage(payload: unknown): { message?: string; code?: string } {
  if (
    payload &&
    typeof payload === 'object' &&
    'error' in payload &&
    payload.error &&
    typeof payload.error === 'object'
  ) {
    const errorValue = payload.error as { message?: string; code?: string }
    return { message: errorValue.message, code: errorValue.code }
  }
  return {}
}

export async function importTemplateAnalyze(params: {
  file: File
  intended_evaluator: IntendedEvaluator
  likert_scale: LikertScale
  column_mapping?: Record<string, string>
  template_name?: string | null
  onProgress?: (event: TemplateImportProgressEvent) => void
  signal?: AbortSignal
}): Promise<TemplateImportPreviewResponse> {
  const formData = buildImportFormData(params)
  const response = await fetch(`${resolveApiBase()}/api/v1/evaluations/templates/import/analyze`, {
    method: 'POST',
    body: formData,
    credentials: 'include',
    signal: params.signal,
  })
  const requestId =
    response.headers.get('x-request-id') ?? response.headers.get('X-Request-Id') ?? undefined
  if (!response.ok) {
    let payload: unknown
    try {
      payload = await response.clone().json()
    } catch {
      payload = null
    }
    const errorInfo = parseApiErrorMessage(payload)
    throw new TemplateImportAnalyzeError(
      errorInfo.message ?? 'Unable to analyze the uploaded file.',
      {
        status: response.status,
        code: errorInfo.code,
        requestId,
      },
    )
  }

  const handleProgress = params.onProgress
  let previewData: TemplateImportPreview | null = null

  const processEvent = (event: ImportAnalyzeEvent) => {
    if (event.type === 'progress') {
      if (handleProgress) {
        handleProgress({
          step: event.step,
          percent: Math.max(0, Math.min(100, Math.round(event.percent))),
          message: event.message ?? null,
        })
      }
      return
    }
    if (event.type === 'result') {
      previewData = event.data
      return
    }
    if (event.type === 'error') {
      throw new TemplateImportAnalyzeError(
        event.error.message ?? 'Unable to analyze the uploaded file.',
        {
          status: response.status,
          code: event.error.code ?? undefined,
          requestId: event.error.requestId ?? requestId,
        },
      )
    }
  }

  if (!response.body) {
    const text = await response.text()
    text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .forEach((line) => {
        processEvent(JSON.parse(line) as ImportAnalyzeEvent)
      })
  } else {
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed) continue
          processEvent(JSON.parse(trimmed) as ImportAnalyzeEvent)
        }
      }
      const tail = buffer.trim()
      if (tail) {
        processEvent(JSON.parse(tail) as ImportAnalyzeEvent)
      }
    } finally {
      reader.releaseLock()
    }
  }

  if (!previewData) {
    throw new TemplateImportAnalyzeError('Import analysis did not return a preview.', {
      status: response.status,
      requestId,
    })
  }

  return { data: previewData }
}

export async function importTemplateMetadata(params: {
  file: File
}): Promise<TemplateImportMetadataResponse> {
  const formData = new FormData()
  formData.append('file', params.file)
  const response = await apiClient.post<TemplateImportMetadataResponse>(
    '/api/v1/evaluations/templates/import/metadata',
    formData,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
    },
  )
  return response.data
}

export async function importTemplateConfirm(
  payload: TemplateImportConfirmPayload,
): Promise<TemplateDetail> {
  const response = await apiClient.post<TemplateDetail>(
    '/api/v1/evaluations/templates/import/confirm',
    {
      ...payload,
      source: 'import',
    },
  )
  return response.data
}

function resolveFilename(disposition: string | undefined, fallback: string): string {
  if (!disposition) return fallback
  const match = disposition.match(/filename="?([^";]+)"?/i)
  return match?.[1] ?? fallback
}

export async function downloadTemplateExample(
  fmt: TemplateExportFormat = 'xlsx',
): Promise<TemplateExampleDownloadResult> {
  const response = await apiClient.get(`/api/v1/evaluations/templates/import/example`, {
    params: { fmt },
    responseType: 'blob',
  })
  const fallback = `evaluation-template-example.${fmt}`
  const filename = resolveFilename(response.headers['content-disposition'], fallback)
  return { blob: response.data, filename }
}

export async function exportTemplatesBatch(params: {
  template_ids: number[]
  format: TemplateExportFormat
}): Promise<TemplateExampleDownloadResult> {
  const response = await apiClient.post('/api/v1/evaluations/templates/export/batch', params, {
    responseType: 'blob',
  })
  const fallback = 'evaluation-templates.zip'
  const filename = resolveFilename(response.headers['content-disposition'], fallback)
  return { blob: response.data, filename }
}

export async function archiveTemplatesBatch(params: {
  template_ids: number[]
  confirmation_phrase: string
}): Promise<TemplateBatchArchiveResponse> {
  const response = await apiClient.post<TemplateBatchArchiveResponse>(
    '/api/v1/evaluations/templates/archive/batch',
    params,
  )
  return response.data
}

export async function fetchBatchArchivePhrase(templateIds: number[]): Promise<string> {
  const response = await apiClient.post<TemplateBatchArchivePhraseResponse>(
    '/api/v1/evaluations/templates/archive/batch/phrase',
    { template_ids: templateIds },
  )
  return response.data.phrase
}

export async function unarchiveTemplatesBatch(params: {
  template_ids: number[]
}): Promise<TemplateBatchUnarchiveResponse> {
  const response = await apiClient.post<TemplateBatchUnarchiveResponse>(
    '/api/v1/evaluations/templates/unarchive/batch',
    params,
  )
  return response.data
}

function sanitizeFilenameComponent(value?: string | null): string | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  const sanitized = trimmed.replace(/[^A-Za-z0-9\s-_]+/g, '')
  const collapsed = sanitized.replace(/\s+/g, '-').replace(/-+/g, '-')
  const normalized = collapsed.replace(/^-|-$/g, '')
  return normalized ? normalized.slice(0, 60) : null
}

function buildTemplateExportFilename({
  name,
  code,
  fmt = 'xlsx',
}: {
  name?: string | null
  code?: string | null
  fmt?: TemplateExportFormat
}) {
  const sanitizedName = sanitizeFilenameComponent(name) ?? 'evaluation-template'
  const sanitizedCode = sanitizeFilenameComponent(code) ?? ''
  const base =
    sanitizedCode && !sanitizedName.includes(sanitizedCode)
      ? `${sanitizedName}-${sanitizedCode}`
      : sanitizedName
  // Guard against overly long filenames once the extension is added.
  const extension = fmt || 'xlsx'
  const maxBaseLength = Math.max(10, 80 - (extension.length + 1))
  const truncatedBase = base.slice(0, maxBaseLength).replace(/-+$/g, '')
  return `${truncatedBase}.${extension}`
}

export async function exportTemplate({
  templateId,
  fmt = 'xlsx',
  templateName,
  templateCode,
}: {
  templateId: number
  fmt?: TemplateExportFormat
  templateName?: string
  templateCode?: string
}): Promise<{ blob: Blob; filename: string }> {
  const response = await apiClient.get(`/api/v1/evaluations/templates/${templateId}/export`, {
    params: { fmt },
    responseType: 'blob',
  })
  const fallback = buildTemplateExportFilename({
    name: templateName,
    code: templateCode,
    fmt,
  })
  const filename = resolveFilename(response.headers['content-disposition'], fallback)
  return { blob: response.data, filename }
}

export { buildTemplateExportFilename }
