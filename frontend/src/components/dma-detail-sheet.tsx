"use client";

import * as React from "react";
import Link from "next/link";
import { Bar, BarChart, Cell, LabelList, XAxis, YAxis } from "recharts";
import {
  ActivityIcon,
  AlertTriangleIcon,
  BotOffIcon,
  CheckCircle2Icon,
  ClipboardListIcon,
  CopyIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  GaugeIcon,
  HandIcon,
  MessageSquareTextIcon,
  MoonIcon,
  ScaleIcon,
  ShieldAlertIcon,
  TruckIcon,
  UserCheckIcon,
  UsersIcon,
  Volume2Icon,
  WifiOffIcon,
  XCircleIcon,
} from "lucide-react";
import { toast } from "sonner";

import type { PriorityQueueItem, RoleKey, RoleOutput } from "@/lib/types";
import { useI18n, type TKey } from "@/lib/i18n";
import { actionLabel, blockReasonLabel, classLabel, crewTypeLabel, patternInfo } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { CaseStatusBadge, ConfidenceMeter, LevelBadge, PatternBadge, ScoreRing } from "@/components/badges";
import { CreateCaseDialog } from "@/components/create-case-dialog";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const ROLE_ICONS: Record<RoleKey, React.ComponentType<{ className?: string }>> = {
  role1_temporal: MoonIcon,
  role2_hydraulic: GaugeIcon,
  role3_nlp: MessageSquareTextIcon,
  role4_impact: ScaleIcon,
};

const FACTOR_ORDER = [
  "nrw_uplift",
  "temporal_anomaly_role1",
  "hydraulic_stress_role2",
  "critical_sites",
  "citizen_reports_role3",
  "sla_and_population",
  "crew_capacity_scarcity",
];

type CrewEval = {
  crew_id: string;
  eligible: boolean;
  active_jobs?: number;
  remaining_capacity?: number;
  blocked_reasons?: string[];
};

type RecommendedCrew = {
  crew_id: string;
  crew_name: string;
  crew_type: string;
  base_zone_code?: string;
  remaining_capacity?: number;
  max_jobs_per_shift?: number;
  zone_match?: boolean;
};

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

