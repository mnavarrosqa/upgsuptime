/** Client names are private monitor metadata. Empty names are the unassigned group. */
export function clientKey(value: string | null | undefined): string {
  return (value ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

export type ClientGroup<T> = { key: string; name: string | null; monitors: T[] };

export function groupByClient<T extends { clientName?: string | null }>(monitors: T[]): ClientGroup<T>[] {
  const groups = new Map<string, ClientGroup<T>>();
  for (const m of monitors) {
    const key = clientKey(m.clientName);
    const existing = groups.get(key);
    if (existing) existing.monitors.push(m);
    else groups.set(key, { key, name: key ? m.clientName!.normalize("NFC").trim().replace(/\s+/g, " ") : null, monitors: [m] });
  }
  return Array.from(groups.values()).sort((a, b) => {
    if (a.key === b.key) return 0;
    if (!a.key) return 1;
    if (!b.key) return -1;
    return a.key.localeCompare(b.key);
  });
}

export function clientMonitorsHref(key: string): string {
  return `/monitors?${new URLSearchParams({ client: key }).toString()}`;
}
