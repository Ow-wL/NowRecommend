"""new_songs: new Korean songs from MusicBrainz's CC0 data, and what an admin who listened says of them (2026-12-03)

- new_songs: title, artist, release day, whether the artist has earlier releases, the admin's decision and traits.
- items.source may be 'open_data': the row a recommended new song is known by (app/new_songs.py).

Expand migration (a new table, and a check that allows one more value). An image from before this revision does not start on
it (the startup check wants the head it knows), so downgrade first to go back. The downgrade leaves new_songs where it is:
older code ignores it, and what an admin listened to and wrote down would otherwise be lost. Going up again finds it.

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-03
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_constraint("items_source", "items", type_="check")
    op.create_check_constraint("items_source", "items", "source IN ('seed','ai_draft','user_request','open_data')")
    if sa.inspect(op.get_bind()).has_table("new_songs"):
        return
    op.create_table(
        "new_songs",
        sa.Column("id", sa.Text, primary_key=True),
        sa.Column("title", sa.Text, nullable=False),
        sa.Column("artist", sa.Text, nullable=False),
        sa.Column("released", sa.Date, nullable=False),
        sa.Column("established", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("state", sa.Text, nullable=False, server_default="new"),
        sa.Column("tags", ARRAY(sa.Text), nullable=False, server_default="{}"),
        sa.Column("source", sa.Text, nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("state IN ('new','ready','skip')", name="new_songs_state"),
        sa.CheckConstraint("source IN ('musicbrainz','own')", name="new_songs_source"),
    )
    op.create_index("new_songs_unique_name", "new_songs", [sa.text("lower(title)"), sa.text("lower(artist)")], unique=True)
    op.create_index("new_songs_state_released", "new_songs", ["state", "released"])


def downgrade() -> None:
    op.execute("UPDATE items SET source = 'ai_draft' WHERE source = 'open_data'")
    op.drop_constraint("items_source", "items", type_="check")
    op.create_check_constraint("items_source", "items", "source IN ('seed','ai_draft','user_request')")
