"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";
import {
  ActivityIcon,
  BuildingIcon,
  CrossIcon,
  DropletsIcon,
  GaugeIcon,
  InfoIcon,
  LineChartIcon,
  MoonIcon,
  RadioTowerIcon,
  RulerIcon,
  SchoolIcon,
  UsersIcon,
} from "lucide-react";

import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { scoreLevel } from "@/lib/labels";
import type { DMAInfo, PriorityQueueItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useApi } from "@/hooks/use-api";
import { LEVEL_BAR, LevelBadge, PatternBadge, SensorBadge } from "@/components/badges";
import { PageHeader } from "@/components/page-header";
import { ErrorState, PageSkeleton } from "@/components/states";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export default function AreasPage() {
  return (
    <React.Suspense fallback={<PageSkeleton />}>
      <AreasInner />
    </React.Suspense>
  );
}

function AreasInner() {
  const { t, num } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const dmas = useApi(() => api.dmas(), []);
  const queue = useApi(() => api.queue(), [], 60000);

  const ranked = React.useMemo(() => {
    const list = dmas.data?.dmas ?? [];
    const byId = new Map((queue.data?.queue ?? []).map((q) => [q.dma_id, q]));
    return list
      .map((d) => ({ d, q: byId.get(d.dma_id) }))
      .sort((a, b) => (b.q?.priority_score ?? 0) - (a.q?.priority_score ?? 0));
  }, [dmas.data, queue.data]);

  const selectedId = params.get("dma") || ranked[0]?.d.dma_id || "";
  const setSelected = (id: string) => router.replace(`/areas?dma=${encodeURIComponent(id)}`, { scroll: false });

  if (dmas.loading && !dmas.data) return <PageSkeleton />;
  if (dmas.error && !dmas.data) return <ErrorState error={dmas.error} onRetry={() => dmas.refresh()} />;

  const current = ranked.find((r) => r.d.dma_id === selectedId) ?? ranked[0];

  return (
    <>
      <PageHeader
        icon={LineChartIcon}
        title={t("areas.title")}
        subtitle={t("areas.subtitle")}
        actions={
          <Select value={current?.d.dma_id} onValueChange={setSelected}>
            <SelectTrigger className="w-full sm:w-64 lg:hidden">
              <SelectValue placeholder={t("areas.choose")} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {ranked.map(({ d }) => (
                  <SelectItem key={d.dma_id} value={d.dma_id}>
                    {d.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <Card className="hidden h-fit lg:flex">
          <CardHeader>
            <CardTitle>{t("areas.choose")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-1 px-2">
            {ranked.map(({ d, q }) => {
              const score = q?.priority_score ?? 0;
              const active = d.dma_id === current?.d.dma_id;
              return (
                <button
                  key={d.dma_id}
                  type="button"
                  onClick={() => setSelected(d.dma_id)}
                  className={cn(
                    "flex items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-muted",
                    active && "bg-primary/10 ring-1 ring-primary/25"
                  )}
                >
                  <span className={cn("h-8 w-1 shrink-0 rounded-full", LEVEL_BAR[scoreLevel(score)])} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium">{d.name}</span>
                    <span className="font-mono text-[11px] text-muted-foreground">{d.dma_id}</span>
                  </span>
                  <span className="text-sm font-semibold tabular-nums">{num(score, 0)}</span>
                </button>
              );
            })}
          </CardContent>
        </Card>

        {current && <AreaDetail dma={current.d} q={current.q} />}
      </div>
    </>
  );
}

function AreaDetail({ dma, q }: { dma: DMAInfo; q?: PriorityQueueItem }) {
  const { t, num, date } = useI18n();
  const metrics = useApi(() => api.dmaMetrics(dma.dma_id), [dma.dma_id]);
  const lm = dma.latest_metric;
  const worstSensor = dma.sensors.find((s) => s.feed_status === "offline") ?? dma.sensors.find((s) => s.feed_status === "stale");

  const series = React.useMemo(
    () =>
      (metrics.data?.series ?? []).map((p, i) => ({
        i,
        label: date(p.ts, false),
        full: date(p.ts),
        night: p.night_flow_kl_h,
        inflow: p.inflow_kl,
        metered: p.metered_consumption_kl,
        loss: p.apparent_loss_kl,
        generated: p.is_generated,
      })),
    [metrics.data, date]
  );
  const genIdx = series.filter((p) => p.generated).map((p) => p.i);
  const genStart = genIdx.length ? genIdx[0] : undefined;
  const genEnd = genIdx.length ? genIdx[genIdx.length - 1] : undefined;
  const baselineNight = React.useMemo(() => {
    const gen = series.filter((p) => p.generated);
    return gen.length ? gen.reduce((a, p) => a + p.night, 0) / gen.length : undefined;
  }, [series]);

  const cfg = {
    night: { label: t("areas.night"), color: "var(--chart-1)" },
    inflow: { label: t("areas.inflow"), color: "var(--chart-1)" },
    metered: { label: t("areas.metered"), color: "var(--chart-2)" },
    loss: { label: t("areas.loss"), color: "var(--chart-4)" },
  } satisfies ChartConfig;

  const tickFmt = (i: number) => series[i]?.label ?? "";
  const tooltipLabel = (_: unknown, payload: ReadonlyArray<{ payload?: { full?: string; generated?: boolean } }>) => {
    const p = payload?.[0]?.payload;
    return p ? `${p.full}${p.generated ? ` · ${t("areas.generated")}` : ""}` : "";
  };

  const genArea =
    genStart !== undefined && genEnd !== undefined ? (
      <ReferenceArea
        x1={genStart}
        x2={genEnd}
        fill="var(--muted-foreground)"
        fillOpacity={0.07}
        label={{ value: t("areas.generated"), position: "insideTopLeft", fontSize: 11, fill: "var(--muted-foreground)" }}
      />
    ) : null;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">{dma.name}</CardTitle>
          <CardDescription className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs">
              {dma.dma_id} · {dma.zone_code}
            </span>
            {q && <LevelBadge score={q.priority_score} />}
            {q && <PatternBadge pattern={q.pattern_type} />}
            {worstSensor && <SensorBadge status={worstSensor.feed_status} />}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat icon={UsersIcon} label={t("common.population")} value={num(dma.population_est)} />
            <Stat icon={RulerIcon} label={t("common.pipe")} value={`${num(dma.pipe_km_est, 1)} km`} />
            <Stat icon={MoonIcon} label={t("areas.night")} value={lm ? `${num(lm.night_flow_kl_h, 1)} kL/h` : "—"} />
            <Stat
              icon={ActivityIcon}
              label={t("areas.loss")}
              value={lm?.apparent_loss_kl !== null && lm?.apparent_loss_kl !== undefined ? `${num(lm.apparent_loss_kl, 0)} kL` : "—"}
              bad={(lm?.apparent_loss_kl ?? 0) > 50}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <Tabs defaultValue="night" className="gap-0">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <TabsList className="w-full overflow-x-auto sm:w-auto">
              <TabsTrigger value="night">
                <MoonIcon />
                {t("areas.chart.night")}
              </TabsTrigger>
              <TabsTrigger value="balance">
                <DropletsIcon />
                {t("areas.chart.balance")}
              </TabsTrigger>
              <TabsTrigger value="loss">
                <ActivityIcon />
                {t("areas.chart.loss")}
              </TabsTrigger>
            </TabsList>
            <AreaInfoDrawer dma={dma} />
          </CardHeader>
          <CardContent className="pt-4">
            {metrics.loading && !metrics.data ? (
              <Skeleton className="h-72 w-full" />
            ) : metrics.error ? (
              <ErrorState error={metrics.error} onRetry={() => metrics.refresh()} />
            ) : (
              <>
                <TabsContent value="night" className="flex flex-col gap-3">
                  <p className="text-sm text-muted-foreground">{t("areas.chart.nightDesc")}</p>
                  <ChartContainer config={cfg} className="aspect-auto h-72 w-full">
                    <AreaChart data={series} margin={{ left: -12, right: 8, top: 8 }}>
                      <defs>
                        <linearGradient id="fillNight" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="var(--color-night)" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="var(--color-night)" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid vertical={false} />
                      {genArea}
                      <XAxis dataKey="i" type="number" domain={["dataMin", "dataMax"]} tickFormatter={tickFmt} tickLine={false} axisLine={false} minTickGap={28} />
                      <YAxis tickLine={false} axisLine={false} />
                      {baselineNight !== undefined && (
                        <ReferenceLine y={baselineNight} stroke="var(--muted-foreground)" strokeDasharray="4 4" />
                      )}
                      <ChartTooltip content={<ChartTooltipContent labelFormatter={tooltipLabel} />} />
                      <Area dataKey="night" type="monotone" stroke="var(--color-night)" strokeWidth={2} fill="url(#fillNight)" />
                    </AreaChart>
                  </ChartContainer>
                </TabsContent>

                <TabsContent value="balance" className="flex flex-col gap-3">
                  <p className="text-sm text-muted-foreground">{t("areas.chart.balanceDesc")}</p>
                  <ChartContainer config={cfg} className="aspect-auto h-72 w-full">
                    <LineChart data={series} margin={{ left: -4, right: 8, top: 8 }}>
                      <CartesianGrid vertical={false} />
                      {genArea}
                      <XAxis dataKey="i" type="number" domain={["dataMin", "dataMax"]} tickFormatter={tickFmt} tickLine={false} axisLine={false} minTickGap={28} />
                      <YAxis tickLine={false} axisLine={false} />
                      <ChartTooltip content={<ChartTooltipContent labelFormatter={tooltipLabel} />} />
                      <ChartLegend content={<ChartLegendContent />} />
                      <Line dataKey="inflow" type="monotone" stroke="var(--color-inflow)" strokeWidth={2} dot={false} connectNulls />
                      <Line dataKey="metered" type="monotone" stroke="var(--color-metered)" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ChartContainer>
                </TabsContent>

                <TabsContent value="loss" className="flex flex-col gap-3">
                  <p className="text-sm text-muted-foreground">{t("areas.chart.lossDesc")}</p>
                  <ChartContainer config={cfg} className="aspect-auto h-72 w-full">
                    <BarChart data={series} margin={{ left: -4, right: 8, top: 8 }}>
                      <CartesianGrid vertical={false} />
                      <XAxis dataKey="i" tickFormatter={tickFmt} tickLine={false} axisLine={false} minTickGap={28} />
                      <YAxis tickLine={false} axisLine={false} />
                      <ReferenceLine y={0} stroke="var(--border)" />
                      <ChartTooltip cursor={false} content={<ChartTooltipContent labelFormatter={tooltipLabel} />} />
                      <Bar isAnimationActive={false} dataKey="loss" radius={[4, 4, 0, 0]}>
                        {series.map((p) => (
                          <Cell
                            key={p.i}
                            fill={(p.loss ?? 0) < 0 ? "var(--info)" : p.generated ? "var(--muted-foreground)" : "var(--color-loss)"}
                            fillOpacity={p.generated ? 0.35 : 1}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ChartContainer>
                </TabsContent>

                {metrics.data && (
                  <Alert className="mt-3">
                    <InfoIcon />
                    <AlertDescription className="flex flex-wrap items-center gap-2">
                      {t("areas.dataNote")}
                      <Badge variant="secondary">
                        {t("areas.generated")}: {num(metrics.data.generated_points)}
                      </Badge>
                      <Badge variant="secondary">
                        {t("areas.observed")}: {num(metrics.data.observed_points)}
                      </Badge>
                    </AlertDescription>
                  </Alert>
                )}
              </>
            )}
          </CardContent>
        </Tabs>
      </Card>
    </div>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  bad,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  bad?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border p-3">
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5" />
        {label}
      </span>
      <span className={cn("text-lg font-semibold tabular-nums", bad && "text-destructive")}>{value}</span>
    </div>
  );
}

function AreaInfoDrawer({ dma }: { dma: DMAInfo }) {
  const { t, date, num } = useI18n();
  const siteIcon = (type: string) =>
    type === "hospital" || type === "clinic" ? CrossIcon : type === "school" ? SchoolIcon : BuildingIcon;
  return (
    <Drawer>
      <DrawerTrigger asChild>
        <Button variant="outline" size="sm">
          <InfoIcon data-icon="inline-start" />
          {t("areas.info")}
        </Button>
      </DrawerTrigger>
      <DrawerContent>
        <div className="mx-auto flex w-full max-w-2xl flex-col">
          <DrawerHeader>
            <DrawerTitle>{dma.name}</DrawerTitle>
            <DrawerDescription className="font-mono">{dma.dma_id}</DrawerDescription>
          </DrawerHeader>
          <ScrollArea className="max-h-[55vh] px-4">
            <div className="grid gap-6 pb-4 md:grid-cols-2">
              <div className="flex flex-col gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-medium">
                  <RadioTowerIcon className="size-4" />
                  {t("areas.sensors")}
                </h3>
                <ItemGroup className="gap-2">
                  {dma.sensors.length === 0 && <p className="text-sm text-muted-foreground">{t("common.none")}</p>}
                  {dma.sensors.map((s) => (
                    <Item key={s.sensor_id} variant="outline" size="sm">
                      <ItemMedia variant="icon">
                        <GaugeIcon />
                      </ItemMedia>
                      <ItemContent>
                        <ItemTitle className="font-mono">{s.sensor_id}</ItemTitle>
                        <ItemDescription>
                          {t("areas.lastLive")}: {date(s.last_live_at)}
                        </ItemDescription>
                      </ItemContent>
                      <SensorBadge status={s.feed_status} />
                    </Item>
                  ))}
                </ItemGroup>
              </div>
              <div className="flex flex-col gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-medium">
                  <BuildingIcon className="size-4" />
                  {t("areas.sites")} ({num(dma.critical_sites.length)})
                </h3>
                <ItemGroup className="gap-2">
                  {dma.critical_sites.length === 0 && <p className="text-sm text-muted-foreground">{t("areas.noSites")}</p>}
                  {dma.critical_sites.map((s) => {
                    const Icon = siteIcon(s.site_type);
                    return (
                      <Item key={s.site_id} variant="outline" size="sm">
                        <ItemMedia variant="icon">
                          <Icon />
                        </ItemMedia>
                        <ItemContent>
                          <ItemTitle>{s.name}</ItemTitle>
                          <ItemDescription className="capitalize">{s.site_type}</ItemDescription>
                        </ItemContent>
                      </Item>
                    );
                  })}
                </ItemGroup>
              </div>
            </div>
          </ScrollArea>
          <DrawerFooter>
            <DrawerClose asChild>
              <Button variant="outline">{t("common.close")}</Button>
            </DrawerClose>
          </DrawerFooter>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
