import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { membershipFingerprint, monthlyReportWindow, nextReportMonth, validReportRecipient } from "@/lib/monthly-report-period";

const fixture = vi.hoisted(() => ({ sqlite: null as unknown as import("better-sqlite3").Database }));
vi.mock("@/db", async () => {
  const { default: Database } = await import("better-sqlite3");
  const { drizzle } = await import("drizzle-orm/better-sqlite3");
  const sqlite = new Database(":memory:");
  fixture.sqlite = sqlite;
  return { db: drizzle(sqlite) };
});
vi.mock("@/lib/notify", () => ({ getTransporter: () => null }));
import { runMonthlyReports } from "@/lib/monthly-reports";

const now = new Date("2027-01-01T12:00:00Z");
beforeEach(() => {
  fixture.sqlite.exec(`
    DROP TABLE IF EXISTS monthly_report_schedule; DROP TABLE IF EXISTS check_result; DROP TABLE IF EXISTS monitor; DROP TABLE IF EXISTS user;
    CREATE TABLE user (id text primary key, language text);
    CREATE TABLE monitor (id text primary key, user_id text, name text, client_name text);
    CREATE TABLE check_result (id text primary key, monitor_id text, ok integer, response_time_ms integer, created_at integer, during_maintenance integer);
    INSERT INTO user VALUES ('a','es'),('b','en');
    INSERT INTO monitor VALUES ('m1','a','Portal QA','ACME'),('m2','b','Other owner','ACME');
    INSERT INTO check_result VALUES ('c','m1',1,125,1797811200,0);
  `);
  fixture.sqlite.exec(readFileSync("drizzle/0010_monthly_report_schedule.sql", "utf8"));
  fixture.sqlite.prepare("INSERT INTO monthly_report_schedule (user_id,client_key,recipient,enabled,monitor_ids,revision,start_month) VALUES (?,?,?,?,?,?,?)").run("a", "acme", "qa@example.test", 1, membershipFingerprint(["m1"]), "rev", "2027-01");
});

describe("monthly report scheduling", () => {
  it("uses previous calendar month, including year boundaries; first delivery is next month", () => {
    expect(monthlyReportWindow(new Date("2027-01-01T11:59:59Z")).due).toBe(false);
    const w = monthlyReportWindow(now);
    expect(w.from.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(w.to.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(w.due).toBe(true);
    expect(nextReportMonth(new Date("2026-12-20T00:00:00Z"))).toBe("2027-01");
  });
  it("rejects recipient lists, injected headers and invalid addresses", () => {
    expect(validReportRecipient("user+tag@example.test")).toBe(true);
    for (const value of ["a@b.test,b@b.test", "a@b.test\r\nBcc:x@y.test", "Name <a@b.test>", "a@b", "a..b@c.test"]) expect(validReportRecipient(value)).toBe(false);
  });
  it("claims once across overlapping runs, sends only owner's PDF and remembers SMTP acceptance", async () => {
    const send = vi.fn(async (mail: { recipient: string; pdf: Buffer; period: string }) => {
      expect(mail.recipient).toBe("qa@example.test");
      expect(mail.period).toBe("2026-12");
      expect(mail.pdf.subarray(0, 5).toString()).toBe("%PDF-");
    });
    await Promise.all([runMonthlyReports(now, send), runMonthlyReports(now, send)]);
    await runMonthlyReports(now, send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(fixture.sqlite.prepare("SELECT last_status FROM monthly_report_schedule").get()).toEqual({ last_status: "sent" });
  });
  it("pauses after membership changes and does not send cross-owner data", async () => {
    fixture.sqlite.exec("INSERT INTO monitor VALUES ('m3','a','New portal','acme')");
    const send = vi.fn();
    expect(await runMonthlyReports(now, send)).toMatchObject({ review: 1 });
    expect(send).not.toHaveBeenCalled();
    expect(fixture.sqlite.prepare("SELECT enabled,last_status FROM monthly_report_schedule").get()).toEqual({ enabled: 0, last_status: "review" });
  });
  it("does not auto-retry uncertain delivery and does not claim without SMTP", async () => {
    expect(await runMonthlyReports(now)).toEqual({ sent: 0, failed: 0, review: 0 });
    const send = vi.fn(async () => { throw Error("timeout"); });
    await runMonthlyReports(now, send);
    await runMonthlyReports(now, send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(fixture.sqlite.prepare("SELECT last_status FROM monthly_report_schedule").get()).toEqual({ last_status: "failed" });
  });
  it("does not send before activation or when disabled", async () => {
    const send = vi.fn();
    fixture.sqlite.exec("UPDATE monthly_report_schedule SET start_month='2027-02'");
    await runMonthlyReports(now, send);
    fixture.sqlite.exec("UPDATE monthly_report_schedule SET start_month='2027-01', enabled=0");
    await runMonthlyReports(now, send);
    expect(send).not.toHaveBeenCalled();
  });
});
