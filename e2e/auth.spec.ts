import { expect, test } from "@playwright/test";
import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";

// One independent lifecycle against a fresh test-only database, with no network
// requests to real monitor destinations or production services.
test("first admin setup, sign-in and protected dashboard", async ({ page, request, browser }) => {
  const email = "qa-admin@example.test";
  const password = "test-only-password-123";
  await expect.poll(async () => (await (await request.get("/api/setup/status")).json()).needsSetup).toBe(true);
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup$/);
  await page.locator("#email").fill(email);
  await page.locator("#username").fill("qaadmin");
  await page.locator("#password").fill(password);
  await page.locator("#confirmPassword").fill(password);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/login$/, { timeout: 20_000 });
  await expect.poll(async () => (await (await request.get("/api/setup/status")).json()).needsSetup).toBe(false);
  await page.locator("#login").fill(email);
  await page.locator("#password").fill(password);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 20_000 });
  const monitors = await page.request.get("/api/monitors");
  expect(monitors.status()).toBe(200);
  expect(await monitors.json()).toEqual([]);

  // Seed isolated fixtures without calling real destinations.
  const db = new Database(process.env.DATABASE_URL!.slice(5));
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  try {
    const owner = db.prepare('SELECT id FROM user WHERE email = ?').get(email) as { id: string };
    db.prepare('UPDATE user SET onboarding_completed = 1 WHERE id = ?').run(owner.id);
    const insert = db.prepare('INSERT INTO monitor (id, user_id, name, client_name, url, paused, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)');
    const now = Math.floor(Date.now() / 1000);
    insert.run(ids[0], owner.id, "Portal QA", "Acme", "https://portal.example.test", now);
    insert.run(ids[1], owner.id, "API QA", "acme", "https://api.example.test", now);
    insert.run(ids[2], owner.id, "Other QA", null, "https://other.example.test", now);
    const activate = db.prepare('UPDATE monitor SET paused = 0, interval_minutes = 60, last_check_at = ?, current_status = ? WHERE id = ?');
    const result = db.prepare('INSERT INTO check_result (id, monitor_id, status_code, response_time_ms, ok, created_at) VALUES (?, ?, ?, ?, ?, ?)');
    for (const [index, ok, code, latency] of [[0, 1, 200, 124], [1, 0, 503, 850]]) {
      activate.run(now, ok, ids[index]);
      result.run(randomUUID(), ids[index], code, latency, ok, now);
    }
  } finally {
    db.close();
  }
  const rename = await page.request.patch(`/api/monitors/${ids[0]}`, { data: { clientName: "  ACME  " } });
  expect(rename.status()).toBe(200);
  expect(await rename.json()).toMatchObject({ clientName: "ACME" });
  const unchanged = await page.request.patch(`/api/monitors/${ids[0]}`, { data: { name: "Portal QA" } });
  expect(await unchanged.json()).toMatchObject({ clientName: "ACME" });
  await page.route("**/api/favicon?*", route => route.fulfill({ status: 404, body: "" }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dashboard");
  const clients = page.getByRole("region", { name: /Estado por cliente|Client health/i });
  await expect(clients).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("dashboard-desktop.png"), fullPage: true, animations: "disabled" });
  await clients.getByRole("link", { name: /acme/i }).click();
  await expect(page).toHaveURL(/\/monitors\?client=acme/);
  await expect(page.getByText("Portal QA", { exact: true })).toBeVisible();
  await expect(page.getByText("API QA", { exact: true })).toBeVisible();
  await expect(page.getByText("Other QA", { exact: true })).toHaveCount(0);
  const filter = page.getByRole("combobox", { name: /Filtrar por cliente|Filter by client/i });
  await filter.selectOption("all");
  await expect(page.getByText("Other QA", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Por estado|By status/i }).click();
  await expect(page.getByRole("button", { name: /Por estado|By status/i })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /Por cliente|By client/i }).click();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`monitor-groups-${width}.png`), fullPage: true, animations: "disabled" });
  }
  await page.goto("/dashboard");
  await expect(clients).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("dashboard-mobile.png"), fullPage: true, animations: "disabled" });
  const publicStatus = await request.get("/api/status/qaadmin");
  expect(publicStatus.status()).toBe(200);
  expect(JSON.stringify(await publicStatus.json())).not.toContain("clientName");
  const clear = await page.request.patch(`/api/monitors/${ids[0]}`, { data: { clientName: null } });
  expect(await clear.json()).toMatchObject({ clientName: null });

  const guest = await browser.newContext();
  try {
    const guestPage = await guest.newPage();
    await guestPage.goto("http://127.0.0.1:3077/dashboard");
    await expect(guestPage).toHaveURL(/\/login\?callbackUrl=/);
  } finally {
    await guest.close();
  }
});
