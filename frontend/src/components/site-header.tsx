"use client";

import Link from "next/link";
import { useTheme } from "next-themes";
import {
  BookOpenIcon,
  CircleHelpIcon,
  ClockIcon,
  KeyRoundIcon,
  LanguagesIcon,
  LogOutIcon,
  MapPinnedIcon,
  MoonIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  SunIcon,
} from "lucide-react";

import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { emitRefresh, useApi } from "@/hooks/use-api";
import { useAuth } from "@/components/auth-provider";
import { useTour } from "@/components/product-tour";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export function SiteHeader() {
  const { t, lang, setLang, date } = useI18n();
  const { resolvedTheme, setTheme } = useTheme();
  const { role, authRequired, openLogin, logout } = useAuth();
  const { start } = useTour();
  const health = useApi(() => api.health(), [], 20000);
  const clock = useApi(() => api.crews(), [], 60000);

  const status = health.error ? "offline" : health.data?.status ?? "loading";
  const dot =
    status === "ok" ? "bg-success" : status === "degraded" ? "bg-warning" : status === "loading" ? "bg-muted-foreground" : "bg-destructive";
  const statusText =
    status === "ok"
      ? t("status.ok")
      : status === "degraded"
        ? t("status.degraded")
        : status === "loading"
          ? t("status.loading")
          : t("status.offline");

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/70 md:px-4">
      <SidebarTrigger />
      <Separator orientation="vertical" className="mx-1 data-[orientation=vertical]:h-5" />

      <HoverCard openDelay={150}>
        <HoverCardTrigger asChild>
          <button
            type="button"
            className="flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium"
            data-tour="status"
          >
            <span className="relative flex size-2">
              {status === "ok" && <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />}
              <span className={cn("relative inline-flex size-2 rounded-full", dot)} />
            </span>
            <span className="hidden sm:inline">{statusText}</span>
          </button>
        </HoverCardTrigger>
        <HoverCardContent className="w-72" align="start">
          <div className="flex flex-col gap-2 text-sm">
            <div className="font-medium">{statusText}</div>
            {health.data && (
              <>
                <div className="flex justify-between text-muted-foreground">
                  <span>{t("sys.db")}</span>
                  <span>{health.data.database.connected ? t("sys.connected") : t("sys.disconnected")}</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>{t("sys.policy")}</span>
                  <span className="font-mono text-xs">{health.data.policy_version}</span>
                </div>
                {health.data.active_scenarios.length > 0 && (
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>{t("dash.scenarioActive")}</span>
                    <span className="flex gap-1">
                      {health.data.active_scenarios.map((s) => (
                        <Badge key={s} variant="secondary">
                          {s}
                        </Badge>
                      ))}
                    </span>
                  </div>
                )}
              </>
            )}
            {health.error && <div className="text-xs text-muted-foreground">{t("common.serverHint")}</div>}
          </div>
        </HoverCardContent>
      </HoverCard>

      <div className="hidden items-center gap-1.5 text-xs text-muted-foreground lg:flex">
        <ClockIcon className="size-3.5" />
        <span>{t("header.clock")}:</span>
        <span className="font-medium text-foreground">{date(clock.data?.reference_clock_utc)}</span>
      </div>

      <div className="ml-auto flex items-center gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" onClick={() => emitRefresh()} aria-label={t("header.refresh")}>
              <RefreshCwIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t("header.refresh")}</TooltipContent>
        </Tooltip>

        <Button
          variant="outline"
          size="sm"
          data-tour="lang"
          onClick={() => setLang(lang === "bn" ? "en" : "bn")}
        >
          <LanguagesIcon data-icon="inline-start" />
          {t("header.lang")}
        </Button>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              aria-label={t("header.theme")}
            >
              <SunIcon className="hidden dark:block" />
              <MoonIcon className="dark:hidden" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t("header.theme")}</TooltipContent>
        </Tooltip>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" data-tour="help" aria-label={t("header.tour")}>
              <CircleHelpIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={() => start()}>
                <MapPinnedIcon />
                {t("header.tour")}
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/guide">
                  <BookOpenIcon />
                  {t("nav.guide")}
                </Link>
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        {role ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary" size="sm" data-tour="auth">
                <ShieldCheckIcon data-icon="inline-start" />
                {role === "admin" ? t("auth.role.admin") : t("auth.role.operator")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>{t("auth.title")}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem onSelect={() => openLogin()}>
                  <KeyRoundIcon />
                  {t("auth.key")}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => logout()}>
                  <LogOutIcon />
                  {t("auth.logout")}
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Button size="sm" data-tour="auth" onClick={openLogin} disabled={!authRequired}>
            <KeyRoundIcon data-icon="inline-start" />
            <span className="hidden sm:inline">{authRequired ? t("header.unlock") : t("auth.noAuth")}</span>
          </Button>
        )}
      </div>
    </header>
  );
}
