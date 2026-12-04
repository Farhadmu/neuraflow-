"use client";

import { AlertTriangleIcon, CircleCheckIcon, CircleDotIcon, WifiOffIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { patternInfo, scoreLevel, type Tone } from "@/lib/labels";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export const TONE_BADGE: Record<Tone, string> = {
  critical: "bg-destructive/12 text-destructive border-destructive/25",
  high: "bg-[oklch(0.7_0.17_50/0.14)] text-[oklch(0.55_0.17_50)] dark:text-[oklch(0.78_0.15_55)] border-[oklch(0.7_0.17_50/0.3)]",
  medium: "bg-warning/18 text-warning-foreground dark:text-warning border-warning/35",
  low: "bg-success/12 text-success border-success/25",
  info: "bg-info/12 text-info border-info/25",
  muted: "bg-muted text-muted-foreground border-border",
};

export const LEVEL_BAR: Record<"critical" | "high" | "medium" | "low", string> = {
  critical: "bg-destructive",
  high: "bg-[oklch(0.7_0.17_50)]",
  medium: "bg-warning",
  low: "bg-success",
};

export function LevelBadge({ score, className }: { score: number; className?: string }) {
  const { t } = useI18n();
  const lvl = scoreLevel(score);
  return (
    <Badge variant="outline" className={cn(TONE_BADGE[lvl], className)}>
      <CircleDotIcon data-icon="inline-start" />
      {t(`level.${lvl}`)}
    </Badge>
  );
}

export function PatternBadge({ pattern, className }: { pattern: string; className?: string }) {
  const { lang } = useI18n();
  const info = patternInfo(pattern, lang);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="outline" className={cn(TONE_BADGE[info.tone], "cursor-help", className)}>
          {info.label}
        </Badge>
      </TooltipTrigger>
      {info.desc && <TooltipContent className="max-w-xs">{info.desc}</TooltipContent>}
    </Tooltip>
  );
}

/** Confidence as a short bar + percent — easier to read than a raw number. */
export function ConfidenceMeter({
  score,
  degraded,
  className,
}: {
  score: number;
  degraded?: boolean;
  className?: string;
}) {
  const { t, num } = useI18n();
  const pct = Math.round(score * 100);
  const tone = degraded || pct < 50 ? "bg-destructive" : pct < 72 ? "bg-warning" : "bg-success";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className={cn("flex min-w-20 items-center gap-2 sm:min-w-24", className)}>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted/80">
            <div
              className={cn("h-full rounded-full transition-all duration-700 ease-out", tone)}
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">{num(pct)}%</span>
          {degraded && <WifiOffIcon className="size-3.5 text-destructive" />}
        </div>
      </TooltipTrigger>
      <TooltipContent>
        {t("common.confidence")}: {num(pct)}%{degraded ? ` · ${t("detail.degraded")}` : ""}
      </TooltipContent>
    </Tooltip>
  );
}

const CASE_TONE: Record<string, Tone> = {
  open: "medium",
  acknowledged: "info",
  assigned: "info",
  in_progress: "high",
  escalated: "critical",
  closed: "low",
};

export function CaseStatusBadge({ status, className }: { status: string; className?: string }) {
  const { tx } = useI18n();
  return (
    <Badge variant="outline" className={cn(TONE_BADGE[CASE_TONE[status] ?? "muted"], className)}>
      {tx(`cstatus.${status}`, status)}
    </Badge>
  );
}

export function SensorBadge({ status }: { status: string }) {
  const { tx } = useI18n();
  const tone: Tone = status === "live" ? "low" : status === "stale" ? "medium" : "critical";
  const Icon = status === "live" ? CircleCheckIcon : status === "stale" ? AlertTriangleIcon : WifiOffIcon;
  return (
    <Badge variant="outline" className={TONE_BADGE[tone]}>
      <Icon data-icon="inline-start" />
      {tx(`sensor.${status}`, status)}
    </Badge>
  );
}

/** Big round score used on hero cards. */
export function ScoreRing({ score, size = 88 }: { score: number; size?: number }) {
  const { num } = useI18n();
  const lvl = scoreLevel(score);
  const color = {
    critical: "var(--destructive)",
    high: "oklch(0.7 0.17 50)",
    medium: "var(--warning)",
    low: "var(--success)",
  }[lvl];
  const r = 42;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, score));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg
        viewBox="0 0 100 100"
        className="size-full -rotate-90"
        style={{ filter: `drop-shadow(0 0 6px color-mix(in oklch, ${color} 28%, transparent))` }}
      >
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--muted)" strokeWidth="9" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (pct / 100) * c}
          style={{ transition: "stroke-dashoffset 0.9s cubic-bezier(0.22, 1, 0.36, 1)" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-bold tabular-nums leading-none">{num(score, 0)}</span>
        <span className="text-[10px] text-muted-foreground">/ {num(100)}</span>
      </div>
    </div>
  );
}
