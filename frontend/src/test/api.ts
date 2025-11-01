import { apiClient } from '@/api/client'
import { getApiBase } from '@/api/base'

function normalizeBase(url: string | undefined | null): string {
  if (!url) return ''
  return url.replace(/\/$/, '')
}

export function getTestApiBase(): string {
  const fromClient = normalizeBase(apiClient.defaults.baseURL)
  if (fromClient) {
    return fromClient
  }
  return normalizeBase(getApiBase()) || 'http://localhost:8000'
}
