import { and, eq, gte, lt, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { monitor, checkResult } from "@/db/schema";
import { clientKey } from "@/lib/client-groups";
import type { ReportRow } from "@/lib/availability-report";

/** Aggregate recorded checks only, scoped by owner, including monitors without samples. */
export async function loadAvailabilityReport(userId: string, range: { from: Date; to: Date }): Promise<ReportRow[]> {
  const rows = await db.select({
    id: monitor.id,
    name: monitor.name,
    clientName: monitor.clientName,
    total: sql<number>`count(${checkResult.id})`.mapWith(Number),
    ok: sql<number>`sum(case when ${checkResult.ok} = 1 then 1 else 0 end)`.mapWith(Number),
    latencySum: sql<number>`sum(case when ${checkResult.ok} = 1 then coalesce(${checkResult.responseTimeMs}, 0) else 0 end)`.mapWith(Number),
    latencyCount: sql<number>`sum(case when ${checkResult.ok} = 1 and ${checkResult.responseTimeMs} is not null then 1 else 0 end)`.mapWith(Number),
  }).from(monitor).leftJoin(checkResult, and(
    eq(checkResult.monitorId, monitor.id),
    gte(checkResult.createdAt, range.from),
    lt(checkResult.createdAt, range.to),
    or(isNull(checkResult.duringMaintenance), eq(checkResult.duringMaintenance, false)),
  )).where(eq(monitor.userId, userId)).groupBy(monitor.id);
  return rows.sort((a, b) => clientKey(a.clientName).localeCompare(clientKey(b.clientName)) || a.name.localeCompare(b.name));
}
