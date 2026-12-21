export function monthKey(date: Date) {
  return date.toISOString().slice(0, 7);
}

export function nextReportMonth(now: Date) {
  return monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)));
}

/** First day at 12:00 UTC (09:00 Argentina); catch up during the same month. */
export function monthlyReportWindow(now: Date) {
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const due = new Date(to.getTime() + 12 * 60 * 60 * 1000);
  return { from, to, period: monthKey(from), executionMonth: monthKey(to), due: now >= due };
}

export function validReportRecipient(value: unknown): value is string {
  // Single ASCII mailbox only; no display name, list, delimiter or header fields.
  return typeof value === "string" && value.length <= 254 &&
    /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(value) &&
    !value.startsWith(".") && !value.includes("..") && !value.split("@")[0].endsWith(".");
}

export function membershipFingerprint(ids: string[]) {
  return JSON.stringify([...new Set(ids)].sort());
}