export function DmaDetailSheet({
  item,
  open,
  onOpenChange,
}: {
  item: PriorityQueueItem | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { t, lang, num: fmt } = useI18n();
  const [caseOpen, setCaseOpen] = React.useState(false);
  const [tab, setTab] = React.useState("summary");

  React.useEffect(() => {
    if (open) setTab("summary");
  }, [open, item?.dma_id]);

  if (!item) return null;

  const pattern = patternInfo(item.pattern_type, lang);
  const r1 = item.roles.role1_temporal;
  const r4 = item.roles.role4_impact;
  const nightPct = num(r1?.contributing_signals?.night_flow_pct_vs_baseline);
  const loss = num(r1?.contributing_signals?.apparent_loss_kl);
  const factors = (r4?.contributing_signals?.factor_contributions || {}) as Record<string, number>;
  const factorData = FACTOR_ORDER.filter((k) => k in factors).map((k) => ({
    key: k,
    label: t(`factor.${k}` as TKey),
    value: Number(factors[k]) || 0,
  }));
  const factorSum = factorData.reduce((a, d) => a + d.value, 0);
  const recommended = r4?.details?.recommended_crew as RecommendedCrew | undefined;
  const crewEval = (r4?.details?.crew_evaluation || []) as CrewEval[];
  const requiredTypes = (r4?.details?.required_crew_types || []) as string[];
  const population = num(r4?.contributing_signals?.population_est);
  const nrwBand = r4?.contributing_signals?.nrw_band_kl_day as string | undefined;

  const copyAlert = async () => {
    try {
      await navigator.clipboard.writeText(item.bangla_alert);
      toast.success(t("detail.copied"));
    } catch {
      /* clipboard can be blocked; ignore */
    }
  };

  const speakAlert = () => {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(item.bangla_alert);
    u.lang = "bn-BD";
    u.rate = 0.95;
    window.speechSynthesis.speak(u);
  };

  const chartConfig = { value: { label: t("common.score"), color: "var(--chart-1)" } } satisfies ChartConfig;

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl">
          <SheetHeader className="border-b p-5 pr-12">
            <div className="flex items-start gap-4">
              <ScoreRing score={item.priority_score} size={76} />
              <div className="flex min-w-0 flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">#{fmt(item.rank)}</Badge>
                  <LevelBadge score={item.priority_score} />
                  <PatternBadge pattern={item.pattern_type} />
                </div>
                <SheetTitle className="text-xl">{item.dma_name}</SheetTitle>
                <SheetDescription className="font-mono text-xs">
                  {item.dma_id} · {item.zone_code}
                  {population ? ` · ${fmt(population)} ${t("common.people")}` : ""}
                </SheetDescription>
              </div>
            </div>
          </SheetHeader>

          <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col gap-0">
            <div className="border-b px-5 py-3">
              <TabsList className="w-full overflow-x-auto">
                <TabsTrigger value="summary">{t("detail.summary")}</TabsTrigger>
                <TabsTrigger value="evidence">{t("detail.evidence")}</TabsTrigger>
                <TabsTrigger value="score">{t("detail.score")}</TabsTrigger>
                <TabsTrigger value="crew">{t("detail.crew")}</TabsTrigger>
              </TabsList>
            </div>

            <ScrollArea className="min-h-0 flex-1">
              <div className="p-5">
                {/* SUMMARY */}
                <TabsContent value="summary" className="flex flex-col gap-4">
                  <Card className="border-primary/30 bg-primary/5">
                    <CardHeader>
                      <CardDescription className="flex items-center gap-1.5 font-medium text-primary">
                        <HandIcon className="size-4" />
                        {t("dash.whatToDo")}
                      </CardDescription>
                      <CardTitle className="text-lg leading-snug">
                        {actionLabel(item.recommended_next_action, lang, item.next_step_label)}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="text-sm text-muted-foreground">{pattern.desc}</CardContent>
                  </Card>

                  <div className="flex flex-wrap gap-2">
                    {item.review_required && (
                      <Badge variant="outline" className="border-warning/40 bg-warning/15">
                        <UserCheckIcon data-icon="inline-start" />
                        {t("detail.reviewNeeded")}
                      </Badge>
                    )}
                    {!item.auto_dispatch_allowed && (
                      <Badge variant="outline">
                        <BotOffIcon data-icon="inline-start" />
                        {t("detail.noAuto")}
                      </Badge>
                    )}
                    {item.degraded_mode && (
                      <Badge variant="destructive">
                        <WifiOffIcon data-icon="inline-start" />
                        {t("detail.degraded")}
                      </Badge>
                    )}
                    {item.case_summary && <CaseStatusBadge status={item.case_summary.status} />}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <MiniStat
                      icon={MoonIcon}
                      label={t("detail.nightFlow")}
                      value={nightPct !== undefined ? `${nightPct > 0 ? "+" : ""}${fmt(nightPct, 1)}%` : "—"}
                      hint={t("detail.vsBaseline")}
                      bad={nightPct !== undefined && nightPct > 15}
                    />
                    <MiniStat
                      icon={ActivityIcon}
                      label={t("detail.apparentLoss")}
                      value={loss !== undefined ? `${fmt(loss, 0)} kL` : "—"}
                      hint={nrwBand ? `${nrwBand} kL/${lang === "bn" ? "দিন" : "day"}` : undefined}
                      bad={loss !== undefined && loss > 50}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
                    <span className="text-sm font-medium">{t("common.confidence")}</span>
                    <ConfidenceMeter score={item.confidence_score} degraded={item.degraded_mode} className="max-w-56 flex-1" />
                  </div>

                  {item.human_decision_needed && (
                    <Alert>
                      <UserCheckIcon />
                      <AlertTitle>{t("detail.humanDecision")}</AlertTitle>
                      <AlertDescription>{item.human_decision_needed}</AlertDescription>
                    </Alert>
                  )}

                  {item.caveats.length > 0 && (
                    <Alert variant="destructive">
                      <AlertTriangleIcon />
                      <AlertTitle>{t("detail.caveats")}</AlertTitle>
                      <AlertDescription>
                        <ul className="list-disc pl-4">
                          {item.caveats.map((c, i) => (
                            <li key={i}>{c}</li>
                          ))}
                        </ul>
                      </AlertDescription>
                    </Alert>
                  )}

                  {item.signal_disagreements.length > 0 && (
                    <Alert>
                      <ShieldAlertIcon />
                      <AlertTitle>{t("detail.disagreements")}</AlertTitle>
                      <AlertDescription>
                        <ul className="list-disc pl-4">
                          {item.signal_disagreements.map((c, i) => (
                            <li key={i}>{c}</li>
                          ))}
                        </ul>
                      </AlertDescription>
                    </Alert>
                  )}

                  {item.bangla_alert && (
                    <Card size="sm">
                      <CardHeader>
                        <CardTitle className="flex items-center justify-between gap-2 text-sm">
                          {t("detail.banglaAlert")}
                          <span className="flex gap-1">
                            <Button size="icon-sm" variant="ghost" onClick={speakAlert} aria-label={t("detail.listen")}>
                              <Volume2Icon />
                            </Button>
                            <Button size="icon-sm" variant="ghost" onClick={copyAlert} aria-label={t("detail.copy")}>
                              <CopyIcon />
                            </Button>
                          </span>
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="text-sm leading-relaxed" lang="bn">
                        {item.bangla_alert}
                      </CardContent>
                    </Card>
                  )}
                </TabsContent>

                {/* EVIDENCE */}
                <TabsContent value="evidence" className="flex flex-col gap-4">
                  <div>
                    <h3 className="font-medium">{t("detail.roles")}</h3>
                    <p className="text-sm text-muted-foreground">{t("detail.rolesDesc")}</p>
                  </div>
                  <Accordion type="multiple" defaultValue={["role1_temporal"]} className="rounded-lg border">
                    {(Object.keys(ROLE_ICONS) as RoleKey[]).map((key) => (
                      <RoleRow key={key} roleKey={key} role={item.roles[key]} />
                    ))}
                  </Accordion>

                  {item.alternatives_considered.length > 0 && (
                    <Card size="sm">
                      <CardHeader>
                        <CardTitle className="text-sm">{t("detail.alternatives")}</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <ul className="flex flex-col gap-2 text-sm text-muted-foreground">
                          {item.alternatives_considered.map((a, i) => (
                            <li key={i} className="flex gap-2">
                              <XCircleIcon className="mt-0.5 size-4 shrink-0" />
                              {a}
                            </li>
                          ))}
                        </ul>
                      </CardContent>
                    </Card>
                  )}

                  {item.limitations.length > 0 && (
                    <Card size="sm">
                      <CardHeader>
                        <CardTitle className="text-sm">{t("detail.limitations")}</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <ul className="list-disc pl-4 text-sm text-muted-foreground">
                          {Array.from(new Set(item.limitations)).map((a, i) => (
                            <li key={i}>{a}</li>
                          ))}
                        </ul>
                      </CardContent>
                    </Card>
                  )}
                </TabsContent>

                {/* SCORE */}
                <TabsContent value="score" className="flex flex-col gap-4">
                  <div>
                    <h3 className="font-medium">{t("detail.factors")}</h3>
                    <p className="text-sm text-muted-foreground">{t("detail.factorsDesc")}</p>
                  </div>
                  {factorData.length > 0 ? (
                    <ChartContainer config={chartConfig} className="aspect-auto h-72 w-full">
                      <BarChart data={factorData} layout="vertical" margin={{ left: 8, right: 40 }}>
                        <XAxis type="number" hide domain={[0, 30]} />
                        <YAxis
                          type="category"
                          dataKey="label"
                          width={112}
                          tickLine={false}
                          axisLine={false}
                          tick={{ fontSize: 12 }}
                        />
                        <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel={false} />} />
                        <Bar isAnimationActive={false} dataKey="value" radius={6} fill="var(--color-value)">
                          {factorData.map((d, i) => (
                            <Cell key={d.key} fill={`var(--chart-${(i % 5) + 1})`} />
                          ))}
                          <LabelList
                            dataKey="value"
                            position="right"
                            className="fill-foreground"
                            fontSize={12}
                            formatter={(v: unknown) => fmt(Number(v), 1)}
                          />
                        </Bar>
                      </BarChart>
                    </ChartContainer>
                  ) : (
                    <p className="text-sm text-muted-foreground">{t("common.none")}</p>
                  )}
                  <Separator />
                  {factorData.length > 0 && (
                    <div className="flex flex-col gap-1.5 text-sm">
                      <div className="flex justify-between text-muted-foreground">
                        <span>{t("detail.base")}</span>
                        <span className="tabular-nums">{fmt(factorSum, 1)}</span>
                      </div>
                      {Math.abs(item.priority_score - factorSum) >= 0.1 && (
                        <div className="flex justify-between text-muted-foreground">
                          <span>{t("detail.fusionAdj")}</span>
                          <span className="tabular-nums">
                            {item.priority_score - factorSum > 0 ? "+" : "−"}
                            {fmt(Math.abs(item.priority_score - factorSum), 1)}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="flex items-center justify-between rounded-lg bg-muted/60 p-4">
                    <span className="text-sm font-medium">{t("common.score")}</span>
                    <span className="text-2xl font-bold tabular-nums">{fmt(item.priority_score, 1)}</span>
                  </div>
                </TabsContent>

                {/* CREW */}
                <TabsContent value="crew" className="flex flex-col gap-4">
                  {requiredTypes.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="text-muted-foreground">{t("cases.recommended")}:</span>
                      {requiredTypes.map((ct) => (
                        <Badge key={ct} variant="secondary">
                          {crewTypeLabel(ct, lang)}
                        </Badge>
                      ))}
                    </div>
                  )}
                  {recommended ? (
                    <Card className="border-success/40 bg-success/5">
                      <CardHeader>
                        <CardDescription className="flex items-center gap-1.5 font-medium text-success">
                          <TruckIcon className="size-4" />
                          {t("detail.recommendedCrew")}
                        </CardDescription>
                        <CardTitle>
                          {recommended.crew_name} <span className="font-mono text-sm text-muted-foreground">({recommended.crew_id})</span>
                        </CardTitle>
                        <CardDescription>
                          {crewTypeLabel(recommended.crew_type, lang)} · {t("cases.zone")} {recommended.base_zone_code ?? "—"}
                          {recommended.remaining_capacity !== undefined &&
                            ` · ${fmt(recommended.remaining_capacity)}/${fmt(recommended.max_jobs_per_shift ?? 0)}`}
                        </CardDescription>
                      </CardHeader>
                    </Card>
                  ) : (
                    <Alert>
                      <UsersIcon />
                      <AlertTitle>{t("detail.noCrew")}</AlertTitle>
                    </Alert>
                  )}

                  {crewEval.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <h3 className="text-sm font-medium">{t("detail.crewCheck")}</h3>
                      <ItemGroup className="gap-2">
                        {crewEval.map((c) => (
                          <Item key={c.crew_id} variant="outline" size="sm">
                            <ItemMedia>
                              {c.eligible ? (
                                <CheckCircle2Icon className="size-5 text-success" />
                              ) : (
                                <XCircleIcon className="size-5 text-muted-foreground" />
                              )}
                            </ItemMedia>
                            <ItemContent>
                              <ItemTitle className="font-mono">{c.crew_id}</ItemTitle>
                              <ItemDescription>
                                {c.eligible
                                  ? t("detail.eligible")
                                  : (c.blocked_reasons || []).map((r) => blockReasonLabel(r, lang)).join(" · ")}
                              </ItemDescription>
                            </ItemContent>
                          </Item>
                        ))}
                      </ItemGroup>
                    </div>
                  )}

                  {item.open_work_orders.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <ClipboardListIcon className="size-4 text-muted-foreground" />
                      <span className="text-muted-foreground">{t("detail.workOrders")}:</span>
                      {item.open_work_orders.map((w) => (
                        <Badge key={w} variant="outline" className="font-mono">
                          {w}
                        </Badge>
                      ))}
                    </div>
                  )}
                </TabsContent>
              </div>
            </ScrollArea>
          </Tabs>

          <SheetFooter className="flex-row border-t p-4">
            {item.case_summary ? (
              <Button asChild className="flex-1">
                <Link href={`/cases?case=${encodeURIComponent(item.case_summary.case_id)}`}>
                  <FolderOpenIcon data-icon="inline-start" />
                  {t("dash.viewCase")} · {item.case_summary.case_id}
                </Link>
              </Button>
            ) : (
              <Button className="flex-1" onClick={() => setCaseOpen(true)}>
                <FolderPlusIcon data-icon="inline-start" />
                {t("dash.createCase")}
              </Button>
            )}
            <Button variant="outline" asChild>
              <Link href={`/areas?dma=${encodeURIComponent(item.dma_id)}`}>
                <ActivityIcon data-icon="inline-start" />
                {t("nav.areas")}
              </Link>
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
      <CreateCaseDialog open={caseOpen} onOpenChange={setCaseOpen} dmaId={item.dma_id} />
    </>
  );
}

