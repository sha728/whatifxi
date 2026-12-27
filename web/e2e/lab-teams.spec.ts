import { expect, test } from "@playwright/test";
import { content } from "./helpers";

test("pick two sides, play the series, watch a match", async ({ page }) => {
  await page.goto("/lab");
  await page.getByRole("link", { name: "Team v team" }).first().click();
  await page.waitForURL(/\/lab\/teams/);
  await page.getByRole("radio", { name: "ODI" }).click();
  await page.waitForURL(/format=ODI/);
  await page.getByRole("combobox", { name: "First side: year" }).click();
  await page.getByRole("option", { name: "2011" }).click();
  await page.waitForURL(/a=India%3A2011/);

  await page.getByRole("button", { name: "Play best of five" }).click();
  await page.waitForURL(/seed=\d+/);
  await expect(content(page).getByRole("heading", { level: 2 }).filter({ hasText: /win \d–\d|All square/ })).toBeVisible();
  await expect(content(page).getByText("MS Dhoni").first()).toBeVisible();

  await page.getByRole("link", { name: "Watch match 1" }).click();
  await page.waitForURL(/\/lab\/teams\/match/);
  await page.getByRole("button", { name: "Skip to result" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/won|tied/i);
  await expect(page.getByRole("link", { name: "Next match" })).toBeVisible();
});

test("only the page itself is for search engines, not each series", async ({ request }) => {
  const head = async (path: string) => (await (await request.get(path)).text()).split("</head>")[0];
  expect(await head("/lab/teams")).toMatch(/rel="canonical" href="[^"]*\/lab\/teams"/);
  expect(await head("/lab/teams?format=ODI")).toContain('content="noindex, follow"');
});

test("a player's deeper figures open from the links at the top", async ({ page }) => {
  await page.goto("/players/ba607b88");
  const splits = page.locator("details#splits");
  await expect(splits).not.toHaveAttribute("open");
  await page.getByRole("navigation", { name: "On this page" }).getByRole("link", { name: "Splits" }).click();
  await expect(splits).toHaveAttribute("open");
});

test("choose every player: swap one, or build a side from nothing", async ({ page }) => {
  await page.goto("/lab/teams");
  const add = async (name: string) => {
    await page.getByPlaceholder("Type a name…").fill(name);
    await page.getByRole("option", { name }).first().click();
  };
  // Swapping one player makes the side yours.
  await page.getByRole("button", { name: "Swap Rohit Sharma" }).click();
  await add("Virat Kohli");
  const mine = page.getByRole("group", { name: "XI 1" });
  await expect(mine.getByText("Virat Kohli")).toBeVisible();
  await expect(mine.getByText("Rohit Sharma")).toHaveCount(0);

  // Moving a player in the batting order, and back to the usual one.
  await mine.getByRole("combobox", { name: "Jasprit Bumrah bats at" }).click();
  await page.getByRole("option", { name: "1", exact: true }).click();
  await expect(mine.getByRole("listitem").first()).toContainText("Jasprit Bumrah");
  await expect(mine.getByRole("listitem").nth(1)).toContainText("Virat Kohli");
  await mine.getByRole("button", { name: "Use their usual order" }).click();
  await expect(mine.getByRole("listitem").last()).toContainText("Jasprit Bumrah");

  // The other side from nothing, one player after another.
  await page.getByRole("combobox", { name: "Second side: team" }).click();
  await page.getByRole("option", { name: "Build your own XI" }).click();
  await expect(page.getByRole("button", { name: "Pick eleven each to play" })).toBeDisabled();
  const theirs = page.getByRole("group", { name: "XI 2" });
  await theirs.getByRole("button", { name: "Add a player" }).click();
  const names = ["Chris Gayle", "David Warner", "Virat Kohli", "Steve Smith", "AB de Villiers", "MS Dhoni",
    "Shakib Al Hasan", "Rashid Khan", "Dale Steyn", "Trent Boult", "Mitchell Starc"];
  for (const [i, name] of names.entries()) {
    await add(name);
    await expect(theirs.getByRole("listitem")).toHaveCount(i + 1);
  }
  await page.getByRole("button", { name: "Play best of five" }).click();
  await page.waitForURL(/seed=\d+/);
  await expect(page.getByRole("region", { name: "Result" })).toContainText(/XI 1 win|XI 2 win|All square/);
});

test("name a side, play, read the scores and share the series", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/lab/teams");
  await page.getByRole("combobox", { name: "Jasprit Bumrah bats at" }).click();
  await page.getByRole("option", { name: "10", exact: true }).click();
  // Straight from typing the name to Play: neither is lost.
  await page.getByRole("textbox", { name: "Name XI 1" }).fill("Dad's XI");
  await page.getByRole("button", { name: "Play best of five" }).click();
  await page.waitForURL(/seed=\d+/);
  const result = page.getByRole("region", { name: "Result" });
  await expect(result).toContainText(/Dad's XI win|Chennai Super Kings win|All square/);
  const first = page.getByRole("listitem").filter({ hasText: "Best:" }).first();
  await expect(first).toContainText(/Dad's XI\d+/);

  await result.getByRole("button", { name: "Share this result" }).click();
  await expect(result).toContainText("Link copied");
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const said = await result.getByRole("heading").innerText();
  await page.goto(link);
  await expect(result.getByRole("heading")).toHaveText(said, { ignoreCase: true });
  await expect(page).toHaveTitle(/Dad's XI v Chennai Super Kings/);
});
