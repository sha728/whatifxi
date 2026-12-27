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

test("play a classic in one tap", async ({ page }) => {
  await page.goto("/lab/teams");
  await page.getByRole("button", { name: "India 2011 v Australia 2003" }).click();
  await page.waitForURL(/seed=\d+/);
  await expect(page.getByRole("region", { name: "Result" })).toContainText(/India 2011 win|Australia 2003 win|All square/);
  // A side of your own made from it keeps everyone as they were that year.
  await page.getByRole("combobox", { name: "Virat Kohli bats at" }).click();
  await page.getByRole("option", { name: "1", exact: true }).click();
  await expect(page.getByRole("group", { name: "XI 1" }).getByRole("listitem").first()).toContainText(/Virat Kohli.*2011/);
});

test("drag a player up the order", async ({ page }) => {
  await page.goto("/lab/teams");
  const rows = page.getByRole("group", { name: "Mumbai Indians" }).getByRole("listitem");
  const mine = page.getByRole("group", { name: "XI 1" }).getByRole("listitem");
  const second = (await rows.nth(1).getByRole("link").innerText()).trim();
  const fourth = (await rows.nth(3).getByRole("link").innerText()).trim();
  const grip = rows.nth(3).getByTitle("Drag to reorder");
  await grip.scrollIntoViewIfNeeded();
  const from = (await grip.boundingBox())!;
  const to = (await rows.nth(1).boundingBox())!;
  await page.mouse.move(from.x + 10, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(mine.nth(1)).toContainText(fourth);
  await expect(mine.nth(2)).toContainText(second);
});

test("choose the ground and who bats first", async ({ page }) => {
  await page.goto("/lab/teams");
  await expect(page.getByRole("combobox", { name: "Ground" })).toHaveCount(0);
  await page.getByRole("button", { name: "More choices" }).click();
  await page.getByRole("combobox", { name: "Ground" }).click();
  await page.getByRole("option", { name: /Wankhede Stadium/ }).click();
  await page.waitForURL(/at=/);
  await page.getByRole("radiogroup", { name: "Bats first" }).getByRole("radio", { name: "Chennai Super Kings" }).click();
  await page.waitForURL(/first=b/);
  await page.getByRole("button", { name: "Play best of five" }).click();
  await page.waitForURL(/seed=\d+/);
  await expect(page.getByRole("region", { name: "Result" })).toContainText("Played at Wankhede Stadium");
  await page.getByRole("link", { name: "Watch match 1" }).click();
  await page.waitForURL(/match\?.*first=b/);
  await expect(page.getByText(/^Toss:/)).toHaveCount(0);
});

test("women's sides: switch over, play, and search finds women only", async ({ page }) => {
  await page.goto("/lab/teams");
  await content(page).getByRole("radio", { name: "Women" }).click();
  await page.waitForURL(/format=W-T20I/);
  await expect(page.getByRole("group", { name: "India 2026" })).toContainText("Smriti Mandhana");
  // The Lab's other half stays on the women's side, and so does the switch at the top.
  await page.getByRole("link", { name: "Batter v bowler" }).click();
  await expect(content(page).getByRole("radio", { name: "Women" })).toBeChecked();
  await expect(content(page).getByRole("link", { name: /Mandhana v Schutt/ })).toBeVisible();
  await page.getByRole("link", { name: "Team v team" }).first().click();
  await page.getByRole("button", { name: "Australia 2020 v India 2020" }).click();
  await page.waitForURL(/seed=\d+/);
  await expect(page.getByRole("region", { name: "Result" })).toContainText(/Australia 2020 win|India 2020 win|All square/);

  await page.getByRole("button", { name: "Swap Alyssa Healy" }).click();
  await page.getByPlaceholder("Type a name…").fill("Smith");
  await expect(page.getByRole("option").first()).toBeVisible();
  await expect(page.getByRole("option", { name: "Steve Smith" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await content(page).getByRole("radio", { name: "Men", exact: true }).click();
  await page.waitForURL(/format=IPL/);
  await expect(page.getByRole("group", { name: "Mumbai Indians" })).toBeVisible();
});
