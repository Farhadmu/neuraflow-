"use client";

import Link from "next/link";
import { CompassIcon, HomeIcon } from "lucide-react";

import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";

export default function NotFound() {
  const { lang, t } = useI18n();
  return (
    <Empty className="min-h-[60vh]">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <CompassIcon />
        </EmptyMedia>
        <EmptyTitle>404</EmptyTitle>
        <EmptyDescription>{lang === "bn" ? "এই পেজটি পাওয়া যায়নি।" : "This page was not found."}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button asChild>
          <Link href="/">
            <HomeIcon data-icon="inline-start" />
            {t("nav.dashboard")}
          </Link>
        </Button>
      </EmptyContent>
    </Empty>
  );
}
