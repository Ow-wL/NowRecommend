"""notices: what the operator posts from the admin console (2026-12-18)

- notices: a title, a body in plain text, an optional line for the home banner, draft or published, pinned or not, when it
  shows and until when its banner does.

Expand migration (a new table). An image from before this revision does not start on it (the startup check wants the head
it knows), so downgrade first to go back. The downgrade leaves notices where it is: older code ignores it, and what the
operator wrote would otherwise be lost. Going up again finds it.

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-18
"""
import sqlalchemy as sa
from alembic import op

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if sa.inspect(op.get_bind()).has_table("notices"):
        return
    op.create_table(
        "notices",
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("title", sa.Text, nullable=False),
        sa.Column("body", sa.Text, nullable=False),
        sa.Column("banner", sa.Text, nullable=False, server_default=""),
        sa.Column("state", sa.Text, nullable=False, server_default="draft"),
        sa.Column("pinned", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("show_from", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("banner_until", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("state IN ('draft','published')", name="notices_state"),
    )
    op.create_index("notices_state_show_from", "notices", ["state", "show_from"])


def downgrade() -> None:
    pass
