"""Initial NeuraHack 2026 schema

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-04
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "dmas",
        sa.Column("dma_id", sa.String(length=32), primary_key=True),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("zone_code", sa.String(length=16), nullable=False, index=True),
        sa.Column("centroid_lat", sa.Float(), nullable=False),
        sa.Column("centroid_lon", sa.Float(), nullable=False),
        sa.Column("population_est", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("pipe_km_est", sa.Float(), nullable=False, server_default="0"),
        sa.Column("parent_dma_id", sa.String(length=32), nullable=True),
        sa.Column("boundary_geojson", sa.JSON(), nullable=True),
        sa.Column("boundary_is_generated", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.CheckConstraint("population_est >= 0", name="ck_dmas_population_nonneg"),
        sa.CheckConstraint("pipe_km_est >= 0", name="ck_dmas_pipe_km_nonneg"),
    )

    op.create_table(
        "dma_metrics",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("dma_id", sa.String(length=32), sa.ForeignKey("dmas.dma_id", ondelete="CASCADE"), nullable=False),
        sa.Column("ts", sa.DateTime(timezone=True), nullable=False),
        sa.Column("metered_consumption_kl", sa.Float(), nullable=False),
        sa.Column("night_flow_kl_h", sa.Float(), nullable=False),
        sa.Column("inflow_kl", sa.Float(), nullable=True),
        sa.Column("data_quality_flags", sa.JSON(), nullable=False),
        sa.Column("ground_truth_tag", sa.String(length=64), nullable=True),
        sa.Column("is_generated", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("source", sa.String(length=64), nullable=False, server_default="datapack_baseline"),
        sa.Column("observation_ts", sa.DateTime(timezone=True), nullable=True),
        sa.Column("overlay_ts", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("metered_consumption_kl >= 0", name="ck_metrics_metered_nonneg"),
        sa.CheckConstraint("night_flow_kl_h >= 0", name="ck_metrics_night_flow_nonneg"),
        sa.CheckConstraint("inflow_kl IS NULL OR inflow_kl >= 0", name="ck_metrics_inflow_nonneg"),
        sa.UniqueConstraint("dma_id", "ts", "source", name="uq_metrics_dma_ts_source"),
    )
    op.create_index("ix_metrics_dma_ts", "dma_metrics", ["dma_id", "ts"])

    op.create_table(
        "citizen_reports",
        sa.Column("report_id", sa.String(length=64), primary_key=True),
        sa.Column("ts", sa.DateTime(timezone=True), nullable=False, index=True),
        sa.Column("channel", sa.String(length=32), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("raw_language", sa.String(length=16), nullable=False),
        sa.Column("detected_language", sa.String(length=16), nullable=True),
        sa.Column("landmark", sa.String(length=128), nullable=True),
        sa.Column("dma_id_hint", sa.String(length=32), nullable=True),
        sa.Column("resolved_dma_id", sa.String(length=32), nullable=True, index=True),
        sa.Column("dma_resolution_status", sa.String(length=48), nullable=False, server_default="unmapped"),
        sa.Column("lat", sa.Float(), nullable=True),
        sa.Column("lon", sa.Float(), nullable=True),
        sa.Column("duplicate_of", sa.String(length=64), nullable=True),
        sa.Column("inferred_duplicate_of", sa.String(length=64), nullable=True),
        sa.Column("cluster_id", sa.String(length=64), nullable=True, index=True),
        sa.Column("report_category", sa.String(length=64), nullable=True),
        sa.Column("source", sa.String(length=64), nullable=False, server_default="datapack_baseline"),
    )

    op.create_table(
        "work_orders",
        sa.Column("wo_id", sa.String(length=64), primary_key=True),
        sa.Column("dma_id", sa.String(length=32), sa.ForeignKey("dmas.dma_id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("opened_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("type", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False, index=True),
        sa.Column("priority_hint", sa.String(length=16), nullable=True),
        sa.Column("sla_hours_remaining", sa.Float(), nullable=True),
        sa.Column("assignee_role", sa.String(length=64), nullable=True),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("resolution_code", sa.String(length=64), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("source", sa.String(length=64), nullable=False, server_default="datapack_baseline"),
    )

    op.create_table(
        "pressure_events",
        sa.Column("event_id", sa.String(length=64), primary_key=True),
        sa.Column("dma_id", sa.String(length=32), sa.ForeignKey("dmas.dma_id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("ts_start", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ts_end", sa.DateTime(timezone=True), nullable=True),
        sa.Column("severity", sa.String(length=16), nullable=False),
        sa.Column("pressure_kpa", sa.Float(), nullable=False),
        sa.Column("sensor_id", sa.String(length=64), nullable=True),
        sa.Column("feed_status", sa.String(length=16), nullable=False, server_default="live"),
        sa.Column("last_live_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("source", sa.String(length=64), nullable=False, server_default="datapack_baseline"),
    )

    op.create_table(
        "sensor_statuses",
        sa.Column("sensor_id", sa.String(length=64), primary_key=True),
        sa.Column("dma_id", sa.String(length=32), sa.ForeignKey("dmas.dma_id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("feed_status", sa.String(length=16), nullable=False, server_default="live"),
        sa.Column("last_live_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "critical_sites",
        sa.Column("site_id", sa.String(length=32), primary_key=True),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("site_type", sa.String(length=32), nullable=False),
        sa.Column("dma_id", sa.String(length=32), sa.ForeignKey("dmas.dma_id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("lat", sa.Float(), nullable=False),
        sa.Column("lon", sa.Float(), nullable=False),
    )

    op.create_table(
        "crews",
        sa.Column("crew_id", sa.String(length=32), primary_key=True),
        sa.Column("crew_name", sa.String(length=128), nullable=False),
        sa.Column("crew_type", sa.String(length=64), nullable=False),
        sa.Column("assignee_role", sa.String(length=64), nullable=True),
        sa.Column("shift", sa.String(length=16), nullable=False),
        sa.Column("shift_start", sa.DateTime(timezone=True), nullable=False),
        sa.Column("shift_end", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("base_zone_code", sa.String(length=16), nullable=True),
        sa.Column("max_jobs_per_shift", sa.Integer(), nullable=False, server_default="2"),
    )

    op.create_table(
        "landmark_gazetteer",
        sa.Column("landmark_id", sa.String(length=32), primary_key=True),
        sa.Column("landmark", sa.String(length=128), nullable=False),
        sa.Column("aliases", sa.JSON(), nullable=False),
        sa.Column("dma_id", sa.String(length=32), sa.ForeignKey("dmas.dma_id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("lat", sa.Float(), nullable=False),
        sa.Column("lon", sa.Float(), nullable=False),
    )

    op.create_table(
        "cases",
        sa.Column("case_id", sa.String(length=64), primary_key=True),
        sa.Column("dma_id", sa.String(length=32), sa.ForeignKey("dmas.dma_id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("linked_wo_id", sa.String(length=64), nullable=True),
        sa.Column("title", sa.String(length=256), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="open", index=True),
        sa.Column("owner", sa.String(length=128), nullable=True),
        sa.Column("assigned_crew_id", sa.String(length=32), nullable=True),
        sa.Column("assignee_role", sa.String(length=64), nullable=True),
        sa.Column("pattern_type", sa.String(length=64), nullable=False, server_default="unusual_pattern"),
        sa.Column("priority_rank", sa.Integer(), nullable=True),
        sa.Column("priority_score", sa.Float(), nullable=False, server_default="0"),
        sa.Column("confidence_score", sa.Float(), nullable=False, server_default="0"),
        sa.Column("confidence_label", sa.String(length=16), nullable=False, server_default="low"),
        sa.Column("review_required", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("human_reviewed", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("recommended_next_action", sa.String(length=128), nullable=False, server_default="verify_first"),
        sa.Column("resolution_code", sa.String(length=64), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("evidence_snapshot", sa.JSON(), nullable=True),
        sa.Column("opened_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "case_audit_logs",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("case_id", sa.String(length=64), nullable=False, index=True),
        sa.Column("wo_id", sa.String(length=64), nullable=True),
        sa.Column("dma_id", sa.String(length=32), nullable=False, index=True),
        sa.Column("actor", sa.String(length=128), nullable=False),
        sa.Column("action", sa.String(length=64), nullable=False),
        sa.Column("previous_status", sa.String(length=32), nullable=True),
        sa.Column("new_status", sa.String(length=32), nullable=True),
        sa.Column("details", sa.JSON(), nullable=True),
        sa.Column("ts", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "ingest_logs",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("batch_id", sa.String(length=64), nullable=False, index=True),
        sa.Column("source_file", sa.String(length=128), nullable=False),
        sa.Column("entity_type", sa.String(length=64), nullable=False),
        sa.Column("row_number", sa.Integer(), nullable=True),
        sa.Column("record_id", sa.String(length=64), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False, index=True),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("raw_payload", sa.JSON(), nullable=True),
        sa.Column("ts", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "system_state",
        sa.Column("key", sa.String(length=64), primary_key=True),
        sa.Column("value", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    for tbl in (
        "system_state",
        "ingest_logs",
        "case_audit_logs",
        "cases",
        "landmark_gazetteer",
        "crews",
        "critical_sites",
        "sensor_statuses",
        "pressure_events",
        "work_orders",
        "citizen_reports",
        "dma_metrics",
        "dmas",
    ):
        op.drop_table(tbl)
