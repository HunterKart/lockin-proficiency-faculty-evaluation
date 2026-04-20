"""normalize mandaue city entries"""

from __future__ import annotations

from alembic import op
from sqlalchemy import text

revision = "0021_mandaue_city_cleanup"
down_revision = "0020_geo_dedupe"
branch_labels = None
depends_on = None


MANDAUE_COUNTRY_ID = 174  # Philippines


def upgrade() -> None:
    connection = op.get_bind()
    canonical = connection.execute(
        text(
            """
            SELECT id FROM cities
            WHERE country_id = :country_id AND LOWER(name) = 'mandaue'
            ORDER BY id
            LIMIT 1
            """
        ),
        {"country_id": MANDAUE_COUNTRY_ID},
    ).scalar_one_or_none()
    if canonical is None:
        return

    duplicate_ids = (
        connection.execute(
            text(
                """
            SELECT id FROM cities
            WHERE country_id = :country_id
              AND LOWER(name) LIKE 'mandaue city%'
            """
            ),
            {"country_id": MANDAUE_COUNTRY_ID},
        )
        .scalars()
        .all()
    )

    for duplicate_id in duplicate_ids:
        if duplicate_id == canonical:
            continue
        connection.execute(
            text(
                "UPDATE university_registration_requests SET city_id = :canonical WHERE city_id = :duplicate"
            ),
            {"canonical": canonical, "duplicate": duplicate_id},
        )
        connection.execute(
            text("DELETE FROM cities WHERE id = :duplicate"),
            {"duplicate": duplicate_id},
        )


def downgrade() -> None:
    # Data cleanup migration; nothing to restore on downgrade.
    pass
