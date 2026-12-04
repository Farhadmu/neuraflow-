"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowUpCircleIcon,
  CheckCheckIcon,
  CheckIcon,
  ClipboardListIcon,
  DownloadIcon,
  FolderKanbanIcon,
  FolderPlusIcon,
  HandIcon,
  LockIcon,
  PlayIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  TruckIcon,
  UserIcon,
  type LucideIcon,
} from "lucide-react";

import { api } from "@/lib/api";
import { useI18n, type TKey } from "@/lib/i18n";
import { actionLabel, crewTypeLabel, scoreLevel } from "@/lib/labels";
import type { CrewInfo, OperationalCase } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useApi } from "@/hooks/use-api";
import { useAuth } from "@/components/auth-provider";
import { CaseStatusBadge, ConfidenceMeter, LEVEL_BAR, PatternBadge } from "@/components/badges";
import { CreateCaseDialog, getSavedActor, saveActor } from "@/components/create-case-dialog";
import { PageHeader } from "@/components/page-header";
import { ErrorState, PageSkeleton } from "@/components/states";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const FLOW = ["open", "acknowledged", "assigned", "in_progress", "closed"] as const;

type Action = "verify_human_review" | "acknowledge" | "assign" | "start_progress" | "escalate" | "close";

const ACTION_META: Record<Action, { icon: LucideIcon; allowed: string[]; needsReview?: boolean }> = {
  verify_human_review: { icon: ShieldCheckIcon, allowed: ["open", "acknowledged", "assigned", "in_progress", "escalated"] },
  acknowledge: { icon: HandIcon, allowed: ["open", "escalated"] },
  assign: { icon: TruckIcon, allowed: ["open", "acknowledged", "assigned", "escalated"], needsReview: true },
  start_progress: { icon: PlayIcon, allowed: ["assigned"], needsReview: true },
  escalate: { icon: ArrowUpCircleIcon, allowed: ["open", "acknowledged", "assigned", "in_progress"] },
  close: { icon: CheckCheckIcon, allowed: ["acknowledged", "assigned", "in_progress", "escalated"], needsReview: true },
};

const RESOLUTIONS = ["verified_resolved", "leak_repaired", "false_alarm", "billing_corrected", "no_fault_found"];

/** Mirrors backend crew_scheduler.compatible_crew_types_for_pattern for UI hints only. */
function compatibleTypes(patternOrAction: string): string[] {
  const low = (patternOrAction || "").toLowerCase();
  if (low.includes("billing") || low.includes("meter_audit")) return ["meter_audit"];
  if (low.includes("pressure_survey")) return ["pressure_survey", "acoustic_survey"];
  if (low.includes("excavation_repair") || low.includes("repair_crew")) return ["excavation_repair"];
  if (["leak", "night_flow", "acoustic", "report_driven", "verification_first"].some((k) => low.includes(k)))
    return ["acoustic_survey", "pressure_survey"];
  return ["acoustic_survey", "pressure_survey", "meter_audit"];
}

function needsReview(c: OperationalCase) {
  return c.review_required && !c.human_reviewed;
}

function suggestedAction(c: OperationalCase): Action | null {
  if (c.status === "closed") return null;
  if (needsReview(c)) return "verify_human_review";
  switch (c.status) {
    case "open":
    case "escalated":
      return "acknowledge";
    case "acknowledged":
      return "assign";
    case "assigned":
      return "start_progress";
    case "in_progress":
      return "close";
  }
  return null;
}

export default function CasesPage() {
  return (
    <React.Suspense fallback={<PageSkeleton />}>
      <CasesInner />
    </React.Suspense>
  );
}

