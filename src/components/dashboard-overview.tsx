"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { formatNumber, formatPercent } from "@/lib/number-format";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Activity, Clock, ExternalLink, ShieldAlert, ChartSpline, TrendingDown, Zap, FolderOpen, ChevronRight } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { DashboardAddMonitor } from "@/components/dashboard-add-monitor";
import { FleetTrendClient } from "@/components/dashboard-charts-client";
import { OnboardingOverlay } from "@/components/onboarding-overlay";
import { MonitorFavicon } from "@/components/monitor-favicon";
import { cn } from "@/lib/utils";
import type { ActivityItem } from "@/lib/activity-item";
import type { FleetTrendPoint, RankingPoint } from "@/components/dashboard-charts";
import { trendHasSignal } from "@/lib/dashboard-overview-stats";
import { clientMonitorsHref, groupByClient } from "@/lib/client-groups";

export type OverviewAttentionKind = "down" | "degraded" | "overdue" | "pending";

export type OverviewAttentionRow = {
  id: string;
  name: string;
  url: string;
  type: string;
  kind: OverviewAttentionKind;
  acked: boolean;
  since: string | null;
  detail: string | null;
  consecutiveFailures: number | null;
  latestMs: number | null;
  baselineMs: number | null;
};

export type OverviewNamedStat = {
  id: string;
  name: string;
  value: string;
  href: string;
  url: string;
  type: string;
};

export type MonitorCardData = {
  id: string;
  name: string;
  clientName?: string | null;
  url: string;
  type: string;
  kind: "up" | "down" | "degraded" | "overdue" | "pending" | "paused";
  acked: boolean;
  responseMs: number | null;
  baselineMs: number | null;
  uptimePct: number | null;
  downtimeMin: number;
  detail: string | null;
  consecutiveFailures: number | null;
  since: string | null;
  lastCheckAt: string | null;
  strip: ("ok" | "fail" | "partial" | "empty")[];
};

export type DashboardOverviewProps = {
  hasMonitors: boolean;
  downCount: number;
  pausedCount: number;
  maintenanceCount: number;
  totalCount: number;
  downtimeMin90d: number;
  lastIncidentAt: string | null;
  nextSsl: { name: string; days: number; atRisk: boolean } | null;
  /** Server render time; relative times are measured from it. */
  nowMs: number;
  allPaused: boolean;
  checkLocation: string | null;
  username: string | null;
  attention: OverviewAttentionRow[];
  activity: ActivityItem[];
  trendByDay: FleetTrendPoint[];
  worstUptime: RankingPoint[];
  slowest: OverviewNamedStat[];
  ssl: OverviewNamedStat[];
  onboarding?: {
    onboardingCompleted?: boolean | null;
    onboardingStep?: string | null;
  };
  userId: string;
  monitorCards: MonitorCardData[];
};

function faviconSrc(url: string, type?: string | null): string {
  if (type === "dns" || type === "tcp") return "";
  try {
    return `/api/favicon?domain=${new URL(url).hostname}`;
  } catch {
    return "";
  }
}

function httpHref(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.href;
  } catch {
    return null;
  }
  return null;
}

function SiteLabel({
  name,
  url,
  type,
  className,
}: {
  name: string;
  url: string;
  type?: string | null;
  className?: string;
}) {
  return (
    <span className={cn("flex min-w-0 items-center gap-2", className)}>
      <MonitorFavicon src={faviconSrc(url, type)} size="sm" />
      <span className="min-w-0 truncate font-medium text-text-primary group-hover:text-accent">
        {name}
      </span>
    </span>
  );
}

function MetaDot() {
  return (
    <span className="text-border-muted select-none" aria-hidden>
      ·
    </span>
  );
}

function StatusLiveDot({ tone }: { tone: "up" | "down" | "paused" | "warn" }) {
  return (
    <span className="relative mt-1.5 flex h-2 w-2 shrink-0 items-center justify-center sm:mt-2" aria-hidden>
      <span
        className={cn(
          "h-2 w-2 rounded-full",
          tone === "up" && "bg-status-up animate-operational-badge-dot",
          tone === "down" && "bg-status-down",
          tone === "warn" && "bg-status-warn",
          tone === "paused" && "bg-text-muted/70"
        )}
      />
    </span>
  );
}

