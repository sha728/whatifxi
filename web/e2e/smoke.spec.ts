import { expect, test } from "@playwright/test";

// Every top-level page loads, has its heading, logs no errors, and fits the screen
// (this file also runs on a phone-sized viewport).
const PAGES = ["/", "/players", "/compare", "/venues", "/xi", "/xi/leaderboard", "/auction"];

for (const path of PAGES) {
  test(`${path} loads cleanly`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // Failed requests are checked by URL below (the browser's own message doesn't name it).
    page.on("console", (m) => { if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) errors.push(m.text()); });
    page.on("response", (r) => {
      // Vercel Analytics only exists on Vercel; locally its script 404s.
      if (r.status() >= 400 && !new URL(r.url()).pathname.startsWith("/_vercel/")) errors.push(`${r.status()} ${r.url()}`);
    });
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, "page scrolls sideways").toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });
}

test("search a player and open their page", async ({ page }) => {
  await page.goto("/players?q=Kohli");
  await page.getByRole("link", { name: /Kohli/ }).first().click();
  await page.waitForURL(/\/players\/[\w-]+/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Kohli");
});

test("the Men / Women switch flips the players list and stays on", async ({ page, isMobile }) => {
  await page.goto("/players");
  await expect(page.getByText(/men's players/i).first()).toBeVisible();
  // On a phone the switch lives in the menu.
  if (isMobile) await page.getByRole("button", { name: "Menu" }).click();
  // A click that lands before the switch has hydrated does nothing, so try again until it takes.
  await expect(async () => {
    await page.getByRole("radio", { name: "Women" }).last().click();
    await page.waitForURL(/g=w/, { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByText(/women's players/i).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Ellyse Perry" })).toBeVisible();
  // The choice is remembered on the next visit, without ?g= in the link.
  await page.goto("/players");
  await expect(page.getByText(/women's players/i).first()).toBeVisible();
});
