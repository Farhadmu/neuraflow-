"use client";

import * as React from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BotOffIcon,
  CheckCircle2Icon,
  DatabaseZapIcon,
  FileWarningIcon,
  FlaskConicalIcon,
  GaugeIcon,
  LayersIcon,
  PlayIcon,
  ReceiptIcon,
  RotateCcwIcon,
  ShieldAlertIcon,
  ThermometerSunIcon,
  UsersRoundIcon,
  WifiOffIcon,
  WrenchIcon,
  XCircleIcon,
  type LucideIcon,
} from "lucide-react";

import { api } from "@/lib/api";
import { useI18n, type TKey } from "@/lib/i18n";
import type { PriorityQueueResponse, ScenarioReplayResponse } from "@/lib/types";
import { cn } from "@/lib/utils";
import { emitRefresh, useApi } from "@/hooks/use-api";
import { useAuth } from "@/components/auth-provider";
import { PatternBadge } from "@/components/badges";
import { PageHeader } from "@/components/page-header";
import { ErrorState, PageSkeleton } from "@/components/states";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const SCENARIOS: { id: string; icon: LucideIcon }[] = [
  { id: "A", icon: ReceiptIcon },
  { id: "B", icon: UsersRoundIcon },
  { id: "C", icon: WifiOffIcon },
  { id: "D", icon: ThermometerSunIcon },
  { id: "E", icon: WrenchIcon },
];

type Before = ScenarioReplayResponse["before"];

