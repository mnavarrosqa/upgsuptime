import { getServerSession } from "next-auth";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { authOptions } from "@/lib/auth";
import { db } from "@/db";
import { monthlyReportSchedule as schedule } from "@/db/schema";
import { clientKey } from "@/lib/client-groups";
import { currentClientMonitors } from "@/lib/monthly-reports";
import { membershipFingerprint, nextReportMonth, validReportRecipient } from "@/lib/monthly-report-period";

export async function PUT(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (request.headers.get("sec-fetch-site") === "cross-site" || !request.headers.get("content-type")?.startsWith("application/json")) return Response.json({ error: "Invalid request" }, { status: 400 });
  const text = await request.text();
  if (text.length > 4096) return Response.json({ error: "Request too large" }, { status: 413 });
  let body;
  try { body = JSON.parse(text); } catch { return Response.json({ error: "Invalid JSON" }, { status: 400 }); }
  if (!body || typeof body.client !== "string" || body.client.length > 80 || typeof body.enabled !== "boolean") return Response.json({ error: "Invalid client or settings" }, { status: 400 });
  const key = clientKey(body.client);
  if (!key) return Response.json({ error: "Named client required" }, { status: 400 });
  const owner = session.user.id;
  const [previous] = await db.select().from(schedule).where(and(eq(schedule.userId, owner), eq(schedule.clientKey, key)));
  if (!body.enabled) {
    if (previous) await db.update(schedule).set({ enabled: false, revision: randomUUID() }).where(and(eq(schedule.userId, owner), eq(schedule.clientKey, key)));
    return Response.json({ enabled: false });
  }
  const recipient = typeof body.recipient === "string" ? body.recipient.trim() : null;
  if (!validReportRecipient(recipient)) return Response.json({ error: "One valid recipient email required" }, { status: 400 });
  const monitors = await currentClientMonitors(owner, key);
  if (!monitors.length) return Response.json({ error: "Client not found" }, { status: 404 });
  const next = {
    recipient, enabled: true, monitorIds: membershipFingerprint(monitors.map(m => m.id)),
    revision: randomUUID(), startMonth: nextReportMonth(new Date()),
  };
  await db.insert(schedule).values({ userId: owner, clientKey: key, ...next })
    .onConflictDoUpdate({ target: [schedule.userId, schedule.clientKey], set: next });
  return Response.json({ enabled: true, startMonth: next.startMonth });
}
