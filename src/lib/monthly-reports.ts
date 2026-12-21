import { and, eq, isNull, lte, lt, or } from "drizzle-orm";
import { db } from "@/db";
import { monitor, monthlyReportSchedule as schedule, user } from "@/db/schema";
import { clientKey } from "@/lib/client-groups";
import { availabilityPdf } from "@/lib/availability-pdf";
import { loadAvailabilityReport } from "@/lib/availability-report-data";
import { membershipFingerprint, monthlyReportWindow, validReportRecipient } from "@/lib/monthly-report-period";
import { getTransporter } from "@/lib/notify";

export async function currentClientMonitors(userId: string, key: string) {
  const rows = await db.select({ id: monitor.id, clientName: monitor.clientName }).from(monitor).where(eq(monitor.userId, userId));
  return rows.filter(row => clientKey(row.clientName) === key);
}

type Mail = { recipient: string; locale: "es" | "en"; period: string; pdf: Buffer };
export async function sendMonthlyReport(mail: Mail) {
  const transport = getTransporter();
  if (!transport) throw new Error("SMTP unavailable");
  const es = mail.locale === "es";
  const info = await transport.sendMail({
    from: process.env.SMTP_FROM ?? `"UPG Monitor" <${process.env.SMTP_USER}>`,
    to: { name: "", address: mail.recipient },
    subject: es ? `UPG Servicios | Informe mensual ${mail.period}` : `UPG Servicios | Monthly report ${mail.period}`,
    text: es ? "Adjuntamos el informe mensual de disponibilidad de los servicios monitorizados. Gracias por confiar en UPG Servicios." : "Attached is the monthly availability report for your monitored services. Thank you for choosing UPG Servicios.",
    attachments: [{ filename: `UPG-informe-${mail.period}.pdf`, content: mail.pdf, contentType: "application/pdf" }],
  });
  if (info.rejected?.length || (Array.isArray(info.accepted) && !info.accepted.length)) throw new Error("SMTP did not accept message");
}

/** At most one attempt per owner/client/calendar month. Ambiguous SMTP failures are
 * never retried automatically. A crash after claiming leaves "sending" for review. */
export async function runMonthlyReports(now = new Date(), deliver?: (mail: Mail) => Promise<void>) {
  const window = monthlyReportWindow(now);
  const counts = { sent: 0, failed: 0, review: 0 };
  if (!window.due || (!deliver && !getTransporter())) return counts;
  const send = deliver ?? sendMonthlyReport;
  const candidates = await db.select().from(schedule).where(and(
    eq(schedule.enabled, true), lte(schedule.startMonth, window.executionMonth),
    or(isNull(schedule.lastPeriod), lt(schedule.lastPeriod, window.period)),
  ));
  for (const item of candidates) {
    const key = and(eq(schedule.userId, item.userId), eq(schedule.clientKey, item.clientKey));
    const claimed = await db.update(schedule).set({ lastPeriod: window.period, lastStatus: "sending" }).where(and(
      key, eq(schedule.enabled, true), eq(schedule.revision, item.revision),
      or(isNull(schedule.lastPeriod), lt(schedule.lastPeriod, window.period)),
    )).returning({ revision: schedule.revision });
    if (!claimed.length) continue;
    async function finish(status: "sent" | "failed" | "review", disable = false) {
      await db.update(schedule).set({ lastStatus: status }).where(and(key, eq(schedule.lastPeriod, window.period)));
      if (disable) await db.update(schedule).set({ enabled: false }).where(and(key, eq(schedule.lastPeriod, window.period), eq(schedule.revision, item.revision)));
      counts[status]++;
    }
    try {
      const monitors = await currentClientMonitors(item.userId, item.clientKey);
      if (!item.clientKey || !validReportRecipient(item.recipient) || !monitors.length || membershipFingerprint(monitors.map(m => m.id)) !== item.monitorIds) {
        await finish("review", true); continue;
      }
      const [owner] = await db.select({ language: user.language }).from(user).where(eq(user.id, item.userId));
      if (!owner) { await finish("review", true); continue; }
      const rows = (await loadAvailabilityReport(item.userId, window)).filter(row => clientKey(row.clientName) === item.clientKey);
      if (membershipFingerprint(rows.map(r => r.id)) !== item.monitorIds) { await finish("review", true); continue; }
      const pdf = await availabilityPdf(rows, window, owner.language, rows[0]?.clientName ?? item.clientKey);
      // Recheck routing and membership immediately before sending. A concurrent edit
      // after SMTP has started cannot recall a message.
      const [current] = await db.select().from(schedule).where(key);
      const currentMonitors = await currentClientMonitors(item.userId, item.clientKey);
      if (!current?.enabled || current.revision !== item.revision) { await finish("review"); continue; }
      if (membershipFingerprint(currentMonitors.map(m => m.id)) !== item.monitorIds) { await finish("review", true); continue; }
      await send({ recipient: item.recipient, locale: owner.language, period: window.period, pdf });
      await finish("sent");
    } catch {
      // Do not log recipient, payload or SMTP error containing personal data.
      await finish("failed");
    }
  }
  return counts;
}
