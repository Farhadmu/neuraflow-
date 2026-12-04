"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { BuildingIcon, MapIcon, MegaphoneIcon } from "lucide-react";

import { api } from "@/lib/api";
import { useI18n, type TKey } from "@/lib/i18n";
import { LEVEL_HEX, scoreLevel } from "@/lib/labels";
import type { PriorityQueueItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useApi } from "@/hooks/use-api";
import { LEVEL_BAR, PatternBadge } from "@/components/badges";
import { DmaDetailSheet } from "@/components/dma-detail-sheet";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/states";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const DmaMap = dynamic(() => import("@/components/dma-map"), {
  ssr: false,
  loading: () => <Skeleton className="size-full min-h-[420px]" />,
});

export default function MapPage() {
  const { t, num } = useI18n();
  const dmas = useApi(() => api.dmas(), []);
  const queue = useApi(() => api.queue(), [], 60000);
  const reports = useApi(() => api.reports(), []);
  const [layers, setLayers] = React.useState<string[]>(["sites", "reports"]);
  const [selected, setSelected] = React.useState<PriorityQueueItem | null>(null);

  const select = (dmaId: string) => {
    const q = queue.data?.queue.find((x) => x.dma_id === dmaId);
    if (q) setSelected(q);
  };

  const err = dmas.error || queue.error;
  if (err && !dmas.data) return <ErrorState error={err} onRetry={() => dmas.refresh()} />;
  const items = queue.data?.queue ?? [];

  return (
    <>
      <PageHeader
        icon={MapIcon}
        title={t("map.title")}
        subtitle={t("map.subtitle")}
        actions={
          <ToggleGroup type="multiple" variant="outline" value={layers} onValueChange={setLayers}>
            <ToggleGroupItem value="sites" aria-label={t("map.sites")}>
              <BuildingIcon />
              {t("map.sites")}
            </ToggleGroupItem>
            <ToggleGroupItem value="reports" aria-label={t("map.reports")}>
              <MegaphoneIcon />
              {t("map.reports")}
            </ToggleGroupItem>
          </ToggleGroup>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <Card className="min-w-0 overflow-hidden p-0">
          <div className="relative isolate z-0 h-[62vh] min-h-[540px] w-full lg:h-full">
            {dmas.data && queue.data ? (
              <DmaMap
                dmas={dmas.data.dmas}
                queue={items}
                reports={reports.data?.reports ?? []}
                showSites={layers.includes("sites")}
                showReports={layers.includes("reports")}
                onSelect={select}
              />
            ) : (
              <Skeleton className="size-full" />
            )}
            <div className="pointer-events-none absolute bottom-3 left-3 z-[500] flex flex-col gap-1 rounded-lg border bg-background/90 p-3 text-xs shadow-sm backdrop-blur">
              <span className="font-medium">{t("map.legend")}</span>
              {(["critical", "high", "medium", "low"] as const).map((l) => (
                <span key={l} className="flex items-center gap-2">
                  <span className="size-3 rounded-sm" style={{ background: LEVEL_HEX[l] }} />
                  {t(`level.${l}` as TKey)}
                </span>
              ))}
              <span className="flex items-center gap-2">
                <span className="size-3 rounded-full bg-[#7c3aed]" />
                {t("map.sites")}
              </span>
              <span className="flex items-center gap-2">
                <span className="size-3 rounded-full bg-[#0ea5e9]" />
                {t("map.reports")}
              </span>
            </div>
          </div>
        </Card>

        <Card className="h-fit min-w-0">
          <CardHeader>
            <CardTitle>{t("dash.queue.title")}</CardTitle>
            <CardDescription>{t("dash.queue.desc")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-1 px-2">
            {items.map((x) => (
              <button
                key={x.dma_id}
                type="button"
                onClick={() => setSelected(x)}
                className="flex items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-muted"
              >
                <span
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white",
                    LEVEL_BAR[scoreLevel(x.priority_score)]
                  )}
                >
                  {num(x.rank)}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="truncate text-sm font-medium">{x.dma_name}</span>
                  <PatternBadge pattern={x.pattern_type} />
                </span>
                <span className="text-sm font-semibold tabular-nums">{num(x.priority_score, 0)}</span>
              </button>
            ))}
          </CardContent>
        </Card>
      </div>

      <DmaDetailSheet item={selected} open={!!selected} onOpenChange={(o) => !o && setSelected(null)} />
    </>
  );
}
