"""Meeting notes: what was said and agreed at a meeting, kept with its task.

Revision ID: 0011_meeting_notes
Revises: 0010_expenses
Create Date: 2026-12-08
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0011_meeting_notes"
down_revision = "0010_expenses"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("tasks", sa.Column("notes", JSONB, nullable=True))


def downgrade() -> None:
    op.drop_column("tasks", "notes")
