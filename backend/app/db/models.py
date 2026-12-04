from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class DMA(Base):
    __tablename__ = "dmas"

    dma_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    zone_code: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    centroid_lat: Mapped[float] = mapped_column(Float, nullable=False)
    centroid_lon: Mapped[float] = mapped_column(Float, nullable=False)
    population_est: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    pipe_km_est: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    parent_dma_id: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    boundary_geojson: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)
    boundary_is_generated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    __table_args__ = (
        CheckConstraint("population_est >= 0", name="ck_dmas_population_nonneg"),
        CheckConstraint("pipe_km_est >= 0", name="ck_dmas_pipe_km_nonneg"),
    )


class DMAMetric(Base):
    __tablename__ = "dma_metrics"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    dma_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("dmas.dma_id", ondelete="CASCADE"), nullable=False, index=True
    )
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    metered_consumption_kl: Mapped[float] = mapped_column(Float, nullable=False)
    night_flow_kl_h: Mapped[float] = mapped_column(Float, nullable=False)
    inflow_kl: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    data_quality_flags: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    ground_truth_tag: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    is_generated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    source: Mapped[str] = mapped_column(String(64), nullable=False, default="datapack_baseline")
    observation_ts: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    overlay_ts: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        CheckConstraint("metered_consumption_kl >= 0", name="ck_metrics_metered_nonneg"),
        CheckConstraint("night_flow_kl_h >= 0", name="ck_metrics_night_flow_nonneg"),
        CheckConstraint("inflow_kl IS NULL OR inflow_kl >= 0", name="ck_metrics_inflow_nonneg"),
        UniqueConstraint("dma_id", "ts", "source", name="uq_metrics_dma_ts_source"),
        Index("ix_metrics_dma_ts", "dma_id", "ts"),
    )


class CitizenReport(Base):
    __tablename__ = "citizen_reports"

    report_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    channel: Mapped[str] = mapped_column(String(32), nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    raw_language: Mapped[str] = mapped_column(String(16), nullable=False)
    detected_language: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    landmark: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    dma_id_hint: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    resolved_dma_id: Mapped[Optional[str]] = mapped_column(String(32), nullable=True, index=True)
    dma_resolution_status: Mapped[str] = mapped_column(String(48), nullable=False, default="unmapped")
    lat: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    lon: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    duplicate_of: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    inferred_duplicate_of: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    cluster_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    report_category: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    source: Mapped[str] = mapped_column(String(64), nullable=False, default="datapack_baseline")


class WorkOrder(Base):
    __tablename__ = "work_orders"

    wo_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    dma_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("dmas.dma_id", ondelete="CASCADE"), nullable=False, index=True
    )
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    type: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    priority_hint: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    sla_hours_remaining: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    assignee_role: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    closed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    resolution_code: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    source: Mapped[str] = mapped_column(String(64), nullable=False, default="datapack_baseline")


class PressureEvent(Base):
    __tablename__ = "pressure_events"

    event_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    dma_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("dmas.dma_id", ondelete="CASCADE"), nullable=False, index=True
    )
    ts_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ts_end: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    severity: Mapped[str] = mapped_column(String(16), nullable=False)
    pressure_kpa: Mapped[float] = mapped_column(Float, nullable=False)
    sensor_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    feed_status: Mapped[str] = mapped_column(String(16), nullable=False, default="live")
    last_live_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    source: Mapped[str] = mapped_column(String(64), nullable=False, default="datapack_baseline")


class SensorStatus(Base):
    __tablename__ = "sensor_statuses"

    sensor_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    dma_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("dmas.dma_id", ondelete="CASCADE"), nullable=False, index=True
    )
    feed_status: Mapped[str] = mapped_column(String(16), nullable=False, default="live")
    last_live_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class CriticalSite(Base):
    __tablename__ = "critical_sites"

    site_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    site_type: Mapped[str] = mapped_column(String(32), nullable=False)
    dma_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("dmas.dma_id", ondelete="CASCADE"), nullable=False, index=True
    )
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lon: Mapped[float] = mapped_column(Float, nullable=False)


class Crew(Base):
    __tablename__ = "crews"

    crew_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    crew_name: Mapped[str] = mapped_column(String(128), nullable=False)
    crew_type: Mapped[str] = mapped_column(String(64), nullable=False)
    assignee_role: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    shift: Mapped[str] = mapped_column(String(16), nullable=False)
    shift_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    shift_end: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    base_zone_code: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    max_jobs_per_shift: Mapped[int] = mapped_column(Integer, nullable=False, default=2)


class LandmarkGazetteer(Base):
    __tablename__ = "landmark_gazetteer"

    landmark_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    landmark: Mapped[str] = mapped_column(String(128), nullable=False)
    aliases: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    dma_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("dmas.dma_id", ondelete="CASCADE"), nullable=False, index=True
    )
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lon: Mapped[float] = mapped_column(Float, nullable=False)


class OperationalCase(Base):
    __tablename__ = "cases"

    case_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    dma_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("dmas.dma_id", ondelete="CASCADE"), nullable=False, index=True
    )
    linked_wo_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    title: Mapped[str] = mapped_column(String(256), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="open", index=True)
    owner: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    assigned_crew_id: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    assignee_role: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    pattern_type: Mapped[str] = mapped_column(String(64), nullable=False, default="unusual_pattern")
    priority_rank: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    priority_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    confidence_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    confidence_label: Mapped[str] = mapped_column(String(16), nullable=False, default="low")
    review_required: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    human_reviewed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    recommended_next_action: Mapped[str] = mapped_column(String(128), nullable=False, default="verify_first")
    resolution_code: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    evidence_snapshot: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    closed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class CaseAuditLog(Base):
    __tablename__ = "case_audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    case_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    wo_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    dma_id: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    actor: Mapped[str] = mapped_column(String(128), nullable=False)
    action: Mapped[str] = mapped_column(String(64), nullable=False)
    previous_status: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    new_status: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    details: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class IngestLog(Base):
    __tablename__ = "ingest_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    source_file: Mapped[str] = mapped_column(String(128), nullable=False)
    entity_type: Mapped[str] = mapped_column(String(64), nullable=False)
    row_number: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    record_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    raw_payload: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class SystemState(Base):
    __tablename__ = "system_state"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[Dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
