import axios, { type AxiosRequestConfig } from 'axios'

const baseURL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000'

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

async function refreshAuthSession(): Promise<void> {
  await refreshClient.get('/api/v1/auth/session', {
    headers: {
      'x-proficiency-refresh': '1',
    },
  })
}

function shouldSkipAuthRefresh(config?: RefreshableAxiosConfig | null): boolean {
  if (!config?.url) return true
  if (config._skipAuthRefresh) return true
  return AUTH_REFRESH_SKIP_PATHS.some((path) => config.url?.includes(path))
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
