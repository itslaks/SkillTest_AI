"""add password_hash column to st_profiles

Revision ID: 0002_add_password_hash
Revises: 0001_skilltest_initial
Create Date: 2026-12-01
"""

from alembic import op
import sqlalchemy as sa

revision = "0002_add_password_hash"
down_revision = "0001_skilltest_initial"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "st_profiles",
        sa.Column("password_hash", sa.String(255), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("st_profiles", "password_hash")
