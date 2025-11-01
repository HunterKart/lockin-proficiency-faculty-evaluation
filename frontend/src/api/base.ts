export function getApiBase(): string {
  const raw =
    typeof import.meta.env.VITE_API_BASE_URL === 'string'
      ? import.meta.env.VITE_API_BASE_URL.trim()
      : ''
  if (raw.length > 0) {
    return raw.replace(/\/$/, '')
  }
  if (typeof window !== 'undefined' && window.location) {
    return window.location.origin.replace(/\/$/, '')
  }
  return 'http://localhost:8000'
}
