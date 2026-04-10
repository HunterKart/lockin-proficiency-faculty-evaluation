export type UniversitySetupImportKind =
  | 'historical-evaluations'
  | 'users'
  | 'departments-programs'
  | 'subjects'
  | 'subject-offerings'
  | 'enrollments'

type UniversitySetupImportRule = {
  acceptedExtensions: readonly string[]
  maxBytes: number
  helperText: string
  invalidFileMessage: string
}

const MEBIBYTE = 1024 * 1024

const IMPORT_RULES: Record<UniversitySetupImportKind, UniversitySetupImportRule> = {
  'historical-evaluations': {
    acceptedExtensions: ['.csv', '.xlsx'],
    maxBytes: 50 * MEBIBYTE,
    helperText: 'CSV or XLSX files only (Max. 50MB)',
    invalidFileMessage: 'Upload a CSV or XLSX historical evaluation file up to 50 MB.',
  },
  users: {
    acceptedExtensions: ['.csv'],
    maxBytes: 25 * MEBIBYTE,
    helperText: 'CSV files only (Max. 25MB)',
    invalidFileMessage: 'Upload a CSV file up to 25 MB that matches the users import template.',
  },
  'departments-programs': {
    acceptedExtensions: ['.csv'],
    maxBytes: 25 * MEBIBYTE,
    helperText: 'CSV files only (Max. 25MB)',
    invalidFileMessage:
      'Upload a CSV file up to 25 MB that matches the departments and programs template.',
  },
  subjects: {
    acceptedExtensions: ['.csv'],
    maxBytes: 25 * MEBIBYTE,
    helperText: 'CSV files only (Max. 25MB)',
    invalidFileMessage: 'Upload a CSV file up to 25 MB that matches the subjects import template.',
  },
  'subject-offerings': {
    acceptedExtensions: ['.csv'],
    maxBytes: 25 * MEBIBYTE,
    helperText: 'CSV files only (Max. 25MB)',
    invalidFileMessage:
      'Upload a CSV file up to 25 MB that matches the subject offerings import template.',
  },
  enrollments: {
    acceptedExtensions: ['.csv'],
    maxBytes: 25 * MEBIBYTE,
    helperText: 'CSV files only (Max. 25MB)',
    invalidFileMessage: 'Upload a CSV enrollment file up to 25 MB.',
  },
}

export function getUniversitySetupImportRule(
  kind: UniversitySetupImportKind,
): UniversitySetupImportRule {
  return IMPORT_RULES[kind]
}

export function getUniversitySetupImportHelperText(kind: UniversitySetupImportKind): string {
  return IMPORT_RULES[kind].helperText
}

export function validateUniversitySetupImportFile(
  kind: UniversitySetupImportKind,
  file: Pick<File, 'name' | 'size'>,
): { ok: true } | { ok: false; error: string } {
  const rule = IMPORT_RULES[kind]
  const lowerName = file.name.toLowerCase()
  const hasAllowedExtension = rule.acceptedExtensions.some((extension) =>
    lowerName.endsWith(extension),
  )
  if (!hasAllowedExtension || file.size > rule.maxBytes) {
    return { ok: false, error: rule.invalidFileMessage }
  }
  return { ok: true }
}
