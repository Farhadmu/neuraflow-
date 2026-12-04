import type {
  CitizenReport,
  CrewInfo,
  DMAInfo,
  DMAMetricsResponse,
  HealthResponse,
  IngestLogItem,
  MetricsResponse,
  OfflineValidation,
  OperationalCase,
  PriorityQueueResponse,
  ResilienceFlags,
  ScenarioReplayResponse,
  SystemLog,
  WorkOrder,
} from "./types";

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

const KEY_STORAGE = "neuraflow_operator_key";
const ROLE_STORAGE = "neuraflow_operator_role";

export function getApiBaseUrl(): string {
  return API_BASE;
}

export function getStoredApiKey(): string {
  if (typeof window === "undefined") return "";
  return window.sessionStorage.getItem(KEY_STORAGE) || "";
}

export function getStoredRole(): string {
  if (typeof window === "undefined") return "";
  return window.sessionStorage.getItem(ROLE_STORAGE) || "";
}

export function setStoredAuth(key: string, role: string): void {
  window.sessionStorage.setItem(KEY_STORAGE, key);
  window.sessionStorage.setItem(ROLE_STORAGE, role);
}

export function clearStoredAuth(): void {
  window.sessionStorage.removeItem(KEY_STORAGE);
  window.sessionStorage.removeItem(ROLE_STORAGE);
}

/** Error carrying the HTTP status so the UI can react (e.g. open the unlock dialog on 401/403). */
export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
  get isAuth(): boolean {
    return this.status === 401 || this.status === 403;
  }
}

function detailToString(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    // FastAPI validation errors: [{loc, msg, type}]
    return detail
      .map((d) => (d && typeof d === "object" && "msg" in d ? String((d as { msg: unknown }).msg) : JSON.stringify(d)))
      .join("; ");
  }
  return JSON.stringify(detail);
}

async function apiFetch<T>(path: string, init?: RequestInit, timeoutMs = 20000): Promise<T> {
  const key = getStoredApiKey();
  const headers: Record<string, string> = {
    ...(init?.body ? { "Content-Type": "application/json" } : {}),
    ...((init?.headers as Record<string, string> | undefined) ?? {}),
  };
  if (key && !headers["X-API-Key"]) headers["X-API-Key"] = key;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, headers, cache: "no-store", signal: controller.signal });
  } catch (e) {
    const aborted = e instanceof DOMException && e.name === "AbortError";
    throw new ApiError(aborted ? "Request timed out" : "Cannot reach the server (network or server error)", 0);
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    const text = await res.text();
    try {
      const body = JSON.parse(text);
      detail = body?.detail !== undefined ? detailToString(body.detail) : text;
    } catch {
      if (text) detail = text;
    }
    throw new ApiError(detail, res.status);
  }
  return (await res.json()) as T;
}

export const api = {
  authStatus: () => apiFetch<{ auth_required: boolean }>("/api/v1/auth/status"),
  verifyKey: (key: string) =>
    apiFetch<{ authenticated: boolean; role: string }>("/api/v1/auth/verify", {
      method: "POST",
      headers: { "X-API-Key": key },
    }),
  health: () => apiFetch<HealthResponse>("/health"),
  metrics: () => apiFetch<MetricsResponse>("/metrics"),
  queue: () => apiFetch<PriorityQueueResponse>("/api/v1/prioritization/queue"),
  dmas: () => apiFetch<{ dmas: DMAInfo[] }>("/api/v1/dmas"),
  dmaMetrics: (dmaId: string) => apiFetch<DMAMetricsResponse>(`/api/v1/dmas/${encodeURIComponent(dmaId)}/metrics`),
  cases: () => apiFetch<{ cases: OperationalCase[] }>("/api/v1/cases"),
  createCase: (payload: { dma_id: string; owner: string; title?: string; notes?: string }) =>
    apiFetch<{ case_id: string; status: string; owner: string }>("/api/v1/cases", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  transitionCase: (
    caseId: string,
    payload: {
      action: string;
      actor: string;
      owner?: string;
      assigned_crew_id?: string;
      assignee_role?: string;
      resolution_code?: string;
      notes?: string;
      force_crew_override?: boolean;
    }
  ) =>
    apiFetch<Record<string, unknown>>(`/api/v1/cases/${encodeURIComponent(caseId)}/transition`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  exportCaseAudit: (caseId: string) =>
    apiFetch<Record<string, unknown>>(`/api/v1/cases/${encodeURIComponent(caseId)}/audit-export`),
  reports: () => apiFetch<{ total: number; ambiguous_count: number; reports: CitizenReport[] }>("/api/v1/reports"),
  resolveReportDma: (reportId: string, dmaId: string, actor = "Operator") =>
    apiFetch<Record<string, unknown>>(`/api/v1/reports/${encodeURIComponent(reportId)}/resolve-dma`, {
      method: "POST",
      body: JSON.stringify({ dma_id: dmaId, actor }),
    }),
  crews: () => apiFetch<{ reference_clock_utc?: string; crews: CrewInfo[] }>("/api/v1/crews"),
  workOrders: () => apiFetch<{ work_orders: WorkOrder[] }>("/api/v1/work-orders"),
  ingestLogs: (status?: string) =>
    apiFetch<{ total: number; logs: IngestLogItem[] }>(
      `/api/v1/ingest/logs${status ? `?status=${encodeURIComponent(status)}` : ""}`
    ),
  runInvalidIngestTest: () =>
    apiFetch<{ accepted: number; rejected: number; rejected_rows: Array<Record<string, unknown>> }>(
      "/api/v1/ingest/invalid-test",
      { method: "POST" }
    ),
  submitReport: (row: Record<string, unknown>) =>
    apiFetch<{ accepted?: number; rejected?: number; [k: string]: unknown }>("/api/v1/ingest/reports", {
      method: "POST",
      body: JSON.stringify({ source_file: "operator_ui_submit", rows: [row] }),
    }),
  replayScenario: (scenarioId: string) =>
    apiFetch<ScenarioReplayResponse>(`/api/v1/scenarios/${encodeURIComponent(scenarioId)}/replay`, {
      method: "POST",
    }, 60000),
  resetScenarios: () => apiFetch<Record<string, unknown>>("/api/v1/scenarios/reset", { method: "POST" }, 90000),
  offlineValidation: () => apiFetch<OfflineValidation>("/api/v1/validation/offline"),
  toggleResilience: (payload: Partial<ResilienceFlags>) =>
    apiFetch<ResilienceFlags>("/api/v1/resilience/toggle", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  systemLogs: () => apiFetch<{ logs: SystemLog[] }>("/api/v1/system/logs?limit=80"),
};