function CasesInner() {
  const { t, num } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const cases = useApi(() => api.cases(), [], 30000);
  const crews = useApi(() => api.crews(), [], 30000);
  const dmas = useApi(() => api.dmas(), []);
  const [filter, setFilter] = React.useState("active");
  const [createOpen, setCreateOpen] = React.useState(false);
  const selectedId = params.get("case");

  const setSelected = (id: string | null) => {
    router.replace(id ? `/cases?case=${encodeURIComponent(id)}` : "/cases", { scroll: false });
  };

  if (cases.loading && !cases.data) return <PageSkeleton />;
  if (cases.error && !cases.data) return <ErrorState error={cases.error} onRetry={() => cases.refresh()} />;

  const all = cases.data!.cases;
  const counts = all.reduce<Record<string, number>>((acc, c) => {
    acc[c.status] = (acc[c.status] || 0) + 1;
    return acc;
  }, {});
  const visible = all
    .filter((c) => (filter === "all" ? true : filter === "active" ? c.status !== "closed" : c.status === filter))
    .sort((a, b) => b.priority_score - a.priority_score);
  const selected = all.find((c) => c.case_id === selectedId) ?? null;

  return (
    <>
      <PageHeader
        icon={FolderKanbanIcon}
        title={t("cases.title")}
        subtitle={t("cases.subtitle")}
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <FolderPlusIcon data-icon="inline-start" />
            {t("cases.new")}
          </Button>
        }
      />

      {/* Workflow overview */}
      <Card>
        <CardHeader>
          <CardTitle>{t("cases.workflow")}</CardTitle>
          <CardDescription>{t("cases.guard")}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {[...FLOW.slice(0, 4), "escalated", "closed"].map((s, i) => (
              <button
                key={s}
                type="button"
                onClick={() => setFilter(s)}
                className={cn(
                  "flex flex-col gap-1 rounded-xl border p-3 text-left transition-colors hover:bg-muted/60",
                  filter === s && "border-primary bg-primary/5 ring-1 ring-primary/30"
                )}
              >
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  {s !== "escalated" && (
                    <span className="flex size-4 items-center justify-center rounded-full bg-muted text-[10px] font-semibold">
                      {num(s === "closed" ? 5 : i + 1)}
                    </span>
                  )}
                  {s === "escalated" && <ShieldAlertIcon className="size-3.5 text-destructive" />}
                  <CaseStatusBadge status={s} className="h-4 text-[10px]" />
                </span>
                <span className="text-2xl font-bold tabular-nums">{num(counts[s] || 0)}</span>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <ToggleGroup
            type="single"
            value={filter}
            onValueChange={(v) => v && setFilter(v)}
            variant="outline"
            size="sm"
            className="flex-wrap"
          >
            <ToggleGroupItem value="active">
              {t("dash.kpi.cases")} ({num(all.filter((c) => c.status !== "closed").length)})
            </ToggleGroupItem>
            <ToggleGroupItem value="all">
              {t("common.all")} ({num(all.length)})
            </ToggleGroupItem>
          </ToggleGroup>

          {visible.length === 0 ? (
            <Empty className="border border-dashed">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ClipboardListIcon />
                </EmptyMedia>
                <EmptyTitle>{t("cases.empty")}</EmptyTitle>
                <EmptyDescription>{t("cases.emptyDesc")}</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button onClick={() => setCreateOpen(true)}>
                  <FolderPlusIcon data-icon="inline-start" />
                  {t("cases.new")}
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {visible.map((c) => (
                <CaseCard key={c.case_id} c={c} onOpen={() => setSelected(c.case_id)} />
              ))}
            </div>
          )}
        </div>

        <CrewPanel crews={crews.data?.crews ?? []} loading={crews.loading && !crews.data} />
      </div>

      <CaseSheet
        c={selected}
        crews={crews.data?.crews ?? []}
        open={!!selected}
        onOpenChange={(o) => !o && setSelected(null)}
      />
      <CreateCaseDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        dmaOptions={(dmas.data?.dmas ?? []).map((d) => ({ id: d.dma_id, name: d.name }))}
        onCreated={(id) => setSelected(id)}
      />
    </>
  );
}

function FlowBar({ status }: { status: string }) {
  const idx = status === "escalated" ? 1 : FLOW.indexOf(status as (typeof FLOW)[number]);
  return (
    <div className="flex gap-1">
      {FLOW.map((s, i) => (
        <span
          key={s}
          className={cn(
            "h-1.5 flex-1 rounded-full",
            i <= idx ? (status === "escalated" ? "bg-destructive" : status === "closed" ? "bg-success" : "bg-primary") : "bg-muted"
          )}
        />
      ))}
    </div>
  );
}

function CaseCard({ c, onOpen }: { c: OperationalCase; onOpen: () => void }) {
  const { t, lang, num, date } = useI18n();
  const next = suggestedAction(c);
  return (
    <Card className="nf-card-lift relative cursor-pointer overflow-hidden" onClick={onOpen}>
      <div className={cn("absolute inset-y-0 left-0 w-1", LEVEL_BAR[scoreLevel(c.priority_score)])} />
      <CardHeader>
        <CardDescription className="flex items-center justify-between gap-2">
          <span className="font-mono text-xs">{c.case_id}</span>
          <CaseStatusBadge status={c.status} />
        </CardDescription>
        <CardTitle className="line-clamp-2 leading-snug">{c.title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <FlowBar status={c.status} />
        <div className="flex flex-wrap items-center gap-1.5">
          <PatternBadge pattern={c.pattern_type} />
          {needsReview(c) ? (
            <Badge variant="outline" className="border-warning/40 bg-warning/15">
              <ShieldAlertIcon data-icon="inline-start" />
              {t("cases.notReviewed")}
            </Badge>
          ) : c.human_reviewed ? (
            <Badge variant="outline" className="border-success/30 bg-success/10 text-success">
              <ShieldCheckIcon data-icon="inline-start" />
              {t("cases.reviewed")}
            </Badge>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-1 truncate">
            <UserIcon className="size-3.5 shrink-0" />
            {c.owner || "—"}
          </span>
          <span className="flex items-center gap-1 truncate">
            <TruckIcon className="size-3.5 shrink-0" />
            {c.assigned_crew_id || "—"}
          </span>
          <span>
            {t("common.score")}: <b className="text-foreground tabular-nums">{num(c.priority_score, 1)}</b>
          </span>
          <span>{date(c.updated_at)}</span>
        </div>
      </CardContent>
      {next && (
        <CardFooter className="border-t text-xs">
          <span className="text-muted-foreground">{t("cases.nextStep")}:</span>
          <span className="ml-1.5 font-medium text-primary">{t(`action.${next}` as TKey)}</span>
        </CardFooter>
      )}
      <span className="sr-only">{actionLabel(c.recommended_next_action, lang)}</span>
    </Card>
  );
}

function CrewPanel({ crews, loading }: { crews: CrewInfo[]; loading: boolean }) {
  const { t, lang, num } = useI18n();
  return (
    <Card className="h-fit">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <TruckIcon className="size-4" />
          {t("cases.crews")}
        </CardTitle>
        <CardDescription>{t("cases.crewsDesc")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {loading && <Spinner />}
        {crews.map((cr) => {
          const active = cr.active_jobs ?? 0;
          const pct = cr.max_jobs_per_shift ? (active / cr.max_jobs_per_shift) * 100 : 0;
          const free = cr.in_shift && cr.status === "available" && (cr.remaining_capacity ?? 0) > 0;
          return (
            <div key={cr.crew_id} className="flex flex-col gap-2 rounded-lg border p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-medium">{cr.crew_name}</span>
                  <span className="text-xs text-muted-foreground">
                    {crewTypeLabel(cr.crew_type, lang)} · {t("cases.zone")} {cr.base_zone_code ?? "—"}
                  </span>
                </div>
                <Badge
                  variant="outline"
                  className={cn(
                    free
                      ? "border-success/30 bg-success/10 text-success"
                      : cr.in_shift
                        ? "border-warning/40 bg-warning/15"
                        : "text-muted-foreground"
                  )}
                >
                  {free ? t("detail.eligible") : cr.in_shift ? t("cases.inShift") : t("cases.offShift")}
                </Badge>
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Progress value={pct} className="flex-1" />
                <span className="tabular-nums">
                  {num(active)}/{num(cr.max_jobs_per_shift)}
                </span>
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function CaseSheet({
  c,
  crews,
  open,
  onOpenChange,
}: {
  c: OperationalCase | null;
  crews: CrewInfo[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { t, lang, num, date, tx } = useI18n();
  const [action, setAction] = React.useState<Action | null>(null);

  if (!c) return null;
  const next = suggestedAction(c);
  const pending = needsReview(c);

  const download = async () => {
    try {
      const data = await api.exportCaseAudit(c.case_id);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${c.case_id}-audit.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      /* surfaced by network tab; keep UI quiet */
    }
  };

  const actions = (Object.keys(ACTION_META) as Action[]).filter((a) => {
    if (!ACTION_META[a].allowed.includes(c.status)) return false;
    if (a === "verify_human_review" && c.human_reviewed) return false;
    return true;
  });

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
          <SheetHeader className="border-b p-5 pr-12">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-muted-foreground">{c.case_id}</span>
              <CaseStatusBadge status={c.status} />
              <PatternBadge pattern={c.pattern_type} />
            </div>
            <SheetTitle className="text-lg leading-snug">{c.title}</SheetTitle>
            <SheetDescription className="font-mono text-xs">{c.dma_id}</SheetDescription>
          </SheetHeader>

          <ScrollArea className="min-h-0 flex-1">
            <div className="flex flex-col gap-5 p-5">
              {/* Stepper */}
              <ol className="flex items-start">
                {FLOW.map((s, i) => {
                  const idx = c.status === "escalated" ? 1 : FLOW.indexOf(c.status as (typeof FLOW)[number]);
                  const done = i < idx || c.status === "closed";
                  const current = i === idx && c.status !== "closed";
                  return (
                    <li key={s} className="flex flex-1 flex-col items-center gap-1.5 text-center">
                      <div className="flex w-full items-center">
                        <span className={cn("h-0.5 flex-1", i === 0 ? "invisible" : i <= idx ? "bg-primary" : "bg-muted")} />
                        <span
                          className={cn(
                            "flex size-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold",
                            done && "border-primary bg-primary text-primary-foreground",
                            current && "border-primary bg-background text-primary ring-4 ring-primary/15",
                            !done && !current && "border-muted bg-background text-muted-foreground"
                          )}
                        >
                          {done ? <CheckIcon className="size-3.5" /> : num(i + 1)}
                        </span>
                        <span
                          className={cn("h-0.5 flex-1", i === FLOW.length - 1 ? "invisible" : i < idx ? "bg-primary" : "bg-muted")}
                        />
                      </div>
                      <span className={cn("text-[11px] leading-tight", current ? "font-medium" : "text-muted-foreground")}>
                        {tx(`cstatus.${s}`)}
                      </span>
                    </li>
                  );
                })}
              </ol>

              {c.status === "escalated" && (
                <Alert variant="destructive">
                  <ShieldAlertIcon />
                  <AlertTitle>{t("cstatus.escalated")}</AlertTitle>
                  <AlertDescription>{t("action.escalate.desc")}</AlertDescription>
                </Alert>
              )}

              {c.status === "closed" ? (
                <Alert className="border-success/30 bg-success/10">
                  <CheckCheckIcon />
                  <AlertTitle>{t("cases.closedMsg")}</AlertTitle>
                  {c.resolution_code && <AlertDescription>{tx(`res.${c.resolution_code}`, c.resolution_code)}</AlertDescription>}
                </Alert>
              ) : (
                <Card className="border-primary/30 bg-primary/5">
                  <CardHeader>
                    <CardDescription className="font-medium text-primary">{t("cases.nextStep")}</CardDescription>
                    <CardTitle>{next ? t(`action.${next}` as TKey) : "—"}</CardTitle>
                    {next && <CardDescription>{t(`action.${next}.desc` as TKey)}</CardDescription>}
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3">
                    {pending && (
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <LockIcon className="size-3.5" />
                        {t("cases.guard")}
                      </p>
                    )}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {actions.map((a) => {
                        const Icon = ACTION_META[a].icon;
                        const locked = ACTION_META[a].needsReview && pending;
                        return (
                          <Button
                            key={a}
                            variant={a === next ? "default" : a === "escalate" ? "outline" : "secondary"}
                            className={cn("justify-start", a === "escalate" && "text-destructive")}
                            disabled={locked}
                            onClick={() => setAction(a)}
                          >
                            {locked ? <LockIcon data-icon="inline-start" /> : <Icon data-icon="inline-start" />}
                            {t(`action.${a}` as TKey)}
                          </Button>
                        );
                      })}
                    </div>
                  </CardContent>
                </Card>
              )}

              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <Info label={t("cases.owner")} value={c.owner || "—"} />
                <Info label={t("cases.crew")} value={c.assigned_crew_id ? `${c.assigned_crew_id}${c.assignee_role ? ` · ${c.assignee_role}` : ""}` : "—"} />
                <Info label={t("cases.linkedWo")} value={c.linked_wo_id || "—"} />
                <Info label={t("cases.opened")} value={date(c.opened_at)} />
                <Info label={t("common.score")} value={num(c.priority_score, 1)} />
                <div className="flex flex-col gap-1">
                  <dt className="text-xs text-muted-foreground">{t("common.confidence")}</dt>
                  <dd>
                    <ConfidenceMeter score={c.confidence_score} />
                  </dd>
                </div>
                <div className="col-span-2 flex flex-col gap-1">
                  <dt className="text-xs text-muted-foreground">{t("cases.recommended")}</dt>
                  <dd>{actionLabel(c.recommended_next_action, lang)}</dd>
                </div>
                {c.notes && (
                  <div className="col-span-2 flex flex-col gap-1">
                    <dt className="text-xs text-muted-foreground">{t("cases.notes")}</dt>
                    <dd className="rounded-lg bg-muted/60 p-3 text-sm">{c.notes}</dd>
                  </div>
                )}
              </dl>

              <Separator />

              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-medium">{t("cases.audit")}</h3>
                    <p className="text-xs text-muted-foreground">{t("cases.auditDesc")}</p>
                  </div>
                  <Button variant="outline" size="sm" onClick={download}>
                    <DownloadIcon data-icon="inline-start" />
                    {t("cases.export")}
                  </Button>
                </div>
                <ol className="relative flex flex-col gap-4 border-l pl-5">
                  {[...c.audit_trail]
                    .sort((a, b) => b.ts.localeCompare(a.ts) || b.id - a.id)
                    .map((a) => (
                      <li key={a.id} className="relative">
                        <span className="absolute top-1 -left-[25px] size-2.5 rounded-full bg-primary ring-4 ring-background" />
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="font-medium">{tx(`action.${a.action}`, a.action)}</span>
                          {a.new_status && a.previous_status !== a.new_status && (
                            <span className="text-xs text-muted-foreground">
                              {a.previous_status ? `${tx(`cstatus.${a.previous_status}`)} → ` : ""}
                              {tx(`cstatus.${a.new_status}`)}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {a.actor} · {date(a.ts)}
                        </div>
                        {typeof a.details?.notes === "string" && a.details.notes && (
                          <p className="mt-1 text-xs">{a.details.notes}</p>
                        )}
                      </li>
                    ))}
                </ol>
              </div>
            </div>
          </ScrollArea>
        </SheetContent>
      </Sheet>
      <ActionDialog c={c} action={action} crews={crews} onClose={() => setAction(null)} />
    </>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate">{value}</dd>
    </div>
  );
}

function ActionDialog({
  c,
  action,
  crews,
  onClose,
}: {
  c: OperationalCase;
  action: Action | null;
  crews: CrewInfo[];
  onClose: () => void;
}) {
  const { t, lang, num, tx } = useI18n();
  const { run } = useAuth();
  const [actor, setActor] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [crewId, setCrewId] = React.useState("");
  const [resolution, setResolution] = React.useState("verified_resolved");
  const [force, setForce] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const compat = compatibleTypes(c.pattern_type || c.recommended_next_action);
  const ranked = [...crews].sort((a, b) => score(b) - score(a));
  function score(cr: CrewInfo) {
    return (
      (compat.includes(cr.crew_type) ? 4 : 0) +
      (cr.in_shift ? 2 : 0) +
      (cr.status === "available" ? 1 : 0) +
      ((cr.remaining_capacity ?? 0) > 0 ? 1 : 0)
    );
  }

  React.useEffect(() => {
    if (action) {
      setActor(getSavedActor());
      setNotes("");
      setForce(false);
      setResolution("verified_resolved");
      const best = ranked.find((cr) => score(cr) >= 8);
      setCrewId(best?.crew_id ?? "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action]);

  if (!action) return null;
  const Icon = ACTION_META[action].icon;
  const valid = actor.trim().length >= 2 && (action !== "assign" || !!crewId);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    saveActor(actor.trim());
    const res = await run(
      () =>
        api.transitionCase(c.case_id, {
          action,
          actor: actor.trim(),
          notes: notes.trim() || undefined,
          ...(action === "acknowledge" ? { owner: actor.trim() } : {}),
          ...(action === "assign" ? { assigned_crew_id: crewId, force_crew_override: force } : {}),
          ...(action === "close" ? { resolution_code: resolution } : {}),
        }),
      { success: `${t(`action.${action}` as TKey)} — ${t("cases.actionOk")}` }
    );
    setBusy(false);
    if (res) onClose();
  };

  return (
    <Dialog open={!!action} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="flex flex-col gap-6">
          <DialogHeader>
            <div
              className={cn(
                "mb-2 flex size-11 items-center justify-center rounded-full",
                action === "escalate" ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary"
              )}
            >
              <Icon />
            </div>
            <DialogTitle>{t(`action.${action}` as TKey)}</DialogTitle>
            <DialogDescription>
              {c.case_id} · {t(`action.${action}.desc` as TKey)}
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="act-actor">{t("cases.actor")}</FieldLabel>
              <Input
                id="act-actor"
                required
                minLength={2}
                value={actor}
                placeholder={t("cases.actorPh")}
                onChange={(e) => setActor(e.target.value)}
              />
            </Field>

            {action === "assign" && (
              <>
                <Field>
                  <FieldLabel htmlFor="act-crew">{t("cases.chooseCrew")}</FieldLabel>
                  <Select value={crewId} onValueChange={setCrewId}>
                    <SelectTrigger id="act-crew" className="w-full">
                      <SelectValue placeholder={t("cases.chooseCrew")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {ranked.map((cr) => {
                          const ok = score(cr) >= 8;
                          return (
                            <SelectItem key={cr.crew_id} value={cr.crew_id}>
                              <span className={cn("size-2 rounded-full", ok ? "bg-success" : "bg-muted-foreground/40")} />
                              {cr.crew_name} · {crewTypeLabel(cr.crew_type, lang)} ·{" "}
                              {cr.in_shift ? t("cases.inShift") : t("cases.offShift")} · {num(cr.active_jobs ?? 0)}/
                              {num(cr.max_jobs_per_shift)}
                            </SelectItem>
                          );
                        })}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <FieldDescription>
                    {t("cases.recommended")}: {compat.map((x) => crewTypeLabel(x, lang)).join(", ")}
                  </FieldDescription>
                </Field>
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="act-force">{t("cases.force")}</FieldLabel>
                    <FieldDescription>{t("cases.forceHint")}</FieldDescription>
                  </FieldContent>
                  <Switch id="act-force" checked={force} onCheckedChange={setForce} />
                </Field>
              </>
            )}

            {action === "close" && (
              <Field>
                <FieldLabel htmlFor="act-res">{t("cases.resolution")}</FieldLabel>
                <Select value={resolution} onValueChange={setResolution}>
                  <SelectTrigger id="act-res" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {RESOLUTIONS.map((r) => (
                        <SelectItem key={r} value={r}>
                          {tx(`res.${r}`, r)}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            )}

            <Field>
              <FieldLabel htmlFor="act-notes">
                {t("cases.notes")} <span className="text-muted-foreground">({t("common.optional")})</span>
              </FieldLabel>
              <Textarea id="act-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" variant={action === "escalate" ? "destructive" : "default"} disabled={!valid || busy}>
              {busy ? <Spinner data-icon="inline-start" /> : <Icon data-icon="inline-start" />}
              {t("common.confirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