function AttentionAckButton({ monitorId }: { monitorId: string }) {
  const router = useRouter();
  const t = useTranslations("overview");
  const tAck = useTranslations("monitorDetail");
  const tErrors = useTranslations("errors");
  const [loading, setLoading] = useState(false);

  return (
    <button
      type="button"
      disabled={loading}
      onClick={async () => {
        setLoading(true);
        try {
          const res = await fetch(`/api/monitors/${encodeURIComponent(monitorId)}/ack-downtime`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ acknowledged: true }),
          });
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          if (!res.ok) {
            toast.error(typeof data.error === "string" ? data.error : tErrors("fallback"));
            return;
          }
          toast.success(tAck("downtimeAckToast"));
          router.refresh();
        } finally {
          setLoading(false);
        }
      }}
      className="text-xs font-medium text-text-muted underline-offset-4 transition-colors hover:text-text-primary hover:underline disabled:opacity-50"
    >
      {t("ack")}
    </button>
  );
}

function SectionHeading({
  children,
  href,
  hrefLabel,
  icon: Icon,
}: {
  children: React.ReactNode;
  href?: string;
  hrefLabel?: string;
  icon?: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="inline-flex items-center gap-1.5 text-xs font-medium text-text-muted">
        {Icon ? <Icon className="size-3.5 shrink-0" aria-hidden /> : null}
        {children}
      </h2>
      {href && hrefLabel ? (
        <Link
          href={href}
          className="shrink-0 text-xs font-medium text-text-muted underline-offset-4 transition-colors hover:text-text-primary hover:underline"
        >
          {hrefLabel}
        </Link>
      ) : null}
    </div>
  );
}

