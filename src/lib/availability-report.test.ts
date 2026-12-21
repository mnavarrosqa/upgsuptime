import { describe, expect, it } from "vitest";
import { availabilityCsv, reportFilters, reportGroups, reportMetrics, reportRange, type ReportRow } from "@/lib/availability-report";
const row = (overrides: Partial<ReportRow> = {}): ReportRow => ({ id: "1", name: "Portal", clientName: "ACME", total: 10, ok: 9, latencySum: 900, latencyCount: 9, ...overrides });

describe("availability reports", () => {
  it("aggregates checks and successful latency by sample count, not monitor averages", () => {
    expect(reportMetrics([row(), row({ id: "2", total: 2, ok: 1, latencySum: 300, latencyCount: 1 }), row({ id: "3", total: 0, ok: 0, latencySum: 0, latencyCount: 0 })])).toEqual({
      checks: 12, failed: 2, availability: 10 / 12 * 100, avgMs: 120, noData: 1,
    });
    expect(reportMetrics([])).toMatchObject({ availability: null, avgMs: null });
  });
  it("preserves zero availability but distinguishes missing samples", () => {
    expect(reportMetrics([row({ ok: 0, latencyCount: 0, latencySum: 0 })])).toMatchObject({ availability: 0, avgMs: null, failed: 10 });
  });
  it("groups normalized clients and handles unassigned independently", () => {
    expect(reportGroups([row(), row({ clientName: " acme " }), row({ clientName: null })]).map(g => [g.key, g.metrics.checks])).toEqual([["acme", 20], ["", 10]]);
    expect(reportFilters("7", "")).toEqual({ days: 7, client: "" });
    expect(reportFilters("99999", "ALL")).toEqual({ days: 30, client: "all" });
    expect(reportFilters(null, null)).toEqual({ days: 30, client: null });
  });
  it("uses exact rolling UTC periods", () => {
    expect(reportRange(7, new Date("2026-12-21T00:30:00Z")).from.toISOString()).toBe("2026-12-14T00:30:00.000Z");
  });
  it("neutralizes spreadsheet formulas and quotes delimiters", () => {
    const csv = availabilityCsv([row({ clientName: ' =HYPERLINK("bad")', name: 'one,two"three' }), row({ name: "\t=bad", total: 0, ok: 0, latencyCount: 0 })], reportRange(7, new Date("2026-12-21T00:30:00Z")));
    expect(csv).toContain('"\' =HYPERLINK(""bad"")"');
    expect(csv).toContain('"one,two""three"');
    expect(csv).toContain('"\'\t=bad"');
    expect(csv).toContain('"0","0","",""');
    expect(csv.startsWith("\uFEFF")).toBe(true);
  });
});
