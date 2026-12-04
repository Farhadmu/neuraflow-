"use client";

import Link from "next/link";
import {
  ArrowRightIcon,
  BookOpenIcon,
  FolderPlusIcon,
  MapPinnedIcon,
  SearchCheckIcon,
  ShieldCheckIcon,
  SirenIcon,
  TruckIcon,
  type LucideIcon,
} from "lucide-react";

import { useI18n, type TKey } from "@/lib/i18n";
import { useTour } from "@/components/product-tour";
import { PageHeader } from "@/components/page-header";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const STEPS: { icon: LucideIcon; title: TKey; desc: TKey; href: string }[] = [
  { icon: SirenIcon, title: "guide.s1", desc: "guide.s1d", href: "/" },
  { icon: SearchCheckIcon, title: "guide.s2", desc: "guide.s2d", href: "/" },
  { icon: FolderPlusIcon, title: "guide.s3", desc: "guide.s3d", href: "/cases" },
  { icon: TruckIcon, title: "guide.s4", desc: "guide.s4d", href: "/cases" },
];

const GLOSSARY: [TKey, TKey][] = [
  ["g.dma", "g.dmaD"],
  ["g.nrw", "g.nrwD"],
  ["g.night", "g.nightD"],
  ["g.score", "g.scoreD"],
  ["g.conf", "g.confD"],
  ["g.degraded", "g.degradedD"],
];

const FAQ: [TKey, TKey][] = [
  ["faq.q1", "faq.a1"],
  ["faq.q2", "faq.a2"],
  ["faq.q3", "faq.a3"],
  ["faq.q4", "faq.a4"],
];

export default function GuidePage() {
  const { t, num } = useI18n();
  const { start } = useTour();
  return (
    <>
      <PageHeader
        icon={BookOpenIcon}
        title={t("guide.title")}
        subtitle={t("guide.subtitle")}
        actions={
          <Button onClick={start}>
            <MapPinnedIcon data-icon="inline-start" />
            {t("guide.startTour")}
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((s, i) => (
          <Card key={s.title} className="nf-card-lift group relative">
            <CardHeader>
              <div className="flex items-center gap-3">
                <span className="flex size-9 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
                  {num(i + 1)}
                </span>
                <s.icon className="size-5 text-primary" />
              </div>
              <CardTitle className="pt-2">{t(s.title)}</CardTitle>
              <CardDescription>{t(s.desc)}</CardDescription>
            </CardHeader>
            <CardContent className="mt-auto">
              <Button variant="link" className="px-0" asChild>
                <Link href={s.href}>
                  {t("common.open")}
                  <ArrowRightIcon data-icon="inline-end" className="transition-transform group-hover:translate-x-0.5" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>

      <Alert className="border-success/40 bg-success/5">
        <ShieldCheckIcon />
        <AlertTitle>{t("guide.safety")}</AlertTitle>
        <AlertDescription>{t("guide.safetyDesc")}</AlertDescription>
      </Alert>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("guide.glossary")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            {GLOSSARY.map(([term, def]) => (
              <div key={term} className="rounded-lg border p-3">
                <div className="text-sm font-semibold">{t(term)}</div>
                <p className="text-sm text-muted-foreground">{t(def)}</p>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t("guide.faq")}</CardTitle>
          </CardHeader>
          <CardContent>
            <Accordion type="single" collapsible defaultValue="faq.q1">
              {FAQ.map(([q, a]) => (
                <AccordionItem key={q} value={q}>
                  <AccordionTrigger>{t(q)}</AccordionTrigger>
                  <AccordionContent className="text-muted-foreground">{t(a)}</AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
