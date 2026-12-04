"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeftIcon, ArrowRightIcon, DropletsIcon, PartyPopperIcon, XIcon } from "lucide-react";

import { useI18n, type TKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";

type Step = { target?: string; title: TKey; body: TKey };

const STEPS: Step[] = [
  { title: "tour.welcome", body: "tour.welcomeD" },
  { target: "nav", title: "tour.nav", body: "tour.navD" },
  { target: "top", title: "tour.top", body: "tour.topD" },
  { target: "kpi", title: "tour.kpi", body: "tour.kpiD" },
  { target: "chart", title: "tour.chart", body: "tour.chartD" },
  { target: "queue", title: "tour.queue", body: "tour.queueD" },
  { target: "lang", title: "tour.lang", body: "tour.langD" },
  { target: "auth", title: "tour.auth", body: "tour.authD" },
  { target: "help", title: "tour.help", body: "tour.helpD" },
  { title: "tour.done", body: "tour.doneD" },
];

const DONE_KEY = "neuraflow_tour_done_v1";

type TourCtx = { start: () => void; active: boolean };
const Ctx = React.createContext<TourCtx>({ start: () => undefined, active: false });

export function useTour() {
  return React.useContext(Ctx);
}

type Rect = { top: number; left: number; width: number; height: number };

function findTarget(name?: string): HTMLElement | null {
  if (!name) return null;
  const els = Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`));
  // Pick the first visible one (the sidebar renders differently on mobile).
  return (
    els.find((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }) ?? null
  );
}

export function TourProvider({ children }: { children: React.ReactNode }) {
  const [active, setActive] = React.useState(false);
  const [index, setIndex] = React.useState(0);
  const router = useRouter();
  const pathname = usePathname();

  const start = React.useCallback(() => {
    if (pathname !== "/") router.push("/");
    setIndex(0);
    setActive(true);
  }, [pathname, router]);

  const finish = React.useCallback(() => {
    setActive(false);
    window.localStorage.setItem(DONE_KEY, "1");
  }, []);

  // Auto-start once for first-time visitors on the dashboard.
  React.useEffect(() => {
    if (pathname !== "/" || window.localStorage.getItem(DONE_KEY)) return;
    const id = setTimeout(() => setActive(true), 1400);
    return () => clearTimeout(id);
  }, [pathname]);

  return (
    <Ctx.Provider value={{ start, active }}>
      {children}
      {active && <TourOverlay index={index} setIndex={setIndex} onClose={finish} />}
    </Ctx.Provider>
  );
}

function TourOverlay({
  index,
  setIndex,
  onClose,
}: {
  index: number;
  setIndex: (n: number) => void;
  onClose: () => void;
}) {
  const { t, num } = useI18n();
  const step = STEPS[index];
  const [rect, setRect] = React.useState<Rect | null>(null);
  const [vp, setVp] = React.useState({ w: 1200, h: 800 });
  const cardRef = React.useRef<HTMLDivElement>(null);
  const [cardH, setCardH] = React.useState(220);
  const isLast = index === STEPS.length - 1;

  const measure = React.useCallback(() => {
    setVp({ w: window.innerWidth, h: window.innerHeight });
    const el = findTarget(step.target);
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    const pad = 6;
    setRect({ top: r.top - pad, left: r.left - pad, width: r.width + pad * 2, height: r.height + pad * 2 });
  }, [step.target]);

  React.useEffect(() => {
    const el = findTarget(step.target);
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.top < 60 || r.bottom > window.innerHeight - 40) el.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    measure();
    // Re-measure after smooth scroll and late-loading content.
    const timers = [120, 400, 900].map((ms) => setTimeout(measure, ms));
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [measure, step.target]);

  React.useLayoutEffect(() => {
    if (cardRef.current) setCardH(cardRef.current.offsetHeight);
  }, [index, rect]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") {
        if (isLast) onClose();
        else setIndex(index + 1);
      }
      if (e.key === "ArrowLeft" && index > 0) setIndex(index - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, isLast, onClose, setIndex]);

  const cardW = Math.min(360, vp.w - 24);
  let cardStyle: React.CSSProperties;
  if (rect) {
    const spaceBelow = vp.h - (rect.top + rect.height);
    const placeBelow = spaceBelow > cardH + 24 || rect.top < cardH + 24;
    const placeRight = rect.height > vp.h * 0.6 && rect.left + rect.width + cardW + 24 < vp.w;
    if (placeRight) {
      cardStyle = {
        top: Math.min(Math.max(12, rect.top + 40), vp.h - cardH - 12),
        left: rect.left + rect.width + 16,
        width: cardW,
      };
    } else {
      const top = placeBelow ? rect.top + rect.height + 12 : rect.top - cardH - 12;
      cardStyle = {
        top: Math.min(Math.max(12, top), vp.h - cardH - 12),
        left: Math.min(Math.max(12, rect.left), vp.w - cardW - 12),
        width: cardW,
      };
    }
  } else {
    cardStyle = { top: Math.max(12, vp.h / 2 - cardH / 2), left: vp.w / 2 - cardW / 2, width: cardW };
  }

  const Icon = isLast ? PartyPopperIcon : DropletsIcon;

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {rect ? (
        <div
          className="tour-spotlight pointer-events-none fixed rounded-xl ring-2 ring-primary"
          style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
        />
      ) : (
        <div className="fixed inset-0 bg-[oklch(0.15_0.03_250/0.6)] backdrop-blur-[2px]" />
      )}
      {/* click-catcher so the page underneath isn't interactive mid-tour */}
      <div className="fixed inset-0" onClick={(e) => e.stopPropagation()} />

      <div
        ref={cardRef}
        className="fixed flex flex-col gap-4 rounded-2xl border bg-popover p-5 text-popover-foreground shadow-2xl transition-all duration-300 animate-in fade-in-0 zoom-in-95"
        style={cardStyle}
      >
        <div className="flex items-start gap-3">
          {!rect && (
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
              <Icon className="size-5" />
            </div>
          )}
          <div className="flex flex-1 flex-col gap-1.5">
            <span className="text-xs font-medium text-primary">
              {t("tour.step")} {num(index + 1)} {t("tour.of")} {num(STEPS.length)}
            </span>
            <h2 id="tour-title" className="text-base font-semibold leading-snug">
              {t(step.title)}
            </h2>
            <p className="text-sm text-muted-foreground">{t(step.body)}</p>
          </div>
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t("common.skip")}>
            <XIcon />
          </Button>
        </div>

        <div className="flex gap-1">
          {STEPS.map((_, i) => (
            <span
              key={i}
              className={cn("h-1 flex-1 rounded-full transition-colors", i <= index ? "bg-primary" : "bg-muted")}
            />
          ))}
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="hidden items-center gap-1 text-[11px] text-muted-foreground sm:flex">
            <Kbd>←</Kbd>
            <Kbd>→</Kbd>
            <Kbd>Esc</Kbd>
          </span>
          <div className="ml-auto flex gap-2">
            {index === 0 ? (
              <Button variant="ghost" size="sm" onClick={onClose}>
                {t("common.skip")}
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setIndex(index - 1)}>
                <ArrowLeftIcon data-icon="inline-start" />
                {t("common.back")}
              </Button>
            )}
            <Button size="sm" onClick={() => (isLast ? onClose() : setIndex(index + 1))}>
              {index === 0 ? t("tour.start") : isLast ? t("common.done") : t("common.next")}
              {!isLast && <ArrowRightIcon data-icon="inline-end" />}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
