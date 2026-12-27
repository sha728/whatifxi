import { expect, test } from "@playwright/test";
import { content } from "./helpers";

test("pick a batter and a bowler, change the scenario, play it out", async ({ page }) => {
  await page.goto("/lab");
  for (const [slot, type, name] of [[0, "Virat Kohli", /^Virat Kohli/], [1, "Bumrah", /^Jasprit Bumrah/]] as const) {
    await content(page).getByRole("combobox").nth(slot).click();
    await page.getByPlaceholder("Type a name…").fill(type);
    await page.getByRole("option", { name }).first().click();
    await expect(content(page).getByRole("combobox").nth(slot)).toContainText(name);
  }
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Virat Kohli v Jasprit Bumrah");

  // Every choice goes into the address, and the figures follow it.
  await page.getByRole("radio", { name: "Death overs" }).click();
  await page.waitForURL(/stage=death/);
  await page.getByRole("button", { name: "More choices" }).click();
  await page.getByRole("radio", { name: "Attacking" }).click();
  await page.waitForURL(/intent=attack/);
  await expect(page.getByRole("radio", { name: "Attacking" })).toBeChecked();
  await expect(content(page).getByText("When they really met")).toBeVisible();

  await page.getByRole("button", { name: "Play it out" }).click();
  await expect(content(page).getByText(/wins it\.|survives/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Play it again" })).toBeEnabled();

  await page.getByRole("button", { name: "Swap batter and bowler" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Jasprit Bumrah v Virat Kohli");
});

test("only the Lab itself is for search engines, not each scenario", async ({ request }) => {
  const head = async (path: string) => (await (await request.get(path)).text()).split("</head>")[0];
  expect(await head("/lab")).toMatch(/rel="canonical" href="[^"]*\/lab"/);
  expect(await head("/lab?bat=ba607b88&bowl=462411b3")).toContain('content="noindex, follow"');
});

test("a scenario that can't be worked out says so", async ({ page }) => {
  await page.goto("/lab?bat=ba607b88&bowl=ba607b88");
  await expect(content(page).getByText("Pick two different players.")).toBeVisible();
  await page.goto("/lab?bat=ba607b88&bowl=nobody");
  await expect(content(page).getByText("isn’t in the records")).toBeVisible();
});

test("women's T20Is: a duel, and crossing over starts again", async ({ page }) => {
  await page.goto("/lab?g=w");
  await content(page).getByRole("link", { name: /Mandhana v Schutt/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Smriti Mandhana v Megan Schutt");
  await content(page).getByRole("radio", { name: "Men", exact: true }).click();
  await page.waitForURL(/format=IPL/);
  await expect(content(page).getByRole("combobox").first()).toContainText("Pick a player");
  await page.goto("/lab?format=IPL&bat=5d2eda89&bowl=462411b3");
  await expect(content(page).getByText("can't meet in the Lab")).toBeVisible();
});
