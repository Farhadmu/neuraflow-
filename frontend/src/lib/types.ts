export interface RoleOutput {
  role_name: string;
  available: boolean;
  result_classification: string;
  risk_score: number;
  confidence_score: number;
  confidence_label: "low" | "medium" | "high";
  supporting_evidence: string[];
  contributing_signals: Record<string, unknown>;
  limitations: string[];
  recommended_next_action: string;
  human_review_required: boolean;
  details: Record<string, unknown>;
}

export interface QueueCaseSummary {
  case_id: string;
  status: string;
  owner: string | null;
  assigned_crew_id: string | null;
  assignee_role: string | null;
  human_reviewed: boolean;
  resolution_code: string | null;
}

export type RoleKey = "role1_temporal" | "role2_hydraulic" | "role3_nlp" | "role4_impact";

export interface PriorityQueueItem {
  rank: number;
  dma_id: string;
  dma_name: string;
  zone_code: string;
  priority_score: number;
  pattern_type: string;
  confidence_score: number;
  confidence_label: "low" | "medium" | "high";
  review_required: boolean;
  auto_dispatch_allowed: boolean;
  degraded_mode: boolean;
  missing_roles: string[];
  recommended_next_action: string;
  next_step_label: string;
  human_decision_needed: string;
  caveats: string[];
  signal_disagreements: string[];
  alternatives_considered: string[];
  limitations: string[];
  open_work_orders: string[];
  bangla_alert: string;
  case_summary: QueueCaseSummary | null;
  roles: Partial<Record<RoleKey, RoleOutput>>;
}

export interface ResilienceFlags {
  model_service_unavailable: boolean;
  disabled_roles: string[];
  simulate_db_degraded: boolean;
}

export interface PriorityQueueResponse {
  generated_at: string;
  reference_clock_utc: string;
  policy_version: string;
  model_version: string;
  global_ingest_status: "ok" | "degraded" | "down" | string;
  active_scenarios: string[];
  resilience_flags: ResilienceFlags;
  degraded_db_snapshot: boolean;
  degraded_reason?: string;
  ambiguous_reports_pending_review: number;
  queue: PriorityQueueItem[];
}

export interface CriticalSiteInfo {
  site_id: string;
  name: string;
  site_type: string;
  lat: number;
  lon: number;
}

export interface SensorInfo {
  sensor_id: string;
  feed_status: "live" | "stale" | "offline" | string;
  last_live_at: string | null;
}

export interface DMAInfo {
  dma_id: string;
  name: string;
  zone_code: string;
  centroid_lat: number;
  centroid_lon: number;
  population_est: number;
  pipe_km_est: number;
  boundary_geojson: GeoJSON.Geometry | null;
  boundary_is_generated: boolean;
  critical_sites: CriticalSiteInfo[];
  sensors: SensorInfo[];
  latest_metric: {
    ts: string;
    observation_ts: string;
    overlay_ts: string | null;
    metered_consumption_kl: number;
    night_flow_kl_h: number;
    inflow_kl: number | null;
    apparent_loss_kl: number | null;
    data_quality_flags: string[] | null;
    is_generated: boolean;
  } | null;
}

export interface MetricPoint {
  ts: string;
  date_label: string;
  metered_consumption_kl: number;
  night_flow_kl_h: number;
  inflow_kl: number | null;
  apparent_loss_kl: number | null;
  data_quality_flags: string[] | null;
  is_generated: boolean;
  source: string;
  observation_ts: string;
  overlay_ts: string | null;
}

export interface DMAMetricsResponse {
  dma_id: string;
  name: string;
  total_points: number;
  generated_points: number;
  observed_points: number;
  series: MetricPoint[];
}

export interface CaseAuditItem {
  id: number;
  wo_id: string | null;
  actor: string;
  action: string;
  previous_status: string | null;
  new_status: string | null;
  details: Record<string, unknown> | null;
  ts: string;
}

