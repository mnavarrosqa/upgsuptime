import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Monitor } from "@/db/schema";
import type { RunCheckResult } from "@/lib/run-check";
import { dispatchCheck } from "./check-dispatch";

const { runCheck } = vi.hoisted(() => ({ runCheck: vi.fn() }));
vi.mock("@/lib/run-check", () => ({ runCheck }));
const monitor = (id: string) => ({ id } as Monitor);
const owner = { email: "qa@example.test", language: "es" as const };
const result = (id: string): RunCheckResult => ({ monitorId: id, ok: true, responseTimeMs: 42 });

function deferred() {
  let resolve!: (value: RunCheckResult) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<RunCheckResult>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe("check dispatch", () => {
  beforeEach(() => { runCheck.mockReset(); });

  it("coalesces a scheduled and manual check for the same monitor", async () => {
    const d = deferred();
    runCheck.mockReturnValueOnce(d.promise);
    const a = dispatchCheck(monitor("a"), owner);
    const b = dispatchCheck(monitor("a"), owner, { manual: true });
    expect(a).toBe(b);
    await Promise.resolve();
    expect(runCheck).toHaveBeenCalledTimes(1);
    d.resolve(result("a"));
    await expect(Promise.all([a, b])).resolves.toEqual([result("a"), result("a")]);
    runCheck.mockResolvedValueOnce(result("a"));
    await dispatchCheck(monitor("a"), owner);
    expect(runCheck).toHaveBeenCalledTimes(2);
  });

  it("allows distinct monitors to run concurrently", async () => {
    const a = deferred();
    const b = deferred();
    runCheck.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const x = dispatchCheck(monitor("a"), owner);
    const y = dispatchCheck(monitor("b"), owner);
    await Promise.resolve();
    expect(runCheck).toHaveBeenCalledTimes(2);
    a.resolve(result("a")); b.resolve(result("b"));
    await expect(Promise.all([x, y])).resolves.toEqual([result("a"), result("b")]);
  });

  it("releases a failed check so it can be retried", async () => {
    const d = deferred();
    runCheck.mockReturnValueOnce(d.promise);
    const a = dispatchCheck(monitor("a"), owner);
    const b = dispatchCheck(monitor("a"), owner);
    const rejection = Promise.allSettled([a, b]);
    d.reject(new Error("failed"));
    expect((await rejection).map((r) => r.status)).toEqual(["rejected", "rejected"]);
    runCheck.mockResolvedValueOnce(result("a"));
    await expect(dispatchCheck(monitor("a"), owner)).resolves.toEqual(result("a"));
    expect(runCheck).toHaveBeenCalledTimes(2);
  });
});
