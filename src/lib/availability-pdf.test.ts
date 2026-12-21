import { describe, expect, it } from "vitest";
import { availabilityPdf } from "@/lib/availability-pdf";
import { reportRange } from "@/lib/availability-report";
import { writeFileSync } from "node:fs";

describe("availability PDF", () => {
  it("produces a valid PDF for empty, Spanish and multi-page reports", async () => {
    const range = reportRange(30, new Date("2026-12-20T20:00:00Z"));
    const rows = Array.from({ length: 28 }, (_, i) => ({ id: String(i), name: "Sitio web " + i, clientName: "Agencia Córdoba", total: 100, ok: 99-i, latencySum: 12000+i*800, latencyCount: 99-i }));
    const pdf = await availabilityPdf(rows, range, "es", "Agencia Córdoba");
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.toString("latin1")).toContain("%%EOF");
    expect(pdf.toString("latin1").match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(1);
    const empty = await availabilityPdf([], range, "en", null);
    expect(empty.toString("latin1").match(/\/Type \/Page\b/g)!.length).toBe(1);
    if (process.env.PDF_QA_PATH) writeFileSync(process.env.PDF_QA_PATH, pdf);
  });
});