export interface OperationalCase {
  case_id: string;
  dma_id: string;
  linked_wo_id: string | null;
  title: string;
  status: string;
  owner: string | null;
  assigned_crew_id: string | null;
  assignee_role: string | null;
  pattern_type: string;
  priority_rank: number | null;
  priority_score: number;
  confidence_score: number;
  confidence_label: string;
  review_required: boolean;
  human_reviewed: boolean;
  recommended_next_action: string;
  resolution_code: string | null;
  notes: string | null;
  opened_at: string;
  updated_at: string;
  closed_at: string | null;
  audit_trail: CaseAuditItem[];
}

export interface CitizenReport {
  report_id: string;
  ts: string;
  channel: string;
  text: string;
  raw_language: string;
  detected_language: string | null;
  landmark: string | null;
  dma_id_hint: string | null;
  resolved_dma_id: string | null;
  dma_resolution_status: string;
  lat: number | null;
  lon: number | null;
  duplicate_of: string | null;
  inferred_duplicate_of: string | null;
  cluster_id: string | null;
  report_category: string | null;
  source: string;
}

export interface CrewInfo {
  crew_id: string;
  crew_name: string;
  crew_type: string;
  assignee_role: string | null;
  shift: string;
  shift_start: string;
  shift_end: string;
  in_shift?: boolean;
  status: "available" | "busy" | "off_shift" | string;
  base_zone_code: string | null;
  max_jobs_per_shift: number;
  active_jobs?: number;
  remaining_capacity?: number;
}

export interface WorkOrder {
  wo_id: string;
  dma_id: string;
  opened_at: string | null;
  type: string;
  status: string;
  priority_hint: string | null;
  sla_hours_remaining: number | null;
  assignee_role: string | null;
  closed_at: string | null;
  resolution_code: string | null;
  notes: string | null;
  source: string;
}

export interface IngestLogItem {
  id: number;
  batch_id: string;
  source_file: string;
  entity_type: string;
  row_number: number | null;
  record_id: string | null;
  status: string;
  reason: string | null;
  raw_payload: Record<string, unknown> | null;
  ts: string;
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  policy_version: string;
  model_version: string;
  database: { connected: boolean; error: string | null };
  global_ingest_status: string;
  active_scenarios: string[];
  resilience: ResilienceFlags;
  auth_required?: boolean;
  uptime_seconds: number;
  ts: string;
}

export interface RoleMetric {
  runs: number;
  unavailable: number;
  avg_duration_ms: number;
  last_status: string | null;
}

export interface MetricsResponse {
  uptime_seconds: number;
  http_requests_total: number;
  http_errors_total: number;
  http_avg_latency_ms: number;
  ingestion: {
    batches_total: number;
    accepted_total: number;
    rejected_total: number;
    last_ingest_ts: string | null;
  };
  intelligence_roles: Record<string, RoleMetric>;
  prioritization_queue: {
    total_requests: number;
    cache_hits: number;
    cache_misses: number;
    avg_duration_ms: number;
    db_degraded_fallbacks: number;
  };
  case_workflow: {
    transitions_total: number;
    blocked_guardrails: number;
    by_action: Record<string, number>;
  };
  entities: Record<string, number>;
}

export interface ValidationRow {
  dma_id: string;
  ts: string;
  ground_truth_tag: string;
  predicted_classification: string;
  matched: boolean;
  night_flow_kl_h?: number;
  night_flow_pct?: number;
  notes?: string | null;
}

export interface OfflineValidation {
  offline_only_notice: string;
  synthetic_holdout_disclosure: string;
  sample_counts: {
    baseline_labeled_count: number;
    holdout_synthetic_count: number;
    total_evaluated: number;
  };
  class_distribution: Record<string, number>;
  overall_accuracy: number;
  per_class_metrics: Record<
    string,
    { support: number; precision: number | null; recall: number | null; f1: number | null }
  >;
  confusion_matrix: { labels: string[]; matrix: number[][] };
  limitations: string[];
  baseline_labeled_results: ValidationRow[];
  holdout_injection_results: ValidationRow[];
}

export interface SystemLog {
  ts?: string;
  level?: string;
  component?: string;
  message?: string;
  [k: string]: unknown;
}

export interface ScenarioReplayResponse {
  replay: Record<string, unknown>;
  before: Record<string, { rank: number; score: number; confidence: number; pattern: string }>;
  after_queue: PriorityQueueResponse;
}
