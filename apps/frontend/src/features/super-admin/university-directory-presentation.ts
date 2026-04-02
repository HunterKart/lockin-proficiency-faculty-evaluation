import type {
  RegistrationDetail,
  RegistrationListItem,
  RegistrationStatus,
} from '@/api/admin/registration'

export type DirectoryOperationalStatus = 'active' | 'inactive'

export type DirectoryContact = {
  fullName: string
  role: string
  contact: string
  email: string
}

export type DirectoryRowPresentation = {
  operationalStatus: DirectoryOperationalStatus
  primaryAdminName: string
}

export type DirectoryProfilePresentation = {
  institutionId: string
  operationalStatus: DirectoryOperationalStatus
  totalUsers: number
  departments: number
  primaryDomain: string
  contacts: DirectoryContact[]
}

type DirectoryPresentationOverride = Partial<DirectoryProfilePresentation> & {
  primaryAdminName?: string
}

const FIRST_NAME_PARTS = [
  'Vivien Heart',
  'Allan Jay',
  'Glaisa Mae',
  'Harven Raye',
  'Nina',
  'Andrea',
  'Miguel',
  'Paolo',
]

const LAST_NAME_PARTS = [
  'Conson',
  'Villanueva',
  'Andales',
  'Tampus',
  'Lopez',
  'Reyes',
  'Santos',
  'Delos Reyes',
]

const DIRECTORY_PRESENTATION_OVERRIDES: Record<string, DirectoryPresentationOverride> = {
  UP: {
    institutionId: 'INST-90230-X',
    operationalStatus: 'active',
    primaryAdminName: 'Ms. Glaisa Mae Andales',
    totalUsers: 12482,
    departments: 24,
    primaryDomain: 'up.edu.ph',
    contacts: [
      {
        fullName: 'Glaisa Mae Andales',
        role: 'Campus Head',
        contact: '+63 2 8981 8500',
        email: 'glaisa@up.edu.ph',
      },
      {
        fullName: 'Marvin Roldan',
        role: 'IT Director',
        contact: '+63 2 8927 1435',
        email: 'marvin.roldan@up.edu.ph',
      },
    ],
  },
  ADMU: {
    institutionId: 'INST-54011-M',
    operationalStatus: 'inactive',
    primaryAdminName: 'Mr. Harven Raye Tampus',
    totalUsers: 8630,
    departments: 17,
    primaryDomain: 'ateneo.edu',
    contacts: [
      {
        fullName: 'Harven Raye Tampus',
        role: 'Executive Director',
        contact: '+63 2 8426 6001',
        email: 'harven.tampus@ateneo.edu',
      },
    ],
  },
  CNU: {
    institutionId: 'INST-70142-C',
    operationalStatus: 'active',
    primaryAdminName: 'Mr. Allan Jay Villanueva',
    totalUsers: 5126,
    departments: 11,
    primaryDomain: 'cnu.edu.ph',
    contacts: [
      {
        fullName: 'Allan Jay Villanueva',
        role: 'Registrar',
        contact: '+63 32 255 4611',
        email: 'allan.villanueva@cnu.edu.ph',
      },
    ],
  },
  UCLM: {
    institutionId: 'INST-76310-U',
    operationalStatus: 'active',
    primaryAdminName: 'Ms. Vivien Heart Conson',
    totalUsers: 7318,
    departments: 14,
    primaryDomain: 'uc.edu.ph',
    contacts: [
      {
        fullName: 'Vivien Heart Conson',
        role: 'University Administrator',
        contact: '+63 32 230 0100',
        email: 'vivien.conson@uc.edu.ph',
      },
    ],
  },
  NSU: {
    institutionId: 'INST-62021-N',
    operationalStatus: 'active',
    primaryAdminName: 'Nina Lopez',
    totalUsers: 4280,
    departments: 10,
    primaryDomain: 'nsu.edu',
  },
}

function getPresentationKey(acronym: string): string {
  return acronym.trim().toUpperCase()
}

function getOverride(acronym: string): DirectoryPresentationOverride | undefined {
  return DIRECTORY_PRESENTATION_OVERRIDES[getPresentationKey(acronym)]
}

function generatePrimaryAdminName(seed: number): string {
  const firstName = FIRST_NAME_PARTS[Math.abs(seed) % FIRST_NAME_PARTS.length] ?? 'Jordan'
  const lastName = LAST_NAME_PARTS[Math.abs(seed * 3) % LAST_NAME_PARTS.length] ?? 'Reyes'
  return `${firstName} ${lastName}`
}

function buildInstitutionId(id: number, acronym: string): string {
  const normalized = acronym.trim().toUpperCase() || 'UNI'
  return `INST-${String(id).padStart(5, '0')}-${normalized.slice(0, 1)}`
}

function toNameSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
}

function extractPrimaryDomain(website: string | null | undefined, fallbackAcronym: string): string {
  const fallback = `${fallbackAcronym.trim().toLowerCase() || 'university'}.edu`
  if (!website || website.trim().length === 0) {
    return fallback
  }

  try {
    const normalized = website.startsWith('http') ? website : `https://${website}`
    return new URL(normalized).hostname.replace(/^www\./, '')
  } catch {
    return fallback
  }
}

function resolveOperationalStatus(
  status: RegistrationStatus,
  acronym: string,
): DirectoryOperationalStatus {
  const overrideStatus = getOverride(acronym)?.operationalStatus
  if (overrideStatus) {
    return overrideStatus
  }

  if (status === 'rejected') {
    return 'inactive'
  }

  return 'active'
}

export function formatDirectoryStatus(status: DirectoryOperationalStatus): string {
  return status === 'active' ? 'Active' : 'Inactive'
}

export function buildDirectoryRowPresentation(
  item: RegistrationListItem,
): DirectoryRowPresentation {
  const override = getOverride(item.acronym)
  const registrantName = item.registrant?.fullName?.trim()

  return {
    operationalStatus: resolveOperationalStatus(item.status, item.acronym),
    primaryAdminName:
      registrantName && registrantName.length > 0
        ? registrantName
        : (override?.primaryAdminName ?? generatePrimaryAdminName(item.id)),
  }
}

export function buildDirectoryProfilePresentation(
  detail: RegistrationDetail,
): DirectoryProfilePresentation {
  const override = getOverride(detail.university.acronym)
  const registrantFullName = `${detail.registrant.firstName} ${detail.registrant.lastName}`.trim()
  const derivedPrimaryAdminName =
    registrantFullName || override?.primaryAdminName || generatePrimaryAdminName(detail.id)
  const primaryDomain =
    override?.primaryDomain ??
    extractPrimaryDomain(detail.university.website, detail.university.acronym)

  const derivedContacts: DirectoryContact[] = [
    {
      fullName: derivedPrimaryAdminName,
      role: detail.registrant.jobTitle || 'Primary Administrator',
      contact: detail.registrant.phone ?? '—',
      email:
        detail.registrant.email ||
        `${toNameSlug(derivedPrimaryAdminName)}@${primaryDomain.replace(/^www\./, '')}`,
    },
  ]

  return {
    institutionId:
      override?.institutionId ?? buildInstitutionId(detail.id, detail.university.acronym),
    operationalStatus: resolveOperationalStatus(detail.status, detail.university.acronym),
    totalUsers: override?.totalUsers ?? 2400 + ((detail.id * 137) % 7500),
    departments: override?.departments ?? 8 + (detail.id % 11),
    primaryDomain,
    contacts: derivedContacts,
  }
}