export default function ScenariosPage() {
  const { t, num } = useI18n();
  const { run, isAdmin } = useAuth();
  const queue = useApi(() => api.queue(), []);
  const [running, setRunning] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<{ label: string; before: Before; after: PriorityQueueResponse } | null>(null);
  const [invalid, setInvalid] = React.useState<{ accepted: number; rejected: number; rejected_rows: Array<Record<string, unknown>> } | null>(null);
  const resultRef = React.useRef<HTMLDivElement>(null);

  const showResult = (label: string, before: Before, after: PriorityQueueResponse) => {
    setResult({ label, before, after });
    queue.setData(after);
    setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
  };

  const replay = async (id: string) => {
    setRunning(id);
    const res = await run(() => api.replayScenario(id), { success: `${t("sc.ok")}: ${id}` });
    setRunning(null);
    if (res) showResult(id, res.before, res.after_queue);
  };

  const replayBC = async () => {
    setRunning("BC");
    const res = await run(
      async () => {
        await api.resetScenarios();
        const b = await api.replayScenario("B");
        const c = await api.replayScenario("C");
        return { before: b.before, after: c.after_queue };
      },
      { success: `${t("sc.ok")}: B + C`, admin: true }
    );
    setRunning(null);
    if (res) showResult("B + C", res.before, res.after);
  };

  const reset = async () => {
    setRunning("RESET");
    const res = await run(() => api.resetScenarios(), { success: t("sc.resetOk"), admin: true });
    setRunning(null);
    if (res) {
      setResult(null);
      setInvalid(null);
    }
  };

  const toggle = async (patch: Parameters<typeof api.toggleResilience>[0]) => {
    await run(() => api.toggleResilience(patch), { admin: true });
    emitRefresh();
  };

  const runInvalid = async () => {
    setRunning("INVALID");
    const res = await run(() => api.runInvalidIngestTest());
    setRunning(null);
    if (res) setInvalid(res);
  };

  if (queue.loading && !queue.data) return <PageSkeleton />;
  if (queue.error && !queue.data) return <ErrorState error={queue.error} onRetry={() => queue.refresh()} />;
  const q = queue.data!;
  const flags = q.resilience_flags;
  const busy = running !== null;

  return (
    <>
      <PageHeader
        icon={FlaskConicalIcon}
        title={t("sc.title")}
        subtitle={t("sc.subtitle")}
        actions={
          <>
            <Button variant="secondary" onClick={replayBC} disabled={busy}>
              {running === "BC" ? <Spinner data-icon="inline-start" /> : <LayersIcon data-icon="inline-start" />}
              {t("sc.bc")}
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" disabled={busy}>
                  {running === "RESET" ? <Spinner data-icon="inline-start" /> : <RotateCcwIcon data-icon="inline-start" />}
                  {t("sc.reset")}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("sc.resetTitle")}</AlertDialogTitle>
                  <AlertDialogDescription>{t("sc.resetDesc")}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                  <AlertDialogAction onClick={reset}>{t("common.confirm")}</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        }
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {SCENARIOS.map(({ id, icon: Icon }) => {
          const active = q.active_scenarios.includes(id);
          return (
            <Card key={id} className={cn("transition-shadow hover:shadow-md", active && "border-primary/50 ring-1 ring-primary/30")}>
              <CardHeader>
                <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="size-5" />
                </div>
                <CardAction className="flex items-center gap-1.5">
                  {active && <Badge>{t("sc.active")}</Badge>}
                  <Badge variant="outline" className="font-mono">
                    {id}
                  </Badge>
                </CardAction>
                <CardTitle className="pt-2">{t(`sc.${id}.title` as TKey)}</CardTitle>
                <CardDescription>{t(`sc.${id}.desc` as TKey)}</CardDescription>
              </CardHeader>
              <CardContent className="flex-1">
                <div className="rounded-lg bg-muted/60 p-3 text-sm">
                  <span className="text-xs font-medium text-muted-foreground">{t("sc.expect")}</span>
                  <p>{t(`sc.${id}.expect` as TKey)}</p>
                </div>
              </CardContent>
              <CardFooter className="border-t">
                <Button className="w-full" onClick={() => replay(id)} disabled={busy}>
                  {running === id ? <Spinner data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
                  {running === id ? t("sc.running") : t("sc.run")}
                </Button>
              </CardFooter>
            </Card>
          );
        })}
      </div>

      {result && (
        <div ref={resultRef} className="scroll-mt-20">
          <ResultPanel key={`${result.label}-${result.after.generated_at}`} label={result.label} before={result.before} after={result.after} />
        </div>
      )}

      <Card className="border-warning/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldAlertIcon className="size-4 text-warning" />
            {t("sc.fault")}
          </CardTitle>
          <CardDescription>{t("sc.faultDesc")}</CardDescription>
          {!isAdmin && (
            <CardAction>
              <Badge variant="outline">{t("auth.role.admin")}</Badge>
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <FaultSwitch
            icon={BotOffIcon}
            title={t("sc.f.model")}
            desc={t("sc.f.modelDesc")}
            checked={flags.model_service_unavailable}
            onChange={(v) => toggle({ model_service_unavailable: v })}
          />
          <FaultSwitch
            icon={GaugeIcon}
            title={t("sc.f.role2")}
            desc={t("sc.f.role2Desc")}
            checked={flags.disabled_roles.includes("role2_hydraulic")}
            onChange={(v) =>
              toggle({
                disabled_roles: v
                  ? Array.from(new Set([...flags.disabled_roles, "role2_hydraulic"]))
                  : flags.disabled_roles.filter((r) => r !== "role2_hydraulic"),
              })
            }
          />
          <FaultSwitch
            icon={DatabaseZapIcon}
            title={t("sc.f.db")}
            desc={t("sc.f.dbDesc")}
            checked={flags.simulate_db_degraded}
            onChange={(v) => toggle({ simulate_db_degraded: v })}
          />
          <div className="flex items-center gap-3 rounded-xl border p-4">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
              <FileWarningIcon className="size-4" />
            </div>
            <div className="flex flex-1 flex-col gap-0.5">
              <span className="text-sm font-medium">{t("sc.f.invalid")}</span>
              <span className="text-xs text-muted-foreground">{t("sc.f.invalidDesc")}</span>
            </div>
            <Button size="sm" variant="outline" onClick={runInvalid} disabled={busy}>
              {running === "INVALID" ? <Spinner data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
              {t("sc.f.invalidRun")}
            </Button>
          </div>
          {invalid && (
            <Alert className="md:col-span-2">
              <FileWarningIcon />
              <AlertTitle className="flex gap-3">
                <span className="text-success">
                  {t("sc.f.accepted")}: {num(invalid.accepted)}
                </span>
                <span className="text-destructive">
                  {t("sc.f.rejected")}: {num(invalid.rejected)}
                </span>
              </AlertTitle>
              <AlertDescription>
                <ul className="flex flex-col gap-1 font-mono text-xs">
                  {invalid.rejected_rows.map((r, i) => (
                    <li key={i} className="flex gap-2">
                      <XCircleIcon className="size-3.5 shrink-0 text-destructive" />
                      #{String(r.row_number)} {r.dma_id ? `(${String(r.dma_id)})` : ""} — {String(r.reason)}
                    </li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>
    </>
  );
}

function FaultSwitch({
  icon: Icon,
  title,
  desc,
  checked,
  onChange,
}: {
  icon: LucideIcon;
  title: string;
  desc: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  const id = React.useId();
  return (
    <Field
      orientation="horizontal"
      className={cn("rounded-xl border p-4 transition-colors", checked && "border-warning/60 bg-warning/10")}
    >
      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-warning/15">
        <Icon className="size-4" />
      </div>
      <FieldContent>
        <FieldLabel htmlFor={id}>{title}</FieldLabel>
        <FieldDescription>{desc}</FieldDescription>
      </FieldContent>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </Field>
  );
}

function ResultPanel({ label, before, after }: { label: string; before: Before; after: PriorityQueueResponse }) {
  const { t, num } = useI18n();
  const rows = after.queue.map((x) => {
    const b = before[x.dma_id];
    return {
      id: x.dma_id,
      name: x.dma_id.replace("DMA-", ""),
      full: x.dma_name,
      before: b ? Number(b.score.toFixed(1)) : 0,
      after: Number(x.priority_score.toFixed(1)),
      rankBefore: b?.rank,
      rankAfter: x.rank,
      patternBefore: b?.pattern,
      patternAfter: x.pattern_type,
      confBefore: b?.confidence,
      confAfter: x.confidence_score,
    };
  });
  const changed = rows.filter(
    (r) =>
      Math.abs(r.after - r.before) >= 0.5 ||
      r.rankBefore !== r.rankAfter ||
      r.patternBefore !== r.patternAfter ||
      Math.abs((r.confAfter ?? 0) - (r.confBefore ?? 0)) >= 0.02
  );
  const cfg = {
    before: { label: t("sc.before"), color: "var(--muted-foreground)" },
    after: { label: t("sc.after"), color: "var(--chart-1)" },
  } satisfies ChartConfig;

  return (
    <Card className="border-primary/40">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CheckCircle2Icon className="size-4 text-success" />
          {t("sc.result")} · {label}
        </CardTitle>
        <CardDescription>{t("sc.resultDesc")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <ChartContainer config={cfg} className="aspect-auto h-64 w-full">
          <BarChart data={rows} margin={{ left: -16, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="name" tickLine={false} axisLine={false} interval={0} tick={{ fontSize: 11 }} />
            <YAxis domain={[0, 100]} tickLine={false} axisLine={false} />
            <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => p?.[0]?.payload?.full ?? ""} />} />
            <ChartLegend content={<ChartLegendContent />} />
            <Bar isAnimationActive={false} dataKey="before" fill="var(--color-before)" fillOpacity={0.45} radius={[4, 4, 0, 0]} />
            <Bar isAnimationActive={false} dataKey="after" fill="var(--color-after)" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ChartContainer>

        {changed.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("common.area")}</TableHead>
                <TableHead>{t("sc.rankChange")}</TableHead>
                <TableHead>{t("common.score")}</TableHead>
                <TableHead>{t("common.confidence")}</TableHead>
                <TableHead>{t("dash.pattern.title")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {changed.map((r) => {
                const delta = r.after - r.before;
                return (
                  <TableRow key={r.id}>
                    <TableCell>
                      <div className="font-medium">{r.full}</div>
                      <div className="font-mono text-xs text-muted-foreground">{r.id}</div>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      #{num(r.rankBefore ?? 0)} → <b>#{num(r.rankAfter)}</b>
                    </TableCell>
                    <TableCell>
                      <span className="flex items-center gap-1 tabular-nums">
                        {num(r.before, 1)} → <b>{num(r.after, 1)}</b>
                        {Math.abs(delta) >= 0.5 &&
                          (delta > 0 ? (
                            <ArrowUpIcon className="size-3.5 text-destructive" />
                          ) : (
                            <ArrowDownIcon className="size-3.5 text-success" />
                          ))}
                      </span>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {num((r.confBefore ?? 0) * 100)}% → <b>{num((r.confAfter ?? 0) * 100)}%</b>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1">
                        {r.patternBefore && r.patternBefore !== r.patternAfter && (
                          <>
                            <PatternBadge pattern={r.patternBefore} className="opacity-60" />→
                          </>
                        )}
                        <PatternBadge pattern={r.patternAfter} />
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
