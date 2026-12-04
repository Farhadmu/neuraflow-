"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpenIcon,
  DropletsIcon,
  FlaskConicalIcon,
  FolderKanbanIcon,
  LayoutDashboardIcon,
  LineChartIcon,
  MapIcon,
  MegaphoneIcon,
  ServerCogIcon,
} from "lucide-react";

import { useI18n, type TKey } from "@/lib/i18n";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";

type NavItem = { href: string; key: TKey; icon: React.ComponentType };

const MAIN: NavItem[] = [
  { href: "/", key: "nav.dashboard", icon: LayoutDashboardIcon },
  { href: "/map", key: "nav.map", icon: MapIcon },
  { href: "/areas", key: "nav.areas", icon: LineChartIcon },
  { href: "/cases", key: "nav.cases", icon: FolderKanbanIcon },
  { href: "/reports", key: "nav.reports", icon: MegaphoneIcon },
];

const MORE: NavItem[] = [
  { href: "/scenarios", key: "nav.scenarios", icon: FlaskConicalIcon },
  { href: "/system", key: "nav.system", icon: ServerCogIcon },
  { href: "/guide", key: "nav.guide", icon: BookOpenIcon },
];

export function AppSidebar() {
  const { t } = useI18n();
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();

  const renderItems = (items: NavItem[]) =>
    items.map((item) => {
      const Icon = item.icon;
      const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
      return (
        <SidebarMenuItem key={item.href}>
          <SidebarMenuButton
            asChild
            isActive={active}
            tooltip={t(item.key)}
            size="lg"
            className="group/nav relative h-10 transition-all duration-150 data-[active=true]:bg-primary/10 data-[active=true]:font-semibold data-[active=true]:text-primary"
          >
            <Link href={item.href} onClick={() => setOpenMobile(false)}>
              {active && (
                <span className="absolute inset-y-1.5 left-0 w-1 rounded-r-full bg-primary group-data-[collapsible=icon]:hidden" />
              )}
              <Icon />
              <span>{t(item.key)}</span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      );
    });

  return (
    <Sidebar collapsible="icon" data-tour="nav">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <Link href="/">
                <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <DropletsIcon className="size-4" />
                </div>
                <div className="grid flex-1 text-left leading-tight">
                  <span className="truncate font-semibold">{t("app.name")}</span>
                  <span className="truncate text-xs text-muted-foreground">{t("app.tagline")}</span>
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>{t("nav.group.main")}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>{renderItems(MAIN)}</SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>{t("nav.group.more")}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>{renderItems(MORE)}</SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <p className="px-2 pb-1 text-[11px] leading-snug text-muted-foreground group-data-[collapsible=icon]:hidden">
          NeuraHack 2026 · {t("guide.safetyDesc")}
        </p>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
