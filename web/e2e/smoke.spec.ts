import { expect, test } from "@playwright/test";
import { API_URL } from "../playwright.config";

// Every top-level page loads, has its heading, logs no errors, and fits the screen
// (this file also runs on a phone-sized viewport).
const PAGES = ["/", "/players", "/compare", "/compare/steve-smith-vs-virat-kohli-30a45b23-ba607b88", "/venues", "/lab", "/lab?bat=ba607b88&bowl=462411b3&stage=death", "/xi", "/xi/leaderboard", "/auction"];

for (const path of PAGES) {
  test(`${path} loads cleanly`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // Failed requests are checked by URL below (the browser's own message doesn't name it).
    page.on("console", (m) => { if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) errors.push(m.text()); });
    page.on("response", (r) => {
      if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`);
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

test("a pair has one address for search engines, in <head>", async ({ request }) => {
  const own = "/compare/steve-smith-vs-virat-kohli-30a45b23-ba607b88";
  const views = [own, `${own}?format=IPL`, "/compare/virat-kohli-vs-steve-smith-ba607b88-30a45b23", "/compare?a=ba607b88&b=30a45b23&format=Test"];
  for (const path of views) {
    const head = (await (await request.get(path)).text()).split("</head>")[0];
    expect(head, path).toMatch(new RegExp(`rel="canonical" href="[^"]*${own}"`));
    expect(head, path).toMatch(/<title>[^<]*Virat Kohli[^<]*<\/title>/);
  }
  // Every shared format's totals are on that one page, whichever format it opens on.
  const ownHtml = await (await request.get(own)).text();
  expect(ownHtml).toContain("Career in every format");
  // Kohli's runs, asked of the API because every data load moves them.
  const kohli: { formats: { format: string; runs: number }[] } = await (await request.get(`${API_URL}/players/ba607b88`)).json();
  for (const format of ["Test", "ODI"]) {
    const runs = kohli.formats.find((f) => f.format === format)?.runs;
    expect(runs, `${format} runs from the API`).toBeGreaterThan(5000);
    expect(ownHtml, `${format} runs on the page`).toContain(`>${runs!.toLocaleString("en-IN")}<`);
  }
  // The tool with only one player picked (a player page's Compare button) stays out of search.
  const half = (await (await request.get("/compare?a=ba607b88&format=Test")).text()).split("</head>")[0];
  expect(half).toContain('<meta name="robots" content="noindex, follow"/>');
  expect(half).not.toContain('rel="canonical"');
  // Unknown pairs: the loading screen has already gone out as a 200, so noindex says it.
  for (const path of ["/compare/nobody-vs-no-one-00000000-00000001", "/compare/nonsense"]) {
    expect(await (await request.get(path)).text(), path).toContain('<meta name="robots" content="noindex"/>');
  }
});

test("search a player and open their page", async ({ page }) => {
  await page.goto("/players?q=Kohli");
  await page.getByRole("link", { name: /Kohli/ }).first().click();
  await page.waitForURL(/\/players\/[\w-]+/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Kohli");
});

test("the site's other addresses send visitors to whatifxi.com", async ({ request }) => {
  const path = "/players/ba607b88?format=ODI";
  for (const host of ["gully11-dev.vercel.app", "www.whatifxi.com"]) {
    const r = await request.get(path, { headers: { host }, maxRedirects: 0 });
    expect(r.status(), host).toBe(308);
    expect(r.headers().location).toBe(`https://whatifxi.com${path}`);
  }
  // A preview build of a change still opens.
  const preview = await request.get("/", { headers: { host: "gully11-dev-git-a-change.vercel.app" }, maxRedirects: 0 });
  expect(preview.status()).toBe(200);
});

test("link-preview pictures draw for players, grounds and pairs", async ({ request }) => {
  // These answered 500 on Vercel and Hostinger: their fonts were read from disk, and
  // neither deployed build carries web/assets.
  const [venue]: { id: string }[] = await (await request.get(`${API_URL}/venues`)).json();
  for (const path of ["/players/ba607b88", `/venues/${venue.id}`, "/compare/virat-kohli-vs-steve-smith-ba607b88-30a45b23"]) {
    const r = await request.get(`${path}/opengraph-image`);
    expect(r.status(), path).toBe(200);
    expect(r.headers()["content-type"], path).toBe("image/png");
  }
});

test("the Men / Women switch flips the players list and stays on", async ({ page, isMobile }) => {
  await page.goto("/players");
  await expect(page.getByText(/men's players/i).first()).toBeVisible();
  // On a phone the switch lives in the menu.
  if (isMobile) await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("radio", { name: "Women" }).last().click();
  await page.waitForURL(/g=w/);
  await expect(page.getByText(/women's players/i).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Ellyse Perry" })).toBeVisible();
  // The choice is remembered on the next visit, without ?g= in the link.
  await page.goto("/players");
  await expect(page.getByText(/women's players/i).first()).toBeVisible();
});

test("profiles say when Afghanistan matches are missing, and only then", async ({ page }) => {
  const note = page.getByText("aren't counted: our ball-by-ball source has no record of them");
  // Not waiting for the photo: it comes from Wikimedia, which can be slow.
  const open = (path: string) => page.goto(`/players/${path}`, { waitUntil: "domcontentloaded" });
  // Kohli's T20Is (and all T20, which includes them), but not his IPL; Rashid Khan everywhere.
  for (const [path, text] of [["ba607b88?format=T20I", "T20Is against Afghanistan"], ["ba607b88?format=T20", "T20Is against Afghanistan"], ["5f547c8b", "Matches for Afghanistan"]]) {
    await open(path);
    await expect(note).toContainText(text);
  }
  // Rashid Khan's page opens on the IPL, where his figures are complete.
  await expect(note).not.toContainText("differ from official");
  for (const path of ["ba607b88?format=IPL", "30a45b23?format=Test"]) {   // Australia haven't played them in a Test
    await open(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page.locator("#overview")).toBeVisible();
    await expect(note).toHaveCount(0);
  }
});

test("women's profiles say when early matches are missing, and only then", async ({ page }) => {
  const note = page.getByText("aren't counted: our ball-by-ball source has no record of them");
  const open = (path: string) => page.goto(`/players/${path}`, { waitUntil: "domcontentloaded" });
  // Mithali Raj began long before 2017.
  for (const [format, text] of [["W-ODI", "Most women's ODIs before 2017"], ["W-T20I", "Many women's T20Is before 2017"], ["W-T20", "Many women's T20Is before 2017"]]) {
    await open(`ec2269dc?format=${format}`);
    await expect(note).toContainText(text);
    await expect(note).toContainText("well below official ones");
  }
  // Not Smriti Mandhana's WPL, nor Shafali Verma, who began in 2019.
  for (const path of ["5d2eda89?format=WPL", "d8f59089?format=W-T20I"]) {
    await open(path);
    await expect(page.locator("#overview")).toBeVisible();
    await expect(note).toHaveCount(0);
  }
});

test("the comparison chart's labels fit beside it", async ({ page }) => {
  await page.goto("/compare/steve-smith-vs-virat-kohli-30a45b23-ba607b88?format=Test", { waitUntil: "domcontentloaded" });
  const labels = page.locator(".recharts-polar-angle-axis-tick text");
  await expect(labels).toHaveCount(4);
  const cut = await labels.evaluateAll((els) => els.filter((el) => {
    const label = el.getBoundingClientRect(), chart = el.closest("svg")!.getBoundingClientRect();
    return label.left < chart.left || label.right > chart.right || label.top < chart.top;
  }).map((el) => el.textContent));
  expect(cut).toEqual([]);
});
