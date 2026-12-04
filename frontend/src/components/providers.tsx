"use client";

import { ThemeProvider } from "next-themes";

import { I18nProvider } from "@/lib/i18n";
import { AppSidebar } from "@/components/app-sidebar";
import { AuthProvider } from "@/components/auth-provider";
import { TourProvider } from "@/components/product-tour";
import { SiteHeader } from "@/components/site-header";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      <I18nProvider>
        <TooltipProvider delayDuration={200}>
          <AuthProvider>
            <TourProvider>
              <SidebarProvider>
                <AppSidebar />
                <SidebarInset>
                  <SiteHeader />
                  <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 p-4 md:p-6 lg:p-8">{children}</main>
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
