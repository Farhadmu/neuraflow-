"use client";

import * as React from "react";
import { toast } from "sonner";
import { KeyRoundIcon, LogOutIcon, ShieldCheckIcon } from "lucide-react";

import { api, ApiError, clearStoredAuth, getStoredRole, setStoredAuth } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { emitRefresh } from "@/hooks/use-api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

type AuthCtx = {
  role: string;
  authRequired: boolean;
  canOperate: boolean;
  isAdmin: boolean;
  openLogin: () => void;
  logout: () => void;
  /** Run a mutation with uniform toasts + auth handling. Returns undefined on failure. */
  run: <T>(fn: () => Promise<T>, opts?: { success?: string; admin?: boolean }) => Promise<T | undefined>;
};

const Ctx = React.createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const [role, setRole] = React.useState("");
  const [authRequired, setAuthRequired] = React.useState(true);
  const [open, setOpen] = React.useState(false);
  const [key, setKey] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");

  React.useEffect(() => {
    setRole(getStoredRole());
    api
      .authStatus()
      .then((r) => setAuthRequired(r.auth_required))
      .catch(() => undefined);
  }, []);

  const openLogin = React.useCallback(() => {
    setErr("");
    setKey("");
    setOpen(true);
  }, []);

  const logout = React.useCallback(() => {
    clearStoredAuth();
    setRole("");
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!key.trim()) return;
    setBusy(true);
    setErr("");
    try {
      const res = await api.verifyKey(key.trim());
      setStoredAuth(key.trim(), res.role);
      setRole(res.role);
      setOpen(false);
      toast.success(t("auth.ok"), { description: res.role === "admin" ? t("auth.role.admin") : t("auth.role.operator") });
    } catch (e) {
      setErr(e instanceof ApiError && e.isAuth ? t("auth.bad") : e instanceof Error ? e.message : t("common.error"));
    } finally {
      setBusy(false);
    }
  };

  const run = React.useCallback(
    async <T,>(fn: () => Promise<T>, opts?: { success?: string; admin?: boolean }) => {
      try {
        const res = await fn();
        if (opts?.success) toast.success(opts.success);
        emitRefresh();
        return res;
      } catch (e) {
        if (e instanceof ApiError && e.isAuth) {
          const adminMsg = e.status === 403 && opts?.admin;
          toast.error(adminMsg ? t("auth.adminNeeded") : t("auth.needed"), {
            description: e.message,
            action: { label: t("header.unlock"), onClick: () => openLogin() },
          });
          if (!role) openLogin();
        } else if (e instanceof ApiError && e.status === 409) {
          toast.warning(t("cases.blocked"), { description: e.message, duration: 8000 });
        } else {
          toast.error(t("common.error"), { description: e instanceof Error ? e.message : String(e) });
        }
        return undefined;
      }
    },
    [openLogin, role, t]
  );

  const value: AuthCtx = {
    role,
    authRequired,
    canOperate: !authRequired || role === "operator" || role === "admin",
    isAdmin: !authRequired || role === "admin",
    openLogin,
    logout,
    run,
  };

  return (
    <Ctx.Provider value={value}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={submit} className="flex flex-col gap-6">
            <DialogHeader>
              <div className="mb-2 flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
                <KeyRoundIcon />
              </div>
              <DialogTitle>{t("auth.title")}</DialogTitle>
              <DialogDescription>{t("auth.desc")}</DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <Field data-invalid={!!err || undefined}>
                <FieldLabel htmlFor="api-key">{t("auth.key")}</FieldLabel>
                <Input
                  id="api-key"
                  type="password"
                  autoFocus
                  autoComplete="off"
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  aria-invalid={!!err || undefined}
                />
                {err ? <FieldError>{err}</FieldError> : <FieldDescription>{t("auth.keyHint")}</FieldDescription>}
              </Field>
            </FieldGroup>
            <DialogFooter>
              {role && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    logout();
                    setOpen(false);
                  }}
                >
                  <LogOutIcon data-icon="inline-start" />
                  {t("auth.logout")}
                </Button>
              )}
              <Button type="submit" disabled={busy || !key.trim()}>
                {busy ? <Spinner data-icon="inline-start" /> : <ShieldCheckIcon data-icon="inline-start" />}
                {t("auth.submit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Ctx.Provider>
  );
}

export function useAuth() {
  const ctx = React.useContext(Ctx);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
