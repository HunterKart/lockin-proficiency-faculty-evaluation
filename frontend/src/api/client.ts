import axios, { type AxiosError, type AxiosRequestConfig, type AxiosResponse } from 'axios'

import { logger } from '@/lib/logger'

const DEFAULT_BASE_URL = 'http://localhost:8000'
const REQUEST_ID_HEADER = 'x-request-id'

function resolveBaseURL(): string {
  const envValue =
    typeof import.meta.env.VITE_API_BASE_URL === 'string'
      ? import.meta.env.VITE_API_BASE_URL.trim()
      : ''
  if (envValue.length > 0) {
    return envValue
  }

  if (import.meta.env.DEV) {
    logger.warn('VITE_API_BASE_URL is not set; falling back to http://localhost:8000')
  }

  return DEFAULT_BASE_URL
}

const baseURL = resolveBaseURL()

export const apiClient = axios.create({
  baseURL,
  withCredentials: true,
})

const refreshClient = axios.create({
  baseURL,
  withCredentials: true,
})

type RefreshableAxiosConfig = AxiosRequestConfig & {
  _skipAuthRefresh?: boolean
}

const AUTH_REFRESH_SKIP_PATHS = [
  '/api/v1/auth/login',
  '/api/v1/auth/logout',
  '/api/v1/auth/session',
  '/api/v1/auth/pin',
]

let refreshPromise: Promise<void> | null = null
let sharedAuthSessionPromise: Promise<AxiosResponse<unknown>> | null = null

function requestAuthSessionShared(useRefreshHeader: boolean): Promise<AxiosResponse<unknown>> {
  if (sharedAuthSessionPromise) {
    return sharedAuthSessionPromise
  }

  const client = useRefreshHeader ? refreshClient : apiClient
  const headers = useRefreshHeader ? { 'x-proficiency-refresh': '1' } : undefined

  sharedAuthSessionPromise = client.get('/api/v1/auth/session', { headers }).finally(() => {
    sharedAuthSessionPromise = null
  })

  return sharedAuthSessionPromise
}

export function fetchAuthSessionShared<T>(): Promise<AxiosResponse<T>> {
  return requestAuthSessionShared(false) as Promise<AxiosResponse<T>>
}

async function refreshAuthSession(): Promise<void> {
  await requestAuthSessionShared(true)
}

function shouldSkipAuthRefresh(config?: RefreshableAxiosConfig | null): boolean {
  if (!config?.url) return true
  if (config._skipAuthRefresh) return true
  return AUTH_REFRESH_SKIP_PATHS.some((path) => config.url?.includes(path))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

function captureRequestId(error: AxiosError): void {
  const headers = error.response?.headers
  const headerValue =
    typeof headers?.[REQUEST_ID_HEADER] === 'string'
      ? headers[REQUEST_ID_HEADER]
      : Array.isArray(headers?.[REQUEST_ID_HEADER])
        ? headers?.[REQUEST_ID_HEADER][0]
        : undefined
  const data = error.response?.data
  const dataValue =
    isRecord(data) && typeof data.requestId === 'string' ? data.requestId : undefined
  const requestId = dataValue ?? headerValue

  if (!requestId) {
    return
  }

  const enhancedError = error as AxiosError & { requestId?: string }
  enhancedError.requestId = requestId

  if (isRecord(data) && data.requestId == null) {
    data.requestId = requestId
  }
}

apiClient.interceptors.request.use((config) => {
  // Future auth tokens can be appended here.
  return config
})

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (!axios.isAxiosError(error) || !error.response) {
      return Promise.reject(error)
    }

    captureRequestId(error)

    const originalRequest = error.config as RefreshableAxiosConfig | undefined
    if (error.response.status !== 401 || shouldSkipAuthRefresh(originalRequest)) {
      return Promise.reject(error)
    }

    if (!refreshPromise) {
      refreshPromise = refreshAuthSession().finally(() => {
        refreshPromise = null
      })
    }

    try {
      await refreshPromise
    } catch {
      return Promise.reject(error)
    }

    if (!originalRequest) {
      return Promise.reject(error)
    }

    originalRequest._skipAuthRefresh = true
    return apiClient(originalRequest)
  },
)
