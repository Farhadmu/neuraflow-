"use client";

import * as React from "react";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, Cell, Label, Pie, PieChart, ReferenceLine, XAxis, YAxis } from "recharts";
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  ChevronRightIcon,
  DatabaseZapIcon,
  DropletIcon,
  EyeIcon,
  FolderKanbanIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  HandIcon,
  LayoutDashboardIcon,
  MapPinIcon,
  MegaphoneIcon,
  SearchCheckIcon,
  SirenIcon,
  TruckIcon,
  UsersIcon,
  WifiOffIcon,
} from "lucide-react";

import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { actionLabel, patternInfo, scoreLevel, TONE_COLOR } from "@/lib/labels";
import type { PriorityQueueItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useApi } from "@/hooks/use-api";
import { CaseStatusBadge, ConfidenceMeter, LEVEL_BAR, LevelBadge, PatternBadge, ScoreRing } from "@/components/badges";
import { CreateCaseDialog } from "@/components/create-case-dialog";
import { DmaDetailSheet } from "@/components/dma-detail-sheet";
import { PageHeader } from "@/components/page-header";
import { ErrorState, PageSkeleton } from "@/components/states";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export default function DashboardPage() {
  const { t, lang, num } = useI18n();
  const queue = useApi(() => api.queue(), [], 30000);
  const cases = useApi(() => api.cases(), [], 30000);
  const crews = useApi(() => api.crews(), [], 30000);
  const [selected, setSelected] = React.useState<PriorityQueueItem | null>(null);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [caseFor, setCaseFor] = React.useState<string | null>(null);

  const open = (item: PriorityQueueItem) => {
    setSelected(item);
    setSheetOpen(true);
  };

  // Keep the open sheet in sync with refreshed queue data.
  React.useEffect(() => {
    if (selected && queue.data) {
      const fresh = queue.data.queue.find((x) => x.dma_id === selected.dma_id);
      if (fresh && fresh !== selected) setSelected(fresh);
    }
  }, [queue.data, selected]);

  if (queue.loading && !queue.data) return <PageSkeleton />;
  if (queue.error && !queue.data) return <ErrorState error={queue.error} onRetry={() => queue.refresh()} />;
  const q = queue.data!;
  const items = q.queue;
  const top = items[0];

  const urgent = items.filter((x) => x.priority_score >= 50).length;
  const activeCases = (cases.data?.cases ?? []).filter((c) => c.status !== "closed").length;
  const freeCrews = (crews.data?.crews ?? []).filter(
    (c) => c.in_shift && c.status === "available" && (c.remaining_capacity ?? 1) > 0
  ).length;
  const totalLoss = items.reduce((sum, x) => {
    const v = Number(x.roles.role1_temporal?.contributing_signals?.apparent_loss_kl ?? 0);
    return sum + (Number.isFinite(v) && v > 0 ? v : 0);
  }, 0);
  const degradedCount = items.filter((x) => x.degraded_mode).length;

  const barData = items.map((x) => ({
    name: x.dma_id.replace("DMA-", ""),
    full: `${x.dma_name} (${x.dma_id})`,
    score: Number(x.priority_score.toFixed(1)),
    level: scoreLevel(x.priority_score),
  }));
  const barConfig = { score: { label: t("common.score"), color: "var(--chart-1)" } } satisfies ChartConfig;

  const patternCounts = items.reduce<Record<string, number>>((acc, x) => {
    acc[x.pattern_type] = (acc[x.pattern_type] || 0) + 1;
    return acc;
  }, {});
  const pieData = Object.entries(patternCounts).map(([p, count]) => {
    const info = patternInfo(p, lang);
    return { key: p, name: info.label, count, fill: TONE_COLOR[info.tone] };
  });
  const pieConfig = Object.fromEntries(
    pieData.map((d) => [d.key, { label: d.name, color: d.fill }])
  ) satisfies ChartConfig;

  return (
    <>
      <PageHeader
        icon={LayoutDashboardIcon}
        title={t("dash.title")}
        subtitle={t("dash.subtitle")}
        actions={
          q.active_scenarios.length > 0 && (
            <Badge variant="secondary" className="h-7 px-3">
              {t("dash.scenarioActive")}: {q.active_scenarios.join(", ")}
            </Badge>
          )
        }
      />

      {(q.degraded_db_snapshot || degradedCount > 0 || q.ambiguous_reports_pending_review > 0) && (
        <div className="grid gap-3 lg:grid-cols-2">
          {q.degraded_db_snapshot && (
            <Alert variant="destructive">
              <DatabaseZapIcon />
              <AlertTitle>{t("dash.alert.snapshot")}</AlertTitle>
              {q.degraded_reason && <AlertDescription>{q.degraded_reason}</AlertDescription>}
            </Alert>
          )}
          {degradedCount > 0 && (
            <Alert className="border-warning/40 bg-warning/10">
              <WifiOffIcon />
              <AlertTitle>
                {t("dash.alert.degraded")} ({num(degradedCount)})
              </AlertTitle>
              <AlertDescription>{t("dash.alert.degradedDesc")}</AlertDescription>
            </Alert>
          )}
          {q.ambiguous_reports_pending_review > 0 && (
            <Alert>
              <MegaphoneIcon />
              <AlertTitle>
                {num(q.ambiguous_reports_pending_review)} {t("dash.alert.ambiguous")}
              </AlertTitle>
              <AlertAction>
                <Button size="sm" variant="outline" asChild>
                  <Link href="/reports?filter=ambiguous">{t("dash.alert.ambiguousAction")}</Link>
                </Button>
              </AlertAction>
            </Alert>
          )}
        </div>
      )}

      <FlowSteps />

      <div className="grid gap-4 lg:grid-cols-5">
        {top && (
          <Card data-tour="top" className="nf-hero-glow nf-card-lift relative overflow-hidden lg:col-span-3">
            <div className={cn("absolute inset-y-0 left-0 w-1.5", LEVEL_BAR[scoreLevel(top.priority_score)])} />
            <CardHeader>
              <CardDescription className="flex items-center gap-1.5 font-medium text-destructive">
                <SirenIcon className="size-4" />
                {t("dash.top")}
              </CardDescription>
              <CardTitle className="text-xl sm:text-2xl">{top.dma_name}</CardTitle>
              <CardDescription className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs">{top.dma_id}</span>
                <LevelBadge score={top.priority_score} />
                <PatternBadge pattern={top.pattern_type} />
              </CardDescription>
              <CardAction>
                <ScoreRing score={top.priority_score} />
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="rounded-xl bg-primary/5 p-4 ring-1 ring-primary/15">
                <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-primary">
                  <HandIcon className="size-3.5" />
                  {t("dash.whatToDo")}
                </div>
                <p className="text-base font-medium leading-snug">
                  {actionLabel(top.recommended_next_action, lang, top.next_step_label)}
                </p>
              </div>
              <p className="text-sm text-muted-foreground">{patternInfo(top.pattern_type, lang).desc}</p>
              <div className="flex items-center gap-3">
                <span className="text-xs text-muted-foreground">{t("common.confidence")}</span>
                <ConfidenceMeter score={top.confidence_score} degraded={top.degraded_mode} className="max-w-60 flex-1" />
              </div>
            </CardContent>
            <CardFooter className="flex flex-wrap gap-2 border-t">
              <Button onClick={() => open(top)}>
                <EyeIcon data-icon="inline-start" />
                {t("dash.openDetails")}
              </Button>
              {top.case_summary ? (
                <Button variant="outline" asChild>
                  <Link href={`/cases?case=${encodeURIComponent(top.case_summary.case_id)}`}>
                    <FolderOpenIcon data-icon="inline-start" />
                    {t("dash.viewCase")}
                  </Link>
                </Button>
              ) : (
                <Button variant="outline" onClick={() => setCaseFor(top.dma_id)}>
                  <FolderPlusIcon data-icon="inline-start" />
                  {t("dash.createCase")}
                </Button>
              )}
              <Button variant="ghost" asChild className="ml-auto">
                <Link href="/map">
                  <MapPinIcon data-icon="inline-start" />
                  {t("nav.map")}
                </Link>
              </Button>
            </CardFooter>
          </Card>
        )}

        <div data-tour="kpi" className="grid grid-cols-2 gap-3 sm:gap-4 lg:col-span-2">
          <Kpi icon={SirenIcon} tone="text-destructive bg-destructive/10" label={t("dash.kpi.urgent")} value={num(urgent)} hint={t("dash.kpi.urgentHint")} sub={`/ ${num(items.length)}`} />
          <Kpi icon={FolderKanbanIcon} tone="text-info bg-info/10" label={t("dash.kpi.cases")} value={num(activeCases)} hint={t("dash.kpi.casesHint")} href="/cases" />
          <Kpi icon={TruckIcon} tone="text-success bg-success/10" label={t("dash.kpi.crews")} value={num(freeCrews)} hint={t("dash.kpi.crewsHint")} sub={crews.data ? `/ ${num(crews.data.crews.length)}` : undefined} href="/cases" />
          <Kpi icon={DropletIcon} tone="text-primary bg-primary/10" label={t("dash.kpi.loss")} value={num(totalLoss)} hint={t("dash.kpi.lossHint")} href="/areas" />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card data-tour="chart" className="lg:col-span-3">
          <CardHeader>
            <CardTitle>{t("dash.chart.title")}</CardTitle>
            <CardDescription>{t("dash.chart.desc")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer config={barConfig} className="aspect-auto h-72 w-full">
              <BarChart data={barData} margin={{ top: 12, left: -16, right: 8 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="name" tickLine={false} axisLine={false} interval={0} tick={{ fontSize: 11 }} angle={-20} textAnchor="end" height={50} />
                <YAxis domain={[0, 100]} tickLine={false} axisLine={false} />
                <ReferenceLine y={50} stroke="var(--destructive)" strokeDasharray="4 4" />
                <ChartTooltip
                  cursor={false}
                  content={
                    <ChartTooltipContent
                      labelFormatter={(_, payload) => payload?.[0]?.payload?.full ?? ""}
                    />
                  }
                />
                <Bar isAnimationActive={false}
                  dataKey="score"
                  radius={[8, 8, 0, 0]}
                  className="cursor-pointer"
                  onClick={(_, idx) => items[idx] && open(items[idx])}
                >
                  {barData.map((d) => (
                    <Cell key={d.full} fill={TONE_COLOR[d.level]} />
                  ))}
                </Bar>
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t("dash.pattern.title")}</CardTitle>
            <CardDescription>{t("dash.pattern.desc")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <ChartContainer config={pieConfig} className="mx-auto aspect-square h-48">
              <PieChart>
                <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel nameKey="key" />} />
                <Pie data={pieData} dataKey="count" nameKey="key" innerRadius={52} strokeWidth={4}>
                  <Label
                    content={({ viewBox }) => {
                      if (viewBox && "cx" in viewBox && "cy" in viewBox) {
                        return (
                          <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle">
                            <tspan x={viewBox.cx} y={viewBox.cy} className="fill-foreground text-2xl font-bold">
                              {num(items.length)}
                            </tspan>
                            <tspan x={viewBox.cx} y={(viewBox.cy || 0) + 20} className="fill-muted-foreground text-xs">
                              {t("nav.areas")}
                            </tspan>
                          </text>
                        );
                      }
                    }}
                  />
                </Pie>
              </PieChart>
            </ChartContainer>
            <ul className="flex flex-col gap-1.5 text-sm">
              {pieData.map((d) => (
                <li key={d.key} className="flex items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-sm" style={{ background: d.fill }} />
                  <span className="flex-1 truncate">{d.name}</span>
                  <span className="tabular-nums text-muted-foreground">{num(d.count)}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      <Card data-tour="queue">
        <CardHeader>
          <CardTitle>{t("dash.queue.title")}</CardTitle>
          <CardDescription>{t("dash.queue.desc")}</CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          {/* Desktop table */}
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-14 pl-6">{t("common.rank")}</TableHead>
                  <TableHead>{t("common.area")}</TableHead>
                  <TableHead>{t("common.score")}</TableHead>
                  <TableHead>{t("dash.pattern.title")}</TableHead>
                  <TableHead className="w-40">{t("common.confidence")}</TableHead>
                  <TableHead>{t("dash.whatToDo")}</TableHead>
                  <TableHead className="w-8 pr-6" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((x) => (
                  <TableRow
                    key={x.dma_id}
                    className="group cursor-pointer transition-colors hover:bg-primary/[0.04]"
                    onClick={() => open(x)}
                  >
                    <TableCell className="pl-6">
                      <span
                        className={cn(
                          "flex size-7 items-center justify-center rounded-full text-xs font-semibold text-white",
                          LEVEL_BAR[scoreLevel(x.priority_score)]
                        )}
                      >
                        {num(x.rank)}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{x.dma_name}</div>
                      <div className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
                        {x.dma_id}
                        {x.case_summary && <CaseStatusBadge status={x.case_summary.status} className="h-4 text-[10px]" />}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-1">
                        <span className="font-semibold tabular-nums">{num(x.priority_score, 1)}</span>
                        <LevelBadge score={x.priority_score} className="h-4 text-[10px]" />
                      </div>
                    </TableCell>
                    <TableCell>
                      <PatternBadge pattern={x.pattern_type} />
                    </TableCell>
                    <TableCell>
                      <ConfidenceMeter score={x.confidence_score} degraded={x.degraded_mode} />
                    </TableCell>
                    <TableCell className="max-w-72 whitespace-normal text-sm">
                      {actionLabel(x.recommended_next_action, lang, x.next_step_label)}
                      {x.review_required && (
                        <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                          <SearchCheckIcon className="size-3" />
                          {t("detail.reviewNeeded")}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="pr-6">
                      <ChevronRightIcon className="size-4 text-muted-foreground transition-transform duration-200 group-hover:translate-x-1 group-hover:text-primary" />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {/* Mobile list */}
          <div className="flex flex-col divide-y md:hidden">
            {items.map((x) => (
              <button
                key={x.dma_id}
                type="button"
                onClick={() => open(x)}
                className="group flex items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/60 active:bg-muted"
              >
                <span
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white",
                    LEVEL_BAR[scoreLevel(x.priority_score)]
                  )}
                >
                  {num(x.rank)}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="truncate font-medium">{x.dma_name}</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <PatternBadge pattern={x.pattern_type} />
                    {x.degraded_mode && <AlertTriangleIcon className="size-3.5 text-destructive" />}
                  </div>
                </div>
                <span className="text-lg font-semibold tabular-nums">{num(x.priority_score, 0)}</span>
                <ChevronRightIcon className="size-4 text-muted-foreground" />
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      <DmaDetailSheet item={selected} open={sheetOpen} onOpenChange={setSheetOpen} />
      <CreateCaseDialog open={!!caseFor} onOpenChange={(o) => !o && setCaseFor(null)} dmaId={caseFor ?? undefined} />
    </>
  );
}

function Kpi({
  icon: Icon,
  tone,
  label,
  value,
  sub,
  hint,
  href,
}: {
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
  label: string;
  value: string;
  sub?: string;
  hint: string;
  href?: string;
}) {
  const body = (
    <Card className={cn("nf-card-lift h-full gap-3", href && "cursor-pointer")}>
      <CardHeader>
        <div className={cn("flex size-9 items-center justify-center rounded-lg transition-transform duration-200 group-hover/card:scale-105", tone)}>
          <Icon className="size-4" />
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-0.5">
        <div className="flex items-baseline gap-1">
          <span className="text-2xl font-bold tabular-nums tracking-tight sm:text-3xl">{value}</span>
          {sub && <span className="text-sm text-muted-foreground">{sub}</span>}
        </div>
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </CardContent>
    </Card>
  );
  return href ? (
    <Link href={href} className="rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {body}
    </Link>
  ) : (
    body
  );
}

function FlowSteps() {
  const { t, num } = useI18n();
  const steps = [
    { icon: SirenIcon, label: t("dash.flow.1") },
    { icon: SearchCheckIcon, label: t("dash.flow.2") },
    { icon: FolderPlusIcon, label: t("dash.flow.3") },
    { icon: UsersIcon, label: t("dash.flow.4") },
  ];
  return (
    <div className="flex items-center gap-1 overflow-x-auto rounded-xl border bg-card p-2 text-sm sm:gap-2">
      {steps.map((s, i) => (
        <React.Fragment key={i}>
          <div className="flex shrink-0 items-center gap-2 rounded-lg px-2 py-1.5">
            <span className="flex size-6 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
              {num(i + 1)}
            </span>
            <s.icon className="hidden size-4 text-muted-foreground sm:block" />
            <span className="font-medium">{s.label}</span>
          </div>
          {i < steps.length - 1 && <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground" />}
        </React.Fragment>
      ))}
    </div>
  );
}
