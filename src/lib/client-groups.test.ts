import { describe, expect, it } from "vitest";
import { clientKey, clientMonitorsHref, groupByClient } from "@/lib/client-groups";
import { parseMonitorConfigForCreate } from "@/lib/monitor-config";
import { parseMonitorFromImport } from "@/lib/account-data";

describe("private client groups", () => {
  it("groups case and whitespace variants and keeps unassigned last", () => {
    const rows = [{ clientName: null }, { clientName: "  Zeta  " }, { clientName: "ACME  Web" }, { clientName: "acme web" }, { clientName: "" }];
    const groups = groupByClient(rows);
    expect(groups.map(g => [g.key, g.name, g.monitors.length])).toEqual([
      ["acme web", "ACME Web", 2], ["zeta", "Zeta", 1], ["", null, 2],
    ]);
    expect(groups.flatMap(g => g.monitors)).toHaveLength(rows.length);
    expect(clientKey("Cafe\u0301")).toBe("café");
  });

  it("encodes filters without confusing actual client names with unassigned", () => {
    expect(clientMonitorsHref("a & b")).toBe("/monitors?client=a+%26+b");
    expect(clientMonitorsHref("")).toBe("/monitors?client=");
    expect(clientMonitorsHref("all")).toBe("/monitors?client=all");
  });

  it("normalizes optional names and rejects invalid values", () => {
    const base = { name: "Web", url: "https://example.com" };
    expect(parseMonitorConfigForCreate(base)).toMatchObject({ ok: true, config: { clientName: null } });
    expect(parseMonitorConfigForCreate({ ...base, clientName: "  ACME   Web " })).toMatchObject({ ok: true, config: { clientName: "ACME Web" } });
    expect(parseMonitorConfigForCreate({ ...base, clientName: "x".repeat(81) }).ok).toBe(false);
    expect(parseMonitorConfigForCreate({ ...base, clientName: { name: "ACME" } }).ok).toBe(false);
  });

  it("imports old backups and preserves names in new backups", () => {
    const row = { id: "ab9f3020-9f7d-4f14-8ddd-7020d079d029", name: "Web", url: "https://example.com", createdAt: "2026-01-01T00:00:00.000Z" };
    expect(parseMonitorFromImport(row, 0)).toMatchObject({ ok: true, row: { clientName: null } });
    expect(parseMonitorFromImport({ ...row, clientName: "Acme" }, 0)).toMatchObject({ ok: true, row: { clientName: "Acme" } });
  });
});
