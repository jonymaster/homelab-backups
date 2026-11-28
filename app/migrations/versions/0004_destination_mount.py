"""Add the recorded destination mount to jobs.

Revision ID: 0004
Revises: 0003
"""
from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade():
    # Existing jobs record their mount at their next successful run.
    with op.batch_alter_table("backup_jobs") as batch:
        batch.add_column(sa.Column("destination_fstype", sa.String()))
        batch.add_column(sa.Column("destination_source", sa.String()))


def downgrade():
    with op.batch_alter_table("backup_jobs") as batch:
        batch.drop_column("destination_source")
        batch.drop_column("destination_fstype")
