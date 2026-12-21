import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { loadAvailabilityReport } from "@/lib/availability-report-data";
import { availabilityCsv, reportFilters, reportRange } from "@/lib/availability-report";
import { clientKey } from "@/lib/client-groups";

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const { days, client } = reportFilters(params.get("days"), params.get("client"));
  const range = reportRange(days);
  const rows = (await loadAvailabilityReport(session.user.id, range))
    .filter(row => client === null || clientKey(row.clientName) === client);
  return new Response(availabilityCsv(rows, range), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="availability-${days}d.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
