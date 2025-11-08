const HAS_SCHEME = /^[a-zA-Z][a-zA-Z0-9.+-]*:\/\//

export function normalizeWebsiteInput(value: string): string {
  const trimmed = (value || '').trim()
  if (!trimmed) {
    return ''
  }

  const withScheme = HAS_SCHEME.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const url = new URL(withScheme)
    const host = url.hostname.toLowerCase()
    if (!host.includes('.')) {
      return withScheme // Client only validation occurs elsewhere; server enforces dot host.
    }
    url.protocol = 'https:'
    url.hostname = host
    return url.toString()
  } catch {
    return trimmed
  }
}
