export function formatSavedTimestamp(lastSavedAt: number | null, nowTs: number): string {
  if (!lastSavedAt) {
    return 'All changes saved'
  }

  const elapsedSeconds = Math.max(0, Math.floor((nowTs - lastSavedAt) / 1000))
  if (elapsedSeconds < 10) {
    return 'All changes saved just now'
  }
  if (elapsedSeconds < 60) {
    return 'Saved just now'
  }

  const elapsedMinutes = Math.floor(elapsedSeconds / 60)
  if (elapsedMinutes < 60) {
    return `Saved ${elapsedMinutes} minute${elapsedMinutes === 1 ? '' : 's'} ago`
  }

  const elapsedHours = Math.floor(elapsedMinutes / 60)
  if (elapsedHours < 24) {
    return `Saved ${elapsedHours} hour${elapsedHours === 1 ? '' : 's'} ago`
  }

  const elapsedDays = Math.floor(elapsedHours / 24)
  return `Saved ${elapsedDays} day${elapsedDays === 1 ? '' : 's'} ago`
}
