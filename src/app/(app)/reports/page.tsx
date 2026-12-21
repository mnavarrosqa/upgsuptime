import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { getLocale, getTranslations } from "next-intl/server";
import { Download, FileText, FileChartColumnIncreasing } from "lucide-react";
import { authOptions } from "@/lib/auth";
import { loadAvailabilityReport } from "@/lib/availability-report-data";
import { reportFilters, reportGroups, reportMetrics, reportRange, REPORT_PERIODS } from "@/lib/availability-report";
import { clientKey, groupByClient } from "@/lib/client-groups";
import { formatNumber } from "@/lib/number-format";
import { MonthlyReportSettings } from "@/components/monthly-report-settings";
import { monthlyReportSchedule } from "@/db/schema";
import { db } from "@/db";
import { and, eq } from "drizzle-orm";
import { membershipFingerprint } from "@/lib/monthly-report-period";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ days?: string; client?: string; scope?: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login");
  const [params, locale, t, tm] = await Promise.all([searchParams, getLocale(), getTranslations("reports"), getTranslations("monthlyReports")]);
  // Scope uses a prefix so "all" can still be a real client name.
  const scope = typeof params.scope === "string" ? params.scope : null;
  const rawClient = scope?.startsWith("client:") ? scope.slice(7) : scope === "all" ? null : typeof params.client === "string" ? params.client : null;
  const { days, client } = reportFilters(typeof params.days === "string" ? params.days : null, rawClient);
  const range = reportRange(days);
  const allRows = await loadAvailabilityReport(session.user.id, range);
  const rows = allRows.filter(row => client === null || clientKey(row.clientName) === client);
  const groups = reportGroups(rows);
  const summary = reportMetrics(rows);
  const choices = groupByClient(allRows);
  const [schedule] = client ? await db.select().from(monthlyReportSchedule).where(and(eq(monthlyReportSchedule.userId, session.user.id), eq(monthlyReportSchedule.clientKey, client))) : [];
  const membershipChanged = !!schedule && membershipFingerprint(rows.map(r => r.id)) !== schedule.monitorIds;
  const csvParams = new URLSearchParams({ days: String(days) });
  if (client !== null) csvParams.set("client", client);
  const pct = (n: number | null) => n === null ? "—" : (n / 100).toLocaleString(locale, { style: "percent", maximumFractionDigits: 3 });
  const num = (n: number) => formatNumber(n, locale);
  const latency = (n: number | null) => n === null ? "—" : `${num(n)} ms`;
  const timestamp = (d: Date) => d.toLocaleString(locale, { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-3xl font-semibold tracking-tight">{t("title")}</h1>
          <div className="flex flex-wrap gap-2">
            <a href={`/api/reports/availability?${csvParams}`} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-bg-card px-4 text-sm font-semibold"><Download className="size-4" />{t("download")}</a>
            <a href={`/api/reports/pdf?${csvParams}`} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-4 text-sm font-semibold text-accent-foreground"><FileText className="size-4" />{tm("pdf")}</a>
          </div>
        </div>
        <p className="text-sm text-text-muted">{timestamp(range.from)} – {timestamp(range.to)} UTC</p>
      </header>
      <form action="/reports" method="get" className="flex flex-col gap-3 rounded-xl border border-border bg-bg-card p-4 sm:flex-row sm:flex-wrap sm:items-end">
        <label className="flex flex-col gap-1.5 text-sm font-medium sm:flex-1">{t("period")}
          <select name="days" defaultValue={days} className="min-h-11 rounded-lg border border-border bg-bg-page px-3">
            {REPORT_PERIODS.map(n => <option key={n} value={n}>{t("days", { count: n })}</option>)}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium sm:flex-1">{t("client")}
          <select name="scope" defaultValue={client === null ? "all" : `client:${client}`} className="min-h-11 min-w-0 rounded-lg border border-border bg-bg-page px-3">
            <option value="all">{t("allClients")}</option>
            {client !== null && !choices.some(g => g.key === client) && <option value={`client:${client}`}>{client || t("unassigned")}</option>}
            {choices.map(g => <option key={g.key} value={`client:${g.key}`}>{g.name ?? t("unassigned")}</option>)}
          </select>
        </label>
        <button type="submit" className="min-h-11 rounded-lg border border-border bg-bg-page px-4 text-sm font-medium hover:bg-bg-elevated">{t("apply")}</button>
      </form>
      {client && rows.length > 0 ? <MonthlyReportSettings key={client} client={client} initial={schedule ?? null} smtpConfigured={!!process.env.SMTP_HOST} membershipChanged={membershipChanged} /> : <p className="text-xs text-text-muted">{tm("selectClient")}</p>}
      <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {[
          [t("availability"), pct(summary.availability)],
          [t("checks"), num(summary.checks)],
          [t("failed"), num(summary.failed)],
          [t("latency"), latency(summary.avgMs)],
        ].map(([label, value]) => <div key={label} className="min-w-0 rounded-xl border border-border bg-bg-card p-3.5"><dt className="text-xs text-text-muted">{label}</dt><dd className="mt-2 break-words font-display text-xl font-semibold tabular-nums sm:text-2xl">{value}</dd></div>)}
      </dl>
      <p className="text-xs leading-relaxed text-text-muted">{t("method")} {summary.noData > 0 && t("noDataCount", { count: summary.noData })}</p>
      {groups.length === 0 ? <div className="rounded-xl border border-border bg-bg-card p-8 text-center text-sm text-text-muted"><FileChartColumnIncreasing className="mx-auto mb-3 size-7" />{t("empty")}</div> :
        <div className="space-y-4">
          {groups.map(group => (
            <section key={group.key} aria-label={group.name ?? t("unassigned")} className="rounded-xl border border-border bg-bg-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-4">
                <h2 className="min-w-0 break-all font-semibold">{group.name ?? t("unassigned")}</h2>
                <span className="text-sm tabular-nums text-text-muted">{t("availability")}: <strong className="text-text-primary">{pct(group.metrics.availability)}</strong></span>
              </div>
              <ul className="divide-y divide-border sm:hidden">
                {group.monitors.map(row => {
                  const m = reportMetrics([row]);
                  return <li key={row.id} className="space-y-3 p-4">
                    <Link href={`/monitors/${row.id}`} className="block break-words text-sm font-medium hover:underline">{row.name}</Link>
                    <dl className="grid grid-cols-2 gap-x-3 gap-y-3 text-sm">
                      {[[t("availability"), pct(m.availability)], [t("checks"), num(m.checks)], [t("failed"), num(m.failed)], [t("latency"), latency(m.avgMs)]].map(([label, value]) => <div key={label}><dt className="text-xs text-text-muted">{label}</dt><dd className="mt-0.5 font-medium tabular-nums">{value}</dd></div>)}
                    </dl>
                  </li>;
                })}
              </ul>
              <div className="hidden overflow-x-auto sm:block" tabIndex={0} role="region" aria-label={t("monitorDetails")}>
                <table className="w-full min-w-[34rem] text-left text-sm">
                  <thead className="text-xs text-text-muted"><tr>{["monitor", "availability", "checks", "failed", "latency"].map(key => <th key={key} scope="col" className="px-4 py-3 font-medium">{t(key)}</th>)}</tr></thead>
                  <tbody className="divide-y divide-border">
                    {group.monitors.map(row => {
                      const metrics = reportMetrics([row]);
                      return <tr key={row.id}><th scope="row" className="max-w-60 break-words px-4 py-3 font-medium"><Link className="hover:underline" href={`/monitors/${row.id}`}>{row.name}</Link></th><td className="px-4 py-3 tabular-nums">{pct(metrics.availability)}</td><td className="px-4 py-3 tabular-nums">{num(metrics.checks)}</td><td className={`px-4 py-3 tabular-nums ${metrics.failed ? "text-status-down" : ""}`}>{num(metrics.failed)}</td><td className="px-4 py-3 tabular-nums">{latency(metrics.avgMs)}</td></tr>;
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>}
    </div>
  );
}