function MiniStat({
  icon: Icon,
  label,
  value,
  hint,
  bad,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  hint?: string;
  bad?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border p-3">
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5" />
        {label}
      </span>
      <span className={cn("text-xl font-semibold tabular-nums", bad && "text-destructive")}>{value}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

function RoleRow({ roleKey, role }: { roleKey: RoleKey; role?: RoleOutput }) {
  const { t, lang, num } = useI18n();
  const Icon = ROLE_ICONS[roleKey];
  const available = role?.available ?? false;
  const risk = Math.round((role?.risk_score ?? 0) * 100);
  return (
    <AccordionItem value={roleKey} className="px-4">
      <AccordionTrigger className="hover:no-underline">
        <div className="flex flex-1 items-center gap-3">
          <div
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-lg",
              available ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
            )}
          >
            <Icon className="size-4" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1 text-left">
            <span className="text-sm font-medium">{t(`role.${roleKey}` as TKey)}</span>
            <span className="truncate text-xs font-normal text-muted-foreground">
              {available ? classLabel(role!.result_classification, lang) : t("detail.unavailable")}
            </span>
          </div>
          {available && (
            <div className="hidden w-28 flex-col gap-1 sm:flex">
              <span className="text-[11px] text-muted-foreground">
                {t("detail.risk")} {num(risk)}%
              </span>
              <Progress value={risk} />
            </div>
          )}
        </div>
      </AccordionTrigger>
      <AccordionContent className="flex flex-col gap-3">
        <p className="text-xs text-muted-foreground">{t(`role.${roleKey}.desc` as TKey)}</p>
        {available && role ? (
          <>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{t("common.confidence")}</span>
              <ConfidenceMeter score={role.confidence_score} className="max-w-48 flex-1" />
            </div>
            <ul className="flex flex-col gap-1.5 text-sm">
              {role.supporting_evidence.map((e, i) => (
                <li key={i} className="flex gap-2">
                  <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>{e}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <Alert>
            <WifiOffIcon />
            <AlertTitle>{t("detail.unavailable")}</AlertTitle>
            {role?.limitations?.[0] && <AlertDescription>{role.limitations[0]}</AlertDescription>}
          </Alert>
        )}
      </AccordionContent>
    </AccordionItem>
  );
}
