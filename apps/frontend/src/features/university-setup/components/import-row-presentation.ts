export type UniversitySetupImportRowStatus = 'valid' | 'warning' | 'error'

export function getUniversitySetupImportRowStatusLabel(
  status: UniversitySetupImportRowStatus,
): string {
  if (status === 'error') return 'Error'
  if (status === 'warning') return 'Warning'
  return 'Valid'
}

export function getUniversitySetupImportRowStatusClassName(
  status: UniversitySetupImportRowStatus,
): string {
  if (status === 'error') {
    return 'border-destructive/30 bg-destructive/10 text-destructive'
  }
  if (status === 'warning') {
    return 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
  }
  return 'border-border bg-muted text-foreground'
}

export function getUniversitySetupImportRowStatusPillClassName(
  status: UniversitySetupImportRowStatus,
): string {
  if (status === 'error') return 'bg-destructive/10 text-destructive'
  if (status === 'warning') return 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
  return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
}

export function formatUniversitySetupImportRowNotes(
  status: UniversitySetupImportRowStatus,
  messages: string[],
): string {
  const notes = messages.map((message) => message.trim()).filter(Boolean)
  if (notes.length > 0) return notes.join(' ')
  if (status === 'error') return 'Resolve this row before importing.'
  if (status === 'warning') return 'Review this warning before importing.'
  return 'Ready to import.'
}
