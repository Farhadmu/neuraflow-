"use client";

import * as React from "react";
import { Bar, BarChart, CartesianGrid, PolarAngleAxis, RadialBar, RadialBarChart, XAxis, YAxis } from "recharts";
import {
  ActivityIcon,
  CheckCircle2Icon,
  ClockIcon,
  DatabaseIcon,
  FileTextIcon,
  InfoIcon,
  ScrollTextIcon,
  ServerCogIcon,
  ShieldIcon,
  TargetIcon,
  XCircleIcon,
  ZapIcon,
} from "lucide-react";

import { api } from "@/lib/api";
import { useI18n, type TKey } from "@/lib/i18n";
import { classLabel } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { useApi } from "@/hooks/use-api";
import { TONE_BADGE } from "@/components/badges";
import { PageHeader } from "@/components/page-header";
import { ErrorState, PageSkeleton } from "@/components/states";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

function fmtUptime(sec: number, lang: string) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const loc = lang === "bn" ? "bn-BD" : "en-US";
  const n = (x: number) => x.toLocaleString(loc);
  return lang === "bn" ? `${n(h)} ঘ ${n(m)} মি` : `${n(h)}h ${n(m)}m`;
}

export default function SystemPage() {
  const { t, lang, num } = useI18n();
  const health = useApi(() => api.health(), [], 15000);
  const metrics = useApi(() => api.metrics(), [], 15000);
  const validation = useApi(() => api.offlineValidation(), []);
  const [ingestFilter, setIngestFilter] = React.useState("all");
  const ingest = useApi(() => api.ingestLogs(ingestFilter === "all" ? undefined : ingestFilter), [ingestFilter]);

  if (health.loading && !health.data) return <PageSkeleton />;
  if (health.error && !health.data) return <ErrorState error={health.error} onRetry={() => health.refresh()} />;
  const h = health.data!;
  const m = metrics.data;

  const roleData = m
    ? Object.entries(m.intelligence_roles).map(([k, v]) => ({
        key: k,
        label: k.startsWith("role5") ? (lang === "bn" ? "সমন্বয়" : "Fusion") : t(`role.${k}` as TKey),
        ms: Number(v.avg_duration_ms.toFixed(2)),
        runs: v.runs,
        unavailable: v.unavailable,
      }))
    : [];
  const roleCfg = { ms: { label: t("sys.ms"), color: "var(--chart-1)" } } satisfies ChartConfig;

  const v = validation.data;
  const acc = v ? Math.round(v.overall_accuracy * 100) : 0;
  const accCfg = { acc: { label: t("sys.accuracy"), color: "var(--success)" } } satisfies ChartConfig;
  const cacheRate =
    m && m.prioritization_queue.total_requests > 0
      ? Math.round((m.prioritization_queue.cache_hits / m.prioritization_queue.total_requests) * 100)
      : 0;

  return (
    <>
      <PageHeader
        icon={ServerCogIcon}
        title={t("sys.title")}
        subtitle={t("sys.subtitle")}
        actions={<LogsSheet />}
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          icon={ServerCogIcon}
          label={t("sys.health")}
          value={h.status === "ok" ? t("status.ok") : t("status.degraded")}
          tone={h.status === "ok" ? "low" : "medium"}
        />
        <StatCard
          icon={DatabaseIcon}
          label={t("sys.db")}
          value={h.database.connected ? t("sys.connected") : t("sys.disconnected")}
          tone={h.database.connected ? "low" : "critical"}
        />
        <StatCard icon={ClockIcon} label={t("sys.uptime")} value={fmtUptime(h.uptime_seconds, lang)} />
        <StatCard icon={ZapIcon} label={t("sys.latency")} value={m ? `${num(m.http_avg_latency_ms, 1)} ${t("sys.ms")}` : "—"} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t("sys.roles")}</CardTitle>
            <CardDescription>{t("sys.rolesDesc")}</CardDescription>
          </CardHeader>
          <CardContent>
            {m ? (
              <>
                <ChartContainer config={roleCfg} className="aspect-auto h-56 w-full">
                  <BarChart data={roleData} margin={{ left: -12, right: 12, top: 8, bottom: 6 }}>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} interval={0} tick={{ fontSize: 10 }} height={48} angle={-12} textAnchor="end" />
                    <YAxis tickLine={false} axisLine={false} />
                    <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
                    <Bar isAnimationActive={false} dataKey="ms" fill="var(--color-ms)" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ChartContainer>
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {roleData.map((r) => (
                    <div key={r.key} className="rounded-lg border p-2 text-center">
                      <div className="truncate text-xs text-muted-foreground">{r.label}</div>
                      <div className="font-semibold tabular-nums">
                        {num(r.runs)} <span className="text-xs font-normal text-muted-foreground">{t("sys.runs")}</span>
                      </div>
                      {r.unavailable > 0 && (
                        <Badge variant="outline" className={cn(TONE_BADGE.medium, "mt-1")}>
                          {num(r.unavailable)} ✕
                        </Badge>
                      )}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <Skeleton className="h-56" />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("sys.versions")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <Row label="API" value={h.version} />
            <Row label={t("sys.policy")} value={h.policy_version} />
            <Row label={t("sys.model")} value={h.model_version} />
            <Row label={t("sys.requests")} value={m ? num(m.http_requests_total) : "—"} />
            <Row label={t("sys.errors")} value={m ? num(m.http_errors_total) : "—"} />
            <Row label={t("sys.cache")} value={m ? `${num(cacheRate)}%` : "—"} />
            <Row label={t("sys.guardrails")} value={m ? num(m.case_workflow.blocked_guardrails) : "—"} />
            {m && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {Object.entries(m.entities).map(([k, val]) => (
                  <Badge key={k} variant="secondary">
                    {k.replace(/_/g, " ")}: {num(val)}
                  </Badge>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Offline validation */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <TargetIcon className="size-4" />
            {t("sys.validation")}
          </CardTitle>
          <CardDescription>{t("sys.validationDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          {validation.error ? (
            <ErrorState error={validation.error} onRetry={() => validation.refresh()} />
          ) : !v ? (
            <Skeleton className="h-64" />
          ) : (
            <div className="grid gap-6 lg:grid-cols-[220px_1fr_1fr]">
              <div className="flex min-w-0 flex-col items-center gap-2">
                <ChartContainer config={accCfg} className="aspect-square h-44">
                  <RadialBarChart data={[{ acc }]} startAngle={90} endAngle={-270} innerRadius={62} outerRadius={84}>
                    <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
                    <RadialBar dataKey="acc" background cornerRadius={10} fill="var(--color-acc)" />
                    <text x="50%" y="48%" textAnchor="middle" dominantBaseline="middle" className="fill-foreground text-3xl font-bold">
                      {num(acc)}%
                    </text>
                    <text x="50%" y="62%" textAnchor="middle" className="fill-muted-foreground text-xs">
                      {t("sys.accuracy")}
                    </text>
                  </RadialBarChart>
                </ChartContainer>
                <span className="text-sm text-muted-foreground">
                  {t("sys.samples")}: {num(v.sample_counts.total_evaluated)}
                </span>
              </div>

              <div className="flex min-w-0 flex-col gap-2">
                <div>
                  <h3 className="text-sm font-medium">{t("sys.matrix")}</h3>
                  <p className="text-xs text-muted-foreground">{t("sys.matrixDesc")}</p>
                </div>
                <ConfusionMatrix labels={v.confusion_matrix.labels} matrix={v.confusion_matrix.matrix} />
              </div>

              <div className="flex min-w-0 flex-col gap-2">
                <h3 className="text-sm font-medium">{t("sys.perClass")}</h3>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead />
                      <TableHead className="text-right">P</TableHead>
                      <TableHead className="text-right">R</TableHead>
                      <TableHead className="text-right">F1</TableHead>
                      <TableHead className="text-right">n</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {Object.entries(v.per_class_metrics).map(([k, pm]) => (
                      <TableRow key={k}>
                        <TableCell className="max-w-36 truncate text-xs">{classLabel(k, lang)}</TableCell>
                        <TableCell className="text-right tabular-nums">{pm.precision === null ? "—" : num(pm.precision, 2)}</TableCell>
                        <TableCell className="text-right tabular-nums">{pm.recall === null ? "—" : num(pm.recall, 2)}</TableCell>
                        <TableCell className="text-right tabular-nums">{pm.f1 === null ? "—" : num(pm.f1, 2)}</TableCell>
                        <TableCell className="text-right tabular-nums">{num(pm.support)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <Alert className="lg:col-span-3">
                <InfoIcon />
                <AlertTitle>{t("sys.disclosure")}</AlertTitle>
                <AlertDescription>
                  <ul className="list-disc pl-4">
                    <li>{v.offline_only_notice}</li>
                    <li>{v.synthetic_holdout_disclosure}</li>
                    {v.limitations.map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Ingest logs */}
      <Card>
        <Tabs value={ingestFilter} onValueChange={setIngestFilter} className="gap-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileTextIcon className="size-4" />
              {t("sys.ingest")}
            </CardTitle>
            <CardDescription>{t("sys.ingestDesc")}</CardDescription>
            <CardAction>
              <TabsList>
                <TabsTrigger value="all">{t("common.all")}</TabsTrigger>
                <TabsTrigger value="accepted">{t("sc.f.accepted")}</TabsTrigger>
                <TabsTrigger value="rejected">{t("sc.f.rejected")}</TabsTrigger>
              </TabsList>
            </CardAction>
          </CardHeader>
          <CardContent className="pt-4">
            <TabsContent value={ingestFilter}>
              {ingest.loading && !ingest.data ? (
                <Skeleton className="h-40" />
              ) : (
                <ScrollArea className="max-h-80 rounded-lg border [&>[data-slot=scroll-area-viewport]]:max-h-80">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-10" />
                        <TableHead>File</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Row</TableHead>
                        <TableHead>Reason</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(ingest.data?.logs ?? []).map((l) => (
                        <TableRow key={l.id}>
                          <TableCell>
                            {l.status === "rejected" ? (
                              <XCircleIcon className="size-4 text-destructive" />
                            ) : (
                              <CheckCircle2Icon className="size-4 text-success" />
                            )}
                          </TableCell>
                          <TableCell className="max-w-56 truncate font-mono text-xs">{l.source_file}</TableCell>
                          <TableCell className="text-xs">{l.entity_type}</TableCell>
                          <TableCell className="text-xs tabular-nums">{l.row_number ?? "—"}</TableCell>
                          <TableCell className="max-w-80 whitespace-normal text-xs">{l.reason ?? "—"}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollArea>
              )}
            </TabsContent>
          </CardContent>
        </Tabs>
      </Card>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono text-xs">{value}</span>
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  tone?: "low" | "medium" | "critical";
}) {
  return (
    <Card className="nf-card-lift">
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5">
          <Icon className="size-4" />
          {label}
        </CardDescription>
        <CardTitle className="flex items-center gap-2 text-xl">
          {tone && (
            <span
              className={cn(
                "size-2.5 rounded-full",
                tone === "low" ? "bg-success" : tone === "medium" ? "bg-warning" : "bg-destructive"
              )}
            />
          )}
          {value}
        </CardTitle>
      </CardHeader>
    </Card>
  );
}

function ConfusionMatrix({ labels, matrix }: { labels: string[]; matrix: number[][] }) {
  const { lang, num } = useI18n();
  const max = Math.max(1, ...matrix.flat());
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-1 text-xs">
        <thead>
          <tr>
            <th />
            {labels.map((l) => (
              <th key={l} className="max-w-20 truncate px-1 font-normal text-muted-foreground" title={l}>
                {classLabel(l, lang)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {matrix.map((row, i) => (
            <tr key={labels[i]}>
              <th className="max-w-24 truncate pr-1 text-left font-normal text-muted-foreground" title={labels[i]}>
                {classLabel(labels[i], lang)}
              </th>
              {row.map((v, j) => (
                <td
                  key={j}
                  className={cn(
                    "h-10 min-w-10 rounded-md text-center font-semibold tabular-nums",
                    i === j ? "text-success-foreground" : v > 0 ? "text-destructive-foreground" : "text-muted-foreground"
                  )}
                  style={{
                    background:
                      v === 0
                        ? "var(--muted)"
                        : i === j
                          ? `color-mix(in oklch, var(--success) ${30 + (v / max) * 70}%, transparent)`
                          : `color-mix(in oklch, var(--destructive) ${30 + (v / max) * 70}%, transparent)`,
                  }}
                >
                  {num(v)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LogsSheet() {
  const { t, date } = useI18n();
  const [open, setOpen] = React.useState(false);
  const logs = useApi(() => (open ? api.systemLogs() : Promise.resolve({ logs: [] })), [open], open ? 10000 : 0);
  const levelTone: Record<string, string> = {
    ERROR: TONE_BADGE.critical,
    WARNING: TONE_BADGE.medium,
    INFO: TONE_BADGE.info,
  };
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline">
          <ScrollTextIcon data-icon="inline-start" />
          {t("sys.logs")}
        </Button>
      </SheetTrigger>
      <SheetContent className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        <SheetHeader className="border-b p-5">
          <SheetTitle className="flex items-center gap-2">
            <ActivityIcon className="size-4" />
            {t("sys.logs")}
          </SheetTitle>
          <SheetDescription className="flex items-center gap-1.5">
            <ShieldIcon className="size-3.5" />
            PII redacted
          </SheetDescription>
        </SheetHeader>
        <ScrollArea className="min-h-0 flex-1">
          <ol className="flex flex-col divide-y">
            {(logs.data?.logs ?? []).map((l, i) => (
              <li key={i} className="flex flex-col gap-1 px-5 py-3">
                <div className="flex items-center gap-2 text-xs">
                  <Badge variant="outline" className={levelTone[String(l.level)] ?? TONE_BADGE.muted}>
                    {String(l.level ?? "")}
                  </Badge>
                  <span className="text-muted-foreground">{date(String(l.ts ?? ""))}</span>
                </div>
                <p className="font-mono text-xs break-all">{String(l.message ?? "")}</p>
              </li>
            ))}
          </ol>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
