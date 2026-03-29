"""0032_eval_recurring_plans compatibility bridge.

This revision restores a removed revision identifier that some local/dev databases were
already stamped with. It is intentionally a no-op so `alembic upgrade head` can proceed
without rewriting migration history or mutating schema state.
"""

from __future__ import annotations

revision = '0032_eval_recurring_plans'
down_revision = '0031_eval_assignment_guardrails'
branch_labels = None
depends_on = None


def upgrade() -> None:
    """No-op compatibility bridge for legacy local revision stamps."""


def downgrade() -> None:
    """No-op downgrade for the compatibility bridge."""
