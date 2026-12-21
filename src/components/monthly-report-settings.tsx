"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Mail } from "lucide-react";

export type MonthlySettings = {
  recipient: string;
  enabled: boolean;
  startMonth: string;
  lastPeriod: string | null;
  lastStatus: "sending" | "sent" | "failed" | "review" | null;
};

export function MonthlyReportSettings({ client, initial, smtpConfigured, membershipChanged }: {
  client: string;
  initial: MonthlySettings | null;
  smtpConfigured: boolean;
  membershipChanged: boolean;
}) {
  const t = useTranslations("monthlyReports");
  const router = useRouter();
  const [enabled, setEnabled] = useState(initial?.enabled ?? false);
  const [recipient, setRecipient] = useState(initial?.recipient ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setMessage(null);
    try {
      const r = await fetch("/api/reports/monthly", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client, enabled, recipient }) });
      if (!r.ok) throw new Error();
      const result = await r.json();
      setMessage({ ok: true, text: result.enabled ? t("savedNext", { month: result.startMonth }) : t("disabled") });
      router.refresh();
    } catch { setMessage({ ok: false, text: t("error") }); } finally { setBusy(false); }
  }
  return (
    <section className="rounded-xl border border-border bg-bg-card p-4 space-y-3" aria-label={t("title")}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold"><Mail className="size-4" aria-hidden />{t("title")}</h2>
        <span className="text-xs text-text-muted">{initial?.enabled ? t("active") : t("inactive")}</span>
      </div>
      <p className="text-xs text-text-muted">{t("schedule")}</p>
      {!smtpConfigured && <p className="rounded-lg bg-bg-page p-2 text-xs text-text-muted">{t("smtpMissing")}</p>}
      {membershipChanged && <p className="text-xs text-status-warn" role="status">{t("membershipChanged")}</p>}
      {initial?.lastStatus && <p className="text-xs text-text-muted">{t("lastAttempt", { month: initial.lastPeriod ?? "", status: t(initial.lastStatus) })}</p>}
      {initial?.enabled && <p className="text-xs text-text-muted">{t("starts", { month: initial.startMonth })}</p>}
      <form onSubmit={save} className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
        <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium">{t("recipient")}
          <input type="email" required={enabled} disabled={busy} maxLength={254} value={recipient} onChange={e => setRecipient(e.target.value)} placeholder="cliente@ejemplo.com" className="min-h-11 rounded-lg border border-border bg-bg-page px-3 text-sm"/>
        </label>
        <label className="flex items-center gap-2 min-h-11 text-sm"><input type="checkbox" checked={enabled} disabled={busy} onChange={e => setEnabled(e.target.checked)} className="size-4 accent-accent"/>{t("enable")}</label>
        <button disabled={busy} type="submit" className="min-h-11 rounded-lg border border-border bg-bg-page px-4 text-sm font-medium hover:bg-bg-elevated disabled:opacity-50">{t("save")}</button>
      </form>
      {message && <p role="status" className={message.ok ? "text-sm text-status-up" : "text-sm text-status-down"}>{message.text}</p>}
    </section>
  );
}
