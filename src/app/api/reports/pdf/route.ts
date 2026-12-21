import { getServerSession } from "next-auth";
import { getLocale } from "next-intl/server";
import { authOptions } from "@/lib/auth";
import { loadAvailabilityReport } from "@/lib/availability-report-data";
import { reportFilters, reportRange } from "@/lib/availability-report";
import { availabilityPdf } from "@/lib/availability-pdf";
import { clientKey } from "@/lib/client-groups";

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const { days, client } = reportFilters(params.get("days"), params.get("client"));
  const range = reportRange(days);
  const rows = (await loadAvailabilityReport(session.user.id, range))
    .filter(row => client === null || clientKey(row.clientName) === client);
  const locale = await getLocale() === "es" ? "es" : "en";
  const pdf = await availabilityPdf(rows, range, locale, client === null ? null : rows[0]?.clientName ?? client);
  return new Response(new Uint8Array(pdf), { headers: {
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="upg-availability-${days}d.pdf"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}
