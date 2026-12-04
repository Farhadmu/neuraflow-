"use client";

import * as React from "react";
import { FolderPlusIcon } from "lucide-react";

import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/components/auth-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

const OWNER_KEY = "neuraflow_actor";

export function getSavedActor() {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(OWNER_KEY) || "";
}
export function saveActor(name: string) {
  window.localStorage.setItem(OWNER_KEY, name);
}

export function CreateCaseDialog({
  open,
  onOpenChange,
  dmaId,
  dmaOptions,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  dmaId?: string;
  dmaOptions?: { id: string; name: string }[];
  onCreated?: (caseId: string) => void;
}) {
  const { t } = useI18n();
  const { run } = useAuth();
  const [dma, setDma] = React.useState(dmaId || "");
  const [owner, setOwner] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setDma(dmaId || "");
      setOwner(getSavedActor());
      setTitle("");
      setNotes("");
    }
  }, [open, dmaId]);

  const valid = dma && owner.trim().length >= 2;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    saveActor(owner.trim());
    const res = await run(
      () =>
        api.createCase({
          dma_id: dma,
          owner: owner.trim(),
          title: title.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      { success: t("case.create.ok") }
    );
    setBusy(false);
    if (res) {
      onOpenChange(false);
      onCreated?.(res.case_id);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="flex flex-col gap-6">
          <DialogHeader>
            <div className="mb-2 flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
              <FolderPlusIcon />
            </div>
            <DialogTitle>{t("case.create.title")}</DialogTitle>
            <DialogDescription>{t("case.create.desc")}</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            {dmaOptions && !dmaId ? (
              <Field>
                <FieldLabel htmlFor="cc-dma">{t("case.create.dma")}</FieldLabel>
                <Select value={dma} onValueChange={setDma}>
                  <SelectTrigger id="cc-dma" className="w-full">
                    <SelectValue placeholder={t("case.create.dmaPh")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {dmaOptions.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.name} · {d.id}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            ) : (
              <Field>
                <FieldLabel>{t("case.create.dma")}</FieldLabel>
                <Input value={dma} disabled />
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="cc-owner">{t("case.create.owner")}</FieldLabel>
              <Input
                id="cc-owner"
                required
                minLength={2}
                value={owner}
                placeholder={t("case.create.ownerPh")}
                onChange={(e) => setOwner(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="cc-title">
                {t("case.create.titleLabel")} <span className="text-muted-foreground">({t("common.optional")})</span>
              </FieldLabel>
              <Input
                id="cc-title"
                value={title}
                placeholder={t("case.create.titlePh")}
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="cc-notes">
                {t("case.create.notes")} <span className="text-muted-foreground">({t("common.optional")})</span>
              </FieldLabel>
              <Textarea id="cc-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={!valid || busy}>
              {busy ? <Spinner data-icon="inline-start" /> : <FolderPlusIcon data-icon="inline-start" />}
              {t("case.create.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
