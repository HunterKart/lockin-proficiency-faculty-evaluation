from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Literal

ReasonCategory = Literal['approval', 'rejection']


@dataclass(frozen=True)
class DecisionReason:
    code: str
    label: str
    description: str
    category: ReasonCategory
    requires_note: bool = False


APPROVAL_REASONS: tuple[DecisionReason, ...] = (
    DecisionReason(
        code='verified_accreditation',
        label='Verified accreditation',
        description=(
            'Accreditation status confirmed via submitted documentation and registry checks.'
        ),
        category='approval',
    ),
    DecisionReason(
        code='verified_domain_ownership',
        label='Verified domain ownership',
        description='Registrant successfully proved control of the institution’s official domain.',
        category='approval',
    ),
    DecisionReason(
        code='verified_authorized_contact',
        label='Verified authorized contact',
        description='Registrant identity and role confirmed through official channels.',
        category='approval',
    ),
    DecisionReason(
        code='verified_documentation',
        label='Verified official documentation',
        description='Supporting documents met the completeness and authenticity thresholds.',
        category='approval',
    ),
    DecisionReason(
        code='strong_reputation',
        label='Strong reputation / coverage',
        description=(
            'Institution reputation validated through public directories and prior coverage.'
        ),
        category='approval',
    ),
    DecisionReason(
        code='other',
        label='Other (document in note)',
        description=(
            'Approval reason outside the predefined list; record supporting context in the note.'
        ),
        category='approval',
        requires_note=True,
    ),
)

REJECTION_REASONS: tuple[DecisionReason, ...] = (
    DecisionReason(
        code='unverifiable_identity',
        label='Unverifiable identity',
        description='Registrant identity could not be verified after follow-up attempts.',
        category='rejection',
    ),
    DecisionReason(
        code='unverifiable_affiliation',
        label='Unverifiable affiliation',
        description='Registrant’s connection to the institution could not be confirmed.',
        category='rejection',
    ),
    DecisionReason(
        code='insufficient_documentation',
        label='Insufficient documentation',
        description=(
            'Submitted documentation did not satisfy the minimum completeness requirements.'
        ),
        category='rejection',
    ),
    DecisionReason(
        code='mismatched_domain',
        label='Mismatched domain',
        description=(
            'Institution website or email domain does not match the provided university details.'
        ),
        category='rejection',
    ),
    DecisionReason(
        code='duplicate_submission',
        label='Duplicate submission',
        description='A pending or recently processed request already exists for this institution.',
        category='rejection',
    ),
    DecisionReason(
        code='unsupported_institution_type',
        label='Not within supported institution types',
        description='Institution type falls outside the supported categories for this program.',
        category='rejection',
    ),
    DecisionReason(
        code='other',
        label='Other (document in note)',
        description='Rejection reason outside the predefined list; capture specifics in the note.',
        category='rejection',
        requires_note=True,
    ),
)

_REASON_LOOKUP: Mapping[str, DecisionReason] = {
    reason.code: reason for reason in (*APPROVAL_REASONS, *REJECTION_REASONS)
}


def get_reason(code: str) -> DecisionReason | None:
    """Return the configured reason for a given code."""
    return _REASON_LOOKUP.get(code)


def reasons_for(category: ReasonCategory) -> Sequence[DecisionReason]:
    """Return all reasons scoped to a specific decision category."""
    if category == 'approval':
        return APPROVAL_REASONS
    if category == 'rejection':
        return REJECTION_REASONS
    raise ValueError(f'Unsupported reason category: {category}')


__all__ = [
    'APPROVAL_REASONS',
    'DecisionReason',
    'REJECTION_REASONS',
    'ReasonCategory',
    'get_reason',
    'reasons_for',
]
