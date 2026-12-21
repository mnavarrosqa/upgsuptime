import { expect, test } from "@playwright/test";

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

  const guest = await browser.newContext();
  try {
    const guestPage = await guest.newPage();
    await guestPage.goto("http://127.0.0.1:3077/dashboard");
    await expect(guestPage).toHaveURL(/\/login\?callbackUrl=/);
  } finally {
    await guest.close();
  }
});
