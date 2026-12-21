import { clientKey, groupByClient } from "@/lib/client-groups";

export const REPORT_PERIODS = [7, 30, 90] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];
export type ReportRow = {
  id: string;
  name: string;
  clientName: string | null;
  total: number;
  ok: number;
  latencySum: number;
  latencyCount: number;
};

export function reportFilters(days: string | null | undefined, client: string | null | undefined) {
  const n = Number(days);
  return {
    days: (REPORT_PERIODS.includes(n as ReportPeriod) ? n : 30) as ReportPeriod,
    client: client == null ? null : clientKey(client.slice(0, 80)),
  };
}

export function reportRange(days: ReportPeriod, now = new Date()) {
  const end = Math.floor(now.getTime() / 1000) * 1000;
  return { from: new Date(end - days * 86_400_000), to: new Date(end) };
}

export function reportMetrics(rows: ReportRow[]) {
  const counts = rows.reduce((sum, r) => ({
    total: sum.total + r.total,
    ok: sum.ok + r.ok,
    latencySum: sum.latencySum + r.latencySum,
    latencyCount: sum.latencyCount + r.latencyCount,
  }), { total: 0, ok: 0, latencySum: 0, latencyCount: 0 });
  return {
    checks: counts.total,
    failed: counts.total - counts.ok,
    availability: counts.total ? counts.ok / counts.total * 100 : null,
    avgMs: counts.latencyCount ? Math.round(counts.latencySum / counts.latencyCount) : null,
    noData: rows.filter(r => r.total === 0).length,
  };
}

export function reportGroups(rows: ReportRow[]) {
  return groupByClient(rows).map(g => ({ ...g, metrics: reportMetrics(g.monitors) }));
}

// Neutralize spreadsheet formulas including leading whitespace/control characters.
function csvCell(value: string | number | null) {
  if (value === null) return '""';
  let s = String(value);
  if (typeof value === "string" && /^[\s\u0000-\u001f]*[=+@-]|^[\t\r\n]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

export function availabilityCsv(rows: ReportRow[], range: { from: Date; to: Date }) {
  const data = [
    ["client", "monitor", "from_utc", "to_utc", "checks", "failed_checks", "availability_pct", "avg_success_latency_ms"],
    ...rows.map(row => {
      const m = reportMetrics([row]);
      return [row.clientName, row.name, range.from.toISOString(), range.to.toISOString(),
        m.checks, m.failed, m.availability === null ? null : Number(m.availability.toFixed(4)), m.avgMs];
    }),
  ];
  return "\uFEFF" + data.map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
