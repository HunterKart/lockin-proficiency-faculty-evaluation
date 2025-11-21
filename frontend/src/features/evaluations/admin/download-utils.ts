import { logger } from '@/lib/logger'

export function triggerBlobDownload(blob: Blob, filename: string) {
  if (typeof window === 'undefined') {
    logger.error('triggerBlobDownload called outside browser environment')
    return
  }

  const url = window.URL.createObjectURL(blob)
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.style.display = 'none'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  } finally {
    window.URL.revokeObjectURL(url)
  }
}
