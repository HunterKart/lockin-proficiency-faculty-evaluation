"""registration foundation for university onboarding

Revision ID: 0014_registration_foundation
Revises: 0013_seed_student_25218181
Create Date: 2025-11-06 00:00:00.000000

"""

from __future__ import annotations

import hashlib
import uuid

import sqlalchemy as sa
from alembic import op
from sqlalchemy import inspect
from sqlalchemy.orm import Session


revision = "0014_registration_foundation"
down_revision = "0013_seed_student_25218181"
branch_labels = None
depends_on = None


def _split_name(full_name: str) -> tuple[str, str]:
    full_name = (full_name or "").strip()
    if not full_name:
        return "Pending", "Contact"
    parts = full_name.split()
    if len(parts) == 1:
        return parts[0][:100], parts[0][:100]
    first = parts[0][:100]
    last = " ".join(parts[1:])[:100]
    return first, last


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    inspector = inspect(bind)

    claim_status_enum = sa.Enum(
        "unclaimed",
        "active",
        "expired",
        name="registration_claim_status",
    )
    decision_outcome_enum = sa.Enum(
        "approved",
        "rejected",
        name="registration_decision_outcome",
    )

    if dialect != "mysql":
        claim_status_enum.create(bind, checkfirst=True)
        decision_outcome_enum.create(bind, checkfirst=True)

    # university_registration_requests table alterations
    request_columns = {
        col["name"] for col in inspector.get_columns("university_registration_requests")
    }
    has_old_email = "contact_person_email" in request_columns
    email_index_target = "contact_person_email" if has_old_email else "registrant_email"

    contact_email_index_name = None
    for index in inspector.get_indexes("university_registration_requests"):
        column_names = index.get("column_names") or []
        if index.get("unique") and [col.lower() for col in column_names] == [
            email_index_target
        ]:
            contact_email_index_name = index["name"]
            break

    if contact_email_index_name:
        op.drop_constraint(
            contact_email_index_name,
            "university_registration_requests",
            type_="unique",
        )

    if has_old_email:
        op.alter_column(
            "university_registration_requests",
            "contact_person_email",
            new_column_name="registrant_email",
            existing_type=sa.String(length=255),
            existing_nullable=False,
        )
        request_columns.remove("contact_person_email")
        request_columns.add("registrant_email")

    def add_column_if_missing(column_name: str, column: sa.Column) -> None:
        nonlocal request_columns
        if column_name not in request_columns:
            op.add_column("university_registration_requests", column)
            request_columns.add(column_name)

    add_column_if_missing(
        "registrant_first_name",
        sa.Column("registrant_first_name", sa.String(length=100), nullable=True),
    )
    add_column_if_missing(
        "registrant_last_name",
        sa.Column("registrant_last_name", sa.String(length=100), nullable=True),
    )
    add_column_if_missing(
        "registrant_job_title",
        sa.Column("registrant_job_title", sa.String(length=150), nullable=True),
    )
    add_column_if_missing(
        "registrant_phone",
        sa.Column("registrant_phone", sa.String(length=30), nullable=True),
    )
    add_column_if_missing(
        "has_authority",
        sa.Column(
            "has_authority",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("0"),
        ),
    )
    add_column_if_missing(
        "accepted_terms",
        sa.Column(
            "accepted_terms",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("0"),
        ),
    )
    add_column_if_missing(
        "public_lookup_hash",
        sa.Column("public_lookup_hash", sa.String(length=64), nullable=True),
    )
    add_column_if_missing(
        "claim_status",
        sa.Column(
            "claim_status",
            claim_status_enum,
            nullable=False,
            server_default="unclaimed",
        ),
    )
    add_column_if_missing(
        "claimed_by_user_id",
        sa.Column("claimed_by_user_id", sa.Integer(), nullable=True),
    )
    add_column_if_missing(
        "claim_started_at",
        sa.Column("claim_started_at", sa.DateTime(timezone=True), nullable=True),
    )
    add_column_if_missing(
        "claim_last_active_at",
        sa.Column("claim_last_active_at", sa.DateTime(timezone=True), nullable=True),
    )
    add_column_if_missing(
        "decision_outcome",
        sa.Column(
            "decision_outcome",
            decision_outcome_enum,
            nullable=True,
        ),
    )
    add_column_if_missing(
        "decision_code",
        sa.Column("decision_code", sa.String(length=100), nullable=True),
    )
    add_column_if_missing(
        "decision_note", sa.Column("decision_note", sa.Text(), nullable=True)
    )
    add_column_if_missing(
        "decision_by_user_id",
        sa.Column("decision_by_user_id", sa.Integer(), nullable=True),
    )
    add_column_if_missing(
        "decision_at",
        sa.Column("decision_at", sa.DateTime(timezone=True), nullable=True),
    )
    add_column_if_missing(
        "resubmission_of_request_id",
        sa.Column("resubmission_of_request_id", sa.Integer(), nullable=True),
    )
    add_column_if_missing(
        "latest_child_request_id",
        sa.Column("latest_child_request_id", sa.Integer(), nullable=True),
    )
    add_column_if_missing(
        "resubmission_sequence",
        sa.Column(
            "resubmission_sequence",
            sa.Integer(),
            nullable=False,
            server_default="1",
        ),
    )
    add_column_if_missing(
        "approval_email_sent_at",
        sa.Column("approval_email_sent_at", sa.DateTime(timezone=True), nullable=True),
    )
    add_column_if_missing(
        "activation_completed_at",
        sa.Column("activation_completed_at", sa.DateTime(timezone=True), nullable=True),
    )

    if (
        "contact_person_name" in request_columns
        or "rejection_reason" in request_columns
    ):
        requests_table = sa.Table(
            "university_registration_requests",
            sa.MetaData(),
            sa.Column("id", sa.Integer()),
            sa.Column("contact_person_name", sa.String(length=255)),
            sa.Column("registrant_first_name", sa.String(length=100)),
            sa.Column("registrant_last_name", sa.String(length=100)),
            sa.Column("registrant_job_title", sa.String(length=150)),
            sa.Column("has_authority", sa.Boolean()),
            sa.Column("accepted_terms", sa.Boolean()),
            sa.Column("public_lookup_hash", sa.String(length=64)),
            sa.Column("status", sa.String(length=20)),
            sa.Column("updated_at", sa.DateTime(timezone=True)),
            sa.Column("rejection_reason", sa.Text()),
            sa.Column("decision_outcome", sa.String(length=20)),
            sa.Column("decision_note", sa.Text()),
            sa.Column("approval_email_sent_at", sa.DateTime(timezone=True)),
        )

        session = Session(bind=bind)
        rows = session.execute(
            sa.select(
                requests_table.c.id,
                requests_table.c.contact_person_name,
                requests_table.c.status,
                requests_table.c.updated_at,
                requests_table.c.rejection_reason,
            )
        ).all()

        for row in rows:
            first_name, last_name = _split_name(row.contact_person_name or "")
            if row.status == "approved":
                decision_outcome_value = "approved"
                approval_sent_at = row.updated_at
            elif row.status == "rejected":
                decision_outcome_value = "rejected"
                approval_sent_at = None
            else:
                decision_outcome_value = None
                approval_sent_at = None

            session.execute(
                requests_table.update()
                .where(requests_table.c.id == row.id)
                .values(
                    registrant_first_name=first_name,
                    registrant_last_name=last_name,
                    registrant_job_title="Administrator",
                    has_authority=True,
                    accepted_terms=True,
                    public_lookup_hash=hashlib.sha256(
                        uuid.uuid4().hex.encode("utf-8")
                    ).hexdigest(),
                    decision_outcome=decision_outcome_value,
                    decision_note=row.rejection_reason
                    if row.rejection_reason
                    else None,
                    approval_email_sent_at=approval_sent_at,
                )
            )

        session.commit()
        session.close()

    if "rejection_reason" in request_columns:
        op.drop_column("university_registration_requests", "rejection_reason")
        request_columns.remove("rejection_reason")
    if "contact_person_name" in request_columns:
        op.drop_column("university_registration_requests", "contact_person_name")
        request_columns.remove("contact_person_name")

    op.alter_column(
        "university_registration_requests",
        "registrant_first_name",
        existing_type=sa.String(length=100),
        nullable=False,
    )
    op.alter_column(
        "university_registration_requests",
        "registrant_last_name",
        existing_type=sa.String(length=100),
        nullable=False,
    )
    op.alter_column(
        "university_registration_requests",
        "registrant_job_title",
        existing_type=sa.String(length=150),
        nullable=False,
    )
    op.alter_column(
        "university_registration_requests",
        "public_lookup_hash",
        existing_type=sa.String(length=64),
        nullable=False,
    )

    existing_unique_constraints = {
        uc["name"]
        for uc in inspector.get_unique_constraints("university_registration_requests")
    }
    if "uq_registration_requests_public_lookup_hash" not in existing_unique_constraints:
        op.create_unique_constraint(
            "uq_registration_requests_public_lookup_hash",
            "university_registration_requests",
            ["public_lookup_hash"],
        )

    existing_indexes = {
        idx["name"] for idx in inspector.get_indexes("university_registration_requests")
    }
    if "idx_requests_claim" not in existing_indexes:
        op.create_index(
            "idx_requests_claim",
            "university_registration_requests",
            ["claim_status", "claimed_by_user_id"],
        )
    if "idx_requests_resubmission" not in existing_indexes:
        op.create_index(
            "idx_requests_resubmission",
            "university_registration_requests",
            ["resubmission_of_request_id", "resubmission_sequence"],
        )

    existing_fks = {
        fk["name"]
        for fk in inspector.get_foreign_keys("university_registration_requests")
        if fk.get("name")
    }
    if "fk_registration_requests_claimed_by" not in existing_fks:
        op.create_foreign_key(
            "fk_registration_requests_claimed_by",
            "university_registration_requests",
            "users",
            ["claimed_by_user_id"],
            ["id"],
            ondelete="SET NULL",
        )
    if "fk_registration_requests_decision_by" not in existing_fks:
        op.create_foreign_key(
            "fk_registration_requests_decision_by",
            "university_registration_requests",
            "users",
            ["decision_by_user_id"],
            ["id"],
            ondelete="SET NULL",
        )
    if "fk_registration_requests_resubmission_parent" not in existing_fks:
        op.create_foreign_key(
            "fk_registration_requests_resubmission_parent",
            "university_registration_requests",
            "university_registration_requests",
            ["resubmission_of_request_id"],
            ["id"],
            ondelete="SET NULL",
        )
    if "fk_registration_requests_resubmission_child" not in existing_fks:
        op.create_foreign_key(
            "fk_registration_requests_resubmission_child",
            "university_registration_requests",
            "university_registration_requests",
            ["latest_child_request_id"],
            ["id"],
            ondelete="SET NULL",
        )

    # documents table adjustments
    documents_exists = inspector.has_table("documents")

    if not documents_exists:
        op.create_table(
            "documents",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column(
                "request_id",
                sa.Integer(),
                sa.ForeignKey(
                    "university_registration_requests.id",
                    ondelete="CASCADE",
                ),
                nullable=False,
            ),
            sa.Column("filename", sa.String(length=255), nullable=False),
            sa.Column("original_filename", sa.String(length=255), nullable=False),
            sa.Column("storage_path", sa.String(length=512), nullable=False),
            sa.Column("mime_type", sa.String(length=100), nullable=False),
            sa.Column("file_size", sa.BigInteger(), nullable=False),
            sa.Column(
                "uploaded_by_user_id",
                sa.Integer(),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.UniqueConstraint("storage_path", name="uq_documents_storage_path"),
        )
    else:
        existing_document_columns = {
            column["name"] for column in inspector.get_columns("documents")
        }

        if "original_filename" not in existing_document_columns:
            op.add_column(
                "documents",
                sa.Column("original_filename", sa.String(length=255), nullable=True),
            )

            documents_table = sa.Table(
                "documents",
                sa.MetaData(),
                sa.Column("id", sa.Integer()),
                sa.Column("filename", sa.String(length=255)),
                sa.Column("original_filename", sa.String(length=255)),
            )

            doc_session = Session(bind=bind)
            doc_session.execute(
                documents_table.update().values(
                    original_filename=documents_table.c.filename,
                )
            )
            doc_session.commit()
            doc_session.close()

            op.alter_column(
                "documents",
                "original_filename",
                existing_type=sa.String(length=255),
                nullable=False,
            )

        if "uploaded_by_user_id" not in existing_document_columns:
            op.add_column(
                "documents",
                sa.Column("uploaded_by_user_id", sa.Integer(), nullable=True),
            )
            op.create_foreign_key(
                "fk_documents_uploaded_by_user_id",
                "documents",
                "users",
                ["uploaded_by_user_id"],
                ["id"],
                ondelete="SET NULL",
            )

    # universities table
    op.add_column(
        "universities",
        sa.Column("activated_at", sa.DateTime(timezone=True), nullable=True),
    )

    # verification_tokens intent enum adjustment
    if dialect == "postgresql":
        op.execute(
            "ALTER TYPE verification_intent ADD VALUE IF NOT EXISTS 'UNIVERSITY_ACTIVATION'"
        )
    elif dialect == "mysql":
        op.execute(
            "ALTER TABLE verification_tokens MODIFY intent "
            "ENUM('RESET_PASSWORD','VERIFY_EMAIL','HIGH_RISK_APPROVAL','UNIVERSITY_ACTIVATION') "
            "NOT NULL"
        )
    else:
        verification_intent_enum = sa.Enum(
            "RESET_PASSWORD",
            "VERIFY_EMAIL",
            "HIGH_RISK_APPROVAL",
            "UNIVERSITY_ACTIVATION",
            name="verification_intent",
        )
        verification_intent_enum.create(bind, checkfirst=True)
        op.execute(
            sa.text(
                "ALTER TABLE verification_tokens "
                "ALTER COLUMN intent TYPE verification_intent"
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    # revert verification_tokens enum
    if dialect == "postgresql":
        op.execute("ALTER TYPE verification_intent RENAME TO verification_intent_old")
        op.execute(
            "CREATE TYPE verification_intent AS ENUM "
            "('RESET_PASSWORD','VERIFY_EMAIL','HIGH_RISK_APPROVAL')"
        )
        op.execute(
            "ALTER TABLE verification_tokens ALTER COLUMN intent "
            "TYPE verification_intent USING intent::text::verification_intent"
        )
        op.execute("DROP TYPE verification_intent_old")
    elif dialect == "mysql":
        op.execute(
            "ALTER TABLE verification_tokens MODIFY intent "
            "ENUM('RESET_PASSWORD','VERIFY_EMAIL','HIGH_RISK_APPROVAL') NOT NULL"
        )
    else:
        op.execute(
            sa.text(
                "ALTER TABLE verification_tokens ALTER COLUMN intent TYPE VARCHAR(32)"
            )
        )

    op.drop_column("universities", "activated_at")

    op.drop_constraint(
        "fk_documents_uploaded_by_user_id",
        "documents",
        type_="foreignkey",
    )
    op.drop_column("documents", "uploaded_by_user_id")
    op.drop_column("documents", "original_filename")

    op.drop_constraint(
        "fk_registration_requests_resubmission_child",
        "university_registration_requests",
        type_="foreignkey",
    )
    op.drop_constraint(
        "fk_registration_requests_resubmission_parent",
        "university_registration_requests",
        type_="foreignkey",
    )
    op.drop_constraint(
        "fk_registration_requests_decision_by",
        "university_registration_requests",
        type_="foreignkey",
    )
    op.drop_constraint(
        "fk_registration_requests_claimed_by",
        "university_registration_requests",
        type_="foreignkey",
    )

    op.drop_index(
        "idx_requests_resubmission", table_name="university_registration_requests"
    )
    op.drop_index("idx_requests_claim", table_name="university_registration_requests")
    op.drop_constraint(
        "uq_registration_requests_public_lookup_hash",
        "university_registration_requests",
        type_="unique",
    )

    op.add_column(
        "university_registration_requests",
        sa.Column("contact_person_name", sa.String(length=255), nullable=True),
    )
    op.add_column(
        "university_registration_requests",
        sa.Column("rejection_reason", sa.Text(), nullable=True),
    )

    requests_table = sa.Table(
        "university_registration_requests",
        sa.MetaData(),
        sa.Column("id", sa.Integer()),
        sa.Column("registrant_first_name", sa.String(length=100)),
        sa.Column("registrant_last_name", sa.String(length=100)),
        sa.Column("decision_note", sa.Text()),
        sa.Column("decision_outcome", sa.String(length=20)),
        sa.Column("contact_person_name", sa.String(length=255)),
        sa.Column("rejection_reason", sa.Text()),
    )

    session = Session(bind=bind)
    rows = session.execute(
        sa.select(
            requests_table.c.id,
            requests_table.c.registrant_first_name,
            requests_table.c.registrant_last_name,
            requests_table.c.decision_note,
            requests_table.c.decision_outcome,
        )
    ).all()

    for row in rows:
        contact_name = f"{row.registrant_first_name} {row.registrant_last_name}".strip()
        rejection_reason = (
            row.decision_note if row.decision_outcome == "rejected" else None
        )
        session.execute(
            requests_table.update()
            .where(requests_table.c.id == row.id)
            .values(
                contact_person_name=contact_name or "Imported Contact",
                rejection_reason=rejection_reason,
            )
        )

    session.commit()
    session.close()

    op.alter_column(
        "university_registration_requests",
        "registrant_email",
        new_column_name="contact_person_email",
        existing_type=sa.String(length=255),
        existing_nullable=False,
    )

    op.alter_column(
        "university_registration_requests",
        "contact_person_name",
        existing_type=sa.String(length=255),
        nullable=False,
        server_default="Imported Contact",
    )

    columns_to_drop = [
        "activation_completed_at",
        "approval_email_sent_at",
        "resubmission_sequence",
        "latest_child_request_id",
        "resubmission_of_request_id",
        "decision_at",
        "decision_by_user_id",
        "decision_note",
        "decision_code",
        "decision_outcome",
        "claim_last_active_at",
        "claim_started_at",
        "claimed_by_user_id",
        "claim_status",
        "public_lookup_hash",
        "accepted_terms",
        "has_authority",
        "registrant_phone",
        "registrant_job_title",
        "registrant_last_name",
        "registrant_first_name",
    ]

    for column in columns_to_drop:
        op.drop_column("university_registration_requests", column)

    op.create_unique_constraint(
        "uk_contact_person_email",
        "university_registration_requests",
        ["contact_person_email"],
    )

    if dialect != "mysql":
        claim_status_enum = sa.Enum(
            "unclaimed",
            "active",
            "expired",
            name="registration_claim_status",
        )
        decision_outcome_enum = sa.Enum(
            "approved",
            "rejected",
            name="registration_decision_outcome",
        )
        claim_status_enum.drop(bind, checkfirst=True)
        decision_outcome_enum.drop(bind, checkfirst=True)
