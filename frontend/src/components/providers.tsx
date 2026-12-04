"use client";

import { usePathname } from "next/navigation";
import { ThemeProvider } from "next-themes";

import { I18nProvider } from "@/lib/i18n";
import { AppSidebar } from "@/components/app-sidebar";
import { AuthProvider } from "@/components/auth-provider";
import { TourProvider } from "@/components/product-tour";
import { SiteHeader } from "@/components/site-header";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";

function AnimatedMain({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <main
      key={pathname}
      className="animate-nf-fade-up mx-auto flex w-full max-w-7xl min-w-0 flex-1 flex-col gap-5 p-3.5 sm:gap-6 sm:p-5 md:p-6 lg:p-8"
    >
      {children}
    </main>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      <I18nProvider>
        <TooltipProvider delayDuration={200}>
          <AuthProvider>
            <TourProvider>
              <SidebarProvider>
                <AppSidebar />
                <SidebarInset className="min-w-0 bg-[radial-gradient(ellipse_at_top_right,oklch(0.58_0.16_240/0.04),transparent_55%)]">
                  <SiteHeader />
                  <AnimatedMain>{children}</AnimatedMain>
                </SidebarInset>
              </SidebarProvider>
            </TourProvider>
          </AuthProvider>
          <Toaster richColors position="top-center" />
        </TooltipProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
