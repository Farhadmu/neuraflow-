"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { Bar, BarChart, Cell, LabelList, Pie, PieChart, XAxis, YAxis } from "recharts";
import {
  AppWindowIcon,
  CopyIcon,
  HelpCircleIcon,
  LandmarkIcon,
  MapPinIcon,
  MegaphoneIcon,
  MessageCirclePlusIcon,
  PhoneIcon,
  SearchIcon,
  SendIcon,
  Share2Icon,
  type LucideIcon,
} from "lucide-react";

import { toast } from "sonner";

import { api } from "@/lib/api";
import { useI18n, type TKey } from "@/lib/i18n";
import type { CitizenReport } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useApi } from "@/hooks/use-api";
import { useAuth } from "@/components/auth-provider";
import { TONE_BADGE } from "@/components/badges";
import { PageHeader } from "@/components/page-header";
import { ErrorState, PageSkeleton } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const CHANNEL_ICON: Record<string, LucideIcon> = {
  app: AppWindowIcon,
  call_center: PhoneIcon,
  social: Share2Icon,
  ward_booth: LandmarkIcon,
};

const AMBIGUOUS = ["ambiguous_review_required", "unmapped"];

export default function ReportsPage() {
  return (
    <React.Suspense fallback={<PageSkeleton />}>
      <ReportsInner />
    </React.Suspense>
  );
}

