import { validateCronSecret } from "@/lib/cron-secret";
import { runMonthlyReports } from "@/lib/monthly-reports";

export async function POST(request: Request) {
  if (!validateCronSecret(request.headers.get("x-cron-secret"))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  return Response.json(await runMonthlyReports());
}