function StatList({ items, empty }: { items: OverviewNamedStat[]; empty: string }) {
  if (items.length === 0) {
    return <p className="text-sm text-text-muted">{empty}</p>;
  }
  return (
    <ul className="divide-y divide-border/70">
      {items.map((row) => (
        <li key={row.id}>
          <Link
            href={row.href}
            className="group flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
          >
            <SiteLabel name={row.name} url={row.url} type={row.type} />
            <span className="shrink-0 tabular-nums text-text-muted">{row.value}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function RankList({
  items,
  empty,
  format,
  fillFor,
}: {
  items: RankingPoint[];
  empty: string;
  format: (n: number) => string;
  fillFor: (n: number) => string;
}) {
  if (items.length === 0) {
    return <p className="text-sm text-text-muted">{empty}</p>;
  }
  const max = Math.max(...items.map((row) => row.n), 1);
  return (
    <ul className="space-y-3">
      {items.map((row) => {
        const widthPct = (row.n / max) * 100;
        return (
          <li key={row.id}>
            <Link
              href={row.href}
              className="group block rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <div className="flex items-center justify-between gap-3 text-sm">
                <SiteLabel
                  name={row.name}
                  url={row.url}
                  type={row.type}
                  className="transition-colors group-hover:text-accent"
                />
                <span className="shrink-0 tabular-nums text-text-muted">{format(row.n)}</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-sm bg-border/70">
                <div
                  className="h-full rounded-sm motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-out"
                  style={{
                    width: `${widthPct}%`,
                    backgroundColor: fillFor(row.n),
                  }}
                />
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Compact age ("5m", "2h") measured from the server render time, so hydration matches. */
function formatRelativeTime(iso: string, nowMs: number): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return iso;
  const diffSec = Math.max(0, Math.floor((nowMs - then) / 1000));
  if (diffSec < 60) return "<1m";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h`;
  return `${Math.floor(diffHours / 24)}d`;
}

function subscribeNoop() {
  return () => {};
}

/** Last-visit timestamp, pinned for the browser session so it survives in-session navigation. */
function readVisitSince(userId: string): string {
  const sinceKey = `upg-dash-since:${userId}`;
  let sinceVal = sessionStorage.getItem(sinceKey);
  if (sinceVal == null) {
    sinceVal = localStorage.getItem(`upg-dash-last-visit:${userId}`) ?? "";
    sessionStorage.setItem(sinceKey, sinceVal);
  }
  return sinceVal;
}

function ActivityDigest({ activity, userId, nowMs }: { activity: ActivityItem[]; userId: string; nowMs: number }) {
  const t = useTranslations("overview");
  const tActivity = useTranslations("activity");
  // `undefined` until hydrated on the client; "" when there is no previous visit.
  const sinceVal = useSyncExternalStore(
    subscribeNoop,
    () => readVisitSince(userId),
    () => undefined,
  );
  const ready = sinceVal !== undefined;
  const since = sinceVal || null;

  useEffect(() => {
    const lastKey = `upg-dash-last-visit:${userId}`;
    const stamp = () => localStorage.setItem(lastKey, new Date().toISOString());
    window.addEventListener("pagehide", stamp);
    return () => window.removeEventListener("pagehide", stamp);
  }, [userId]);

  const filtered =
    ready && since ? activity.filter((item) => item.at > since) : activity;
  const items = filtered.slice(0, 8);
  const usingVisit = Boolean(ready && since);
  const heading = usingVisit ? t("sinceVisit") : t("recentActivity");
  const empty = usingVisit ? t("sinceVisitEmpty") : t("activityEmpty");

  return (
    <section className="mt-10">
      <SectionHeading href="/activity" hrefLabel={t("viewAll")} icon={Activity}>
        {heading}
      </SectionHeading>
      {items.length === 0 ? (
        <p className="text-sm text-text-muted">{empty}</p>
      ) : (
        <ul className="divide-y divide-border/70">
          {items.map((item) => {
            const label =
              item.kind === "degradation"
                ? tActivity("degradationBadge")
                : item.recovered
                  ? tActivity("recovered")
                  : tActivity("wentDown");
            const detail =
              item.kind === "degradation"
                ? t("degradedDetail", {
                    recent: item.recentAvgMs,
                    baseline: item.baselineP75Ms,
                  })
                : null;
            return (
              <li key={`${item.kind}-${item.id}`}>
                <Link
                  href={`/monitors/${item.monitorId}`}
                  className="group flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                >
                  <span className="min-w-0">
                    <SiteLabel name={item.name} url={item.url} />
                    {detail ? (
                      <p className="mt-0.5 break-words pl-6 text-sm sm:truncate sm:text-xs text-text-muted" title={detail}>
                        {detail}
                      </p>
                    ) : null}
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-text-muted">
                    <span>{label}</span>
                    <time dateTime={item.at} className="tabular-nums">
                      {formatRelativeTime(item.at, nowMs)}
                    </time>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function UptimeStrip({ strip }: { strip: MonitorCardData["strip"] }) {
  return (
    <div className="mt-2 flex gap-px" role="img" aria-label="30-day uptime">
      {strip.map((s, i) => (
        <div
          key={i}
          className={cn(
            "h-[18px] flex-1 first:rounded-l-sm last:rounded-r-sm",
            s === "ok" && "bg-status-up",
            s === "fail" && "bg-status-down",
            s === "partial" && "bg-status-warn",
            s === "empty" && "bg-border-muted"
          )}
        />
      ))}
    </div>
  );
}

function responseTimeColor(ms: number): string {
  if (ms < 300) return "text-status-up";
  if (ms < 1000) return "text-status-warn";
  return "text-status-down";
}

function MonitorCard({ card, nowMs, t }: { card: MonitorCardData; nowMs: number; t: ReturnType<typeof useTranslations<"overview">> }) {
  const locale = useLocale();
  const isDown = card.kind === "down";
  const isDegraded = card.kind === "degraded";
  const isWarn = card.kind === "overdue" || card.kind === "pending";
  const isPaused = card.kind === "paused";

  const statusText = isDown
    ? card.since
      ? `${t("down")} · ${formatRelativeTime(card.since, nowMs)}`
      : t("down")
    : isDegraded && card.responseMs != null
      ? `${card.responseMs} ms`
      : card.kind === "overdue"
        ? t("overdue")
        : card.kind === "pending"
          ? t("pending")
          : isPaused
            ? t("paused")
            : card.responseMs != null
              ? `${card.responseMs} ms`
              : null;

  const detail = isDown
    ? [
        card.detail,
        card.consecutiveFailures != null && card.consecutiveFailures > 1
          ? t("failedChecks", { n: card.consecutiveFailures })
          : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : isDegraded && card.responseMs != null && card.baselineMs != null
      ? t("degradedDetail", { recent: card.responseMs, baseline: card.baselineMs })
      : null;

  return (
    <Link
      href={`/monitors/${card.id}`}
      className="group block rounded-lg border border-border bg-bg-card p-3 transition-colors hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "size-[7px] shrink-0 rounded-full",
            isDown && "bg-status-down",
            isDegraded && "bg-status-warn",
            isWarn && "bg-status-warn",
            isPaused && "bg-text-muted/70",
            card.kind === "up" && "bg-status-up"
          )}
          aria-hidden
        />
        <MonitorFavicon src={faviconSrc(card.url, card.type)} size="sm" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-text-primary">{card.name}</span>
          {card.clientName && <span className="block truncate text-[11px] text-text-muted">{card.clientName}</span>}
        </span>
        {statusText ? (
          <span
            className={cn(
              "shrink-0 text-xs font-medium tabular-nums",
              isDown && "text-status-down",
              (isDegraded || isWarn) && "text-status-warn",
              isPaused && "text-text-muted",
              card.kind === "up" && card.responseMs != null && responseTimeColor(card.responseMs),
              card.kind === "up" && card.responseMs == null && "text-text-muted"
            )}
          >
            {statusText}
          </span>
        ) : null}
      </div>
      <UptimeStrip strip={card.strip} />
      {detail ? (
        <p className="mt-1.5 truncate text-xs text-text-muted" title={detail}>
          {detail}
        </p>
      ) : null}
      <div className="mt-1 flex justify-between text-[11px] tabular-nums text-text-muted">
        <span>{card.uptimePct != null ? formatPercent(card.uptimePct, locale) : "—"} · 90d</span>
        {card.lastCheckAt ? (
          <span className="flex items-center gap-0.5">
            <Clock className="size-2.5" aria-hidden />
            {formatRelativeTime(card.lastCheckAt, nowMs)}
          </span>
        ) : isDegraded && card.baselineMs != null ? (
          <span>baseline {card.baselineMs} ms</span>
        ) : null}
      </div>
    </Link>
  );
}

function ClientHealth({ monitors }: { monitors: MonitorCardData[] }) {
  const t = useTranslations("dashboard");
  const tNav = useTranslations("nav");
  const groups = groupByClient(monitors);
  if (!groups.some(g => !!g.key)) return null;
  const rows = groups.map(g => ({...g, down: g.monitors.filter(m => m.kind === "down").length, up: g.monitors.filter(m => m.kind === "up").length, paused: g.monitors.filter(m => m.kind === "paused").length, attention: g.monitors.filter(m => ["degraded", "overdue", "pending"].includes(m.kind)).length})).sort((a,b) => b.down - a.down || b.attention - a.attention);
  return (
    <section className="mt-7" aria-label={t("clientOverview")}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold tracking-tight text-text-primary">{t("clientOverview")}</h2>
        <Link href="/reports" className="text-xs font-medium text-text-muted hover:text-text-primary">{tNav("reports")}</Link>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map(g => (
          <Link key={g.key} href={clientMonitorsHref(g.key)} className="group min-w-0 rounded-xl border border-border bg-bg-card p-3.5 transition-colors hover:border-border-strong focus-visible:outline-2 focus-visible:outline-ring">
            <div className="flex items-center gap-2">
              <FolderOpen className="size-4 shrink-0 text-text-muted" aria-hidden />
              <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-text-primary" title={g.name ?? t("unassigned")}>{g.name ?? t("unassigned")}</h3>
              <ChevronRight className="size-4 shrink-0 text-text-muted motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" aria-hidden />
            </div>
            <div className="mt-2.5 flex h-2 overflow-hidden rounded-full bg-border-muted" aria-hidden>
              {([{ n: g.down, c: "bg-status-down" }, { n: g.attention, c: "bg-status-warn" }, { n: g.up, c: "bg-status-up" }, { n: g.paused, c: "bg-text-muted/50" }]).filter(v => v.n > 0).map(v => <span key={v.c} className={v.c} style={{flex: v.n}} />)}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums">
              {g.down > 0 && <span className="text-status-down">{t("groupDown", {count:g.down})}</span>}
              {g.attention > 0 && <span className="text-status-warn">{t("groupAttention", {count:g.attention})}</span>}
              {g.up > 0 && <span className="text-status-up">{t("groupUp", {count:g.up})}</span>}
              {g.paused > 0 && <span className="text-text-muted">{t("groupPaused", {count:g.paused})}</span>}
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function DashboardOverview({
  hasMonitors,
  downCount,
  pausedCount,
  maintenanceCount,
  totalCount,
  downtimeMin90d,
  lastIncidentAt,
  nextSsl,
  nowMs,
  allPaused,
  checkLocation,
  username,
  attention,
  activity,
  trendByDay,
  worstUptime,
  slowest,
  ssl,
  onboarding,
  userId,
  monitorCards,
}: DashboardOverviewProps) {
  const router = useRouter();
  const t = useTranslations("overview");
  const locale = useLocale();
  const tDash = useTranslations("dashboard");
  const tNav = useTranslations("nav");
  const [showOnboarding, setShowOnboarding] = useState(
    !onboarding?.onboardingCompleted && !hasMonitors
  );

  const locationLabel = checkLocation ?? tDash("statValueLocationUnknown");
  const overdueCount = attention.filter((row) => row.kind === "overdue").length;
  const warningCount = attention.filter((row) => row.kind !== "down").length;
  const statusTone =
    downCount > 0 ? "down" : warningCount > 0 || ssl.length > 0 ? "warn" : allPaused ? "paused" : "up";
  const statusLabel =
    downCount > 0
      ? tDash("downCount", { count: downCount })
      : overdueCount > 0
        ? t("overdueCount", { count: overdueCount })
        : warningCount > 0
          ? t("attentionCount", { count: warningCount })
          : ssl.length > 0
            ? t("ssl")
            : allPaused
              ? tDash("allPaused")
              : tDash("allOperational");
  const showTrend = trendHasSignal(trendByDay);
  const rankCount = Number(worstUptime.length > 0) + Number(slowest.length > 0) + Number(ssl.length > 0);
  const weekChecks = trendByDay.reduce((sum, d) => sum + d.total, 0);
  const weekOk = trendByDay.reduce((sum, d) => sum + d.okCount, 0);
  const weekUptime =
    weekChecks > 0 ? Math.round((weekOk / weekChecks) * 1000) / 10 : null;
  let weekMsWeight = 0;
  let weekMsSum = 0;
  for (const d of trendByDay) {
    if (d.avgMs != null && d.okCount > 0) {
      weekMsSum += d.avgMs * d.okCount;
      weekMsWeight += d.okCount;
    }
  }
  const weekAvgMs = weekMsWeight > 0 ? Math.round(weekMsSum / weekMsWeight) : null;

  return (
    <>
      <AutoRefresh />
      <div className="motion-safe:motion-enter">
        {!hasMonitors ? (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
            <div className="min-w-0">
              <h1 className="font-display text-[clamp(1.65rem,3.2vw,2.15rem)] font-semibold leading-[1.15] tracking-tight text-text-primary">
                {t("emptyTitle")}
              </h1>
              <p className="mt-2.5 max-w-md text-sm text-text-muted">{t("emptyBody")}</p>
            </div>
            <div className="shrink-0 sm:pt-1">
              <DashboardAddMonitor />
            </div>
          </div>
        ) : (
          <>
            {/* ── Status header ── */}
            <div className="min-w-0">
              <h1
                className={cn(
                  "flex items-start gap-2.5 font-display text-[clamp(1.65rem,3.2vw,2.15rem)] font-semibold leading-[1.15] tracking-tight",
                  downCount > 0
                    ? "text-status-down"
                    : statusTone === "warn"
                      ? "text-status-warn"
                      : "text-text-primary"
                )}
                aria-live="polite"
              >
                <StatusLiveDot tone={statusTone} />
                <span>{statusLabel}</span>
              </h1>
              <p className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-text-muted">
                <span className="tabular-nums">{tDash("monitorCount", { count: totalCount })}</span>
                {statusTone === "up" && weekChecks > 0 ? (
                  <>
                    <MetaDot />
                    <span>
                      {lastIncidentAt
                        ? t("lastIncident", { when: formatRelativeTime(lastIncidentAt, nowMs) })
                        : t("quietWeek")}
                    </span>
                  </>
                ) : null}
                {maintenanceCount > 0 ? (
                  <>
                    <MetaDot />
                    <span className="tabular-nums">{t("maintenanceCount", { count: maintenanceCount })}</span>
                  </>
                ) : null}
                {pausedCount > 0 && !allPaused ? (
                  <>
                    <MetaDot />
                    <span className="tabular-nums">{tDash("pausedCountMeta", { count: pausedCount })}</span>
                  </>
                ) : null}
                <MetaDot />
                <span className="truncate">{tDash("checksFrom", { location: locationLabel })}</span>
                {username ? (
                  <>
                    <MetaDot />
                    <Link
                      href={`/status/${username}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-text-primary underline-offset-4 transition-colors hover:text-text-muted hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      {tDash("statusPageLink")}
                      <ExternalLink className="size-3.5 shrink-0" aria-hidden />
                    </Link>
                  </>
                ) : null}
              </p>
            </div>

            {/* ── Stat bar ── */}
            <dl className="mt-6 grid grid-cols-2 gap-x-0 border-y border-border py-4 lg:grid-cols-4">
              {[
                { label: t("availability7d"), value: weekUptime == null ? "—" : formatPercent(weekUptime, locale), detail: weekChecks > 0 ? t("chartTrendChecks", { n: weekChecks }) : t("awaitingData") },
                { label: t("response7d"), value: weekAvgMs == null ? "—" : `${formatNumber(weekAvgMs, locale)} ms` },
                { label: t("downtimeLabel"), value: t("downtimeMinutes", { n: downtimeMin90d }) },
                {
                  label: t("certificateLabel"),
                  value: nextSsl ? (nextSsl.days < 0 ? t("sslExpired") : t("sslDays", { n: nextSsl.days })) : "—",
                  detail: nextSsl?.name ?? t("noCertificate"),
                  warn: nextSsl?.atRisk ?? false,
                },
              ].map((stat, i) => (
                <div key={stat.label} className={cn("min-w-0 px-3 first:pl-0 last:pr-0", i > 0 && "max-lg:[&:nth-child(odd)]:border-l-0 max-lg:[&:nth-child(even)]:border-l max-lg:[&:nth-child(n+3)]:mt-4 max-lg:[&:nth-child(n+3)]:border-t max-lg:[&:nth-child(n+3)]:pt-4 lg:border-l border-border")}>
                  <dt className="text-xs text-text-muted">{stat.label}</dt>
                  <dd className="mt-1.5 flex items-center gap-1.5 text-xl font-semibold tracking-tight tabular-nums text-text-primary">
                    {"warn" in stat && stat.warn ? (
                      <ShieldAlert className="size-4 shrink-0 text-status-warn" aria-hidden />
                    ) : null}
                    {stat.value}
                  </dd>
                  {"detail" in stat && stat.detail ? (
                    <dd className="mt-0.5 break-words text-[11px] leading-relaxed text-text-muted">{stat.detail}</dd>
                  ) : null}
                </div>
              ))}
            </dl>

            <ClientHealth monitors={monitorCards} />

            {/* ── Monitor grid ── */}
            <div className="mt-7 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold tracking-tight text-text-primary">{tDash("fleetStatus")}</h2>
              <DashboardAddMonitor />
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
              {monitorCards.map((card) => (
                <MonitorCard key={card.id} card={card} nowMs={nowMs} t={t} />
              ))}
            </div>

            {/* ── Activity + Rankings ── */}
            <ActivityDigest activity={activity} userId={userId} nowMs={nowMs} />

            {showTrend ? (
              <section className="mt-10">
                <SectionHeading icon={ChartSpline}>{t("chartTrend")}</SectionHeading>
                <p className="mb-4 text-xs text-text-muted">{t("chartTrendSub")}</p>
                <FleetTrendClient trend={trendByDay} />
              </section>
            ) : null}

            {rankCount > 0 ? (
              <div className={cn("mt-10 grid gap-10", rankCount > 1 && "lg:grid-cols-2", rankCount === 3 && "xl:grid-cols-3")}>
                {ssl.length > 0 ? (
                  <section>
                    <SectionHeading href="/monitors" hrefLabel={tNav("monitors")} icon={ShieldAlert}>
                      {t("ssl")}
                    </SectionHeading>
                    <StatList items={ssl} empty={t("sslClear")} />
                  </section>
                ) : null}
                {worstUptime.length > 0 ? (
                  <section>
                    <SectionHeading href="/monitors" hrefLabel={tNav("monitors")} icon={TrendingDown}>
                      {t("worstUptime")}
                    </SectionHeading>
                    <RankList
                      items={worstUptime}
                      empty={t("noUptimeData")}
                      format={(n) => t("downtimeMinutes", { n })}
                      // Only the worst monitor is red, so the list reads as a ranking, not an alarm.
                      fillFor={(n) =>
                        n === Math.max(...worstUptime.map((row) => row.n))
                          ? "var(--color-status-down)"
                          : "color-mix(in oklch, var(--color-text-muted) 40%, transparent)"
                      }
                    />
                  </section>
                ) : null}
                {slowest.length > 0 ? (
                  <section>
                    <SectionHeading href="/monitors" hrefLabel={tNav("monitors")} icon={Zap}>
                      {t("slowest")}
                    </SectionHeading>
                    <StatList items={slowest} empty={t("noLatencyData")} />
                  </section>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </div>

      <OnboardingOverlay
        open={showOnboarding}
        onClose={() => setShowOnboarding(false)}
        userId={userId}
        currentStep={onboarding?.onboardingStep as "welcome" | "add-monitor" | "alerts" | "status-page" | "complete" | null}
        username={username}
        onComplete={() => {
          setShowOnboarding(false);
          router.refresh();
        }}
      />
    </>
  );
}