function ReportsInner() {
  const { t, tx, num, date } = useI18n();
  const params = useSearchParams();
  const reports = useApi(() => api.reports(), [], 30000);
  const dmas = useApi(() => api.dmas(), []);
  const [filter, setFilter] = React.useState(params.get("filter") === "ambiguous" ? "ambiguous" : "all");
  const [search, setSearch] = React.useState("");
  const [addOpen, setAddOpen] = React.useState(false);
  const [fixing, setFixing] = React.useState<CitizenReport | null>(null);

  if (reports.loading && !reports.data) return <PageSkeleton />;
  if (reports.error && !reports.data) return <ErrorState error={reports.error} onRetry={() => reports.refresh()} />;

  const all = reports.data!.reports;
  const dmaName = new Map((dmas.data?.dmas ?? []).map((d) => [d.dma_id, d.name]));
  const clusters = new Set(all.map((r) => r.cluster_id || r.report_id)).size;
  const dupCount = all.filter((r) => r.duplicate_of || r.inferred_duplicate_of).length;

  const byCat = Object.entries(
    all.reduce<Record<string, number>>((a, r) => {
      const k = r.report_category || "general_water_complaint";
      a[k] = (a[k] || 0) + 1;
      return a;
    }, {})
  )
    .map(([k, v], i) => ({ key: k, label: tx(`rcat.${k}`), count: v, fill: `var(--chart-${(i % 5) + 1})` }))
    .sort((a, b) => b.count - a.count);

  const byLang = Object.entries(
    all.reduce<Record<string, number>>((a, r) => {
      const k = r.detected_language || r.raw_language || "bn";
      a[k] = (a[k] || 0) + 1;
      return a;
    }, {})
  ).map(([k, v], i) => ({ key: k, label: tx(`lang.${k}`), count: v, fill: `var(--chart-${i + 1})` }));
  const langCfg = Object.fromEntries(byLang.map((d) => [d.key, { label: d.label, color: d.fill }])) satisfies ChartConfig;
  const catCfg = { count: { label: t("reports.total") } } satisfies ChartConfig;

  const visible = all.filter((r) => {
    if (filter === "ambiguous" && !AMBIGUOUS.includes(r.dma_resolution_status)) return false;
    if (search.trim()) {
      const s = search.trim().toLowerCase();
      return [r.text, r.landmark, r.report_id, r.resolved_dma_id].some((x) => x?.toLowerCase().includes(s));
    }
    return true;
  });

  return (
    <>
      <PageHeader
        icon={MegaphoneIcon}
        title={t("reports.title")}
        subtitle={t("reports.subtitle")}
        actions={
          <Button onClick={() => setAddOpen(true)}>
            <MessageCirclePlusIcon data-icon="inline-start" />
            {t("reports.new")}
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label={t("reports.total")} value={num(all.length)} />
        <Stat label={t("reports.clusters")} value={num(clusters)} />
        <Stat label={t("reports.duplicates")} value={num(dupCount)} />
        <Stat label={t("reports.ambiguous")} value={num(reports.data!.ambiguous_count)} warn={reports.data!.ambiguous_count > 0} />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>{t("reports.byCategory")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ChartContainer config={catCfg} className="aspect-auto w-full" style={{ height: Math.max(140, byCat.length * 44) }}>
              <BarChart data={byCat} layout="vertical" margin={{ left: 0, right: 36 }}>
                <XAxis type="number" hide allowDecimals={false} />
                <YAxis type="category" dataKey="label" width={140} tickLine={false} axisLine={false} />
                <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel />} />
                <Bar isAnimationActive={false} dataKey="count" radius={6}>
                  {byCat.map((d) => (
                    <Cell key={d.key} fill={d.fill} />
                  ))}
                  <LabelList dataKey="count" position="right" className="fill-foreground" formatter={(v: unknown) => num(Number(v))} />
                </Bar>
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t("reports.byLanguage")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-4 sm:flex-row">
            <ChartContainer config={langCfg} className="aspect-square h-40">
              <PieChart>
                <ChartTooltip content={<ChartTooltipContent hideLabel nameKey="key" />} />
                <Pie data={byLang} dataKey="count" nameKey="key" innerRadius={40} strokeWidth={3} />
              </PieChart>
            </ChartContainer>
            <ul className="flex flex-1 flex-col gap-2 text-sm">
              {byLang.map((d) => (
                <li key={d.key} className="flex items-center gap-2">
                  <span className="size-2.5 rounded-sm" style={{ background: d.fill }} />
                  <span className="flex-1">{d.label}</span>
                  <span className="tabular-nums text-muted-foreground">{num(d.count)}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <CardTitle>{t("reports.list")}</CardTitle>
            <CardDescription>
              {num(visible.length)} / {num(all.length)}
            </CardDescription>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <div className="relative w-full sm:w-56">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("common.search")}
                className="w-full pl-8"
              />
            </div>
            <ToggleGroup type="single" variant="outline" value={filter} onValueChange={(v) => v && setFilter(v)}>
              <ToggleGroupItem value="all">{t("reports.filterAll")}</ToggleGroupItem>
              <ToggleGroupItem value="ambiguous">{t("reports.filterAmbiguous")}</ToggleGroupItem>
            </ToggleGroup>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {visible.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MegaphoneIcon />
                </EmptyMedia>
                <EmptyTitle>{t("reports.empty")}</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            visible.map((r) => {
              const Icon = CHANNEL_ICON[r.channel] ?? MegaphoneIcon;
              const ambiguous = AMBIGUOUS.includes(r.dma_resolution_status);
              const dupOf = r.duplicate_of || r.inferred_duplicate_of;
              return (
                <div
                  key={r.report_id}
                  className={cn(
                    "nf-card-lift flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-start",
                    ambiguous && "border-warning/50 bg-warning/5"
                  )}
                >
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                    <Icon className="size-4" />
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <p className="text-base leading-snug" lang={r.detected_language === "en" ? "en" : "bn"}>
                      {r.text}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary">{tx(`channel.${r.channel}`, r.channel)}</Badge>
                      <Badge variant="outline">{tx(`lang.${r.detected_language || r.raw_language}`)}</Badge>
                      {r.report_category && (
                        <Badge variant="outline" className={TONE_BADGE.info}>
                          {tx(`rcat.${r.report_category}`)}
                        </Badge>
                      )}
                      {dupOf && (
                        <Badge variant="outline" className={TONE_BADGE.muted}>
                          <CopyIcon data-icon="inline-start" />
                          {t("reports.duplicateOf")} {dupOf}
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="font-mono">{r.report_id}</span>
                      <span>{date(r.ts)}</span>
                      {r.landmark && (
                        <span className="flex items-center gap-1">
                          <LandmarkIcon className="size-3" />
                          {r.landmark}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                    {r.resolved_dma_id ? (
                      <span className="flex items-center gap-1 text-sm font-medium">
                        <MapPinIcon className="size-3.5 text-primary" />
                        {dmaName.get(r.resolved_dma_id) ?? r.resolved_dma_id}
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-sm text-muted-foreground">
                        <HelpCircleIcon className="size-3.5" />—
                      </span>
                    )}
                    <Badge variant="outline" className={ambiguous ? TONE_BADGE.medium : TONE_BADGE.low}>
                      {tx(`rstatus.${r.dma_resolution_status}`, r.dma_resolution_status)}
                    </Badge>
                    {ambiguous && (
                      <Button size="sm" onClick={() => setFixing(r)}>
                        <MapPinIcon data-icon="inline-start" />
                        {t("reports.fixArea")}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <AddReportDrawer
        open={addOpen}
        onOpenChange={setAddOpen}
        dmas={(dmas.data?.dmas ?? []).map((d) => ({ id: d.dma_id, name: d.name }))}
      />
      <FixAreaDialog
        report={fixing}
        onClose={() => setFixing(null)}
        dmas={(dmas.data?.dmas ?? []).map((d) => ({ id: d.dma_id, name: d.name }))}
      />
    </>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <Card className={cn("nf-card-lift", warn && "border-warning/50 bg-warning/5")}>
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-3xl font-bold tabular-nums">{value}</CardTitle>
      </CardHeader>
    </Card>
  );
}

function FixAreaDialog({
  report,
  onClose,
  dmas,
}: {
  report: CitizenReport | null;
  onClose: () => void;
  dmas: { id: string; name: string }[];
}) {
  const { t } = useI18n();
  const { run } = useAuth();
  const [dma, setDma] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    setDma(report?.dma_id_hint || "");
  }, [report]);

  const submit = async () => {
    if (!report || !dma) return;
    setBusy(true);
    const res = await run(() => api.resolveReportDma(report.report_id, dma), { success: t("reports.fixed") });
    setBusy(false);
    if (res) onClose();
  };

  return (
    <Dialog open={!!report} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("reports.fixArea")}</DialogTitle>
          <DialogDescription>{t("reports.fixAreaDesc")}</DialogDescription>
        </DialogHeader>
        {report && (
          <blockquote className="rounded-lg border-l-4 border-primary bg-muted/60 p-3 text-sm" lang="bn">
            {report.text}
            {report.landmark && <span className="mt-1 block text-xs text-muted-foreground">📍 {report.landmark}</span>}
          </blockquote>
        )}
        <Field>
          <FieldLabel htmlFor="fix-dma">{t("case.create.dma")}</FieldLabel>
          <Select value={dma} onValueChange={setDma}>
            <SelectTrigger id="fix-dma" className="w-full">
              <SelectValue placeholder={t("case.create.dmaPh")} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {dmas.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.name} · {d.id}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={submit} disabled={!dma || busy}>
            {busy ? <Spinner data-icon="inline-start" /> : <MapPinIcon data-icon="inline-start" />}
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AddReportDrawer({
  open,
  onOpenChange,
  dmas,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  dmas: { id: string; name: string }[];
}) {
  const { t } = useI18n();
  const { run } = useAuth();
  const [text, setText] = React.useState("");
  const [channel, setChannel] = React.useState("app");
  const [language, setLanguage] = React.useState("bn");
  const [landmark, setLandmark] = React.useState("");
  const [dma, setDma] = React.useState("unknown");
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setText("");
      setLandmark("");
      setDma("unknown");
    }
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    // The backend reasons on a fixed operational clock; stamp new reports on that clock
    // so duplicate detection compares them with the rest of the live data set.
    let ts = new Date().toISOString();
    try {
      const c = await api.crews();
      if (c.reference_clock_utc) ts = c.reference_clock_utc;
    } catch {
      /* fall back to wall clock */
    }
    const res = await run(() =>
      api.submitReport({
        report_id: `RPT-UI-${Date.now().toString(36).toUpperCase()}`,
        ts,
        channel,
        text: text.trim(),
        language,
        landmark: landmark.trim() || null,
        dma_id_hint: dma === "unknown" ? null : dma,
        lat: null,
        lon: null,
        duplicate_of: null,
      })
    );
    setBusy(false);
    if (!res) return;
    if ((res.rejected ?? 0) > 0) {
      const details = (res.rejected_details as Array<{ reason?: string }> | undefined)?.[0]?.reason;
      toast.error(t("reports.form.rejected"), { description: details });
      return;
    }
    toast.success(t("reports.form.ok"));
    onOpenChange(false);
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <form onSubmit={submit} className="mx-auto flex w-full max-w-xl flex-col overflow-y-auto">
          <DrawerHeader>
            <DrawerTitle>{t("reports.new")}</DrawerTitle>
            <DrawerDescription>{t("reports.subtitle")}</DrawerDescription>
          </DrawerHeader>
          <FieldGroup className="px-4">
            <Field>
              <FieldLabel htmlFor="rp-text">{t("reports.form.text")}</FieldLabel>
              <Textarea
                id="rp-text"
                rows={3}
                required
                maxLength={2000}
                value={text}
                placeholder={t("reports.form.textPh")}
                onChange={(e) => setText(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel>{t("reports.form.channel")}</FieldLabel>
              <ToggleGroup
                type="single"
                variant="outline"
                value={channel}
                onValueChange={(v) => v && setChannel(v)}
                className="flex-wrap"
              >
                {Object.keys(CHANNEL_ICON).map((c) => {
                  const Icon = CHANNEL_ICON[c];
                  return (
                    <ToggleGroupItem key={c} value={c}>
                      <Icon />
                      {t(`channel.${c}` as TKey)}
                    </ToggleGroupItem>
                  );
                })}
              </ToggleGroup>
            </Field>
            <Field>
              <FieldLabel>{t("reports.form.language")}</FieldLabel>
              <ToggleGroup type="single" variant="outline" value={language} onValueChange={(v) => v && setLanguage(v)}>
                {["bn", "en", "mixed"].map((l) => (
                  <ToggleGroupItem key={l} value={l}>
                    {t(`lang.${l}` as TKey)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="rp-landmark">{t("reports.form.landmark")}</FieldLabel>
                <Input
                  id="rp-landmark"
                  value={landmark}
                  placeholder={t("reports.form.landmarkPh")}
                  onChange={(e) => setLandmark(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="rp-dma">{t("reports.form.area")}</FieldLabel>
                <Select value={dma} onValueChange={setDma}>
                  <SelectTrigger id="rp-dma" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="unknown">{t("reports.form.unknownArea")}</SelectItem>
                      {dmas.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </div>
          </FieldGroup>
          <DrawerFooter className="flex-row justify-end">
            <DrawerClose asChild>
              <Button type="button" variant="outline">
                {t("common.cancel")}
              </Button>
            </DrawerClose>
            <Button type="submit" disabled={!text.trim() || busy}>
              {busy ? <Spinner data-icon="inline-start" /> : <SendIcon data-icon="inline-start" />}
              {t("reports.form.submit")}
            </Button>
          </DrawerFooter>
        </form>
      </DrawerContent>
    </Drawer>
  );
}
