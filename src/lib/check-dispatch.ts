import { runCheck, type RunCheckResult } from "@/lib/run-check";

// Next can load the scheduler and API routes through separate module bundles.
// Sharing the map on globalThis keeps one in-flight check per monitor in a Node
// process, even when a manual check, import and scheduled tick arrive together.
const g = globalThis as typeof globalThis & {
  __upgMonitorChecks?: Map<string, Promise<RunCheckResult>>;
};
const inFlight = (g.__upgMonitorChecks ??= new Map());

export function dispatchCheck(...args: Parameters<typeof runCheck>): Promise<RunCheckResult> {
  const id = args[0].id;
  const existing = inFlight.get(id);
  if (existing) return existing;

  // Publish the promise before starting work so even synchronous errors are
  // handled by the same cleanup path. All callers observe the same result.
  const pending = Promise.resolve().then(() => runCheck(...args)).finally(() => {
    if (inFlight.get(id) === pending) inFlight.delete(id);
  });
  inFlight.set(id, pending);
  return pending;
}
