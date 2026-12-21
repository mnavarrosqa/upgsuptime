import { expect, test } from "@playwright/test";
import Database from "better-sqlite3";
import { writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

// One independent lifecycle against a fresh test-only database, with no network
// requests to real monitor destinations or production services.
test("first admin setup, sign-in and protected dashboard", async ({ page, request, browser }) => {
  test.setTimeout(60_000);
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
      result.run(randomUUID(), ids[index], code, latency, ok, now - 60);
    }
    // Include one older check, one excluded maintenance check and another owner's data.
    result.run(randomUUID(), ids[0], 200, 250, 1, now - 15 * 86400);
    db.prepare('INSERT INTO check_result (id,monitor_id,ok,during_maintenance,created_at) VALUES (?,?,0,1,?)').run(randomUUID(), ids[0], now - 30);
    const other = randomUUID();
    db.prepare('INSERT INTO user (id,email,username,password_hash,created_at) VALUES (?,?,?,?,?)').run(other, "other@example.test", "otherqa", "test-only", now);
    insert.run(randomUUID(), other, "Private other owner", "Acme", "https://private.example.test", now);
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
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/reports?days=7&client=acme");
  await expect(page.getByRole("heading", {name: /Availability reports|Informes de disponibilidad/})).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Portal QA" })).toContainText("124 ms");
  await expect(page.getByRole("row").filter({ hasText: "Portal QA" })).toContainText("100");
  await expect(page.getByText("Other QA", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Private other owner")).toHaveCount(0);
  const pdf = await page.request.get("/api/reports/pdf?days=7&client=acme");
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect(pdf.headers()["cache-control"]).toContain("no-store");
  const pdfBytes = await pdf.body();
  expect(pdfBytes.subarray(0,5).toString()).toBe("%PDF-");
  await writeFile(test.info().outputPath("availability-example.pdf"), pdfBytes);
  expect((await request.get("/api/reports/pdf?days=7")).status()).toBe(401);
  expect((await request.put("/api/reports/monthly", { data: { client: "acme", enabled: true, recipient: "qa@example.test" } })).status()).toBe(401);
  expect((await page.request.put("/api/reports/monthly", { data: { client: "unknown", enabled: true, recipient: "qa@example.test" } })).status()).toBe(404);
  expect((await page.request.put("/api/reports/monthly", { data: { client: "acme", enabled: true, recipient: "qa@example.test,other@example.test" } })).status()).toBe(400);
  await page.getByLabel(/Recipient email|Correo del destinatario/).fill("qa@example.test");
  await page.getByLabel(/Enable monthly delivery|Activar envío mensual/).check();
  await page.getByRole("button", { name: /Save email settings|Guardar envío mensual/ }).click();
  await expect(page.getByText(/Saved. First eligible delivery|Guardado. Primer envío previsto/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(/Enable monthly delivery|Activar envío mensual/)).toBeChecked();
  await expect(page.getByLabel(/Recipient email|Correo del destinatario/)).toHaveValue("qa@example.test");
  await page.getByLabel(/Enable monthly delivery|Activar envío mensual/).uncheck();
  await page.getByRole("button", { name: /Save email settings|Guardar envío mensual/ }).click();
  await expect(page.getByText(/Monthly delivery disabled|Envío mensual desactivado/)).toBeVisible();
  const csv = await page.request.get("/api/reports/availability?days=7&client=acme");
  expect(csv.status()).toBe(200);
  expect(csv.headers()["cache-control"]).toContain("no-store");
  expect(await csv.text()).toContain('"1","0","100","124"');
  expect(await csv.text()).toContain('"1","1","0",""');
  expect(await csv.text()).not.toContain("Private other owner");
  expect(await csv.text()).not.toContain("Other QA");
  const csv30 = await page.request.get("/api/reports/availability?days=30&client=acme");
  expect(await csv30.text()).toContain('"2","0","100","187"');
  const unassigned = await page.request.get("/api/reports/availability?days=7&client=");
  expect(await unassigned.text()).toContain('"Other QA"');
  expect(await unassigned.text()).not.toContain("Portal QA");
  expect((await request.get("/api/reports/availability")).status()).toBe(401);
  await page.getByLabel(/Period|Período/).selectOption("30");
  await page.getByRole("button", { name: /Apply filters|Aplicar filtros/ }).click();
  await expect(page).toHaveURL(/days=30/);
  await expect(page.getByRole("row").filter({ hasText: "Portal QA" })).toContainText("187 ms");
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`reports-${width}.png`), fullPage: true, animations: "disabled" });
  }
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
