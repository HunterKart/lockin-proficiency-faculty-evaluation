export interface DecisionReasonOption {
  code: string
  label: string
  description: string
  requiresNote?: boolean
}

export const approvalReasons: DecisionReasonOption[] = [
  {
    code: 'verified_accreditation',
    label: 'Verified accreditation',
    description:
      'Accreditation status confirmed through submitted documentation and registry checks.',
  },
  {
    code: 'verified_domain_ownership',
    label: 'Verified domain ownership',
    description: 'Registrant successfully proved control of the institution’s official domain.',
  },
  {
    code: 'verified_authorized_contact',
    label: 'Verified authorized contact',
    description: 'Registrant identity and role confirmed through official channels.',
  },
  {
    code: 'verified_documentation',
    label: 'Verified documentation',
    description: 'Supporting documents met the completeness and authenticity thresholds.',
  },
  {
    code: 'strong_reputation',
    label: 'Strong reputation / coverage',
    description: 'Institution reputation validated through public directories and prior coverage.',
  },
  {
    code: 'other',
    label: 'Other (document in note)',
    description:
      'Approval reason outside the predefined list; capture the supporting context in the note.',
    requiresNote: true,
  },
]

export const rejectionReasons: DecisionReasonOption[] = [
  {
    code: 'unverifiable_identity',
    label: 'Unverifiable identity',
    description: 'Registrant identity could not be verified after follow-up attempts.',
  },
  {
    code: 'unverifiable_affiliation',
    label: 'Unverifiable affiliation',
    description: 'Registrant’s connection to the institution could not be confirmed.',
  },
  {
    code: 'insufficient_documentation',
    label: 'Insufficient documentation',
    description: 'Submitted documentation did not satisfy the minimum completeness requirements.',
  },
  {
    code: 'mismatched_domain',
    label: 'Mismatched domain',
    description:
      'Institution website or email domain does not match the provided university details.',
  },
  {
    code: 'duplicate_submission',
    label: 'Duplicate submission',
    description: 'A pending or recently processed request already exists for this institution.',
  },
  {
    code: 'unsupported_institution_type',
    label: 'Not within supported institution types',
    description: 'Institution type falls outside the supported categories for this program.',
  },
  {
    code: 'other',
    label: 'Other (document in note)',
    description: 'Rejection reason outside the predefined list; capture the specifics in the note.',
    requiresNote: true,
  },
]
